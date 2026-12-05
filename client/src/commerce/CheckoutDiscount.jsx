import { useEffect, useRef } from 'react';
import { ChevronDown } from 'lucide-react';
import { toast } from 'sonner';
import { Link } from 'react-router-dom';
import { FieldError, fieldErrorProps } from '../components/FormFeedback.jsx';
import { commerceError, money } from './api.js';

export function discountFeedback(error) {
  if (Number.isSafeInteger(error.minimumSubtotalPiastres) && Number.isSafeInteger(error.qualifyingSubtotalPiastres))
    return `Add ${money(error.minimumSubtotalPiastres - error.qualifyingSubtotalPiastres)} in qualifying products to use this code. Your qualifying subtotal is ${money(error.qualifyingSubtotalPiastres)}.`;
  return error.message;
}

export default function CheckoutDiscount({ id, draft, change, apply, remove, code, result, verifiedTotals, quoteError, available, disabled }) {
  const rejection = result?.rejection;
  const commitError = code && quoteError?.response?.data?.error?.code?.startsWith('DISCOUNT_') ? commerceError(quoteError) : '';
  const error = rejection ? discountFeedback(rejection) : commitError;
  const savings = verifiedTotals?.discountPiastres;
  const announced = useRef(null);
  const editor = useRef(null);
  useEffect(() => {
    if (announced.current && (!Number.isSafeInteger(savings) || code !== announced.current.code)) toast.dismiss('checkout-discount-applied');
    if (!code) announced.current = null;
    if (!code || result?.candidate?.code !== code || !Number.isSafeInteger(savings) || announced.current === result.candidate) return;
    announced.current = result.candidate;
    if (editor.current?.open) {
      if (editor.current.contains(document.activeElement)) editor.current.querySelector('summary')?.focus({ preventScroll: true });
      editor.current.open = false;
    }
    toast.success(`Discount applied. You saved ${money(savings)}.`, { id: 'checkout-discount-applied', className: 'checkout-discount-savings' });
  }, [code, result?.candidate, savings]);
  function applyOnEnter(event) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (!disabled && available && draft.trim()) apply();
  }
  return <div className="commerce-discount">
    {code && <div className="checkout-discount-chip">
      <div className="checkout-discount-status" role="status">
        <strong>{code}</strong>
        <span className={savings > 0 ? 'checkout-discount-savings' : undefined}>{Number.isSafeInteger(savings) ? `${money(savings)} saved` : 'Awaiting checkout confirmation'}</span>
      </div>
      <button type="button" className="commerce-link-button" disabled={disabled || result?.pending} onClick={remove}>Remove code</button>
    </div>}
    <details ref={editor} className="checkout-discount-editor">
    <summary>{code ? 'Use a different code' : 'Have a discount code?'}<ChevronDown size={18} aria-hidden="true"/></summary>
    <div className="commerce-field checkout-discount-input">
      <label htmlFor={id} className="sr-only">Discount code</label>
      <input id={id} value={draft} maxLength={40} disabled={!available || disabled}
        placeholder="Discount code" onChange={event => change(event.target.value)} onKeyDown={applyOnEnter} {...fieldErrorProps(id, error)}/>
      <button className="button button-secondary" type="button" disabled={!available || disabled || !draft.trim() || result?.pending}
        aria-label="Apply code" aria-busy={Boolean(result?.pending)} onClick={apply}>{result?.pending ? 'Checking…' : 'Apply'}</button>
    </div>
    <details className="checkout-discount-help"><summary>What qualifies?<ChevronDown size={18} aria-hidden="true"/></summary><p>The minimum and discount exclude custom Gift Boxes, engraving and Signature gift extras.</p></details>
    {!available && <p>Discount checks are temporarily unavailable. You can continue with checkout.</p>}
    </details>
    {rejection?.code === 'DISCOUNT_ACCOUNT_REQUIRED'
      ? <div id={`${id}-error`} role="alert"><Link to="/login?returnTo=%2Fcheckout">Sign in to use this code</Link></div>
      : <FieldError id={id}>{error}</FieldError>}
  </div>;
}
