import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { subscribeSession } from '../auth/session.js';
import { authGeneration } from '../services/api.js';
import ImageSourceChooser from '../components/ImageSourceChooser.jsx';
import { money, uploadPrivateFile } from './api.js';
import { CopyValue } from './CheckoutInstaPay.jsx';

let savedDraft;
let generation = authGeneration();
subscribeSession(() => {
  const current = authGeneration();
  if (current !== generation) savedDraft = undefined;
  generation = current;
});

export function clearManualProof(checkoutKey) {
  if (savedDraft?.checkoutKey === checkoutKey) savedDraft = undefined;
}

export default function ManualInstaPay({ checkoutKey, quote, scope, destination, addressReady, active, disabled, onChange }) {
  const [evidence, setEvidence] = useState(() => savedDraft?.checkoutKey === checkoutKey ? savedDraft : null);
  const [senderName, setSenderName] = useState(() => savedDraft?.checkoutKey === checkoutKey ? savedDraft.senderName || '' : '');
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const [imageState, setImageState] = useState('idle');
  const senderId = useId();
  const screenshotLabelId = useId();
  const fingerprint = quote?.fingerprint;
  const amount = quote?.totals.totalPiastres;
  const stale = Boolean(evidence && fingerprint && evidence.fingerprint !== fingerprint);
  const actionable = active && addressReady && Boolean(fingerprint && destination && amount > 0) && !stale;

  useEffect(() => {
    if (!evidence) { setPreview(''); return; }
    const url = URL.createObjectURL(evidence.file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [evidence]);

  useEffect(() => {
    if (evidence) evidence.senderName = senderName;
    onChange({
      scope, fingerprint, evidenceSelected: Boolean(evidence),
      ready: active && addressReady && (amount === 0 && !evidence || actionable && Boolean(evidence && senderName.trim().length >= 2 && imageState !== 'checking' && !error)),
      ensureProof: async onProgress => {
        if (!evidence || !actionable) throw new Error('Review your current payment screenshot before placing the order.');
        evidence.uploadId ||= await uploadPrivateFile(evidence.file, { purpose: 'payment_proof', checkoutKey,
          manualPaymentFingerprint: evidence.fingerprint, generation: authGeneration(), onProgress });
        return { id: evidence.uploadId, senderName: senderName.trim() };
      },
    });
  }, [scope, fingerprint, active, addressReady, amount, actionable, evidence, senderName, imageState, error, checkoutKey, onChange]);

  if (!active && !evidence) return null;
  return <section className="checkout-instapay" aria-label="InstaPay transfer details">
    {active && !addressReady && !evidence && <div className="checkout-instapay-preview" role="status">
      {amount > 0 && <p>Confirmed amount <strong>{money(amount)}</strong></p>}
      {amount !== 0 && <p>Select your governorate to continue with InstaPay.</p>}
    </div>}
    {actionable && <div className="checkout-transfer-card">
      <span>TRANSFER TO</span>
      <div><strong><bdi>{destination}</bdi></strong><CopyValue value={destination} label="Copy transfer destination" text="Copy"/></div>
      <div className="checkout-transfer-amount"><span>Exact amount to transfer</span><CopyValue value={(amount / 100).toFixed(2)} label="Copy transfer amount" text={money(amount)} preserveText/></div>
    </div>}
    {(stale || !active) && evidence && <p role="alert">
      Your screenshot is still available here for the earlier {money(evidence.amount)} amount. If you already transferred, <Link to="/contact">contact the store</Link> before sending more money.
    </p>}
    {active && evidence && !fingerprint && <p role="status">Your screenshot is still selected. Checkout will verify the current payment details before you place the order.</p>}
    {actionable && <p>Already transferred a different amount? <Link to="/contact">Contact the store</Link> before sending more.</p>}
    {active && amount === 0 && !evidence && <p>No transfer is due.</p>}
    {active && addressReady && !destination && amount > 0 && <p role="status">
      {quote.transferRequiresDestination ? 'Check that we deliver to your governorate before transferring.' : 'InstaPay transfer details are unavailable. Contact the store for help.'}
    </p>}
    {actionable && <fieldset disabled={disabled}>
      <label className="commerce-field" htmlFor={senderId}><span>Transfer sender name <span className="checkout-required" aria-hidden="true">*</span></span>
        <input required minLength={2} id={senderId} value={senderName} onChange={event => setSenderName(event.target.value)} maxLength={100} autoComplete="name"/>
      </label>
      <div className="checkout-proof-drop checkout-manual-proof">
        <p id={screenshotLabelId} className="checkout-proof-label">Transaction screenshot <span className="checkout-required" aria-hidden="true">*</span><span className="sr-only"> (required)</span></p>
        <ImageSourceChooser describedBy={screenshotLabelId} uploadArea label={evidence ? 'Replace transaction screenshot' : 'Choose screenshot'}
        inputLabel="Transaction screenshot" context="InstaPay" maxFiles={1} maxBytes={5 * 1024 * 1024}
        onSelect={files => {
          if (!files[0]) return;
          const next = { checkoutKey, fingerprint, amount, file: files[0], senderName };
          savedDraft = next;
          setEvidence(next);
          setError('');
        }} onError={setError} onStateChange={setImageState} helperText="JPEG, PNG or WebP, up to 5 MB."/></div>
    </fieldset>}
    {evidence && preview && <div className="checkout-proof-preview"><img src={preview} alt="Selected transaction screenshot"/>
      <span role="status" style={{ overflowWrap: 'anywhere', minWidth: 0 }}>Selected screenshot <bdi>{evidence.file.name}</bdi></span>
      {!stale && active && <button className="button button-secondary" type="button" disabled={disabled} onClick={() => {
        clearManualProof(checkoutKey);
        setEvidence(null);
        setError('');
      }}>Remove screenshot</button>}
    </div>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
