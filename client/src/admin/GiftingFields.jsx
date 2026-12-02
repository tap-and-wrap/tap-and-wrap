import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSession } from '../auth/SessionProvider.jsx';
import { api } from '../services/api.js';
import { listAdminProducts } from '../services/catalog.js';
import { collections } from '../../../shared/gifting.mjs';

export function useGiftAdminList(resource) {
  const {ownerKey} = useSession();
  return useQuery({queryKey:['private',ownerKey,'gift-admin',resource],queryFn:async ({signal}) => (await api.get('/admin/' + resource,{signal})).data.data});
}
export function AdminQueryState({query}) {
  if (query.isError) return <p role="alert">Could not load these choices. <button type="button" onClick={() => query.refetch()}>Try again</button></p>;
  return query.isPending ? <p role="status">Loading…</p> : null;
}

export function GiftProductPicker({eligible = false, occasion, renderProduct}) {
  const {ownerKey} = useSession();
  const [q,setQ] = useState(''), [page,setPage] = useState(1), [members,setMembers] = useState(false);
  const params = {page,limit:12,...(q.trim() && {q:q.trim()}),...(eligible && {addOnEligible:true,collection:'other'}),...(members && {occasion})};
  const query = useQuery({queryKey:['private',ownerKey,'gift-admin','picker',params],queryFn:({signal}) => listAdminProducts(params,signal)});
  return <div className="gift-product-picker">
    <label>Search products<input type="search" maxLength={100} value={q} onChange={e => {setQ(e.target.value);setPage(1);}}/></label>
    {occasion && <label><input type="checkbox" checked={members} onChange={e => {setMembers(e.target.checked);setPage(1);}}/> Show assigned products only</label>}
    <AdminQueryState query={query}/>
    {query.data && <><ul>{query.data.products.map(item => <li key={item._id}>{renderProduct(item)}</li>)}</ul>
      {!query.data.products.length && <p>No matching products.</p>}
      {query.data.pagination.pages > 1 && <div className="admin-inline"><button type="button" disabled={page <= 1} onClick={() => setPage(page-1)}>Previous</button><span>Page {page} of {query.data.pagination.pages}</span><button type="button" disabled={page >= query.data.pagination.pages} onClick={() => setPage(page+1)}>Next</button></div>}
    </>}
  </div>;
}
export default function GiftingFields({draft, change, product}) {
  const occasions = useGiftAdminList('occasions');
  const components = useGiftAdminList('add-on-components');
  const selected = draft.addOnProductIds;
  const [names,setNames] = useState(product?.addOnProductNames || {});
  function toggle(key,value) {
    const list = draft[key];
    change(key,list.includes(value) ? list.filter(item => item !== value) : [...list,value]);
  }
  function changeContent(index, key, value) {
    change('contents',draft.contents.map((row,i) => i === index ? {...row,[key]:value} : row));
  }
  return <section className="admin-panel"><h2>Gifting &amp; collections</h2>
    <label>Commercial collection<select name="commercialCollection" value={draft.commercialCollection} onChange={e => change('commercialCollection',e.target.value)}>{Object.entries(collections).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></label>
    <label>Short description<textarea name="shortDescription" maxLength={260} value={draft.shortDescription} onChange={e => change('shortDescription',e.target.value)}/></label>
    <label>Recipients (one per line)<textarea name="recipientTags" value={draft.recipientText} onChange={e => change('recipientText',e.target.value)}/></label>
    <fieldset data-validation-field="occasionSlugs" tabIndex={-1}><legend>Occasions</legend><AdminQueryState query={occasions}/>
      {occasions.data?.occasions.map(item => <label key={item.slug}><input type="checkbox" checked={draft.occasionSlugs.includes(item.slug)} onChange={() => toggle('occasionSlugs',item.slug)}/> {item.name}{!item.active && ' (hidden)'}</label>)}
    </fieldset>
    <fieldset data-validation-field="contents" tabIndex={-1}><legend>What’s inside</legend>{draft.contents.map((item,i) => <div className="admin-inline" key={i}>
      <label>Item {i+1}<input required name={'contents.'+i+'.label'} maxLength={80} value={item.label} onChange={e => changeContent(i,'label',e.target.value)}/></label>
      <label>Quantity (optional)<input type="number" min={1} max={999} name={'contents.'+i+'.quantity'} value={item.quantity ?? ''} onChange={e => changeContent(i,'quantity',e.target.value)}/></label>
      <button type="button" onClick={() => change('contents',draft.contents.filter((_,idx) => idx !== i))}>Remove item {i+1}</button>
    </div>)}<button type="button" disabled={draft.contents.length >= 40} onClick={() => change('contents',[...draft.contents,{label:'',quantity:null}])}>Add item</button></fieldset>
    <details><summary>Configure add-ons</summary><label><input name="addOnEligible" type="checkbox" checked={draft.addOnEligible} onChange={e => change('addOnEligible',e.target.checked)}/> Allow this product as an add-on</label>
      {draft.commercialCollection === 'signature' && <>
      <label>Extras offered with this gift<select name="addOnMode" value={draft.addOnMode} onChange={event => change('addOnMode', event.target.value)}>
        <option value="inherit">Inherit global extras</option><option value="custom">Choose extras for this box</option><option value="none">Offer no extras</option>
      </select></label>
      {draft.addOnMode !== 'none' && <label>Maximum extras per box (leave blank to inherit)<input name="addOnMaxPerBox" type="number" min="1" max="20" value={draft.addOnMaxPerBox} onChange={event => change('addOnMaxPerBox', event.target.value)}/></label>}
      {draft.addOnMode === 'custom' && <>
      <h3>Catalogue add-ons for this gift</h3>
      <ul data-validation-field="addOnProductIds" tabIndex={-1}>{selected.map(id => <li key={id}>{names[id] || id} <button type="button" onClick={() => toggle('addOnProductIds',id)}>Remove</button></li>)}</ul>
      <GiftProductPicker eligible renderProduct={item => <button type="button" disabled={item._id === product?._id || selected.includes(item._id)} onClick={() => {setNames({...names,[item._id]:item.name});toggle('addOnProductIds',item._id);}}>Add {item.name}</button>}/>
      <h3 data-validation-field="addOnComponentIds" tabIndex={-1}>Gift Box components</h3><AdminQueryState query={components}/>
      {components.data?.components.map(item => <label key={item.id}><input type="checkbox" checked={draft.addOnComponentIds.includes(item.id)} onChange={() => toggle('addOnComponentIds',item.id)}/> {item.name}</label>)}
      </>}
      </>}
    </details>
  </section>;
}
