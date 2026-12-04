import { createPortal } from 'react-dom';
import { useEffect, useId, useRef, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { ImageOff, Plus, Minus } from 'lucide-react';
import { toast } from 'sonner';
import CatalogImage from '../components/CatalogImage.jsx';
import CatalogDialog from '../components/CatalogDialog.jsx';
import { BrandToastViewport } from '../components/BrandToaster.jsx';
import { localArtwork } from '../gift-box/media.js';
import { authGeneration } from '../services/api.js';
import { commerceError, commerceGet, commercePost, money } from './api.js';
import { extraIncrementProblem, extraSource } from './signature-extra-limits.mjs';

const sections = [
  ['shop', 'Shop Gifts'], ['flower', 'Flowers'], ['plush', 'Soft toys'], ['chocolate', 'Chocolates'],
];
const componentPrefixes = { flower: 'rose-', plush: 'plush-', chocolate: 'chocolate-' };
const initialSection = configuration => {
  if (configuration?.expanded) return 'shop';
  const component = configuration?.items?.find(item => item.kind === 'component');
  return Object.keys(componentPrefixes).find(key => component?.id.startsWith(componentPrefixes[key])) || 'shop';
};
const choice = row => extraSource(row) + ':' + (row.variantKey || '');
const selections = rows => rows.map(({ kind, id, variantKey, quantity, priceState }) => ({
  kind, id, quantity, ...(variantKey ? { variantKey } : {}), ...(priceState === 'pending' ? { priceState } : {}),
}));

function ExtraThumbnail({ item }) {
  const [failed, setFailed] = useState([]);
  const component = item.kind === 'component';
  const photo = [item.imageUrl, component && localArtwork(item.id, 'selection')].find(url => url && !failed.includes(url));
  const art = component && localArtwork(item.id, 'placement');
  const src = photo || (art && !failed.includes(art) ? art : null);
  return <span className="signature-extras-thumbnail" aria-hidden="true">
    {src ? <CatalogImage key={src} src={src} responsive={src === item.imageUrl ? item.imageResponsive : undefined}
      className={photo ? undefined : 'signature-extras-cutout'} sizes="48px" alt="" width="48" height="48" loading="lazy"
      onError={() => setFailed(urls => [...urls, src])}/> : <ImageOff size={18}/>}
  </span>;
}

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
    ...selectedItems.find(item => choice(item) === choice(row)),
    ...configuration?.items?.find(item => choice(item) === choice(row)), ...row,
  })));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const noticeId = useId();
  const lastNotice = useRef(null);
  const selectedView = section === 'selected';
  const discovery = Boolean(hostId && configuration?.discoveryVersion === 1);
  const query = useInfiniteQuery({
    queryKey: ['signature-extras', generation, hostId, section, queryText, hostQuantity],
    queryFn: ({ signal, pageParam }) => commerceGet('/signature-extras/' + hostId, {
      section, q: queryText, cursor: pageParam, quantity: hostQuantity,
    }, signal),
    initialPageParam: undefined, getNextPageParam: page => page.nextCursor || undefined,
    enabled: discovery && !selectedView,
  });
  const items = selectedView ? draft : discovery ? query.data?.pages.flatMap(page => page.items) || [] : (configuration?.items || []).filter(item =>
    (section === 'shop' ? item.kind === 'product' : item.kind === 'component' && item.id.startsWith(componentPrefixes[section]))
    && item.name.toLowerCase().includes(queryText.toLowerCase()));
  const quantity = draft.reduce((sum, row) => sum + row.quantity, 0);
  const subtotal = extrasAmount(draft, draft) * hostQuantity;
  useEffect(() => () => { toast.dismiss(noticeId); }, [noticeId]);

  function notify(message) {
    const now = Date.now();
    if (lastNotice.current?.message === message && now - lastNotice.current.at < 4000) return;
    lastNotice.current = { message, at: now };
    toast.warning(message, { id: noticeId, toasterId: noticeId });
  }

  async function change(item, delta) {
    if (savingRef.current) return;
    setError('');
    const exact = draft.find(row => choice(row) === choice(item));
    const count = (exact?.quantity || 0) + delta;
    const other = draft.filter(row => choice(row) !== choice(item)
      && (configuration?.expanded || extraSource(row) !== extraSource(item)));
    if (delta > 0) {
      if (!configuration) return notify('Extra choices could not be verified. Try again when they load.');
      const problem = extraIncrementProblem(item, count - 1, other, configuration, hostQuantity);
      if (problem) return notify(problem);
    }
    const updated = { ...item, quantity: count };
    const next = exact ? draft.flatMap(row => choice(row) !== choice(item) ? [row] : count > 0 ? [updated] : [])
      : [...other, updated];
    if (delta <= 0 || !discovery || item.maxQuantity != null) {
      setDraft(next);
      return;
    }
    // Previously saved rows can lack current stock or policy limits. Revalidate
    // before increasing them, even if their category or results page is closed.
    savingRef.current = true;
    setSaving(true);
    try {
      const result = await commercePost('/signature-extras/' + hostId + '/validate', { addOns: selections(next), quantity: hostQuantity });
      if (authGeneration() === generation) {
        const checked = new Map(result.items.map(row => [choice(row), row]));
        setDraft(next.map(row => {
          const current = checked.get(choice(row));
          return current ? { ...row, ...current, quantity: row.quantity, pricePiastres: current.unitPricePiastres } : row;
        }));
      }
    } catch (caught) {
      if (authGeneration() === generation) notify(commerceError(caught));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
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
    <div className="signature-extras-body" aria-busy={saving || loadingConfiguration || discovery && !selectedView && query.isFetching}>
        <form className="signature-extras-search" role="search" hidden={selectedView} onSubmit={event => { event.preventDefault(); event.stopPropagation(); setQueryText(search.trim()); }}>
          <label>Search extras<input type="search" value={search} maxLength={80} onChange={event => { setSearch(event.target.value); if (!event.target.value) setQueryText(''); }}/></label>
          <button className="button button-outline">Search</button>
        </form>
        <div className="signature-extras-sections" role="group" aria-label="Extra categories">
          {sections.map(([key, label]) => <button key={key} type="button" aria-pressed={section === key} onClick={() => setSection(key)}>{label}</button>)}
          <button type="button" aria-pressed={selectedView} onClick={() => setSection('selected')}>Selected ({draft.length})</button>
        </div>
        {!selectedView && (loadingConfiguration || discovery && query.isPending) && <p role="status">Loading extras…</p>}
        {configurationError && <p role="alert">Could not load the extra choices. You can remove saved extras or <button type="button" onClick={reloadConfiguration}>retry</button>.</p>}
        {!selectedView && discovery && query.isError && <p role="alert">Could not load all extras. <button type="button" onClick={() => query.refetch()}>Retry</button></p>}
        {!items.length && (selectedView ? <p role="status">No extras selected.</p>
          : !loadingConfiguration && !configurationError && (!discovery || query.isSuccess) && <p role="status">No available choices on this page.</p>)}
        <ul className="signature-extras-choices">
          {items.map(item => {
            const row = draft.find(value => choice(value) === choice(item));
            const current = row?.quantity || 0;
            const name = [item.name || 'Saved extra', item.variantLabel].filter(Boolean).join(' · ');
            return <li key={choice(item)}>
              <ExtraThumbnail item={item}/>
              <div className="signature-extras-choice-copy"><strong>{name}</strong><span>{item.priceState === 'pending' ? 'Price to be confirmed' : Number.isSafeInteger(item.pricePiastres) ? money(item.pricePiastres) : 'Price unavailable'}</span>
                {item.stockLimit != null && <small>{item.stockLimit} in stock</small>}
                {item.available === false && <small>Unavailable for this quantity</small>}
              </div>
              <div className="signature-extras-stepper">
                <button type="button" aria-label={'Remove one ' + name} disabled={!current || saving} onClick={() => change(item, -1)}><Minus size={16}/></button>
                <output aria-label={'Per box for ' + name}>{current}</output>
                <button type="button" aria-label={'Add one ' + name} disabled={saving} onClick={() => change(item, 1)}><Plus size={16}/></button>
              </div>
            </li>;
          })}
        </ul>
        {!selectedView && discovery && query.hasNextPage && <button className="button button-outline" type="button" disabled={query.isFetching || saving} onClick={() => query.fetchNextPage()}>More choices</button>}
        {selectedView && draft.length > 0 && <button type="button" className="button button-outline" disabled={saving} onClick={() => { setDraft([]); setError(''); }}>Remove all extras</button>}
    </div>
    <div className="signature-extras-footer">
      {draft.some(row => row.priceState === 'pending') && <p className="signature-extras-pending">We confirm extra prices on WhatsApp. Agreed charges can be collected at delivery.</p>}
      {error && <p role="alert">{error}</p>}
      <p aria-live="polite">{quantity} per box{hostQuantity > 1 && ' · ' + quantity * hostQuantity + ' total'} <strong>{money(subtotal)}{hostQuantity === 1 ? ' confirmed for this box' : ' confirmed for all boxes'}</strong></p>
      <button type="button" className="button button-outline" disabled={saving} onClick={onClose}>Cancel</button>
      <button type="button" className="button button-dark" disabled={saving} onClick={save}>{saving ? 'Checking extras…' : 'Save extras'}</button>
      <BrandToastViewport id={noticeId} topOffset="max(12px, env(safe-area-inset-top, 0px))" closeButton={false}/>
    </div>
  </CatalogDialog>, document.body);
}
