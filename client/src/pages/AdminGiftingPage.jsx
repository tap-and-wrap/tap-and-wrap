import SignatureAddOnsSettings from '../admin/SignatureAddOnsSettings.jsx';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import AdminLayout from '../admin/AdminLayout.jsx';
import AdminForm from '../admin/AdminForm.jsx';
import AdminImageGallery from '../admin/AdminImageGallery.jsx';
import EditConflict from '../admin/EditConflict.jsx';
import { AdminQueryState, GiftProductPicker, useGiftAdminList } from '../admin/GiftingFields.jsx';
import { invalidateAdminDependencies } from '../admin/query-invalidation.js';
import { adminErrorMessage } from '../admin/catalog-form.js';
import { safePatch, safePost } from '../services/api.js';

function Feedback({mutation, reload}) {
  return <>{mutation.isError && <p role="alert">{adminErrorMessage(mutation.error)}</p>}
    {mutation.isSuccess && <p role="status">Changes saved.</p>}
    <EditConflict error={mutation.error} onReload={reload}/>
  </>;
}
const copyFields = [['headline','Hero headline',160],['introduction','Hero introduction',400],['heroAlt','Hero image description',200],
  ['announcement','Announcement',200],['information','Delivery and help information',600],['reviewStatistic','Business review statement',160]];
function StorefrontForm({initial,reload}) {
  const [draft,setDraft] = useState(initial), [desktopBusy,setDesktopBusy] = useState(false), [mobileBusy,setMobileBusy] = useState(false);
  const change = (key,value) => setDraft(current => ({...current,[key]:value}));
  const client = useQueryClient();
  const mutation = useMutation({mutationFn:async () => {
    const payload = Object.fromEntries(copyFields.map(([key]) => [key,draft[key]]));
    return (await safePatch('/admin/website/storefront',{...payload,desktopHeroKey:draft.desktopHeroKey,mobileHeroKey:draft.mobileHeroKey,expectedRevision:draft.revision})).data.data.storefront;
  },onSuccess:async row => {setDraft(row);await invalidateAdminDependencies(client,'content');}});
  return <AdminForm className="admin-panel" error={mutation.error} onSubmit={event => {event.preventDefault();mutation.mutate();}}>
    <fieldset disabled={mutation.isPending}><legend>Homepage &amp; announcement</legend>
      {copyFields.map(([key,label,max]) => <label key={key}>{label}<textarea name={key} maxLength={max} value={draft[key]} onChange={e => change(key,e.target.value)}/></label>)}
      {['desktop','mobile'].map(size => <AdminImageGallery key={size} label={size === 'desktop' ? 'Desktop hero image' : 'Mobile hero image'} keys={draft[size+'HeroKey'] ? [draft[size+'HeroKey']] : []} max={1} onChange={keys => change(size+'HeroKey',keys[0] || null)} onBusyChange={size === 'desktop' ? setDesktopBusy : setMobileBusy}/>)}
      <button className="admin-button" disabled={desktopBusy || mobileBusy}>Save storefront</button>
    </fieldset>
    <Feedback mutation={mutation} reload={async () => {setDraft((await reload()).data.storefront);mutation.reset();}}/>
  </AdminForm>;
}
function OccasionMembers({occasion}) {
  const client = useQueryClient();
  const save = useMutation({mutationFn:async item => {
    const existing = item.occasionSlugs || [];
    const occasionSlugs = existing.includes(occasion) ? existing.filter(slug => slug !== occasion) : [...existing,occasion];
    return safePatch('/admin/products/'+item._id,{occasionSlugs,expectedRevision:item.revision});
  },onSuccess:() => invalidateAdminDependencies(client,'products')});
  return <section className="admin-panel"><h3>Products in this occasion</h3>
    <GiftProductPicker occasion={occasion} renderProduct={item => <button type="button" disabled={save.isPending} onClick={() => save.mutate(item)}>
      {(item.occasionSlugs || []).includes(occasion) ? 'Remove' : 'Assign'} {item.name}</button>}/>
    <Feedback mutation={save} reload={async () => {await invalidateAdminDependencies(client,'products');save.reset();}}/>
  </section>;
}
const emptyOccasion = {name:'',slug:'',imageKey:null,order:0,active:true};
function OccasionEditor({initial,onSaved,reload,onClose}) {
  const [draft,setDraft] = useState(initial || emptyOccasion), [busy,setBusy] = useState(false), [confirm,setConfirm] = useState(false);
  const change = (key,value) => setDraft(current => ({...current,[key]:value}));
  const mutation = useMutation({mutationFn:async retire => {
    const {slug,name,imageKey,order,active,revision} = draft;
    if (retire) return (await safePost('/admin/occasions/'+slug+'/retire',{expectedRevision:revision})).data.data;
    const payload = {name,imageKey,order:Number(order),active};
    return (await (initial ? safePatch('/admin/occasions/'+slug,{...payload,expectedRevision:revision}) : safePost('/admin/occasions',{...payload,slug}))).data.data;
  },onSuccess:async ({occasion},retire) => {setDraft(occasion);await onSaved(retire ? null : occasion);}});
  return <><AdminForm className="admin-panel" error={mutation.error} onSubmit={event => {event.preventDefault();mutation.mutate(false);}}>
    <fieldset disabled={mutation.isPending}><legend>{initial ? 'Edit occasion' : 'New occasion'}</legend>
      <label>Name<input name="name" required maxLength={100} value={draft.name} onChange={e => change('name',e.target.value)}/></label>
      <label>Stable slug<input name="slug" readOnly={Boolean(initial)} required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={100} value={draft.slug} onChange={e => change('slug',e.target.value)}/></label>
      <label>Display order<input name="order" required type="number" min="0" max="1000000" value={draft.order} onChange={e => change('order',e.target.value)}/></label>
      <label><input type="checkbox" checked={draft.active} onChange={e => change('active',e.target.checked)}/> Visible in the shop</label>
      <AdminImageGallery label="Occasion artwork" keys={draft.imageKey ? [draft.imageKey] : []} max={1} onChange={keys => change('imageKey',keys[0] || null)} onBusyChange={setBusy}/>
      <div className="admin-inline"><button className="admin-button" disabled={busy}>Save occasion</button><button type="button" onClick={onClose}>Close editor</button>
        {initial && <button type="button" onClick={() => setConfirm(!confirm)}>Delete occasion</button>}</div>
      {confirm && <p>Delete this occasion and reserve its slug? <button type="button" onClick={() => mutation.mutate(true)}>Confirm deletion</button></p>}
    </fieldset><Feedback mutation={mutation} reload={async () => {
      const current = (await reload()).data.occasions.find(item => item.slug === draft.slug);
      if (current) setDraft(current); else onClose();mutation.reset();
    }}/>
  </AdminForm>{initial && <OccasionMembers occasion={initial.slug}/>}</>;
}
function Occasions() {
  const query = useGiftAdminList('occasions'), client = useQueryClient();
  const [selected,setSelected] = useState(null);
  return <><AdminQueryState query={query}/>{query.data && <section className="admin-panel"><button className="admin-button" onClick={() => setSelected('new')}>New occasion</button>
    <ul>{query.data.occasions.map(item => <li key={item.slug}><button type="button" onClick={() => setSelected(item)}>{item.order} · {item.name}{item.active ? '' : ' (hidden)'}</button></li>)}</ul>
  </section>}{selected && <OccasionEditor key={selected.slug || 'new'} initial={selected === 'new' ? null : selected} onClose={() => setSelected(null)} reload={query.refetch}
    onSaved={async row => {setSelected(row);await invalidateAdminDependencies(client,'occasions');}}/>}</>;
}
function Storefront() {
  const query = useGiftAdminList('website/storefront');
  return <><AdminQueryState query={query}/>{query.data && <StorefrontForm initial={query.data.storefront} reload={query.refetch}/>}</>;
}
export default function AdminGiftingPage({occasions = false}) {
  return <AdminLayout title={occasions ? 'Occasions' : 'Storefront'}><nav className="admin-inline" aria-label="Catalogue settings"><Link to="/admin/categories">Departments</Link><Link to="/admin/occasions">Occasions</Link><Link to="/admin/storefront">Storefront</Link></nav>
    {occasions ? <Occasions/> : <><Storefront/><SignatureAddOnsSettings/></>}</AdminLayout>;
}
