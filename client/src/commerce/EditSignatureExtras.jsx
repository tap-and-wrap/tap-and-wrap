import { useQuery } from '@tanstack/react-query';
import { getProduct } from '../services/catalog.js';
import { assertAuthGeneration } from '../services/api.js';
import { useCart } from './CartContext.jsx';
import { SignatureExtrasPicker } from './SignatureExtrasPicker.jsx';

export default function EditSignatureExtras({ item, onClose }) {
  const { setAddOns } = useCart();
  const query = useQuery({ queryKey: ['catalog', 'product', item.slug],
    queryFn: ({ signal }) => getProduct(item.slug, signal), enabled: Boolean(item.slug) });
  const product = query.data?.product;
  async function save(rows, _choices, generation) {
    assertAuthGeneration(generation);
    await setAddOns(item.id, rows, item.addOnEditToken);
    assertAuthGeneration(generation);
    onClose();
  }
  return <SignatureExtrasPicker title="Edit gift extras" hostId={product?._id}
    configuration={product?.signatureAddOns} hostQuantity={item.quantity} selected={item.addOns || []}
    selectedItems={(item.addOnItems || []).map(extra => ({ ...extra, pricePiastres: extra.unitPricePiastres }))}
    onSave={save} onClose={onClose} loadingConfiguration={Boolean(item.slug && query.isPending)}
    configurationError={query.isError} reloadConfiguration={query.refetch}/>;
}
