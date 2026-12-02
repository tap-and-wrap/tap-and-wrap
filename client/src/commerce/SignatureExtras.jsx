import Artwork from '../gift-box/Artwork.jsx';
import { money } from './api.js';

const sameSource = (a, b) => a.kind === b.kind && a.id === b.id;
const sameChoice = (a, b) => sameSource(a, b) && (a.variantKey || null) === (b.variantKey || null);

export function extrasAmount(items, selected) {
  return selected.reduce((total, row) => total + row.quantity * (items.find(item => sameChoice(item, row))?.pricePiastres || 0), 0);
}

export default function SignatureExtras({ configuration, selected, onChange, disabled, enquiry }) {
  const items = configuration?.items || [];
  if (!items.length && !selected.length) return null;
  const totalQuantity = selected.reduce((sum, row) => sum + row.quantity, 0);
  const change = (item, quantity) => {
    const others = selected.filter(row => !sameSource(row, item));
    onChange(quantity ? [...others, { kind: item.kind, id: item.id, quantity, ...(item.variantKey ? { variantKey: item.variantKey } : {}) }] : others);
  };
  const missing = selected.filter(row => !items.some(item => sameChoice(item, row) && item.available));
  return <fieldset className="product-extras" disabled={disabled}>
    <legend>Add a Little Extra</legend>
    <p>Choose up to {configuration?.maxPerBox ?? 0} extras to accompany your gift.</p>
    {missing.length > 0 && <p role="status">Some saved extras are unavailable. <button type="button" onClick={() => onChange(selected.filter(row => !missing.includes(row)))}>Remove unavailable extras</button></p>}
    <ul className="product-extras-list">{items.map(item => {
      const row = selected.find(value => sameChoice(value, item));
      const same = selected.find(value => sameSource(value, item));
      const maximum = Math.min(item.maxQuantity, (configuration.maxPerBox || 0) - totalQuantity + (same?.quantity || 0));
      const name = [item.name, item.variantLabel].filter(Boolean).join(' · ');
      return <li key={JSON.stringify([item.kind, item.id, item.variantKey])}>
        {item.kind === 'component' ? <Artwork componentId={item.id} role="selection"/> : item.imageUrl && <img src={item.imageUrl} width="56" height="56" alt="" loading="lazy"/>}
        <label><input type="checkbox" checked={Boolean(row)} disabled={Boolean(!row && (!item.available || maximum < 1))}
          onChange={event => change(item, event.target.checked ? 1 : 0)} />{name}</label>
        <span>{item.pricePiastres ? money(item.pricePiastres) : 'Price on Request'}{!item.available && ' · Unavailable'}</span>
        {row && maximum > 1 && <label className="extra-quantity">Per box<select aria-label={`Quantity per box for ${name}`} value={row.quantity} disabled={!item.available}
          onChange={event => change(item, Number(event.target.value))}>
          {Array.from({ length: Math.max(maximum, row.quantity) }, (_, index) => <option key={index} value={index + 1} disabled={index >= maximum}>{index + 1}</option>)}
        </select></label>}
      </li>;
    })}</ul>
    {selected.length > 0 && <p aria-live="polite">{enquiry ? 'Selected extras' : 'Extras per box'} · {money(extrasAmount(items, selected))}</p>}
  </fieldset>;
}

export function PurchasedExtras({ items }) {
  if (!items?.length) return null;
  return <div className="purchased-extras"><strong>Extras</strong><ul>{items.map(extra => <li key={`${extra.kind}:${extra.id}`}>
    <span>{extra.name}{extra.variantLabel && ` · ${extra.variantLabel}`}</span><span>{extra.quantity} × {money(extra.unitPricePiastres)}</span>
  </li>)}</ul></div>;
}
