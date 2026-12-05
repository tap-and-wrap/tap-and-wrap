import DeliveryPreference from '../commerce/DeliveryPreference.jsx';
import { assertAuthGeneration, authGeneration } from '../services/api.js';
import CheckoutDiscount from '../commerce/CheckoutDiscount.jsx';
import CheckoutInstaPay from '../commerce/CheckoutInstaPay.jsx';
import ManualInstaPay, { clearManualProof } from '../commerce/ManualInstaPay.jsx';
import OrderSuccess from '../commerce/OrderSuccess.jsx';
import LoadingState, { LoadingSpinner } from '../components/LoadingState.jsx';
import { ChevronDown } from 'lucide-react';
import GiftBoxPreview from '../commerce/GiftBoxPreview.jsx';
import { PrivateImage } from '../engraving/EngravingCartCard.jsx';
import { isEngravingKind } from '../../../shared/engraving/definitions.mjs';
import PersonalizationSummary from '../commerce/PersonalizationSummary.jsx';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { hashKey, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCart } from '../commerce/CartContext';
import { commerceError, commerceGet, commercePost, money } from '../commerce/api';
import { emitTracking } from '../tracking/client';
import { useSession } from '../auth/SessionProvider.jsx';
import { privateQueryKey } from '../auth/session.js';
import { FieldError, fieldErrorProps, focusInvalidField, nativeFieldErrors, validationFieldErrors } from '../components/FormFeedback.jsx';
import { checkoutSession, completedCheckout, clearCheckoutSession, markCheckoutPending, markCheckoutRejected, nextQuoteSequence, persistCheckoutSession } from '../commerce/checkout-session.js';


function CheckoutLine({ item, owner }) {
  const gift = item.kind === 'gift_box_v2', engraving = isEngravingKind(item.kind);
  const name = gift ? 'Gift Box' : engraving ? `${item.engraving?.typeName || String(item.name || 'Item').replace(/\s+engraving$/i, '')} Engraving` : item.name;
  const layers = item.engraving?.layers || (item.engraving?.content ? [item.engraving.content] : []);
  return <div className="commerce-summary-item"><div className="checkout-line-thumbnail">{gift ? <GiftBoxPreview giftBox={item.giftBox} lineId={item.id}/> : engraving ? <PrivateImage key={`${owner}:${item.id}`} item={item} owner={owner} role="surface" label="Your engraving surface"/> : item.mainImageUrl ? <img src={item.mainImageUrl} alt="" width="58" height="58"/> : null}</div><div className="checkout-line-description"><span>{name} × {item.quantity}</span>{item.variantKey && <small>{item.variantLabel || item.variantKey}</small>}
    {item.productEngraving && <small>Engraving{item.productEngraving.text && <>: <bdi>{item.productEngraving.text}</bdi> · {item.productEngraving.colorId}</>}</small>}{engraving && layers.map((layer,index) => <small key={layer.id || index}>{layer.text ? <bdi>{layer.text}</bdi> : 'Uploaded engraving artwork'}</small>)}{!gift && <PersonalizationSummary values={item.personalization} definitions={item.personalizationDefinitions}/>}</div><strong>{money(item.lineTotalPiastres)}</strong></div>;
}

export default function CheckoutPage() {
  const { cart, refresh, checkoutOwnerKey, preparing } = useCart();
  const session = useSession();
  const queryClient = useQueryClient();
  const [restarting, setRestarting] = useState(false);
  const restartScope = useRef(null);
  const checkoutOwner = checkoutOwnerKey ? `checkout:${checkoutOwnerKey}` : session.ownerKey;
  const [customer, setCustomer] = useState({ name: '', email: '', phone: '', governorate: '', addressVersion: 'delivery-address-v3', city: '', street: '', building: '', floor: '', apartment: '', notes: '' });
  const [accepted, setAccepted] = useState(null);
  const acceptedOwner = useRef(null);
  const [pendingExtrasConsent, setPendingExtrasConsent] = useState(null);
  const [deliveryDraft, setDeliveryDraft] = useState(undefined);
  const [paymentMethod, setPaymentMethod] = useState('cod');
  const [checkoutPayment,setCheckoutPayment] = useState(null);
  const methodChosen = useRef(false);
  const engravingOnly = cart.items.length > 0 && cart.items.every(item => isEngravingKind(item.kind));
  const [discountCode, setDiscountCode] = useState('');
  const [discount, setDiscount] = useState(null);
  const [discountResult, setDiscountResult] = useState(null);
  const discountRequest = useRef(null);
  const observedQuote = useRef(null);
  const expectedQuote = useRef(null);
  const lastQuote = useRef(null);
  const lastTrackedQuote = useRef(null);
  const paymentChannel = useRef(null);
  const [externalQuote, setExternalQuote] = useState(null);
  const [expiredQuote, setExpiredQuote] = useState(null);
  const [fieldError, setFieldError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [uploadStatus, setUploadStatus] = useState('');
  const prefix = useId();
  const submissionKey = useRef(null), placing = useRef(false);
  const [, setKeyRevision] = useState(0);
  const checkoutKey = checkoutSession(checkoutOwner).key;
  const ownerScope = hashKey([session.ownerKey, checkoutOwner, checkoutKey]);
  const requestSnapshot = useRef(null);
  const [uncertainOwner, setUncertainOwner] = useState(null);
  const [recoveryMessage, setRecoveryMessage] = useState('');
  const uncertain = uncertainOwner === checkoutOwner || session.ready && checkoutSession(checkoutOwner).pending;
  useEffect(() => {
    submissionKey.current = null; requestSnapshot.current = null;
    setPendingExtrasConsent(null);
    setCustomer({ name: session.user?.name || '', email: session.user?.email || '', phone: session.user?.phone || '', governorate: '', addressVersion: 'delivery-address-v3', city: '', street: '', building: '', floor: '', apartment: '', notes: '' });
    setDeliveryDraft(undefined);
    setCheckoutPayment(null); setPaymentMethod('cod'); methodChosen.current = false;
    setFieldErrors({}); setFieldError(''); setRecoveryMessage('');
    setUncertainOwner(null);
    setDiscount(null); setDiscountCode(''); setDiscountResult(null);
    expectedQuote.current = null; lastQuote.current = null;
  }, [session.ownerKey, checkoutOwner, session.user?.name, session.user?.email, session.user?.phone]);
  const confirmed = useCallback((result) => {
    const order = result.order;
    if (!order?.id && !order?._id) throw new Error('The server did not return an order confirmation. Check submission status before trying again.');
    paymentChannel.current?.postMessage({ submitted: true });
    clearManualProof(checkoutSession(checkoutOwner).key);
    completedCheckout(checkoutOwner, order.id || order._id);
    clearCheckoutSession(checkoutOwner); submissionKey.current = null;
    try { emitTracking(result.tracking); emitTracking(result.paymentTracking); } catch { /* Optional tracking cannot hide an accepted order. */ }
    // A failed cart refresh must not conceal an already accepted order.
    void refresh().catch(() => {});
    acceptedOwner.current = session.ownerKey;
    setAccepted(order);
  }, [checkoutOwner, refresh, session.ownerKey]);
  const config = useQuery({ queryKey: privateQueryKey(session.ownerKey, 'checkout-config'), queryFn: ({ signal }) => commerceGet('/checkout/config', undefined, signal), enabled: session.ready, retry: false, staleTime: 60_000 });
  const enabled = config.data?.enabled === true;
  const completedId = session.ready ? completedCheckout(checkoutOwner) : null;
  const paymentRecovery = useQuery({ queryKey: privateQueryKey(session.ownerKey,'checkout-payment',checkoutOwner,checkoutKey), queryFn: async ({signal}) => {
    const result = await commerceGet(`/checkout/payments/${checkoutKey}`,undefined,signal);
    if (result.state === 'consumed' && result.orderId && checkoutSession(checkoutOwner).pending) {
      const recovered = await commerceGet(`/orders/${result.orderId}`,undefined,signal);
      return {...result, order: recovered.order};
    }
    return result;
  }, enabled:session.ready && !accepted && (!completedId || cart.items.length > 0), retry:false,gcTime:0, refetchOnWindowFocus:false });
  const refetchPaymentStatus = paymentRecovery.refetch;
  const checkPaymentStatus = useCallback(() => refetchPaymentStatus(), [refetchPaymentStatus]);
  useEffect(()=>{
    if (accepted) return;
    const recovered = paymentRecovery.data;
    if (recovered?.order) { confirmed({order:recovered.order}); return; }
    if (recovered?.state === 'consumed' && !uncertain && cart.items.length && checkoutSession(checkoutOwner).key === checkoutKey) {
      if (recovered.orderId) completedCheckout(checkoutOwner,recovered.orderId);
      clearCheckoutSession(checkoutOwner); submissionKey.current = null;
      setCheckoutPayment(null); setKeyRevision(value=>value+1);
      return;
    }
    if (config.data?.manualCheckout && recovered?.cancelledNoTransfer && checkoutSession(checkoutOwner).key === checkoutKey) {
      clearCheckoutSession(checkoutOwner);
      persistCheckoutSession(checkoutOwner);
      setKeyRevision(value => value + 1);
      return;
    }
    if (recovered?.delivery?.governorate) setCustomer(current => current.governorate ? current : { ...current, governorate: recovered.delivery.governorate });
    if (!methodChosen.current && recovered?.paymentMethod) {
      setPaymentMethod(recovered.paymentMethod === 'instapay' && (recovered.paymentRecoverable === false || !['prepared','proof_received','reconciliation'].includes(recovered.payment?.state)) ? 'cod' : recovered.paymentMethod);
    }
  },[paymentRecovery.data, checkoutOwner, checkoutKey, uncertain, cart.items.length, confirmed, accepted, config.data?.manualCheckout]);
  const recoveredPayment = useQuery({ queryKey: privateQueryKey(session.ownerKey, 'checkout-completed-order', completedId), queryFn: ({signal}) => commerceGet(`/orders/${completedId}`, undefined, signal), enabled: session.ready && !cart.items.length && Boolean(completedId) && !accepted, retry: false, gcTime: 0 });
  useEffect(() => {
    if (recoveredPayment.data?.order) { acceptedOwner.current = session.ownerKey; setAccepted(recoveredPayment.data.order); }
  }, [recoveredPayment.data, session.ownerKey]);
  useEffect(() => { setAccepted(null); acceptedOwner.current = null; }, [session.ownerKey]);

  const manual = config.data?.manualCheckout === true && !paymentRecovery.data?.payment;
  const independentPayment = manual && config.data?.manualPaymentVersion === 2;
  const legacyOnly = config.data?.manualCheckout === true && !manual;
  const recoveredDelivery = paymentRecovery.data?.delivery;
  const appliedCode = discount?.ownerScope === ownerScope ? discount.code : paymentRecovery.data?.discountCode || '';
  const delivery = !engravingOnly && (deliveryDraft !== undefined ? deliveryDraft
    : recoveredDelivery && { method: recoveredDelivery.method, date: recoveredDelivery.date }) || null;
  const quoteInput = { checkoutKey, paymentMethod, ...(independentPayment ? { manualPaymentVersion: 2 } : {}), ...(delivery && customer.governorate ? { delivery } : {}), ...(customer.governorate ? { governorate: customer.governorate } : {}) };
  const quoteContextFor = owner => hashKey([owner, paymentMethod, customer.governorate, delivery, cart.items, cart.subtotalPiastres, cart.quantity, config.data?.shippingStatus, manual, independentPayment]);
  const quoteContext = quoteContextFor(ownerScope);
  const quoteScope = hashKey([quoteContext, appliedCode]);
  useEffect(() => {
    setPendingExtrasConsent(previous => previous?.scope === quoteScope ? previous : null);
  }, [quoteScope]);
  const currentContext = useRef(quoteContext);
  currentContext.current = quoteContext;
  const result = discountResult?.context === quoteContext ? discountResult : null;
  const quoteEnabled = session.ready && enabled && !accepted && !preparing && !restarting && paymentRecovery.isSuccess && paymentRecovery.data?.state !== 'consumed'
    && (independentPayment || !delivery || Boolean(customer.governorate))
    && (independentPayment || engravingOnly || !config.data?.destinationRequired && config.data?.shippingStatus !== 'included_in_checkout' || Boolean(customer.governorate))
    && !(paymentRecovery.data?.paymentMethod && !methodChosen.current && paymentMethod !== (paymentRecovery.data.paymentMethod === 'instapay' && (paymentRecovery.data.paymentRecoverable === false || !['prepared','proof_received','reconciliation'].includes(paymentRecovery.data.payment?.state)) ? 'cod' : paymentRecovery.data.paymentMethod))
    && !uncertain && cart.items.length > 0;
  const quote = useQuery({ queryKey: privateQueryKey(session.ownerKey, 'checkout-quote', checkoutOwner, checkoutKey, quoteScope), queryFn: ({ signal }) => {
    submissionKey.current = checkoutKey;
    if (manual) return commercePost('/checkout/preview', { ...quoteInput, ...(appliedCode ? { discountCode: appliedCode } : {}) }, { signal });
    const observed = Math.max(paymentRecovery.data?.quoteSequence || 0, observedQuote.current?.ownerScope === ownerScope ? observedQuote.current.sequence : 0);
    const expected = expectedQuote.current?.scope === quoteScope ? expectedQuote.current.sequence : undefined;
    return commercePost('/checkout/quote', { ...quoteInput, ...(appliedCode ? { discountCode: appliedCode } : {}),
      quoteSequence: nextQuoteSequence(checkoutOwner, checkoutKey, observed),
      ...(expected === undefined ? {} : { expectedQuoteSequence: expected }) }, { signal });
  }, enabled: quoteEnabled, retry: false, staleTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: false });
  const observedSequence = Math.max(paymentRecovery.data?.quoteSequence || 0, externalQuote?.ownerScope === ownerScope ? externalQuote.sequence : 0);
  const sequenceStale = Number.isSafeInteger(quote.data?.quoteSequence) && observedSequence > quote.data.quoteSequence;
  const verifiedQuote = quoteEnabled && !paymentRecovery.isFetching && quote.isSuccess && !quote.isFetching && !quote.error && !sequenceStale
    && !paymentRecovery.data?.cancelledNoTransfer ? quote.data : null;
  const quoteExpired = Boolean(verifiedQuote?.expiresAt && (expiredQuote === verifiedQuote || Date.parse(verifiedQuote.expiresAt) <= Date.now()));
  const quoteReady = Boolean(verifiedQuote && !quoteExpired && !result?.pending && !result?.needsReview);
  const submissionContext = useRef(null);
  submissionContext.current = quoteReady ? verifiedQuote : null;
  const readyPayment = checkoutPayment?.scope === quoteScope && checkoutPayment?.fingerprint === verifiedQuote?.fingerprint && checkoutPayment?.ready;
  useEffect(() => {
    if (verifiedQuote) lastQuote.current = { context: quoteContext, quote: verifiedQuote };
    if (verifiedQuote && expectedQuote.current?.scope === quoteScope) expectedQuote.current = null;
  }, [verifiedQuote, quoteContext, quoteScope]);
  useEffect(() => {
    if (!verifiedQuote?.expiresAt) return;
    const timer = setTimeout(() => setExpiredQuote(verifiedQuote), Math.max(0, Date.parse(verifiedQuote.expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [verifiedQuote]);
  useEffect(() => {
    setDiscountResult(current => current?.context === quoteContext ? current : null);
    return () => discountRequest.current?.abort();
  }, [quoteContext]);
  useEffect(() => {
    if (!session.ready || !enabled || uncertain || manual) return;
    const review = () => { if (document.visibilityState === 'visible') void checkPaymentStatus(); };
    window.addEventListener('focus', review);
    return () => window.removeEventListener('focus', review);
  }, [session.ready, enabled, uncertain, manual, checkPaymentStatus]);
  useEffect(() => {
    if (!session.ready || !enabled || typeof BroadcastChannel !== 'function') return;
    const channel = new BroadcastChannel(`tw-checkout:${checkoutKey}`);
    paymentChannel.current = channel;
    channel.onmessage = ({ data }) => {
      if (Number.isSafeInteger(data?.sequence))
        setExternalQuote(current => current?.ownerScope === ownerScope && current.sequence >= data.sequence ? current : { ownerScope, sequence: data.sequence });
      if (data?.cancelled === true || data?.submitted === true) void checkPaymentStatus();
    };
    return () => { paymentChannel.current = null; channel.close(); };
  }, [session.ready, enabled, checkoutKey, ownerScope, checkPaymentStatus]);
  useEffect(() => {
    if (Number.isSafeInteger(verifiedQuote?.quoteSequence)) paymentChannel.current?.postMessage({ sequence: verifiedQuote.quoteSequence });
  }, [verifiedQuote]);

  function changeDiscountIntent(code, sequence) {
    const scope = hashKey([quoteContext, code]);
    expectedQuote.current = Number.isSafeInteger(sequence) ? { scope, sequence } : null;
    setDiscount({ ownerScope, code });
    if (scope === quoteScope) void quote.refetch();
  }
  async function reloadCheckoutQuote() {
    const status = await checkPaymentStatus();
    if (currentContext.current !== quoteContext || status.error || status.data?.state === 'consumed' || status.data?.cancelledNoTransfer) return;
    observedQuote.current = { ownerScope, sequence: status.data?.quoteSequence || 0 };
    expectedQuote.current = null;
    await quote.refetch();
  }
  async function refreshVerifiedQuote() {
    const context = quoteContext;
    // Refreshing after a lost candidate response must not overwrite a newer
    // checkout already committed on the same key in another tab.
    if (Number.isSafeInteger(quote.data?.quoteSequence) && config.data?.discountCandidateValidation)
      expectedQuote.current = { scope: quoteScope, sequence: quote.data.quoteSequence };
    setDiscountResult(current => current?.context === context ? { ...current, needsReview: false } : current);
    await quote.refetch();
  }
  function changeDiscountDraft(value) {
    setDiscountCode(value);
    if (result?.pending) {
      discountRequest.current?.abort();
      setDiscountResult({ context: quoteContext, needsReview: true });
    } else if (result?.rejection) {
      setDiscountResult({ ...result, rejection: null });
    }
  }
  async function applyDiscount() {
    if (!quoteEnabled || quote.isFetching || result?.pending || placing.current || checkoutPayment?.savingProof) return;
    const controller = new AbortController(), generation = authGeneration();
    discountRequest.current?.abort();
    discountRequest.current = controller;
    const current = () => !controller.signal.aborted && discountRequest.current === controller && currentContext.current === quoteContext && generation === authGeneration();
    setDiscountResult({ context: quoteContext, pending: true });
    try {
      const base = verifiedQuote && { fingerprint: verifiedQuote.fingerprint, quoteSequence: verifiedQuote.quoteSequence ?? 0, ...(appliedCode ? { discountCode: appliedCode } : {}) };
      const candidate = await commercePost('/checkout/discount-candidate', { ...quoteInput, discountCode: discountCode.trim(), ...(manual ? { manualPreview: true } : {}),
        ...(base ? { base } : {}) }, { signal: controller.signal });
      if (!current()) return;
      if (candidate.checkoutKey !== checkoutKey) throw new Error('Could not verify the discount response.');
      if (candidate.rejection) {
        setDiscountResult({ context: quoteContext, rejection: candidate.rejection, needsReview: !candidate.rejection.baseVerified });
        return;
      }
      setDiscountResult({ context: quoteContext, candidate });
      changeDiscountIntent(candidate.code, verifiedQuote?.quoteSequence ?? paymentRecovery.data?.quoteSequence);
    } catch (error) {
      if (!current()) return;
      const message = error.response?.status === 429 ? 'Too many discount checks. Wait a few minutes and try again.'
        : 'The discount could not be checked. Try again, or check your order total to continue without changing the discount.';
      setDiscountResult({ context: quoteContext, rejection: { message }, needsReview: true });
    }
  }
  restartScope.current = quoteContext;
  async function restartCheckout() {
    const scope = restartScope.current, generation = authGeneration();
    setRestarting(true);
    try {
      // An explicit confirmation authorizes only this cancellation, never a
      // replacement after an ambiguous response. Repeated cancellation is safe.
      const status = await commerceGet(`/checkout/payments/${checkoutKey}`);
      assertAuthGeneration(generation);
      if (restartScope.current !== scope || !status.canCancel || status.payment?.proofReceived)
        throw Error('The existing transfer needs review. Contact the store with the original reference.');
      if (!status.cancelledNoTransfer) {
        try {
          const cancellation = await commercePost(`/checkout/payments/${checkoutKey}/cancel`, { noTransferConfirmed: true });
          if (cancellation?.cancelled !== true) throw Error('Payment cancellation could not be confirmed.');
        } catch (error) {
          const recovery = await commerceGet(`/checkout/payments/${checkoutKey}`).catch(() => null);
          if (!recovery?.cancelledNoTransfer) throw error;
        }
      }
      assertAuthGeneration(generation);
      if (restartScope.current !== scope) throw Error('Your checkout changed. Review its current status.');
      paymentChannel.current?.postMessage({ cancelled: true });
      await queryClient.cancelQueries({ predicate: query => query.queryKey[0] === 'private' && query.queryKey[1] === session.ownerKey && query.queryKey.includes(checkoutKey) });
      if (restartScope.current !== scope) throw Error('Your checkout changed. Review its current status.');
      clearCheckoutSession(checkoutOwner);
      // Persist the new opaque key immediately so refresh resumes this attempt.
      const replacementKey = checkoutSession(checkoutOwner).key;
      persistCheckoutSession(checkoutOwner);
      submissionKey.current = null; requestSnapshot.current = null;
      const replacementOwner = hashKey([session.ownerKey, checkoutOwner, replacementKey]);
      if (appliedCode) setDiscount({ ownerScope: replacementOwner, code: appliedCode });
      setDiscountResult(result?.candidate?.code === appliedCode ? { context: quoteContextFor(replacementOwner), candidate: result.candidate } : null);
      setPendingExtrasConsent(null);
      setDeliveryDraft(delivery);
      setCheckoutPayment(null); setKeyRevision(value => value + 1);
      methodChosen.current = true;
    } finally { if (generation === authGeneration()) setRestarting(false); }
  }
  const visibleQuote = verifiedQuote || (lastQuote.current?.context === quoteContext ? lastQuote.current.quote : null);
  const quoteError = quote.error?.response?.data?.error;
  const needsPaymentRecovery = paymentMethod === 'instapay' && ['CHECKOUT_PAYMENT_CHANGED', 'CHECKOUT_PAYMENT_REVIEW_REQUIRED'].includes(quoteError?.code);
  const choices = quoteError?.deliveryChoices || visibleQuote?.delivery?.choices || [];
  const totals = visibleQuote?.totals || visibleQuote?.quote || visibleQuote;
  const proposedTotals = !verifiedQuote && result?.candidate?.code === appliedCode ? result.candidate.totals : null;
  const summaryTotals = proposedTotals || totals;
  const summaryRows = (proposedTotals ? result.candidate.summaryRows : null) || visibleQuote?.summaryRows;
  useEffect(() => {
    if (!verifiedQuote?.tracking || lastTrackedQuote.current === verifiedQuote) return;
    lastTrackedQuote.current = verifiedQuote;
    emitTracking(verifiedQuote.tracking);
  }, [verifiedQuote]);
  const recover = useMutation({ mutationFn: () => commerceGet(`/checkout/submissions/${checkoutSession(checkoutOwner).key}`), onSuccess: result => {
    if (result.order) confirmed(result);
    else setRecoveryMessage('No confirmation is available yet. An earlier request may still be processing. Retry the same submission below, if available, or contact the store before placing a new order.');
  } });
  const submit = useMutation({ mutationFn: async () => {
    if (requestSnapshot.current) return commercePost('/orders', requestSnapshot.current);
    const verified = submissionContext.current;
    if (!verified || verified.expiresAt && Date.parse(verified.expiresAt) <= Date.now())
      throw Error('Check your current order total before continuing.');
    let proof;
    if (paymentMethod === 'instapay' && (!manual || verified.totals.totalPiastres > 0)) {
      if (!checkoutPayment?.ready) throw new Error('Enter the sender name and choose your transaction screenshot.');
      const generation = authGeneration();
      setUploadStatus('Saving your payment evidence securely...');
      proof = await checkoutPayment.ensureProof?.(setUploadStatus);
      assertAuthGeneration(generation);
    }
    if (submissionContext.current !== verified) throw Error('Your checkout changed. Check the current total before placing your order.');
    if (!enabled) throw new Error('Ordering has not been enabled yet.');
    submissionKey.current ||= checkoutSession(checkoutOwner).key;
    setUploadStatus('Submitting your order securely…');
    requestSnapshot.current = { checkoutKey: submissionKey.current, customer: { ...customer }, paymentMethod, ...(delivery ? { delivery } : {}), ...(appliedCode ? { discountCode: appliedCode } : {}),
      ...(manual ? { manualCheckout: { ...(independentPayment ? { version: 2 } : {}), fingerprint: verified.fingerprint, ...(proof ? { senderName: proof.senderName } : {}) },
        ...(proof ? { paymentProofId: proof.id } : {}) } : {}),
      ...(pendingExtras.length && pendingConfirmed ? { pendingExtrasAcknowledgedFingerprint: manual ? verified.fingerprint : pendingExtrasConsent.fingerprint } : {}) };
    markCheckoutPending(checkoutOwner);
    return commercePost('/orders', requestSnapshot.current);
  }, onSuccess: confirmed, onError: (error) => {
    const errorCode = error.response?.data?.error?.code;
    const invalidManualProof = manual && errorCode === 'INVALID_PAYMENT_PROOF';
    if (invalidManualProof) setFieldError('Choose your existing transaction screenshot again. If you already transferred, do not send another payment.');
    const reviewable = !checkoutPayment?.reference && (invalidManualProof || ['CHECKOUT_QUOTE_REQUIRED', 'CHECKOUT_CHANGED', 'DELIVERY_DATE_UNAVAILABLE', 'DELIVERY_DESTINATION_UNAVAILABLE', 'ADD_ON_STOCK_EXCEEDED', 'ADD_ON_PRICE_CHANGED', 'ORDER_INVENTORY_LIMIT', 'PENDING_EXTRA_ACKNOWLEDGEMENT_REQUIRED', 'PRODUCT_UNAVAILABLE', 'INSUFFICIENT_STOCK', 'QUOTATION_REQUIRED', 'ENGRAVING_REVIEW_REQUIRED', 'ENGRAVING_TYPE_UNAVAILABLE', 'ENGRAVING_CHANGED', 'ENGRAVING_MIXED_CHECKOUT', 'ENGRAVING_DISABLED', 'INVALID_UPLOAD_REFERENCES'].includes(errorCode));
    if (reviewable) { markCheckoutRejected(checkoutOwner); requestSnapshot.current = null; setUncertainOwner(null); void refresh().catch(() => {}); void quote.refetch(); }
    else if (requestSnapshot.current && (!error.response || error.response.status >= 500 || error.response.status === 409)) setUncertainOwner(checkoutOwner);
    else if (requestSnapshot.current) { markCheckoutRejected(checkoutOwner); requestSnapshot.current = null; }
    setFieldErrors(Object.fromEntries(Object.entries(validationFieldErrors(error)).map(([key, value]) => [key.replace(/^customer\./, ''), value])));
  }, onSettled: () => { placing.current = false; setUploadStatus(''); } });
  function change(event) {
    const { name, value } = event.target;
    if (name === 'governorate' && !value) setDeliveryDraft(null);
    setCustomer(previous => ({ ...previous, [name]: value }));
  }
  const pendingExtras = cart.items.flatMap(item => (item.addOnItems || []).filter(extra => extra.priceState === 'pending'));
  const pendingConfirmed = manual || !pendingExtras.length || Boolean(verifiedQuote?.fingerprint && pendingExtrasConsent?.fingerprint === verifiedQuote.fingerprint && pendingExtrasConsent.scope === quoteScope);
  const canConfirmPending = quoteReady && !pendingConfirmed && !uncertain && !restarting && !submit.isPending;
  const requiresTransfer = paymentMethod === 'instapay' && verifiedQuote?.totals.totalPiastres > 0;
  function place(event) {
    event.preventDefault(); if (placing.current) return; setFieldError('');
    // A disabled submit button is not a submission guarantee (Enter, scripts
    // and browser form behavior can still dispatch submit). Never accept a
    // stale quote while an owner-scoped private cart addition is unresolved.
    if (preparing) { setFieldError('Your custom item is still being prepared. Resolve it in your cart before placing an order.'); return; }
    if (!quoteReady || uncertain || restarting) { setFieldError('Your current order total is not verified. Check the updated total before placing your order.'); return; }
    if (paymentMethod === 'cod' && (legacyOnly || manual && checkoutPayment?.evidenceSelected)) { setFieldError('Review your earlier transfer before placing a cash order.'); return; }
    if (!pendingConfirmed) { setFieldError('Acknowledge the additional prices for this order.'); return; }
    if (paymentMethod === 'instapay' && !readyPayment) { setFieldError('Confirm your current InstaPay transfer details and payment evidence before placing your order.'); return; }
    const errors = nativeFieldErrors(event.currentTarget);
    setFieldErrors(errors);
    if (Object.keys(errors).length) { focusInvalidField(event.currentTarget); return; }
    placing.current = true; submit.mutate();
  }
  if (accepted && acceptedOwner.current === session.ownerKey) return <OrderSuccess order={accepted}/>;
  const control = (name) => ({ id: `${prefix}-${name}`, name, value: customer[name], onChange: change, ...fieldErrorProps(`${prefix}-${name}`, fieldErrors[name]) });
  return <main className="commerce-page"><p className="eyebrow">A little thought goes a long way</p><h1>Checkout</h1>
    {uncertain && <section className="commerce-notice" aria-label="Unconfirmed submission"><h2>Check your order submission</h2><p role="alert">The previous submission is unconfirmed. Do not make another payment or start a new order yet.</p><div className="button-group"><button className="button button-secondary" type="button" disabled={recover.isPending || submit.isPending} onClick={() => recover.mutate()}>Check submission status</button>{requestSnapshot.current && <button className="button button-primary" type="button" disabled={submit.isPending || recover.isPending} onClick={() => submit.mutate()}>Retry same submission</button>}<Link to="/contact">Contact the store</Link></div>{recover.isPending && <p role="status">Checking securely…</p>}{recoveryMessage && <p role="status">{recoveryMessage}</p>}{recover.error && <p role="alert">{commerceError(recover.error)}</p>}</section>}
    {preparing && <section className="commerce-notice" aria-live="polite" role="status"><h2>Custom items are still preparing</h2><p>Checkout is paused until every custom item is confirmed or cancelled. Existing payment references are not changed.</p><Link to="/cart">Review preparing items in your cart</Link></section>}
    {config.isPending ? <LoadingState label="Checking ordering availability" kind="rows"/> : config.error ? <><p role="alert">{commerceError(config.error)}</p><button type="button" className="button button-secondary" onClick={() => config.refetch()}>Try again</button></> : cart.checkoutIssue ? <section className="commerce-notice"><p role="alert">{cart.checkoutIssue}</p><Link to="/cart">Edit extras in your cart</Link></section> : !enabled ? <div className="commerce-notice"><h2>Ordering is not enabled yet</h2><p>Your cart is saved. Checkout will be available once the store is ready to accept approved products.</p><Link to="/cart">Return to your cart</Link></div> : !cart.items.length ? <div className="commerce-empty">{preparing ? <p>There are no confirmed cart items yet. Your customization is still being prepared.</p> : recoveredPayment.isFetching ? <LoadingState label="Opening your order"/> : recoveredPayment.error ? <p role="alert">{commerceError(recoveredPayment.error)}</p> : <p>Your cart is empty.</p>}<Link to={preparing ? '/cart' : '/shop'}>{preparing ? 'Review preparing items' : 'Explore the shop'}</Link></div> : <form onSubmit={place} className="commerce-checkout-layout" noValidate aria-busy={submit.isPending}>
      <section><fieldset className="commerce-checkout-details" disabled={submit.isPending || uncertain || restarting}><legend className="sr-only">Checkout details</legend><h2>Contact details</h2><div className="commerce-fields commerce-contact-fields">
        <div className="commerce-field"><label htmlFor={`${prefix}-name`}>Full name<span aria-hidden="true"> *</span></label><input {...control('name')} autoComplete="name" required minLength={2} maxLength={100}/><FieldError id={`${prefix}-name`}>{fieldErrors.name}</FieldError></div>
        <div className="commerce-field"><label htmlFor={`${prefix}-email`}>Email</label><input {...control('email')} type="email" autoComplete="email" maxLength={254}/><FieldError id={`${prefix}-email`}>{fieldErrors.email}</FieldError></div>
        <div className="commerce-field"><label htmlFor={`${prefix}-phone`}>Phone number<span aria-hidden="true"> *</span></label><input {...control('phone')} type="tel" autoComplete="tel" required pattern="(?:[+]?20|0020|0)1[0125][0-9]{8}" placeholder="01xxxxxxxxx"/><FieldError id={`${prefix}-phone`}>{fieldErrors.phone}</FieldError></div>
      </div><h2>{engravingOnly ? 'Return / contact address' : 'Delivery'}</h2><div className="commerce-fields">
        <div className="commerce-field"><label htmlFor={`${prefix}-governorate`}>Governorate<span aria-hidden="true"> *</span></label><select {...control('governorate')} required><option value="">Select governorate</option>{(config.data.governorates || []).map((area) => <option value={area.id} key={area.id}>{area.name}</option>)}</select><FieldError id={`${prefix}-governorate`}>{fieldErrors.governorate}</FieldError></div>
        <div className="commerce-field"><label htmlFor={`${prefix}-city`}>City / Area<span aria-hidden="true"> *</span></label><input {...control('city')} required minLength={2} maxLength={100} autoComplete="address-level2"/><FieldError id={`${prefix}-city`}>{fieldErrors.city}</FieldError></div>
        <div className="commerce-field"><label htmlFor={`${prefix}-street`}>Street address<span aria-hidden="true"> *</span></label><input {...control('street')} required minLength={5} maxLength={300} autoComplete="address-line1"/><FieldError id={`${prefix}-street`}>{fieldErrors.street}</FieldError></div>
        <div className="commerce-field"><label htmlFor={`${prefix}-building`}>Building</label><input {...control('building')} maxLength={100} autoComplete="address-line2"/><FieldError id={`${prefix}-building`}>{fieldErrors.building}</FieldError></div>
        <div className="commerce-field"><label htmlFor={`${prefix}-floor`}>Floor</label><input {...control('floor')} maxLength={50}/><FieldError id={`${prefix}-floor`}>{fieldErrors.floor}</FieldError></div>
        <div className="commerce-field"><label htmlFor={`${prefix}-apartment`}>Apartment</label><input {...control('apartment')} maxLength={50}/><FieldError id={`${prefix}-apartment`}>{fieldErrors.apartment}</FieldError></div>
        <details className="commerce-order-notes" open={fieldErrors.notes ? true : undefined}><summary>Add delivery notes<ChevronDown size={18} aria-hidden="true"/></summary><div className="commerce-field"><label htmlFor={`${prefix}-notes`}>Order notes</label><textarea {...control('notes')} maxLength={1000} rows={2}/><FieldError id={`${prefix}-notes`}>{fieldErrors.notes}</FieldError></div></details>
      </div><p className="commerce-delivery-policy">{engravingOnly ? 'Item handoff and return arrangements are confirmed separately with the store.' : Number.isSafeInteger(totals?.shippingPiastres) ? 'Delivery is included in the confirmed order total.' : 'Delivery fees will be confirmed with you on WhatsApp after ordering.'}</p>
      {!engravingOnly && <DeliveryPreference hasDestination={Boolean(customer.governorate)} choices={choices} value={delivery} onChange={setDeliveryDraft} disabled={!customer.governorate || quote.isFetching} loading={Boolean(customer.governorate && quote.isFetching)}/>}
      <fieldset className="commerce-payment"><legend>Payment</legend><label><input type="radio" name="payment" value="cod" disabled={submit.isPending} checked={paymentMethod === 'cod'} onChange={() => { methodChosen.current = true; setPaymentMethod('cod'); }} />{engravingOnly ? 'COD on agreed return / handoff' : 'Cash on Delivery'}</label><label><input type="radio" name="payment" value="instapay" checked={paymentMethod === 'instapay'} onChange={() => { methodChosen.current = true; setPaymentMethod('instapay'); }} />InstaPay</label>
        {(pendingExtras.length > 0 || manual && !engravingOnly) && <div className="checkout-pending-charges">
          {!manual && quoteReady && <p className="checkout-pay-now"><span>{requiresTransfer ? 'Pay now' : paymentMethod === 'cod' ? 'Confirmed amount for delivery' : 'Confirmed amount'}</span><strong>{money(verifiedQuote.totals.totalPiastres)}</strong></p>}
          <p>We&apos;ll confirm remaining charges on WhatsApp. Pay the agreed balance on delivery. By placing your order, you acknowledge these charges are pending.</p>
          {canConfirmPending && <button type="button" className="button button-secondary" onClick={() => setPendingExtrasConsent({ fingerprint: verifiedQuote.fingerprint, scope: quoteScope })}>
            {requiresTransfer ? 'Confirm & view transfer details' : 'Confirm pending charges'}
          </button>}
        </div>}
        {manual ? <ManualInstaPay key={checkoutKey} checkoutKey={checkoutKey} quote={quoteReady ? verifiedQuote : null} addressReady={independentPayment || Boolean(customer.governorate)} scope={quoteScope} destination={verifiedQuote?.destination} active={paymentMethod === 'instapay'} disabled={submit.isPending || uncertain} onChange={setCheckoutPayment}/> : <div hidden={paymentMethod !== 'instapay' && !legacyOnly}><CheckoutInstaPay legacyOnly={legacyOnly} onCheckStatus={checkPaymentStatus} onReloadQuote={reloadCheckoutQuote} recovery={paymentRecovery.data} onRestart={restartCheckout} active={paymentMethod === 'instapay'} key={`${session.ownerKey}:${checkoutKey}`} owner={session.ownerKey} checkoutOwner={checkoutOwner} checkoutKey={checkoutKey} governorate={customer.governorate} delivery={delivery} discountCode={appliedCode} quote={quote} candidateTotal={result?.candidate?.totals.totalPiastres} scope={quoteScope} verifiedQuote={quoteExpired ? null : verifiedQuote} onChange={setCheckoutPayment} suspended={Boolean(!pendingConfirmed || result?.pending || result?.needsReview || sequenceStale || paymentRecovery.isFetching)} awaitingConfirmation={canConfirmPending} disabled={submit.isPending || uncertain || restarting} bindFingerprint={config.data.discountCandidateValidation === true}
          pendingExtrasAcknowledgedFingerprint={pendingExtras.length && pendingConfirmed ? pendingExtrasConsent.fingerprint : undefined}/></div>}
      </fieldset></fieldset></section>
      <aside className="commerce-summary"><h2>Your Order</h2>{cart.items.map(item => <CheckoutLine key={`${session.ownerKey}:${item.id}`} item={item} owner={session.ownerKey}/>)}
        {pendingExtras.length > 0 && <details className="checkout-pending-items"><summary>Extras awaiting price confirmation<ChevronDown size={18} aria-hidden="true"/></summary><dl>{pendingExtras.map((extra, index) => <div key={index}>
          <dt>{extra.name}{extra.variantLabel && ' · ' + extra.variantLabel} × {extra.quantity}</dt><dd>Price to be confirmed</dd>
        </div>)}</dl></details>}
        {!engravingOnly && <CheckoutDiscount id={`${prefix}-discount`} draft={discountCode} change={changeDiscountDraft} apply={applyDiscount}
          remove={() => { setDiscountCode(''); setDiscountResult(null); changeDiscountIntent('', verifiedQuote?.quoteSequence ?? paymentRecovery.data?.quoteSequence); }}
          code={appliedCode} result={result} verifiedTotals={verifiedQuote?.totals} quoteError={quote.error}
          available={config.data.discountCandidateValidation === true}
          disabled={!quoteEnabled || quote.isFetching || submit.isPending || checkoutPayment?.savingProof}/>}
        {paymentRecovery.error && <><p role="alert">{commerceError(paymentRecovery.error)}</p><button type="button" className="button button-secondary" onClick={()=>paymentRecovery.refetch()}>Check checkout again</button></>}
        {paymentRecovery.data?.cancelledNoTransfer && <button type="button" className="button button-secondary" disabled={restarting || uncertain}
          onClick={() => void restartCheckout().catch(error => setFieldError(commerceError(error)))}>Continue after transfer cancellation</button>}
        {quote.isFetching && <LoadingState label="Updating your total" count={1}/>}
        {result?.needsReview && <button type="button" className="button button-secondary" disabled={!quoteEnabled || quote.isFetching} onClick={refreshVerifiedQuote}>Check order total</button>}
        {sequenceStale && !needsPaymentRecovery && <p role="alert">A newer checkout choice is saved. Check the current total before continuing.</p>}
        {quoteExpired && <p role="status">Your quote expired. Refresh the total before continuing.</p>}
        {(!needsPaymentRecovery && (sequenceStale || quoteExpired || quote.error && (manual || paymentMethod === 'cod'))) && <button type="button" className="button button-secondary" disabled={!quoteEnabled || quote.isFetching || paymentRecovery.isFetching} onClick={reloadCheckoutQuote}>Refresh order total</button>}
        {quote.error && (manual || paymentMethod !== 'instapay' || quoteError?.code?.startsWith('DELIVERY_')) && <p className="form-error" role="alert">{commerceError(quote.error)}</p>}
        {summaryTotals && <div role="status"><dl>{summaryRows?.map(row => <div key={row.id}><dt>{row.label}</dt><dd>{money(row.amountPiastres)}</dd></div>)}
          {summaryTotals.discountPiastres > 0 && <div className="checkout-discount-savings"><dt>Discount</dt><dd>-{money(summaryTotals.discountPiastres)}</dd></div>}
          <div><dt>Delivery</dt><dd>{Number.isSafeInteger(summaryTotals.shippingPiastres) ? money(summaryTotals.shippingPiastres) : 'Confirmed later'}</dd></div>
          <div className="commerce-total"><dt>{proposedTotals ? 'Proposed total' : quoteReady ? 'Confirmed total' : 'Last verified total'}</dt><dd>{money(summaryTotals.totalPiastres)}</dd></div>
          {proposedTotals && totals && <div><dt>Previous verified total</dt><dd>{money(totals.totalPiastres)}</dd></div>}
        </dl>{!quoteReady && !quote.isFetching && <p>Check the current total before paying or placing an order.</p>}</div>}
        {(fieldError || submit.error) && <p className="form-error" role="alert">{fieldError || commerceError(submit.error)}</p>}
        {submit.isPending && <div className="upload-progress"><LoadingSpinner label={uploadStatus || 'Placing your order...'}/></div>}
        <button className="button button-primary" type="submit" disabled={!quoteReady || !pendingConfirmed || submit.isPending || paymentMethod === 'cod' && (legacyOnly || manual && checkoutPayment?.evidenceSelected) || paymentMethod === 'instapay' && !readyPayment || cart.items.some((item) => !item.valid)}>{submit.isPending ? 'Placing your order…' : 'Place Order'}</button>
      </aside>
    </form>}

  </main>;
}
