import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getProduct } from '../services/catalog.js';
import CatalogDialog from '../components/CatalogDialog.jsx';
import { useCart } from './CartContext.jsx';
import { commerceError } from './api.js';
import SignatureExtras from './SignatureExtras.jsx';

export default function EditSignatureExtras({ item, onClose }) {
  const [selected, setSelected] = useState(item.addOns || []);
  const [error, setError] = useState('');
  const { setAddOns, pending } = useCart();
  const query = useQuery({ queryKey: ['catalog', 'product', item.slug],
    queryFn: ({ signal }) => getProduct(item.slug, signal), enabled: Boolean(item.slug) });
  async function save(event) {
    event.preventDefault();
    setError('');
    try { await setAddOns(item.id, selected, item.addOnEditToken); onClose(); }
    catch (caught) { setError(commerceError(caught)); }
  }
  return <CatalogDialog title="Edit gift extras" onClose={() => { if (!pending) onClose(); }}><form className="commerce-fields" onSubmit={save}>
    {query.isPending && item.slug && <p role="status">Loading available extras…</p>}
    {query.isError && <p role="alert">Could not load new choices. You can still remove saved extras.</p>}
    <SignatureExtras configuration={query.data?.product?.signatureAddOns} selected={selected} onChange={setSelected} disabled={pending}/>
    {selected.length > 0 && <button type="button" className="commerce-link-button" disabled={pending} onClick={() => setSelected([])}>Remove all extras</button>}
    {error && <p role="alert">{error}</p>}
    <button className="button button-dark" disabled={pending || query.isFetching} type="submit">Save extras</button>
  </form></CatalogDialog>;
}
