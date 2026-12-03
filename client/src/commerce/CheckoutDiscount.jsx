import { ChevronDown } from 'lucide-react';
import { Link } from 'react-router-dom';
import { FieldError, fieldErrorProps } from '../components/FormFeedback.jsx';
import { commerceError, money } from './api.js';

export function discountFeedback(error) {
  if (Number.isSafeInteger(error.minimumSubtotalPiastres) && Number.isSafeInteger(error.qualifyingSubtotalPiastres))
    return `This code requires ${money(error.minimumSubtotalPiastres)} in qualifying items. Your qualifying subtotal is ${money(error.qualifyingSubtotalPiastres)}.`;
  return error.message;
}

export default function CheckoutDiscount({ id, draft, change, apply, remove, code, result, verifiedTotals, quoteError, available, disabled }) {
  const rejection = result?.rejection;
  const commitError = code && quoteError?.response?.data?.error?.code?.startsWith('DISCOUNT_') ? commerceError(quoteError) : '';
  const error = rejection ? discountFeedback(rejection) : commitError;
  const savings = (verifiedTotals || result?.candidate?.totals)?.discountPiastres;
  function applyOnEnter(event) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (!disabled && available && draft.trim()) apply();
  }
  return <details className="commerce-discount">
    <summary>Have a discount code?<ChevronDown size={18} aria-hidden="true"/></summary>
    <div className="commerce-field">
      <label htmlFor={id}>Discount code</label>
      <input id={id} value={draft} maxLength={40} disabled={!available || disabled}
        onChange={event => change(event.target.value)} onKeyDown={applyOnEnter} {...fieldErrorProps(id, error, `${id}-help`)}/>
    </div>
    <p id={`${id}-help`}>Custom Gift Boxes, engraving and the extras portion of Signature gifts do not count toward the minimum or receive the discount.</p>
    <FieldError id={id}>{error}</FieldError>
    {rejection?.code === 'DISCOUNT_ACCOUNT_REQUIRED' && <Link to="/login?returnTo=%2Fcheckout">Sign in to use this code</Link>}
    {!available && <p>Discount checks are temporarily unavailable. You can continue with checkout.</p>}
    {result?.pending && <p role="status">Checking discount code…</p>}
    {code && Number.isSafeInteger(savings) && <p role="status">{verifiedTotals ? `${code} applied. You save ${money(savings)}.`
      : `${code} qualifies for ${money(savings)} in savings. Confirming your checkout total.`}</p>}
    <div className="button-group">
      <button className="button button-secondary" type="button" disabled={!available || disabled || !draft.trim() || result?.pending}
        onClick={apply}>Apply code</button>
      {code && <button type="button" className="button button-secondary" disabled={disabled || result?.pending} onClick={remove}>Remove code</button>}
    </div>
  </details>;
}
