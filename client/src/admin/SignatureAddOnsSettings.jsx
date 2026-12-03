import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import AdminForm, { hasAdminFieldErrors } from './AdminForm.jsx';
import { safePatch } from '../services/api.js';
import { adminErrorMessage } from './catalog-form.js';
import { invalidateAdminDependencies } from './query-invalidation.js';
import { AdminQueryState, GiftProductPicker, useGiftAdminList } from './GiftingFields.jsx';

export default function SignatureAddOnsSettings() {
  const query = useGiftAdminList('signature-add-ons');
  return <section className="admin-panel">
    <h2>Signature Box extras</h2>
    <AdminQueryState query={query}/>
    {query.data && <Settings initial={query.data} reload={query.refetch}/>}
  </section>;
}

const emptyScope = { scope: 'all_other', categoryIds: [], excludedCategoryIds: [], excludedProductIds: [] };
const toDraft = settings => ({ ...settings, expanded: settings.expanded && Object.fromEntries(
  Object.entries(settings.expanded).map(([key, value]) => [key, Array.isArray(value) ? value.join(' ') : value])) });
const idList = value => (value || '').trim().split(/[\s,]+/).filter(Boolean);

function Settings({ initial, reload }) {
  const [draft, setDraft] = useState(() => toDraft(initial));
  const components = useGiftAdminList('add-on-components');
  const cache = useQueryClient();
  const save = useMutation({
    mutationFn: async () => (await safePatch('/admin/signature-add-ons', {
      expectedRevision: draft.revision, maxPerBox: Number(draft.maxPerBox),
      items: draft.items.map(row => ({ ...row, maxQuantity: Number(row.maxQuantity) })),
      expanded: draft.expanded ? {
        scope: draft.expanded.scope, pendingPrice: draft.expanded.pendingPrice === true, categoryIds: idList(draft.expanded.categoryIds),
        excludedCategoryIds: idList(draft.expanded.excludedCategoryIds), excludedProductIds: idList(draft.expanded.excludedProductIds),
      } : null,
    })).data.data,
    onSuccess: async result => {
      setDraft(toDraft(result));
      await Promise.all([reload(), invalidateAdminDependencies(cache, 'products')]);
    },
  });
  const selected = (kind, id) => draft.items.some(item => item.kind === kind && item.id === id);
  const replace = items => setDraft(current => ({ ...current, items }));
  const add = (kind, id, name) => setDraft(current => ({ ...current, names: { ...current.names, ...(kind === 'product' ? { [id]: name } : {}) },
    items: [...current.items, { kind, id, enabled: true, maxQuantity: 1 }] }));
  const edit = (index, patch) => replace(draft.items.map((row, i) => i === index ? { ...row, ...patch } : row));
  const move = (from, to) => {
    const next = [...draft.items];
    [next[from], next[to]] = [next[to], next[from]];
    replace(next);
  };
  const setExpanded = expanded => setDraft(current => ({ ...current, expanded }));
  return <AdminForm error={save.error} onSubmit={event => { event.preventDefault(); save.mutate(); }}>
    <p>Choose the extras and quantities offered alongside signature boxes that inherit these settings.</p>
    <fieldset disabled={save.isPending} className="admin-form-fields">
      <label>Maximum extras per box<input name="maxPerBox" type="number" min="1" max="20" required value={draft.maxPerBox} onChange={event => setDraft(current => ({ ...current, maxPerBox: event.target.value }))}/></label>
      <ol className="admin-extra-list">{draft.items.map((row, index) => {
        const name = (row.kind === 'product' ? draft.names[row.id] : components.data?.components.find(item => item.id === row.id)?.name) || row.id;
        return <li key={row.kind + ':' + row.id}>
          <strong>{name}</strong>
          <div className="admin-inline">
            <label><input type="checkbox" checked={row.enabled} onChange={event => edit(index, { enabled: event.target.checked })}/>Enabled</label>
            <label>Maximum per box<input name={`items.${index}.maxQuantity`} type="number" min="1" max="20" required value={row.maxQuantity} onChange={event => edit(index, { maxQuantity: event.target.value })}/></label>
            <button type="button" aria-label={'Move up ' + name} disabled={!index} onClick={() => move(index, index - 1)}>Move up</button>
            <button type="button" aria-label={'Move down ' + name} disabled={index === draft.items.length - 1} onClick={() => move(index, index + 1)}>Move down</button>
            <button type="button" aria-label={'Remove ' + name} onClick={() => replace(draft.items.filter((_, i) => i !== index))}>Remove</button>
          </div>
        </li>;
      })}</ol>
      <details><summary>Choose catalogue products</summary>
        <GiftProductPicker eligible renderProduct={item => <button type="button" disabled={draft.items.length >= 50 || selected('product', item._id)}
          onClick={() => add('product', item._id, item.name)}>Add {item.name}</button>}/>
      </details>
      <details><summary>Choose Gift Box Builder components</summary><AdminQueryState query={components}/>
        <ul>{components.data?.components.map(item => <li key={item.id}><button type="button" disabled={draft.items.length >= 50 || selected('component', item.id)}
          onClick={() => add('component', item.id)}>Add {item.name}</button></li>)}</ul>
      </details>
      <details><summary>Expanded catalogue policy</summary>
        <p>Applies to inheriting Signature Boxes when expanded selection is enabled for the storefront. Existing disabled extras and custom host choices still apply.</p>
        <label>Catalogue scope<select value={draft.expanded?.scope || ''} onChange={event => setExpanded(event.target.value
          ? { ...(draft.expanded || emptyScope), scope: event.target.value } : null)}>
          <option value="">Legacy selection</option><option value="all_other">All suitable Other Gifts</option><option value="categories">Approved categories only</option>
        </select></label>
        {draft.expanded && [['categoryIds', 'Approved category IDs'], ['excludedCategoryIds', 'Excluded category IDs'], ['excludedProductIds', 'Excluded product IDs']].map(([field, label]) => <label key={field}>{label}
          <textarea name={`expanded.${field}`} rows="2" value={draft.expanded[field] || ''}
            onChange={event => setExpanded({ ...draft.expanded, [field]: event.target.value })}/>
        </label>)}
        {draft.expanded && <label><input type="checkbox" checked={draft.expanded.pendingPrice === true}
          onChange={event => setExpanded({ ...draft.expanded, pendingPrice: event.target.checked })}/>
          Allow eligible items requiring price confirmation when pending intake is authorized</label>}
      </details>
      {save.isError && !hasAdminFieldErrors(save.error) && <p role="alert">{adminErrorMessage(save.error)}</p>}
      {save.isSuccess && <p role="status">Signature Box extras saved.</p>}
      <div className="admin-inline"><button className="admin-button">Save signature extras</button>
        <button type="button" className="admin-button admin-button-secondary" onClick={async () => {
          const result = await reload();
          if (result.isSuccess) { setDraft(toDraft(result.data)); save.reset(); }
        }}>Reload saved extras</button>
      </div>
    </fieldset>
  </AdminForm>;
}
