import DeliveryRulesFields, { emptyDeliveryRules } from '../admin/DeliveryRulesFields.jsx';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import AdminForm, { hasAdminFieldErrors } from '../admin/AdminForm.jsx';
import AdminLayout from '../admin/AdminLayout.jsx';
import { adminCommerceGet, adminCommercePatch, commerceError } from '../commerce/api.js';
import { parseDecimalPiastres, decimalInput } from '../commerce/money-input.js';
import { invalidateAdminDependencies } from '../admin/query-invalidation.js';

function shippingDraft(config) {
  return { cairo: decimalInput(config.cairoGizaPiastres), other: decimalInput(config.otherGovernoratesPiastres),
    approved: config.approved === true, revision: config.revision, rulesEnabled: Boolean(config.deliveryRules),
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
    const cairoGizaPiastres = parseDecimalPiastres(draft.cairo, { maximum: 100000000 });
    const otherGovernoratesPiastres = parseDecimalPiastres(draft.other, { maximum: 100000000 });
    if ((draft.approved || draft.cairo || draft.other) && (cairoGizaPiastres === null || otherGovernoratesPiastres === null)) throw new Error('Enter both delivery prices in EGP.');
    return adminCommercePatch('/shipping', { expectedRevision: draft.revision,
      ...(cairoGizaPiastres !== null && otherGovernoratesPiastres !== null ? { cairoGizaPiastres, otherGovernoratesPiastres } : {}), approved: draft.approved,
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
  return <AdminLayout title="Delivery rates" description="Choose what customers pay at checkout. Historical orders keep their original delivery terms." actions={<Link className="admin-button admin-button-secondary" to="/admin/orders">Back to orders</Link>}>
    {query.isPending ? <p className="admin-state" role="status">Loading delivery settings…</p> : query.error ? <section className="admin-panel" role="alert">{commerceError(query.error)} <button type="button" className="admin-button admin-button-secondary" onClick={() => query.refetch()}>Retry</button></section> : draft && <AdminForm error={mutation.error} onSubmit={save} className="admin-panel v11-delivery-editor" aria-label="Delivery rate settings">
      <fieldset disabled={mutation.isPending} className="admin-form-fields"><legend>Checkout delivery prices</legend>
      <p>One price for Cairo and Giza, and another for the other supported Egyptian governorates. All amounts include the delivery fee exactly once.</p>
      <div className="admin-form-grid">
        <label>Cairo &amp; Giza · EGP<input name="cairoGizaPiastres" type="text" inputMode="decimal" value={draft.cairo} onChange={event => change('cairo', event.target.value)} required={draft.approved} maxLength={12}/></label>
        <label>Other governorates · EGP<input name="otherGovernoratesPiastres" type="text" inputMode="decimal" value={draft.other} onChange={event => change('other', event.target.value)} required={draft.approved} maxLength={12}/></label>
      </div>
      <label className="v11-delivery-toggle"><input type="checkbox" checked={draft.approved} onChange={event => change('approved', event.target.checked)}/>Activate these rates for new customer checkouts</label>
      <p className="commerce-muted">{draft.approved ? 'New orders will include delivery in the order total. Existing payment instructions and historical orders are not rewritten.' : 'These rates are inactive. Existing pending-delivery checkout behavior remains until you explicitly activate them.'}</p>
      <DeliveryRulesFields enabled={draft.rulesEnabled} rules={draft.rules} governorates={query.data.governorates || []} onEnabled={value => change('rulesEnabled', value)} onChange={value => change('rules', value)}/>
      {mutation.isSuccess && <p role="status">Delivery settings saved. {draft.approved ? 'Rates are active.' : 'Rates are inactive.'}</p>}
      {mutation.error && !hasAdminFieldErrors(mutation.error) && <p role="alert" className="form-error">{commerceError(mutation.error)}</p>}
      <div className="v11-form-footer"><button type="submit" className="admin-button" disabled={mutation.isPending}>{mutation.isPending ? 'Saving…' : 'Save delivery settings'}</button>
        <button type="button" className="admin-button admin-button-secondary" onClick={async () => { const result = await query.refetch(); if (result.isSuccess) { setDraft(shippingDraft(result.data.configuration)); mutation.reset(); } }}>Discard edits</button></div>
    </fieldset></AdminForm>}
    <section className="admin-panel v11-delivery-info"><h2>Existing orders</h2><p>Any order accepted before activation keeps its original amount, payment reference, and separate delivery-charge history. No past order is changed by this setting.</p></section>
  </AdminLayout>;
}
