import { ChevronDown } from 'lucide-react';
import { money } from './api.js';

const pendingLabels = { offered: 'Price offered', declined: 'Offer declined', expired: 'Hold expired', removed: 'Removed', waived: 'Waived' };

export default function PurchasedExtras({ items, admin = false, cart = false }) {
  if (!items?.length) return null;
  const quantity = items.reduce((sum, extra) => sum + extra.quantity, 0);
  const pending = items.some(extra => extra.priceState === 'pending' && (!extra.resolution || extra.resolution.state === 'pending'));
  const note = pending && <small>Some extras are awaiting price confirmation.</small>;
  return <div className={cart ? 'cart-extras purchased-extras-list' : 'purchased-extras-list'}>
    <details className="purchased-extras">
      <summary><span>Gift extras ({quantity})</span><ChevronDown size={18} aria-hidden="true"/></summary>
      <ul>{items.map(extra => {
        const resolution = extra.resolution;
        const unitPrice = extra.priceState !== 'pending' ? extra.unitPricePiastres
          : resolution?.state === 'accepted' ? resolution.unitPricePiastres : null;
        return <li key={JSON.stringify([extra.kind, extra.id, extra.variantKey])}>
          <span>{extra.name}{extra.variantLabel && ` · ${extra.variantLabel}`}
            {admin && Number.isInteger(extra.quantityPerBox) && <small className="purchased-extra-detail">{extra.quantityPerBox} per box</small>}
          </span>
          <span className="cart-extra-quantity"><span aria-hidden="true">&times; </span><span className="sr-only">Total quantity </span>{extra.quantity}</span>
          <span className="cart-extra-price">{Number.isSafeInteger(unitPrice) ? <>{money(unitPrice)} <small>each</small></>
            : pendingLabels[resolution?.state] || 'Price later'}
          {resolution?.state === 'accepted' && <small className="purchased-extra-detail">Agreed</small>}</span>
        </li>;
      })}</ul>
      {!cart && note}
    </details>
    {cart && note}
  </div>;
}
