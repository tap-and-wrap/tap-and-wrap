import DeliveryRulesFields, { emptyDeliveryRules } from '../admin/DeliveryRulesFields.jsx';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import AdminForm, { hasAdminFieldErrors } from '../admin/AdminForm.jsx';
import AdminLayout from '../admin/AdminLayout.jsx';
import { adminCommerceGet, adminCommercePatch, commerceError } from '../commerce/api.js';
import { invalidateAdminDependencies } from '../admin/query-invalidation.js';

function shippingDraft(config) {
  return { revision: config.revision, rulesEnabled: Boolean(config.deliveryRules),
    rules: config.deliveryRules ? { ...config.deliveryRules, cutoff: config.deliveryRules.cutoff || '', unavailableDates: config.deliveryRules.unavailableDates.join('\n') } : emptyDeliveryRules };
}
export default function AdminShippingPage() {
  const cache = useQueryClient();
  const query = useQuery({ queryKey: ['admin', 'shipping-config'], queryFn: ({ signal }) => adminCommerceGet('/shipping', undefined, signal), retry: false, staleTime: 0 });
  const [draft, setDraft] = useState(null);
  useEffect(() => {
    if (!query.data?.configuration || draft) return;
    const config = query.data.configuration;
    setDraft(shippingDraft(config));
  }, [query.data, draft]);
  const mutation = useMutation({ mutationFn: async () => {
    return adminCommercePatch('/shipping', { expectedRevision: draft.revision,
      deliveryRules: draft.rulesEnabled ? { ...draft.rules, cutoff: draft.rules.cutoff || null,
        preparationDays: Number(draft.rules.preparationDays), madeToOrderDays: Number(draft.rules.madeToOrderDays), horizonDays: Number(draft.rules.horizonDays),
        unavailableDates: Array.from(new Set(draft.rules.unavailableDates.split(/\s+/u).filter(Boolean))) } : null });
  }, onSuccess: async result => {
    const config = result.configuration;
    setDraft(shippingDraft(config));
    await cache.invalidateQueries({ queryKey: ['admin', 'shipping-config'] });
    await invalidateAdminDependencies(cache, 'shipping');
  } });
  const save = event => { event.preventDefault(); if (draft && !mutation.isPending) mutation.mutate(); };
  const change = (key, value) => { mutation.reset(); setDraft(current => ({ ...current, [key]: value })); };
  return <AdminLayout title="Delivery settings" description="Manage delivery date requests. Record the agreed delivery fee on each order after confirming it with the customer on WhatsApp." actions={<Link className="admin-button admin-button-secondary" to="/admin/orders">Back to orders</Link>}>
    {query.isPending ? <p className="admin-state" role="status">Loading delivery settings…</p> : query.error ? <section className="admin-panel" role="alert">{commerceError(query.error)} <button type="button" className="admin-button admin-button-secondary" onClick={() => query.refetch()}>Retry</button></section> : draft && <AdminForm error={mutation.error} onSubmit={save} className="admin-panel v11-delivery-editor" aria-label="Delivery settings">
      <fieldset disabled={mutation.isPending} className="admin-form-fields"><legend className="sr-only">Edit delivery settings</legend>
      <DeliveryRulesFields enabled={draft.rulesEnabled} rules={draft.rules} governorates={query.data.governorates || []} onEnabled={value => change('rulesEnabled', value)} onChange={value => change('rules', value)}/>
      {mutation.isSuccess && <p role="status">Delivery settings saved.</p>}
      {mutation.error && !hasAdminFieldErrors(mutation.error) && <p role="alert" className="form-error">{commerceError(mutation.error)}</p>}
      <div className="v11-form-footer"><button type="submit" className="admin-button" disabled={mutation.isPending}>{mutation.isPending ? 'Saving…' : 'Save delivery settings'}</button>
        <button type="button" className="admin-button admin-button-secondary" onClick={async () => { const result = await query.refetch(); if (result.isSuccess) { setDraft(shippingDraft(result.data.configuration)); mutation.reset(); } }}>Discard edits</button></div>
    </fieldset></AdminForm>}
  </AdminLayout>;
}
