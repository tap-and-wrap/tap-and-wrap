import ConfirmationDialog from '../components/ConfirmationDialog.jsx';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { privateQueryKey } from '../auth/session.js';
import { authGeneration } from '../services/api.js';
import ImageSourceChooser from '../components/ImageSourceChooser.jsx';
import { prepareSelectedImages } from '../components/selected-images.mjs';
import { commerceGet, commercePost, commerceError, uploadPrivateFile, money } from './api.js';
import LoadingState, { LoadingSpinner } from '../components/LoadingState.jsx';
import { persistCheckoutSession } from './checkout-session.js';
import { Copy, Check } from 'lucide-react';

export default function CheckoutInstaPay({ owner, checkoutOwner, checkoutKey, governorate, delivery, discountCode, quote, scope, verifiedQuote, candidateTotal, onChange, recovery, onRestart, onCheckStatus, onReloadQuote, disabled, suspended, awaitingConfirmation, bindFingerprint, pendingExtrasAcknowledgedFingerprint, legacyOnly = false, active = true }) {
  const [files, setFiles] = useState([]), [preview, setPreview] = useState(''), [senderName, setSenderName] = useState(''), [fileError, setFileError] = useState(''), [expired, setExpired] = useState(false);
  const senderId = useId();
  const [restartTarget, setRestartTarget] = useState(null), [restartError, setRestartError] = useState(''), [cancelling, setCancelling] = useState(false);

  const uploaded = useRef(null), pending = useRef(null), mounted = useRef(true), generation = useRef(authGeneration());
  const [imageState, setImageState] = useState('idle');
  // active is set only by an intentional method selection or owned recovery.
  const transferRequested = active;
  const zeroDue = active && !suspended && verifiedQuote?.totals?.totalPiastres === 0;
  const prepared = useQuery({ queryKey: privateQueryKey(owner, 'checkout-payment-prepare', checkoutKey, quote.data?.fingerprint),
    queryFn: ({signal}) => commercePost('/checkout/payments', { checkoutKey, ...(delivery ? { delivery } : {}), ...(governorate ? {governorate} : {}), paymentMethod: 'instapay', ...(discountCode ? {discountCode} : {}), ...(bindFingerprint ? { expectedFingerprint: verifiedQuote?.fingerprint } : {}),
      ...(pendingExtrasAcknowledgedFingerprint ? { pendingExtrasAcknowledgedFingerprint } : {}) }, {signal}),
    enabled: !legacyOnly && active && transferRequested && !disabled && !suspended && !verifiedQuote?.payment && !zeroDue && Boolean(verifiedQuote?.fingerprint), retry: false, staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false });
  const paymentError = quote.error || prepared.error;
  const code = paymentError?.response?.data?.error?.code;
  const rateLimited = paymentError?.response?.status === 429;
  const canRetry = (!code || rateLimited) && !expired && (quote.error || !suspended && verifiedQuote?.fingerprint);
  // The initial recovery read may predate instructions issued in this mount.
  // Recheck the owned record after a changed quote; never infer cancellation eligibility.
  useEffect(() => { if (code === 'CHECKOUT_PAYMENT_CHANGED') void onCheckStatus(); }, [code, onCheckStatus]);
  const canRestart = (code === 'CHECKOUT_PAYMENT_CHANGED' || legacyOnly) && recovery?.canCancel === true && recovery?.state === 'open' && !recovery.payment?.proofReceived && !files.length;
  async function confirmRestart() {
    setCancelling(true); setRestartError('');
    try { await onRestart(); }
    catch (error) { if (mounted.current) { setRestartError(`${commerceError(error)} Your original checkout is retained. Retry this confirmation or contact us; do not transfer again.`); setCancelling(false); } }
  }
  const [saved, setSaved] = useState(null);
  useEffect(() => { if (prepared.data?.payment) setSaved(prepared.data.payment); }, [prepared.data]);
  const current = quote.data?.payment || prepared.data?.payment;
  const proofReceived = Boolean(current && (saved?.reference === current.reference && saved.proofReceived
    || recovery?.payment?.reference === current.reference && recovery.payment.proofReceived));
  const payment = useMemo(() => proofReceived && !current.proofReceived ? { ...current, proofReceived } : current, [proofReceived, current]);
  const fingerprintMatches = Boolean(verifiedQuote?.fingerprint) && (Boolean(verifiedQuote.payment) || prepared.isSuccess && !prepared.isFetching && !prepared.error);
  const actionable = active && !suspended && payment && !expired && fingerprintMatches
    && new Date(payment.expiresAt).getTime() > Date.now()
    && payment.amountPiastres === verifiedQuote.totals?.totalPiastres && ['prepared','proof_received'].includes(payment.state);
  const proofContext = useRef(null);
  proofContext.current = actionable ? verifiedQuote.fingerprint : null;
  useEffect(() => {
    if (!payment) return;
    const remaining = new Date(payment.expiresAt).getTime() - Date.now();
    setExpired(remaining <= 0);
    const timer = setTimeout(() => setExpired(true), Math.max(0, Math.min(remaining, 2147483647)));
    return () => clearTimeout(timer);
  }, [payment]);
  useEffect(() => {
    if (!files[0]) { setPreview(''); return; }
    const url = URL.createObjectURL(files[0]); setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [files]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; pending.current?.abort(); }; }, []);
  const save = useMutation({ mutationFn: async () => {
    if (!files[0] || senderName.trim().length < 2 || !actionable) throw Error('Enter the sender name and choose one transaction screenshot.');
    const generation = authGeneration(), controller = new AbortController(); pending.current = controller;
    if (uploaded.current?.file !== files[0]) uploaded.current = { file: files[0], id: await uploadPrivateFile(files[0], { purpose:'payment_proof', checkoutKey, generation, signal:controller.signal }) };
    if (proofContext.current !== verifiedQuote.fingerprint) throw Error('Your checkout changed. Check your original transfer before continuing.');
    try { return await commercePost(`/checkout/payments/${checkoutKey}/proof`, { uploadId:uploaded.current.id, senderName:senderName.trim() }, {signal:controller.signal}); }
    catch (error) {
      // Resolve a lost acknowledgement using this exact owner-bound reference.
      const recovered = await commerceGet(`/checkout/payments/${checkoutKey}`, undefined, controller.signal);
      if (recovered.payment?.proofReceived) return recovered;
      throw error;
    }
  }, onSuccess: result => { if (mounted.current && generation.current === authGeneration()) { setSaved({...payment,...result.payment}); setFiles([]); uploaded.current=null; } },
    onError: async () => {
      if (!mounted.current || generation.current !== authGeneration()) return;
      // An acknowledgement may have been lost after the server retained proof.
      // Recover that record before offering any further upload or submission.
      const result = await commerceGet(`/checkout/payments/${checkoutKey}`).catch(() => null);
      if (mounted.current && generation.current === authGeneration() && result?.payment?.proofReceived) { setSaved({...payment,...result.payment}); setFiles([]); uploaded.current=null; }
    } });
  useEffect(() => {
    onChange(payment ? { ...payment, fingerprint: verifiedQuote?.fingerprint, scope,
      ready: Boolean(actionable && (payment.proofReceived || files.length && senderName.trim().length >= 2) && !save.isPending && !['checking','invalid'].includes(imageState) && !fileError),
      ensureProof: payment.proofReceived ? undefined : save.mutateAsync, savingProof: save.isPending }
      : zeroDue ? { ready: true, noTransferDue: true, scope, fingerprint: verifiedQuote.fingerprint } : null);
    if (payment) persistCheckoutSession(checkoutOwner);
  }, [payment, actionable, save.isPending, onChange, checkoutOwner, zeroDue, scope, verifiedQuote?.fingerprint, files.length, senderName, imageState, fileError, save.mutateAsync]);
  async function drop(event) {
    event.preventDefault(); if (!actionable || disabled || save.isPending || payment?.proofReceived) return;
    const generation = authGeneration(); setImageState('checking'); setFileError('');
    try { const selected = await prepareSelectedImages([...event.dataTransfer.files], {maxFiles:1,maxBytes:5*1024*1024}); if (generation === authGeneration()) {setFiles(selected);setFileError('');setImageState('ready');} }
    catch(error) { if (generation === authGeneration()) {setFileError(error.message);setImageState('invalid');} }
  }
  if (awaitingConfirmation && suspended && !paymentError && !expired && !canRestart && !restartTarget) return null;
  return <section className="checkout-instapay" aria-label="InstaPay transfer details">
    {suspended && !paymentError && !expired && !canRestart ? <p role="status">Reviewing your checkout. Wait before making a transfer.</p> : zeroDue ? <p>No transfer is due for this order.</p> : <>
      {actionable && !payment.proofReceived && <p>Upload your transfer screenshot to complete your order.</p>}
      {actionable && payment?.revalidated && <p role="status">Your existing transfer details are ready. Upload your transfer screenshot below.</p>}
      {expired && !quote.error && <button type="button" className="button button-secondary" disabled={quote.isFetching || disabled} onClick={()=>quote.refetch()}>Check existing transfer reference</button>}
      {canRestart ? <div className="checkout-payment-update" role="alert"><p>{legacyOnly ? 'An earlier transfer may still need review. If you already transferred, use the original screenshot or contact the store.' : candidateTotal === undefined ? 'Your cart total has changed. Update the amount before making a transfer.' : 'Your checkout details have changed. Update your payment details before making a transfer.'}</p><button type="button" className="button button-secondary" disabled={disabled} onClick={event=>setRestartTarget(event.currentTarget)}>Update payment details</button></div> : quote.error || prepared.error || expired ? <div role="alert"><p>{code === 'CHECKOUT_REFERENCE_LIMIT' ? 'Your earlier transfer references need checking before another can be issued.' : code === 'CHECKOUT_USED' ? 'This checkout was already submitted. Check your order status before starting another order.' : code === 'CHECKOUT_QUOTE_SUPERSEDED' ? 'A newer checkout choice is saved. Refresh your total before continuing.' : code === 'CHECKOUT_PAYMENT_CHANGED' ? 'Your checkout changed after transfer instructions were issued. Do not transfer again. Contact us to check the existing transfer.' : code === 'CHECKOUT_PAYMENT_REVIEW_REQUIRED' ? 'This payment reference requires review. Do not transfer again. Contact us to check your transfer.' : rateLimited ? 'Please wait a moment, then check your payment details again.' : 'We could not load your transfer details. Retry before making a transfer.'}</p>{['CHECKOUT_USED','CHECKOUT_QUOTE_SUPERSEDED','CHECKOUT_CHANGED'].includes(code) && <button type="button" onClick={()=>code === 'CHECKOUT_USED' ? onCheckStatus() : onReloadQuote()}>Check checkout status</button>}{canRetry && <button type="button" className="button button-secondary" disabled={disabled || prepared.isFetching || quote.isFetching} onClick={()=>quote.error ? quote.refetch() : prepared.refetch()}>Retry payment details</button>}<Link to="/contact">Contact Us</Link></div> : null}
      {legacyOnly && canRestart && actionable && <p>You may also continue by submitting evidence for this transfer.</p>}
      {!canRestart && ['CHECKOUT_PAYMENT_CHANGED','CHECKOUT_PAYMENT_REVIEW_REQUIRED'].includes(code) && recovery?.payment?.reference && <p>
        {recovery.payment.proofReceived ? <>Your screenshot is saved. </> : files.length ? <>Your selected screenshot is still on this device. </> : null}
        Reference <bdi>{recovery.payment.reference}</bdi>
      </p>}
      {(!canRestart || legacyOnly && actionable) && (transferRequested || payment || quote.error) && (actionable && !payment.proofReceived && payment.destination ? <div className="checkout-transfer-card"><span>TRANSFER TO</span><div><strong><bdi>{payment.destination}</bdi></strong><CopyValue value={payment.destination} label="Copy transfer destination" text="Copy"/></div><div className="checkout-transfer-amount"><span>Exact amount to transfer</span><CopyValue value={(payment.amountPiastres / 100).toFixed(2)} label="Copy transfer amount" text={money(payment.amountPiastres)} preserveText/></div></div>
        : actionable && payment?.proofReceived ? <p role="status">Your screenshot is saved. Place your order below.</p> : <div className="checkout-transfer-placeholder"><span>TRANSFER TO</span>{quote.error || prepared.error || expired ? <p>Transfer details unavailable.</p> : <LoadingState label="Verifying transfer details. Please wait before transferring." count={1}/>}</div>)}
      {actionable && !payment?.proofReceived && payment.destination && <fieldset disabled={!active || disabled || save.isPending}>
        <label className="commerce-field" htmlFor={senderId}>Transfer sender name *<input id={senderId} name="senderName" value={senderName} required={active} minLength={2} maxLength={100} onChange={event=>setSenderName(event.target.value)} autoComplete="name"/></label>
        <p className="checkout-proof-label">Transaction Screenshot *</p><div className="checkout-proof-drop" onDragOver={event=>event.preventDefault()} onDrop={drop}><ImageSourceChooser uploadArea label={files.length ? 'Replace transaction screenshot' : 'Choose screenshot'} inputLabel="Transaction screenshot" context="InstaPay" maxFiles={1} maxBytes={5*1024*1024} onSelect={selected => {setFiles(selected);setFileError('');}} onError={setFileError} onStateChange={setImageState} helperText="JPEG, PNG or WebP, up to 5 MB."/>
          {preview && <div className="checkout-proof-preview"><img src={preview} alt="Selected transaction screenshot"/><button className="commerce-link-button" type="button" onClick={()=>setFiles([])}>Remove screenshot</button></div>}</div>
        {fileError && <p role="alert">{fileError}</p>}{save.isPending && <LoadingSpinner label="Saving screenshot"/>}
        {save.error && <p role="alert">{commerceError(save.error)} Please don&apos;t transfer again.</p>}
      </fieldset>}
    </>}
    {restartTarget && <ConfirmationDialog title="Have you already made an InstaPay transfer for this checkout?" description="Only continue if you have not transferred any money. If you have transferred, cancel and contact us." returnFocus={restartTarget} onCancel={()=>{setRestartTarget(null);setRestartError('');}} onConfirm={confirmRestart} confirmLabel="No, I haven't transferred" cancelLabel="Cancel" pending={cancelling} error={restartError}/>}
  </section>;
}

export function CopyValue({ value, label, text, preserveText }) {
  const [copied, setCopied] = useState(false), [error, setError] = useState(false);
  useEffect(() => { if (!copied) return; const timer = setTimeout(() => setCopied(false), 2000); return () => clearTimeout(timer); }, [copied]);
  return <span><button type="button" aria-label={label} onClick={async () => { try { await navigator.clipboard.writeText(value); setCopied(true); setError(false); } catch { setError(true); } }}>{copied ? <Check size={18}/> : <Copy size={18}/>} {text && <span>{copied && !preserveText ? 'Copied' : text}</span>}</button><span className="sr-only" role="status">{copied ? 'Copied' : error ? 'Copy unavailable. Select and copy the displayed value.' : ''}</span></span>;
}
