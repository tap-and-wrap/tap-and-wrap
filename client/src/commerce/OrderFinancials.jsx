import { allPaymentMethods } from '../../../shared/order-payment-policy.mjs';
import { actionableProofInstructions } from './payment-proof-visibility.mjs';
import Select from '../components/form/Select.jsx';
import ConfirmationDialog from '../components/ConfirmationDialog.jsx';
import { useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { commercePost, adminCommercePost, commerceError, money, uploadPrivateFile } from './api.js';
import { LocalFileField } from './ConfiguredFields.jsx';
import { parsePriceInput } from '../admin/catalog-form.js';

const proofField = { key: 'payment_proof', label: 'InstaPay payment proof', required: true, minFiles: 1, maxFiles: 1, maxBytes: 5 * 1024 * 1024, acceptedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'] };
export function CopyPayment({ destination, amountPiastres }) {
  const [message, setMessage] = useState('');
  async function copy(value, label) {
    try { await navigator.clipboard.writeText(value); setMessage(`${label} copied.`); }
    catch { setMessage('Copy is unavailable here. Select the displayed number or amount manually.'); }
  }
  return <div className="payment-copy"><button type="button" className="button button-secondary" onClick={() => copy(destination, 'Recipient')}>Copy recipient</button><button type="button" className="button button-secondary" onClick={() => copy((amountPiastres / 100).toFixed(2), 'Amount')}>Copy amount</button>{message && <span role="status">{message}</span>}</div>;
}
export function FinancialSummary({ order }) {
  const financial = order.accounting;
  if (!financial) return null;
  return <section className={`commerce-summary${order.engravingWorkflow ? ' engraving-financial-summary' : ''}`}><h2>Payment summary</h2><dl>
    <div><dt>{financial.pendingExtrasVersion ? 'Confirmed at checkout' : 'Order amount'}</dt><dd>{money(financial.merchandisePiastres)}</dd></div>
    <div><dt>Total with agreed charges</dt><dd>{money(financial.agreedTotalPiastres)}</dd></div>
    <div><dt>Amount remaining</dt><dd>{money(financial.outstandingPiastres)}</dd></div>
    {financial.pendingExtrasVersion && <><div><dt>Net received</dt><dd>{money(financial.netReceivedPiastres)}</dd></div>
      <div><dt>Unresolved charges</dt><dd>{financial.unresolvedCharges}</dd></div></>}
    </dl><details className="order-financial-details"><summary>Payment breakdown and adjustments</summary><dl>{(financial.groups || []).map(group => <div key={group.id}><dt>{group.label}<small> ? {group.status.replaceAll('_', ' ')} &middot; {group.method === 'cod' ? 'COD' : 'InstaPay'}</small></dt><dd>{money(group.outstandingPiastres)} outstanding</dd></div>)}<div><dt>Collected</dt><dd>{money(financial.collectedPiastres)}</dd></div><div><dt>Refunded</dt><dd>{money(financial.refundedPiastres)}</dd></div>
    <div><dt>Overpayment requiring review</dt><dd>{money(financial.overpaymentPiastres)}</dd></div>
    {financial.charges.map(charge => <div key={charge.id}><dt>{charge.label} ({charge.state.replaceAll('_', ' ')})</dt><dd>{charge.amountPiastres === null ? 'Pending Confirmation' : charge.pricing === 'free' ? 'Explicitly free' : money(charge.amountPiastres)}{charge.collectionMethod && ` · ${charge.collectionMethod === 'cod' ? 'Cash on Delivery' : 'InstaPay'}`}</dd></div>)}
  </dl></details>{financial.collectionAuthorized === false && <p className="commerce-notice">Payment is not authorized yet. Amount due now: EGP 0. The priced engraving service total is preserved pending inspection and final design acceptance.</p>}{financial.unresolvedCharges > 0 && <p>{order.engravingWorkflow ? 'Return arrangements and any separately agreed charges require confirmation with the store.' : financial.pendingExtrasVersion ? 'The store will contact you on WhatsApp to confirm outstanding item or delivery charges.' : 'Additional amounts are awaiting confirmation or acceptance. They are separate from the original merchandise payment. The owner will contact you on WhatsApp within 12 hours.'}</p>}{financial.refundReviewRequired && <p role="status">Collected money requires cancellation/return refund reconciliation. A cancellation is not a refund confirmation.</p>}</section>;
}

export function CustomerOrderPayments({ order, refresh }) {
  const [scope, setScope] = useState('');
  const instructions = actionableProofInstructions(order);
  const checkoutScopes = new Set(['checkout', ...(order.paymentObligations || []).map(group => group.id)]);
  const selectedScope = instructions.some(instruction => instruction.scope === scope) ? scope : instructions[0]?.scope;
  const [files, setFiles] = useState([]), [progress, setProgress] = useState('');
  const uploaded = useRef(null);
  const mutation = useMutation({ mutationFn: async () => {
    if (!files[0]) throw Error('Select one receipt image.');
    if (uploaded.current?.file !== files[0] || uploaded.current?.scope !== selectedScope) {
      const id = await uploadPrivateFile(files[0], { purpose: 'payment_proof', orderId: order.id, paymentScope: selectedScope, onProgress: setProgress });
      uploaded.current = { file: files[0], scope:selectedScope, id };
    }
    return commercePost(`/orders/${order.id}/accounting`, { revision: order.revision, action: 'submit_proof', ...(order.accountingVersion === 2 ? {scope:selectedScope} : {}), uploadId: uploaded.current.id });
  }, onSuccess: () => { setFiles([]); uploaded.current = null; void refresh(); }, onSettled: () => setProgress('') });
  if (![1, 2].includes(order.accountingVersion)) return null;
  return <>
    {!order.checkoutPayment && (order.proofStatus === 'submitted' || order.paymentState === 'awaiting_verification') && <p role="status" className="commerce-notice">We have received your payment screenshot. We will update your order after verification.</p>}
    {instructions.map(instruction => <section className="commerce-notice" key={instruction.scope}><h2>{instruction.label} &middot; InstaPay</h2>{order.checkoutPayment && checkoutScopes.has(instruction.scope) ? <p>Your checkout screenshot is saved. We will contact you if anything else is needed.</p> : <><p>Currently authorized: <strong>{money(instruction.amountPiastres)}</strong> to <strong>{instruction.destination}</strong>. Use order #{order.orderNumber}.</p><CopyPayment destination={instruction.destination} amountPiastres={instruction.amountPiastres}/><p>Only transfer the outstanding amount for this obligation. Payment is verified against the actual account.</p></>}</section>)}
    {order.paymentInstructions && (!order.checkoutPayment || instructions.length > 0) && <section className="commerce-notice"><h2>InstaPay instructions for order #{order.orderNumber}</h2>{order.checkoutPayment ? <p>Your checkout screenshot is saved. We will contact you if anything else is needed.</p> : <><p>Destination: <strong>{order.paymentInstructions.destination}</strong>. Order amount: <strong>{money(order.paymentInstructions.amountPiastres)}</strong>.</p><CopyPayment destination={order.paymentInstructions.destination} amountPiastres={order.accounting?.amountDueNowPiastres ?? order.paymentInstructions.amountPiastres}/><p>Transfer only outstanding agreed amounts. Include order #{order.orderNumber}. Delivery and add-ons are separate; never repeat a transfer because a proof or network request failed.</p><p>Payment is confirmed only after the owner reconciles the actual receiving account.</p></>}</section>}
    {instructions.length > 0 && order.orderChannel !== 'owner_quotation' && !['cancelled', 'returned', 'delivery_failed'].includes(order.fulfillmentState) && <section className="commerce-editor"><h2>{order.proofStatus === 'rejected' || order.paymentAttention?.receiptReplacementEnabled ? 'Fix payment proof' : 'Send payment screenshot'}</h2><>{order.accountingVersion === 2 && <label className="commerce-field">Payment obligation<Select value={selectedScope || ''} onChange={event => {setScope(event.target.value);setFiles([]);}}>{instructions.map(instruction => <option key={instruction.scope} value={instruction.scope}>{instruction.label} &middot; {money(instruction.amountPiastres)}</option>)}</Select></label>}</><LocalFileField field={proofField} value={files} onChange={setFiles} disabled={mutation.isPending} /><button className="button button-primary" type="button" disabled={mutation.isPending || files.length !== 1} onClick={() => mutation.mutate()}>{mutation.isPending ? 'Uploading and verifying…' : 'Submit proof for this order'}</button>{progress && <p role="status">{progress}</p>}{mutation.error && <p role="alert">{commerceError(mutation.error)}</p>}{mutation.isSuccess && <p role="status">Proof submitted. Payment awaits account reconciliation.</p>}</section>}
    {(order.accounting?.charges || []).filter(charge => charge.state === 'offered' && charge.kind !== 'pending_merchandise').map(charge => <ChargeAcceptance key={charge.id} charge={charge} order={order} refresh={refresh} />)}
  </>;
}
function ChargeAcceptance({ charge, order, refresh }) {
  const mutation = useMutation({ mutationFn: accepted => commercePost(`/orders/${order.id}/accounting`, { revision: order.revision, action: 'accept_charge', chargeId: charge.id, accepted }), onSuccess: refresh });
  return <section className="commerce-notice"><h3>Confirm {charge.label}</h3><p>{charge.pricing === 'free' ? 'Explicitly free' : money(charge.amountPiastres)} · {charge.collectionMethod}</p><p>You may also confirm through WhatsApp; the owner will record your acceptance.</p><button type="button" className="button button-primary" disabled={mutation.isPending} onClick={() => mutation.mutate(true)}>Accept this charge</button><button type="button" className="button button-secondary" disabled={mutation.isPending} onClick={() => mutation.mutate(false)}>Decline this charge</button>{mutation.error && <p role="alert">{commerceError(mutation.error)}</p>}</section>;
}

const actions = { quote_charge: 'Quote delivery or add-on', accept_charge: 'Record WhatsApp acceptance', collection: 'Record verified collection', refund: 'Record completed refund', reject_proof: 'Reject payment proof', cancel: 'Cancel after reconciliation', inventory_return: 'Reconcile inspected returned stock', release_discount: 'Reverse discount usage after policy review' };
function refundableParts(settlements, sourceId) {
  const source = settlements.find(entry => entry.id === sourceId && entry.direction === 'collection');
  if (!source) return [];
  const parts = entry => entry.allocations?.length ? entry.allocations : [{ scope: entry.scope, amountPiastres: entry.amountPiastres }];
  return [...new Set(parts(source).map(part => part.scope))].map(scope => ({ scope, remaining: parts(source).filter(part => part.scope === scope).reduce((sum, part) => sum + part.amountPiastres, 0)
    - settlements.filter(entry => entry.direction === 'refund' && entry.refundOf === sourceId).reduce((sum, entry) => sum + parts(entry).filter(part => part.scope === scope).reduce((value, part) => value + part.amountPiastres, 0), 0) })).filter(part => part.remaining > 0);
}
export function AdminOrderAccounting({ order, refresh }) {
  const [reviewOpen, setReviewOpen] = useState(false);
  const [action, setAction] = useState(order.serviceRequestId ? 'collection' : 'quote_charge'), [chargeId, setChargeId] = useState('shipping'), [label, setLabel] = useState('');
  const [amount, setAmount] = useState(''), [pricing, setPricing] = useState('quoted'), [method, setMethod] = useState(order.paymentMethod);
  const [scope, setScope] = useState(order.accountingVersion === 2 ? order.checkoutPayment ? 'checkout' : order.accounting?.groups?.[0]?.id || 'engraving' : order.orderChannel === 'owner_quotation' ? 'all_agreed' : 'merchandise'), [reference, setReference] = useState(''), [reason, setReason] = useState(''), [publicReason, setPublicReason] = useState(''), [confirmed, setConfirmed] = useState(false), [refundOf, setRefundOf] = useState('');
  const [quantities, setQuantities] = useState({}), [codAuthorized, setCodAuthorized] = useState(false), [offerBoth, setOfferBoth] = useState(false), [exceptionConfirmed, setExceptionConfirmed] = useState(false), [reducePayable, setReducePayable] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [refundAmounts, setRefundAmounts] = useState({});
  const refundParts = refundableParts(order.accounting?.settlements || [], refundOf);
  const scopeLabel = value => order.accounting?.groups?.find(group => group.id === value)?.label || (value === 'merchandise' ? 'Original merchandise' : order.accounting?.charges.find(charge => charge.id === value)?.label || 'Recorded charge');
  const request = useRef(null);
  const mutation = useMutation({ mutationFn: async () => {
    if (!request.current) {
      const body = { revision: order.revision, action, ...(publicReason.trim() ? { publicReason: publicReason.trim() } : {}), ...(reason.trim() ? { reason: reason.trim() } : {}) };
      if (action === 'quote_charge') Object.assign(body, { ...(chargeId ? { chargeId } : { kind: order.engravingWorkflow ? 'shipping' : 'addon', label }), pricing, amountPiastres: parsePriceInput(amount), collectionMethod: method, allowedPaymentMethods: offerBoth ? ['cod', 'instapay'] : [method], codAuthorized });
      if (action === 'accept_charge') Object.assign(body, { chargeId, accepted: true, customerConfirmed: confirmed, method });
      if (['collection', 'refund'].includes(action)) Object.assign(body, { operationKey: crypto.randomUUID(), ...(action === 'collection' ? { scope } : {}), amountPiastres: parsePriceInput(amount), method, reference, reconciled: confirmed, exceptionConfirmed, reducePayable, ...(action === 'refund' ? { refundOf, allocations: refundParts.map(part => ({ scope: part.scope, amountPiastres: parsePriceInput(refundAmounts[part.scope] || '0') })).filter(part => part.amountPiastres > 0) } : {}) });
      if (action === 'refund' && (!body.allocations.length || body.allocations.reduce((sum, part) => sum + part.amountPiastres, 0) !== body.amountPiastres)) throw Error('Refund allocations must equal the actual transfer amount. Review each merchandise and delivery amount.');
      if (action === 'reject_proof' && order.accountingVersion === 2) body.scope = scope;
      if (action === 'cancel') body.reconciled = confirmed;
      if (action === 'inventory_return' || action === 'cancel' && order.fulfillmentState === 'preparing') Object.assign(body, { inspected: confirmed, quantities: (order.inventoryClaims || []).map((claim, index) => claim.kind === 'gift_box_component' && claim.mode !== 'tracked' ? 0 : Number(quantities[index] || 0)) });
      request.current = body;
    }
    return adminCommercePost(`/orders/${order.id}/accounting`, request.current);
  }, onSuccess: () => { request.current = null; setUncertain(false); setConfirmed(false); setReference(''); setReason(''); void refresh(); }, onError: error => {
    if (request.current && (!error.response || error.response.status >= 500)) setUncertain(true);
    else { request.current = null; setUncertain(false); }
  } });
  if (![1, 2].includes(order.accountingVersion)) return <p>Legacy financial record: original totals are preserved. A separately reviewed reconciliation is required before ledger operations.</p>;
  return <><PendingItemPrices order={order} refresh={refresh}/><section className="commerce-editor"><h2>Payments &amp; delivery charges</h2>
    {order.history?.some(entry => entry.event === 'checkout_transfer_instructions_retained') && <p className="commerce-notice">InstaPay instructions were issued before this order switched to COD. Check the receiving account before collecting cash. Confirm the reconciled collection exception below; the original instructions remain linked to this checkout in the audit history.</p>}
    {order.quotation && <details><summary>Saved WhatsApp quotation</summary><textarea aria-label="Saved WhatsApp quotation text" readOnly rows={10} value={order.quotation.text} />{order.quotation.url && <a className="button button-secondary" href={order.quotation.url} target="_blank" rel="noopener noreferrer">Open prefilled WhatsApp quotation</a>}<p>The owner sends this manually. Opening WhatsApp records neither delivery nor customer acceptance. Acceptance must be recorded below.</p></details>}
    <form onSubmit={event => { event.preventDefault(); setReviewOpen(true); }}><fieldset disabled={mutation.isPending || uncertain} className="commerce-editor-grid">
      <label className="commerce-field">Operation<Select value={action} onChange={event => { setAction(event.target.value); setConfirmed(false); }} >{Object.entries(actions).filter(([key]) => (!order.serviceRequestId || !['quote_charge', 'accept_charge'].includes(key)) && (!order.engravingWorkflow || order.accountingVersion === 2 && order.merchandiseFulfillment || !['inventory_return','release_discount'].includes(key))).map(([key, text]) => <option key={key} value={key}>{order.engravingWorkflow && key === 'quote_charge' ? 'Quote return logistics' : text}</option>)}</Select></label>
      {['quote_charge', 'accept_charge'].includes(action) && <label className="commerce-field">Charge<Select value={chargeId} onChange={event => setChargeId(event.target.value)}>{(order.accounting?.charges || []).filter(charge => charge.kind !== 'pending_merchandise').map(charge => <option value={charge.id} key={charge.id}>{charge.label} ({charge.state})</option>)}{action === 'quote_charge' && <option value="">{order.engravingWorkflow ? 'New logistics charge' : 'New add-on'}</option>}</Select></label>}
      {action === 'quote_charge' && <><label className="commerce-field">{order.engravingWorkflow ? 'Logistics charge label' : 'Add-on label'}<input value={label} disabled={Boolean(chargeId)} required={!chargeId} maxLength={120} onChange={event => setLabel(event.target.value)} /></label><label className="commerce-field">Price treatment<Select value={pricing} onChange={event => setPricing(event.target.value)}><option value="quoted">Confirmed amount</option><option value="quote_required">Price Pending Confirmation</option><option value="free">Explicitly Free</option></Select></label></>}
      {['quote_charge', 'collection', 'refund'].includes(action) && <label className="commerce-field">Actual amount (EGP)<input inputMode="decimal" value={amount} required={action !== 'quote_charge'} onChange={event => setAmount(event.target.value)} /></label>}
      {['quote_charge', 'accept_charge', 'collection', 'refund'].includes(action) && <label className="commerce-field">Collection/payment method<Select value={method} onChange={event => setMethod(event.target.value)}><option value="cod">Cash on Delivery</option><option value="instapay">InstaPay</option></Select></label>}
      {action === 'quote_charge' && <label><input type="checkbox" checked={offerBoth} onChange={event => setOfferBoth(event.target.checked)} />Offer both COD and InstaPay for customer selection</label>}
      {['collection', 'refund'].includes(action) && <label><input type="checkbox" checked={exceptionConfirmed} onChange={event => setExceptionConfirmed(event.target.checked)} />{order.history?.some(entry => entry.event === 'checkout_transfer_instructions_retained') ? 'I reconciled the earlier InstaPay instructions and confirmed this actual collection without charging twice' : 'Actual funds used a different method; I reconciled this exception without changing the original agreement'}</label>}
      {action === 'quote_charge' && !allPaymentMethods(order) && <label><input type="checkbox" checked={codAuthorized} onChange={event => setCodAuthorized(event.target.checked)} />Explicitly authorize COD for a personalized/custom quotation before acceptance</label>}
      {['collection', 'refund'].includes(action) && <>{action === 'collection' && <label className="commerce-field">Payment allocation<Select value={scope} onChange={event => setScope(event.target.value)}>{order.accountingVersion === 2 && order.checkoutPayment && <option value="checkout">Combined checkout transfer</option>}{order.accountingVersion === 2 ? order.accounting.groups.map(group => <option key={group.id} value={group.id}>{group.label}</option>) : <option value="merchandise">Original merchandise</option>}{action === 'collection' && (order.accountingVersion !== 2 || order.accounting?.pendingExtrasVersion && method === 'cod') && <option value="all_agreed">Combined collection: allocate across agreed outstanding amounts</option>}{(order.accounting?.charges || []).filter(charge => charge.state === 'accepted').map(charge => <option key={charge.id} value={charge.id}>{charge.label}</option>)}</Select></label>}<label className="commerce-field">Bank transaction ID or COD receipt number<input value={reference} required maxLength={120} pattern="[A-Za-z0-9/_-]+" onChange={event => setReference(event.target.value)} /></label></>}
      {action === 'reject_proof' && order.accountingVersion === 2 && <label className="commerce-field">Proof obligation<Select value={scope} onChange={event => setScope(event.target.value)}>{order.checkoutPayment && <option value="checkout">Combined checkout transfer</option>}{[...(order.accounting?.groups || []), ...(order.accounting?.charges || [])].map(group => <option key={group.id} value={group.id}>{group.label}</option>)}</Select></label>}{action === 'refund' && <label className="commerce-field">Original collection<Select required value={refundOf} onChange={event => { setRefundOf(event.target.value); const source = order.accounting.settlements.find(entry => entry.id === event.target.value); setRefundAmounts(Object.fromEntries(refundableParts(order.accounting.settlements, event.target.value).map(part => [part.scope, (part.remaining / 100).toFixed(2)]))); setAmount((refundableParts(order.accounting.settlements, event.target.value).reduce((sum, part) => sum + part.remaining, 0) / 100).toFixed(2)); setMethod(source?.method || order.paymentMethod); }}><option value="">Select actual collection</option>{order.accounting.settlements.filter(entry => entry.direction === 'collection').map(entry => <option value={entry.id} key={entry.id}>{money(entry.amountPiastres)} · {entry.method || 'Payment'}</option>)}</Select></label>}
      {action === 'refund' && <fieldset><legend>Allocate this one actual refund</legend><p>One transfer reference covers the breakdown below. Enter zero to exclude a charge; allocations must equal the actual refund amount.</p>{refundParts.map(part => <label className="commerce-field" key={part.scope}>{scopeLabel(part.scope)} refund (EGP; maximum {money(part.remaining)})<input inputMode="decimal" required value={refundAmounts[part.scope] || '0'} onChange={event => setRefundAmounts(previous => ({ ...previous, [part.scope]: event.target.value }))} /></label>)}</fieldset>}
      {action === 'refund' && <label><input type="checkbox" checked={reducePayable} onChange={event => setReducePayable(event.target.checked)} />This completed refund also reduces the agreed payable amount under the reviewed customer remedy</label>}
      {(action === 'inventory_return' || action === 'cancel' && order.fulfillmentState === 'preparing') && (order.inventoryClaims || []).map((claim, index) => {
        const builderUntracked = claim.kind === 'gift_box_component' && claim.mode !== 'tracked';
        return <label className="commerce-field" key={index}>Inspected resellable units: {claim.label || claim.kind} {claim.variantKey || ''} (maximum {builderUntracked ? 0 : claim.quantity}; source {claim.sourceId || index + 1}){builderUntracked && <span className="commerce-muted">No numeric stock was consumed for this {claim.mode === 'status_only' ? 'status-only ribbon' : 'Made-to-Order component'}.</span>}<input type="number" min={0} max={builderUntracked ? 0 : claim.quantity} disabled={builderUntracked} value={builderUntracked ? 0 : quantities[index] || 0} onChange={event => setQuantities(previous => ({ ...previous, [index]: event.target.value }))} /></label>;
      })}
      {['cancel', 'reject_proof'].includes(action) && <label className="commerce-field">Customer-visible explanation<textarea value={publicReason} maxLength={500} rows={2} onChange={event => setPublicReason(event.target.value)} /></label>}
      <label className="commerce-field">Private financial note<textarea value={reason} maxLength={500} required={action !== 'quote_charge'} rows={3} onChange={event => setReason(event.target.value)} /></label>
      <label><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />I verified the applicable transaction, customer agreement or returned-stock inspection</label>
      <button className="button button-primary" type="submit">Record operation</button>
    </fieldset></form>
    {reviewOpen && <ConfirmationDialog title="Review order operation" onCancel={() => setReviewOpen(false)} cancelLabel="Keep editing" confirmLabel="Confirm and record operation" pending={mutation.isPending} onConfirm={() => { setReviewOpen(false); mutation.mutate(); }}><p><strong>{actions[action]}</strong> for order #{order.orderNumber || order.id}.</p>{['collection', 'refund', 'quote_charge'].includes(action) && <p>Entered amount: {amount || 'Not entered'} EGP. Method: {method === 'cod' ? 'Cash on Delivery' : 'InstaPay'}.</p>}<p>Review the source record, actual transaction or customer acceptance. This action records an audited change; opening this dialog verifies nothing.</p></ConfirmationDialog>}
    {uncertain && <p role="alert">Response unconfirmed. Do not enter another payment. <button type="button" className="button button-secondary" disabled={mutation.isPending} onClick={() => mutation.mutate()}>Retry same recorded operation</button></p>}
    {mutation.error && <p role="alert">{commerceError(mutation.error)} <button type="button" className="commerce-link-button" onClick={() => { if (!uncertain) { request.current = null; void refresh(); } }}>Refresh order for review</button></p>}
    {mutation.isSuccess && <p role="status">Operation recorded. Financial history is preserved.</p>}
    <details className="order-financial-details"><summary>Payment history &amp; adjustments</summary><h3>Financial audit history</h3>{(order.history || []).filter(entry => entry.actionDetails).map((entry, index) => <p key={index}>{entry.event.replaceAll('_', ' ')} · {entry.at && new Date(entry.at).toLocaleString()} · {entry.actionDetails.quotationVersion ? `Quotation v${entry.actionDetails.quotationVersion}` : ''} {Number.isSafeInteger(entry.actionDetails.amountPiastres) ? money(entry.actionDetails.amountPiastres) : ''} {entry.actionDetails.collectionMethod || ''} {entry.actionDetails.acceptanceChannel || ''}</p>)}
    <h3>Settlement history</h3>{order.accounting?.settlements.map(entry => <p key={entry.id}>{entry.direction} · {money(entry.amountPiastres)} · {entry.method}{entry.allocations?.map(part => <span key={part.scope}> · {scopeLabel(part.scope)}: {money(part.amountPiastres)}</span>)}</p>)}</details>
  </section></>;
}


function PendingItemPrices({ order, refresh }) {
  const charges = order.accounting?.charges?.filter(charge => charge.kind === 'pending_merchandise') || [];
  const editable = ['received', 'confirmed', 'preparing'].includes(order.merchandiseFulfillment)
    && !['cancelled', 'returned', 'delivery_failed'].includes(order.fulfillmentState);
  if (!charges.length) return null;
  return <section className="commerce-editor" aria-label="Pending item prices">
    <h2>Pending item prices</h2>
    <dl className="commerce-summary">
      <div><dt>Agreed total</dt><dd>{money(order.accounting.agreedTotalPiastres)}</dd></div>
      <div><dt>Net received</dt><dd>{money(order.accounting.netReceivedPiastres)}</dd></div>
      <div><dt>Confirmed balance</dt><dd>{money(order.accounting.outstandingPiastres)}</dd></div>
      <div><dt>Charges awaiting resolution</dt><dd>{order.accounting.unresolvedCharges}</dd></div>
    </dl>
    <p>Quote each item using its unit price. Record agreement only after the customer confirms the price and payment method on WhatsApp. Use Payments &amp; delivery charges to record actual collections.</p>
    {charges.map(charge => <PendingItemPrice key={charge.id} charge={charge} order={order} refresh={refresh} editable={editable}/>)}
  </section>;
}

function PendingItemPrice({ charge, order, refresh, editable }) {
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cod');
  const [reason, setReason] = useState('');
  const [consent, setConsent] = useState(false);
  const [reviewAction, setReviewAction] = useState(null);
  const [uncertain, setUncertain] = useState(false);
  const request = useRef(null);
  const mutation = useMutation({
    mutationFn: async () => adminCommercePost('/orders/' + order.id + '/accounting', request.current),
    onSuccess: () => { request.current = null; setUncertain(false); setReason(''); setConsent(false); void refresh(); },
    onError: error => {
      if (!error.response || error.response.status >= 500) setUncertain(true);
      else { request.current = null; setUncertain(false); }
    },
  });
  const item = charge.merchandise;
  const hostPosition = order.lines?.findIndex(line => line.purchaseLineId === charge.hostLineId);
  const unit = parsePriceInput(amount);
  const canQuote = editable && ['pending', 'offered'].includes(charge.state);
  function save() {
    const action = reviewAction;
    setReviewAction(null);
    request.current = { action, revision: order.revision, chargeId: charge.id, operationKey: crypto.randomUUID(), reason: reason.trim(),
      ...(action === 'pending_offer' ? { unitPricePiastres: unit, collectionMethod: method } : {}),
      ...(action === 'pending_accept' ? { quotationVersion: charge.quotationVersion, customerConfirmed: consent } : {}) };
    mutation.mutate();
  }
  return <details>
    <summary>{item.name}{item.variantLabel && ' · ' + item.variantLabel} × {item.quantity} ({charge.state.replaceAll('_', ' ')})</summary>
    {item.imageUrl && <img src={item.imageUrl} width="64" height="64" alt="" loading="lazy"/>}
    <p>{item.quantityPerBox} per {item.hostName}{hostPosition >= 0 && ` (order line ${hostPosition + 1})`}. {charge.amountPiastres == null ? 'Price to be confirmed' : money(charge.amountPiastres) + ' total'}</p>
    {charge.reservation?.state === 'held' && <p>Stock held until {new Date(charge.reservation.expiresAt).toLocaleString('en-EG', { timeZone: 'Africa/Cairo' })} Cairo time.</p>}
    {editable && !['removed', 'accepted'].includes(charge.state) && <fieldset disabled={mutation.isPending || uncertain} className="commerce-editor-grid">
      {canQuote && <>
        <label className="commerce-field">Unit price (EGP)<input inputMode="decimal" value={amount} onChange={event => setAmount(event.target.value)}/></label>
        <label className="commerce-field">Proposed collection method<Select value={method} onChange={event => setMethod(event.target.value)}>
          <option value="cod">Collect with delivery</option><option value="instapay">Separate InstaPay payment</option>
        </Select></label>
        {Number.isSafeInteger(unit * item.quantity) && unit > 0 && <p>Extended price: {money(unit * item.quantity)}</p>}
      </>}
      <label className="commerce-field">Private reason or agreement evidence<textarea maxLength={500} value={reason} onChange={event => setReason(event.target.value)}/></label>
      {charge.state === 'offered' && <label><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)}/> Customer agreed to the offered price and method on WhatsApp.</label>}
      <div className="button-group">
        {canQuote && <button type="button" className="button button-primary" disabled={!(unit > 0 && Number.isSafeInteger(unit * item.quantity)) || reason.trim().length < 2} onClick={() => setReviewAction('pending_offer')}>Save offered price</button>}
        {charge.state === 'offered' && <button type="button" className="button button-secondary" disabled={!consent || reason.trim().length < 2} onClick={() => setReviewAction('pending_accept')}>Record WhatsApp agreement</button>}
        {charge.reservation?.state === 'held' && <button type="button" className="button button-secondary" disabled={reason.trim().length < 2} onClick={() => setReviewAction('pending_expire')}>Release expired hold</button>}
        {charge.state === 'expired' && <button type="button" className="button button-secondary" disabled={reason.trim().length < 2} onClick={() => setReviewAction('pending_reacquire')}>Reacquire stock</button>}
        <button type="button" className="button button-secondary" disabled={reason.trim().length < 2} onClick={() => setReviewAction('pending_remove')}>Resolve as declined or unavailable</button>
      </div>
    </fieldset>}
    {mutation.error && <p role="alert">{commerceError(mutation.error)}</p>}
    {uncertain && <button type="button" className="button button-secondary" disabled={mutation.isPending} onClick={() => mutation.mutate()}>Retry same item change</button>}
    {reviewAction && <ConfirmationDialog title="Review pending item change" onCancel={() => setReviewAction(null)} confirmLabel="Confirm item change" onConfirm={save}>
      <p>{item.name} ? {item.quantity}. {reason}</p>
      {reviewAction === 'pending_offer' && <p>Offer {money(unit * item.quantity)} by {method === 'cod' ? 'cash on delivery' : 'separate InstaPay'}.</p>}
      {reviewAction === 'pending_accept' && <p>Record agreement to {money(charge.amountPiastres)} by {charge.collectionMethod === 'cod' ? 'cash on delivery' : 'separate InstaPay'}.</p>}
    </ConfirmationDialog>}
  </details>;
}
