import { useState } from 'react';
import { assertAuthGeneration } from '../services/api.js';
import { commercePost, money } from './api.js';
import { SignatureExtrasPicker } from './SignatureExtrasPicker.jsx';

export { extrasAmount } from './SignatureExtrasPicker.jsx';

export default function SignatureExtras({ configuration, hostId, hostQuantity, selected, selectedItems, onChange, disabled }) {
  const [open, setOpen] = useState(false);
  if (!configuration?.items?.length && !configuration?.expanded && !selected.length) return null;
  async function save(rows, choices, generation) {
    const verified = configuration?.discoveryVersion === 1
      ? await commercePost('/signature-extras/' + hostId + '/validate', { addOns: rows, quantity: hostQuantity })
      : null;
    assertAuthGeneration(generation);
    const previousChoices = new Map(choices.map(item => [JSON.stringify([item.kind, item.id, item.variantKey ?? null]), item]));
    onChange(verified?.selections ?? rows, verified?.items.map(item => ({
      ...previousChoices.get(JSON.stringify([item.kind, item.id, item.variantKey ?? null])),
      ...item, available: true, pricePiastres: item.unitPricePiastres,
    })) ?? choices);
    setOpen(false);
  }
  return <section className="signature-extras-entry" aria-label="Gift extras">
    <div><h2>Make it extra special</h2>
      {selected.length > 0 && <p>{selected.reduce((sum, row) => sum + row.quantity, 0)} extras per box</p>}
    </div>
    <button type="button" className="button button-outline" disabled={disabled} onClick={() => setOpen(true)}>Choose your extras</button>
    {open && <SignatureExtrasPicker hostId={hostId} configuration={configuration} hostQuantity={hostQuantity}
      selected={selected} selectedItems={selectedItems} onClose={() => setOpen(false)} onSave={save}/>}
  </section>;
}

export function PurchasedExtras({ items }) {
  if (!items?.length) return null;
  return <div className="purchased-extras"><strong>Extras</strong><ul>{items.map(extra => <li key={JSON.stringify([extra.kind, extra.id, extra.variantKey])}>
    <span>{extra.name}{extra.variantLabel && ` · ${extra.variantLabel}`}</span>
    <span>{extra.quantityPerBox} per box · {extra.quantity} total × {money(extra.unitPricePiastres)}</span>
  </li>)}</ul></div>;
}
