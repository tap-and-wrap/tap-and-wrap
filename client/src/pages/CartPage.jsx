import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import EditSignatureExtras from '../commerce/EditSignatureExtras.jsx';
import LoadingState from '../components/LoadingState.jsx';
import SavedProductPhotos from '../product-photos/SavedProductPhotos.jsx';
import { isEngravingKind } from '../../../shared/engraving/definitions.mjs';
import { Link } from 'react-router-dom';
import { productHref } from '../../../shared/product-paths.mjs';
import { useSession } from '../auth/SessionProvider.jsx';
import { useCart } from '../commerce/CartContext';
import { commerceError, money } from '../commerce/api';
import EngravingCartCard from '../engraving/EngravingCartCard.jsx';
import PersonalizationSummary from '../commerce/PersonalizationSummary.jsx';
import GiftBoxCartSummary from '../commerce/GiftBoxCartSummary.jsx';
import GiftBoxPreview from '../commerce/GiftBoxPreview.jsx';
import CartLine from '../commerce/CartLine.jsx';
import CartPreparationLine from '../commerce/CartPreparationLine.jsx';

function CartExtras({ items }) {
  if (!items?.length) return null;
  const quantity = items.reduce((sum, extra) => sum + extra.quantity, 0);
  return <div className="cart-extras">
    <details className="purchased-extras"><summary><span>Gift extras ({quantity})</span><ChevronDown size={18} aria-hidden="true"/></summary>
      <ul>{items.map(extra => <li key={JSON.stringify([extra.kind, extra.id, extra.variantKey])}>
        <span>{extra.name}{extra.variantLabel && ` · ${extra.variantLabel}`}</span>
        <span className="cart-extra-quantity"><span aria-hidden="true">&times; </span><span className="sr-only">Quantity </span>{extra.quantity}</span>
        <span className="cart-extra-price">{extra.priceState === 'pending' ? 'Price later' : <>{money(extra.unitPricePiastres)} <small>each</small></>}</span>
      </li>)}</ul>
    </details>
    {items.some(extra => extra.priceState === 'pending') && <small>Some extras are awaiting price confirmation.</small>}
  </div>;
}

export default function CartPage() {
  const { cart,checkoutEnabled,mixedCheckout,loading,error,pending,preparing,backgroundJobs,backgroundStorageMessage,retryCustomization,checkCustomization,cancelCustomization,setQuantity,remove,refresh }=useCart();
  const session=useSession();
  const [editing, setEditing] = useState(null);
  const invalid=cart.items.some(item=>!item.valid);
  if(loading) return <main className="commerce-page"><LoadingState label="Loading your cart" kind="rows"/></main>;
  if(error) return <main className="commerce-page"><h1>Your Cart</h1><p role="alert">{commerceError(error)}</p><div className="button-group"><button type="button" className="button button-dark" onClick={()=>refresh()}>Try again</button><Link className="button button-secondary" to="/shop">Return to shop</Link></div></main>;
  return <main className="commerce-page"><div className="commerce-heading"><div><p className="eyebrow">Thoughtful gifts, ready for you</p><h1 tabIndex={-1}>Your Cart</h1></div></div>
    {!cart.items.length && !backgroundJobs.length ? <div className="commerce-empty"><p>Your cart is empty.</p><Link className="button button-primary" to="/shop">Explore the shop</Link></div> : <div className="commerce-cart-layout">
      <section aria-label="Cart items" className="commerce-cart-items">{backgroundStorageMessage && <p role="alert" className="form-error">{backgroundStorageMessage}</p>}{backgroundJobs.map(job=><CartPreparationLine key={job.operationKey} job={job} retry={retryCustomization} check={checkCustomization} cancel={cancelCustomization}/>)}{cart.items.map(item=>{
        const key=`${session.ownerKey}:${session.generation}:${item.id}`;
        if(isEngravingKind(item.kind)) return <EngravingCartCard key={key} item={item} pending={pending} remove={remove}/>;
        const gift=item.kind==='gift_box_v2', name=gift?'Gift Box':item.name||'Unavailable product';
        const url=item.slug?productHref(item):null;
        const photos = item.photoPurchase || item.photoSelection;
        const hasDetails = gift || Boolean(item.variantKey || item.customization || photos && photos.mode !== 'as_is' || item.personalization && Object.keys(item.personalization).length || item.attachments?.expiresAt);
        const photo=item.mainImageUrl?<img src={item.mainImageUrl} alt={name} loading="lazy"/>:<span>Product image unavailable</span>;
        return <CartLine key={key} hasDetails={hasDetails} summary={<CartExtras items={item.addOnItems}/>} edit={<>{photos && url && !item.productEngraving ? <Link to={`${url}?photoEdit=${item.id}`}>Edit photo choices</Link> : null}{(item.addOnHost || item.addOns?.length > 0) && item.addOnEditToken && <button type="button" className="commerce-link-button" onClick={() => setEditing({ item, owner: session.ownerKey })}>Edit extras</button>}</>} item={item} name={name} title={!gift&&url?<Link to={url}>{name}</Link>:null} image={gift?<GiftBoxPreview giftBox={item.giftBox} lineId={item.id}/>:url?<Link to={url} aria-label={`View ${name}`}>{photo}</Link>:photo} pending={pending} setQuantity={setQuantity} remove={remove} recovery={item.attachments?.replacementRequired&&url?<Link to={url}>Review product and replace files</Link>:null} design={gift || Boolean(item.productEngraving || item.customization || item.personalization && Object.keys(item.personalization).length)}>
          {open => <>{gift?<GiftBoxCartSummary giftBox={item.giftBox} lineId={item.id} open={open}/>:<>
            <dl>{item.variantKey&&<div><dt>Option</dt><dd>{item.variantLabel||item.variantKey}</dd></div>}</dl>
            <PersonalizationSummary values={item.personalization} definitions={item.personalizationDefinitions}/>
            {(item.photoPurchase || item.photoSelection) && <><SavedProductPhotos purchase={item.photoPurchase || { ...item.photoSelection, slots: [] }} values={item.personalization}/></>}
            {item.customization&&<p>Configured for you{item.customization.templateName?` · ${item.customization.templateName}`:''}</p>}
          </>}
          {item.attachments?.expiresAt&&<p className="commerce-muted">Private files expire <time dateTime={item.attachments.expiresAt}>{new Date(item.attachments.expiresAt).toLocaleString()}</time>. Adding to cart does not extend their lifetime.</p>}</>}
        </CartLine>;
      })}</section>
      <aside className="commerce-summary"><h2>Order Summary</h2><dl><div><dt>Subtotal</dt><dd>{money(cart.subtotalPiastres)}</dd></div><div><dt>Delivery</dt><dd>Confirmed separately</dd></div></dl>
        {cart.checkoutIssue && <p className="form-error" role="alert">{cart.checkoutIssue}</p>}
        {invalid&&<p className="form-error" role="alert">Review unavailable items before checkout.</p>}
        {preparing ? <><button className="button button-primary" disabled>Resolve pending custom items before checkout</button><p className="commerce-muted">Only confirmed items are included in the subtotal. Retry or cancel unfinished preparations above.</p></> : checkoutEnabled&&!invalid?<Link className="button button-primary" to="/checkout">Proceed to Checkout</Link>:<><button className="button button-primary" disabled>Checkout unavailable</button>{!mixedCheckout&&!invalid&&<p className="commerce-muted">Online ordering is currently unavailable for this cart. Your items remain saved.</p>}</>}
        <Link to="/shop" className="commerce-continue">Continue shopping</Link>
      </aside>
    </div>}
    {editing?.owner === session.ownerKey && <EditSignatureExtras item={editing.item} onClose={() => setEditing(null)}/>}
  </main>;
}
