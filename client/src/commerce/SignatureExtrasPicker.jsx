import { createPortal } from 'react-dom';
import { useRef, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Plus, Minus } from 'lucide-react';
import CatalogImage from '../components/CatalogImage.jsx';
import CatalogDialog from '../components/CatalogDialog.jsx';
import Artwork from '../gift-box/Artwork.jsx';
import { authGeneration } from '../services/api.js';
import { commerceError, commerceGet, money } from './api.js';

const sections = [
  ['shop', 'Shop Gifts'], ['flower', 'Flowers'], ['plush', 'Soft toys'], ['chocolate', 'Chocolates'],
];
const source = row => row.kind + ':' + row.id;
const componentPrefixes = { flower: 'rose-', plush: 'plush-', chocolate: 'chocolate-' };
const initialSection = configuration => {
  if (configuration?.expanded) return 'shop';
  const component = configuration?.items?.find(item => item.kind === 'component');
  return Object.keys(componentPrefixes).find(key => component?.id.startsWith(componentPrefixes[key])) || 'shop';
};
const choice = row => source(row) + ':' + (row.variantKey || '');
const selections = rows => rows.map(({ kind, id, variantKey, quantity, priceState }) => ({
  kind, id, quantity, ...(variantKey ? { variantKey } : {}), ...(priceState === 'pending' ? { priceState } : {}),
}));

export function extrasAmount(items, selected) {
  const prices = new Map(items.map(item => [choice(item), item.pricePiastres]));
  return selected.reduce((sum, row) => sum + row.quantity * (prices.get(choice(row)) ?? 0), 0);
}

export function SignatureExtrasPicker({ hostId, configuration, selected, selectedItems, hostQuantity, onSave, onClose, title = 'Choose your extras', loadingConfiguration, configurationError, reloadConfiguration }) {
  const generation = authGeneration();
  const [section, setSection] = useState(() => initialSection(configuration));
  const [search, setSearch] = useState('');
  const [queryText, setQueryText] = useState('');
  const [draft, setDraft] = useState(() => selected.map(row => ({
    ...[...(configuration?.items || []), ...selectedItems].find(item => choice(item) === choice(row)), ...row,
  })));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const discovery = Boolean(hostId && configuration?.discoveryVersion === 1);
  const query = useInfiniteQuery({
    queryKey: ['signature-extras', generation, hostId, section, queryText, hostQuantity],
    queryFn: ({ signal, pageParam }) => commerceGet('/signature-extras/' + hostId, {
      section, q: queryText, cursor: pageParam, quantity: hostQuantity,
    }, signal),
    initialPageParam: undefined, getNextPageParam: page => page.nextCursor || undefined,
    enabled: discovery,
  });
  const items = discovery ? query.data?.pages.flatMap(page => page.items) || [] : (configuration?.items || []).filter(item =>
    (section === 'shop' ? item.kind === 'product' : item.kind === 'component' && item.id.startsWith(componentPrefixes[section]))
    && item.name.toLowerCase().includes(queryText.toLowerCase()));
  const quantity = draft.reduce((sum, row) => sum + row.quantity, 0);
  const subtotal = extrasAmount(draft, draft) * hostQuantity;

  function change(item, count) {
    setError('');
    setDraft(previous => {
      const other = previous.filter(row => choice(row) !== choice(item)
        && (configuration?.expanded || source(row) !== source(item)));
      return count > 0 ? [...other, { ...item, quantity: count }] : other;
    });
  }

  async function save() {
    if (savingRef.current) return;
    savingRef.current = true;
    setError('');
    setSaving(true);
    try {
      await onSave(selections(draft), draft, generation);
    } catch (caught) {
      if (authGeneration() === generation) setError(commerceError(caught));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return createPortal(<CatalogDialog className="signature-extras-dialog" title={title} onClose={() => { if (!savingRef.current) onClose(); }}>
    <div className="signature-extras-body" aria-busy={saving || loadingConfiguration || discovery && query.isFetching}>
      <div className="signature-extras-browse">
        <form className="signature-extras-search" role="search" onSubmit={event => { event.preventDefault(); event.stopPropagation(); setQueryText(search.trim()); }}>
          <label>Search extras<input type="search" value={search} maxLength={80} onChange={event => { setSearch(event.target.value); if (!event.target.value) setQueryText(''); }}/></label>
          <button className="button button-outline">Search</button>
        </form>
        <div className="signature-extras-sections" role="group" aria-label="Extra categories">
          {sections.map(([key, label]) => <button key={key} type="button" aria-pressed={section === key} onClick={() => setSection(key)}>{label}</button>)}
        </div>
        {(loadingConfiguration || discovery && query.isPending) && <p role="status">Loading extras…</p>}
        {configurationError && <p role="alert">Could not load the extra choices. You can remove saved extras or <button type="button" onClick={reloadConfiguration}>retry</button>.</p>}
        {discovery && query.isError && <p role="alert">Could not load all extras. <button type="button" onClick={() => query.refetch()}>Retry</button></p>}
        {!loadingConfiguration && !configurationError && !items.length && (!discovery || query.isSuccess) && <p role="status">No available choices on this page.</p>}
        <ul className="signature-extras-choices">
          {items.map(item => {
            const row = draft.find(value => choice(value) === choice(item));
            const alternative = !configuration?.expanded && draft.find(value => source(value) === source(item));
            const current = row?.quantity || 0;
            const maximum = Math.min(item.maxQuantity, (configuration?.maxPerBox || 0) - quantity + (alternative?.quantity || current),
              item.stockLimit == null ? Infinity : Math.floor(item.stockLimit / hostQuantity));
            const pendingLimit = !row && item.priceState === 'pending' && draft.filter(value => value.priceState === 'pending').length >= 20;
            const name = [item.name, item.variantLabel].filter(Boolean).join(' · ');
            return <li key={choice(item)}>
              {item.kind === 'component' ? <Artwork componentId={item.id} role="selection"/> : item.imageUrl && <CatalogImage src={item.imageUrl} responsive={item.imageResponsive} sizes="48px" alt="" width="48" height="48" loading="lazy"/>}
              <div className="signature-extras-choice-copy"><strong>{name}</strong><span>{item.priceState === 'pending' ? 'Price to be confirmed' : money(item.pricePiastres)}</span>
                {item.stockLimit != null && <small>{item.stockLimit} in stock</small>}
                {!item.available && <small>Unavailable for this quantity</small>}
              </div>
              <div className="signature-extras-stepper">
                <button type="button" aria-label={'Remove one ' + name} disabled={!current || saving} onClick={() => change(item, current - 1)}><Minus size={16}/></button>
                <output aria-label={'Per box for ' + name}>{current}</output>
                <button type="button" aria-label={'Add one ' + name} disabled={saving || pendingLimit || !item.available || current >= maximum
                  || !row && !alternative && draft.length >= (configuration?.maxRows || 20)} onClick={() => change(item, current + 1)}><Plus size={16}/></button>
              </div>
            </li>;
          })}
        </ul>
        {discovery && query.hasNextPage && <button className="button button-outline" type="button" disabled={query.isFetching || saving} onClick={() => query.fetchNextPage()}>More choices</button>}
      </div>
      <aside className="signature-extras-summary">
        <h3>Selected extras</h3>
        {draft.length > 0 && <button type="button" disabled={saving} onClick={() => { setDraft([]); setError(''); }}>Remove all extras</button>}
        <p>Quantities are per box. {hostQuantity > 1 && `${hostQuantity} boxes multiply each selected quantity.`}</p>
        <p>{configuration ? `Up to ${configuration.maxPerBox} extras per box, subject to stock.` : 'Saved items can be removed.'}{configuration?.expanded && ` Up to ${configuration.maxRows} choices and 20 units per option, subject to stock. Orders can include 20 pending-price choices.`}</p>
        {draft.length ? <ul>{draft.map(row => <li key={choice(row)}>
          <span>{row.name || 'Saved extra'}{row.variantLabel && ' · ' + row.variantLabel} <strong>× {row.quantity}</strong></span>
          <button type="button" disabled={saving} onClick={() => change(row, 0)} aria-label={'Remove ' + [row.name || 'saved extra', row.variantLabel].filter(Boolean).join(' ')}>Remove</button>
        </li>)}</ul> : <p>No extras selected.</p>}
      </aside>
    </div>
    <div className="signature-extras-footer">
      {draft.some(row => row.priceState === 'pending') && <p>We confirm extra prices on WhatsApp. Agreed charges can be collected at delivery.</p>}
      {error && <p role="alert">{error}</p>}
      <p aria-live="polite">{quantity} per box <strong>{draft.length > 0 && draft.every(row => row.priceState === 'pending') ? 'All selected extras need price confirmation' : money(subtotal) + (hostQuantity === 1 ? ' confirmed for this box' : ' confirmed for all boxes')}</strong></p>
      <button type="button" className="button button-outline" disabled={saving} onClick={onClose}>Cancel</button>
      <button type="button" className="button button-dark" disabled={saving} onClick={save}>{saving ? 'Checking extras…' : 'Save extras'}</button>
    </div>
  </CatalogDialog>, document.body);
}
