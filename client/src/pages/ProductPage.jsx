import { productPrimaryImageSizes } from '../../../shared/product-seo.mjs';
import CatalogImage from '../components/CatalogImage.jsx';
import { productEnquiryUrl } from '../utils/contact.js';
import CatalogDialog from '../components/CatalogDialog.jsx';
import SignatureExtras, { extrasAmount } from '../commerce/SignatureExtras.jsx';
import LoadingState from '../components/LoadingState.jsx';
import ProductPhotoPurchase from '../product-photos/ProductPhotoPurchase.jsx';
import { positiveProductPrice } from '../../../shared/product-business-state.mjs';
import Select from '../components/form/Select.jsx';
import ProductPersonalizationDialog from '../commerce/ProductPersonalizationDialog.jsx';
import PersonalizationSummary from '../commerce/PersonalizationSummary.jsx';
import { productDraft, notifyProductDraft } from '../commerce/product-personalization-drafts.js';
import { useSession } from '../auth/SessionProvider.jsx';
import { authGeneration } from '../services/api.js';
import { productHref } from '../../../shared/product-paths.mjs';
import { categoryHref } from '../../../shared/category-paths.mjs';
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { Link, Navigate, useLocation, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react';
import { productDetailQuery } from '../services/public-route-queries.js';
import ProductCard from '../components/ProductCard.jsx';
import ProductDelivery from '../components/ProductDelivery.jsx';
import ProductWhatsApp from '../components/ProductWhatsApp.jsx';
import { formatCatalogPrice, variantLabel } from '../utils/catalog.js';
import { useCart } from '../commerce/CartContext.jsx';
import ConfiguredFields, { validateConfiguredFields } from '../commerce/ConfiguredFields.jsx';
import { commerceError, discardUploads, uploadConfiguredFields } from '../commerce/api.js';
import CustomerWords from '../components/CustomerWords.jsx';
import { ProductMetadata } from '../seo/PageMetadata.jsx';
import { emitTracking } from '../tracking/client.js';
import { FieldError, fieldErrorProps, focusInvalidField } from '../components/FormFeedback.jsx';

function quantityLimit(inventory) {
  return inventory?.mode === 'tracked' && Number.isSafeInteger(inventory.quantity)
    ? Math.max(1, Math.min(99, inventory.quantity))
    : 99;
}

export function ProductContent(props) {
  const session = useSession();
  const key = JSON.stringify([session.ownerKey, props.product._id, props.product.personalization]);
  return <ProductContentBody key={key} {...props} draftKey={key} sessionReady={session.ready} />;
}

function ProductContentBody({ product, relatedProducts = [], preview = false, previewNotice, embedded = false, draftKey, sessionReady }) {
  const cart = useCart();
  const [draft] = useState(() => productDraft(draftKey));
  useSyncExternalStore(listener => { draft.listeners.add(listener); return () => draft.listeners.delete(listener); }, () => draft.version);
  const [personalization, setPersonalizationState] = useState(draft.values);
  const [complete, setComplete] = useState(draft.complete);
  const location = useLocation();
  const photoEditId = new URLSearchParams(location.search).get('photoEdit');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoBuying, setPhotoBuying] = useState(Boolean(photoEditId));
  const [customizing, setCustomizing] = useState(false);
  const uncertain = Boolean(draft.request);
  function setPersonalization(values) {
    draft.values = values; draft.touchedAt = Date.now();
    setPersonalizationState(values);
  }
  function finishPersonalization() { draft.complete = true; setComplete(true); setCustomizing(false); }
  const [fieldErrors, setFieldErrors] = useState({});
  const [addError, setAddError] = useState('');
  const adding = Boolean(draft.busy);
  const [uploadStatus, setUploadStatus] = useState('');
  const [failedImages, setFailedImages] = useState([]);
  const [inspection, setInspection] = useState(false);
  const [extras, setExtras] = useState(draft.extras || []);
  const [extrasChoices, setExtrasChoices] = useState(draft.extrasChoices || []);
  const extraItems = [...(product.signatureAddOns?.items || []), ...extrasChoices];
  function acceptExtras(rows, choices) {
    setExtras(rows);
    setExtrasChoices(choices);
  }
  const [activeImage, setActiveImage] = useState(() => {
    const index = preview ? (product.gallerySlots || []).findIndex(slot => slot.isMain) : (product.galleryUrls || []).indexOf(product.mainImageUrl);
    return index < 0 ? product.galleryUrls?.length && product.mainImageUrl ? product.galleryUrls.length : 0 : index;
  });
  const thumbnailStrip = useRef(null), imageSwipe = useRef(null);
  const [variantKey, setVariantKey] = useState(draft.variantKey || '');
  const [quantity, setQuantity] = useState(draft.quantity || 1);
  useEffect(() => { draft.variantKey = variantKey; draft.quantity = quantity; draft.extras = extras; draft.extrasChoices = extrasChoices; }, [draft, variantKey, quantity, extras, extrasChoices]);
  const [showSticky, setShowSticky] = useState(false);
  const purchaseRef = useRef(null);
  const variantId = useId();
  const quantityId = useId();
  const images = preview && product.gallerySlots?.length
    ? product.gallerySlots.map((slot) => ({ ...slot }))
    : [...(product.galleryUrls || []), ...(!(product.galleryUrls || []).includes(product.mainImageUrl) && product.mainImageUrl ? [product.mainImageUrl] : [])].map((url, index) => ({ url, position: index + 1, isMain: url === product.mainImageUrl }));
  const selectedImage = images[activeImage] || images[0];
  function changeImage(index) {
    const next = (index + images.length) % images.length;
    setActiveImage(next);
    const strip = thumbnailStrip.current, thumbnail = strip?.children[next];
    if (thumbnail) {
      const left = thumbnail.getBoundingClientRect().left - strip.getBoundingClientRect().left + strip.scrollLeft;
      if (left < strip.scrollLeft) strip.scrollLeft = left;
      else if (left + thumbnail.offsetWidth > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = left + thumbnail.offsetWidth - strip.clientWidth;
    }
  }
  const variants = product.variants || [];
  const variant = variants.find((item) => item.key === variantKey);
  const price = variant ? variant.pricePiastres : product.pricePiastres;
  const approvedPrice = positiveProductPrice(price);
  const outOfStock = approvedPrice && (variant ? variant.inventory?.quantity === 0 && product.businessState !== 'confirm_stock' : product.businessState === 'out_of_stock');
  const enquiryRequired = !preview && !outOfStock && (product.browseOnly === true || !approvedPrice || product.orderingAvailable !== true || variant?.orderingAvailable === false);
  const orderingAvailable = !preview && !enquiryRequired && approvedPrice && product.orderingAvailable === true && (!variant || variant.orderingAvailable === true);
  const enquiryUrl = productEnquiryUrl(product, extras.flatMap(row => {
    const match = extraItems.findLast(item => item.kind === row.kind && item.id === row.id && (item.variantKey || null) === (row.variantKey || null));
    return match?.available ? [[row.quantity + ' × ' + match.name, match.variantLabel].filter(Boolean).join(' · ')] : [];
  }), variant ? variantLabel(variant) : '');
  const maximumQuantity = quantityLimit(variant?.inventory || product.inventory);
  const displayPrice = approvedPrice ? formatCatalogPrice(price) : 'Price on Request';
  const personalizationFields = product.personalization?.fields || [];
  const requiresPersonalization = product.personalization?.requiredBeforePurchase === true;
  const personalizationValid = !Object.keys(validateConfiguredFields(personalizationFields, personalization)).length;
  const canCustomize = !requiresPersonalization && !preview && product.customization?.enabled === true && Boolean(product.customization?.templateId) && Boolean(product.customization?.serviceKind) && product.customization.serviceKind !== 'laser_engraving';

  useEffect(() => {
    const form = purchaseRef.current;
    if (preview || !form) return undefined;
    let frame = 0;
    let measured = false;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      measured = true;
      setShowSticky(form.getBoundingClientRect().bottom <= 0);
    };
    const schedule = () => { if (measured && !frame) frame = requestAnimationFrame(measure); };
    const intersection = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(schedule);
    // Initial ResizeObserver delivery follows layout, including restored scroll.
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    intersection?.observe(form);
    resize?.observe(form);
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    window.addEventListener('pageshow', schedule);
    if (!resize) frame = requestAnimationFrame(measure);
    return () => {
      cancelAnimationFrame(frame);
      intersection?.disconnect();
      resize?.disconnect();
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('pageshow', schedule);
    };
  }, [preview]);

  const focusOptions = () => {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    purchaseRef.current.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
    purchaseRef.current.querySelector('select, input, textarea')?.focus({ preventScroll: true });
  };
  const changeQuantity = (value) => setQuantity(Math.max(1, Math.min(maximumQuantity, Number.isFinite(Number(value)) ? Number(value) : 1)));
  async function addProduct(event) {
    event.preventDefault();
    if (preview || adding || draft.busy || cart.pending || !orderingAvailable || !sessionReady) return;
    if (photoBusy) return;
    if (photoBuying) { purchaseRef.current.querySelector('[data-photo-add]')?.click(); return; }
    if (requiresPersonalization && (!complete || !personalizationValid) && !draft.request) { setCustomizing(true); return; }
    const errors = validateConfiguredFields(personalizationFields, personalization);
    if (variants.length && !variant) errors.variant = 'Choose a size / color.';
    setFieldErrors(errors); setAddError('');
    if (Object.keys(errors).length && !draft.request) { focusInvalidField(purchaseRef.current); return; }
    const generation = authGeneration(), uploadedIds = [];
    draft.busy = true; notifyProductDraft(draft);
    try {
      if (!draft.request) {
        const fields = await uploadConfiguredFields(personalization, personalizationFields, { productId: product._id, onProgress: setUploadStatus, cache: draft.uploads }, uploadedIds);
        draft.request = { operationKey: crypto.randomUUID(), productId: product._id, variantKey: variant?.key || null, quantity, personalization: fields, ...(extras.length ? { addOns: extras } : {}), ...(product.personalization?.acceptCustomerPhotos === true ? { photoSelection: { contractVersion: 'product-photos-v2', mode: 'as_is', configurationVersion: product.personalization.customerPhotosVersion } } : {}) };
      }
      setUploadStatus('Verifying price and adding your item…');
      await cart.add(draft.request, document.querySelector('.product-main-image img'));
      draft.request = null; draft.uploads.clear();
    } catch (error) {
      if (generation !== authGeneration()) return;
      setAddError(commerceError(error));
      if (error.response && error.response.status < 500) draft.request = null;
      const completed = new Set([...draft.uploads.values()].flatMap(files => [...files.values()]));
      await discardUploads(uploadedIds.filter(id => !completed.has(id)));
    } finally { draft.busy = false; notifyProductDraft(draft); if (generation === authGeneration()) setUploadStatus(''); }
  }

  const Container = embedded ? 'div' : 'main';
  const ProductHeading = embedded ? 'h2' : 'h1';
  return (
    // Reserve the sticky clearance before restoring a saved scroll position.
    <Container className={`catalog-product-page ${embedded ? 'admin-preview-product' : ''} ${preview ? '' : 'catalog-product-with-sticky'}`}>
      {previewNotice}
      <nav className="product-breadcrumbs" aria-label="Breadcrumb">
        <Link to={preview ? '/admin/products' : '/shop'}>{preview ? 'Admin products' : 'Shop'}</Link>
        {product.category && <><ChevronRight size={14} aria-hidden="true" /><Link to={preview ? `/admin/products?category=${encodeURIComponent(product.category.slug)}` : categoryHref(product.category)}>{product.category.name}</Link></>}
        <ChevronRight size={14} aria-hidden="true" /><span aria-current="page">{product.name}</span>
      </nav>
      <div className="product-detail-layout">
        <section className="product-gallery" aria-label="Product images">
          <div className="product-main-image" tabIndex={images.length > 1 ? 0 : undefined} aria-label={images.length > 1 ? 'Product image gallery. Use left and right arrow keys to switch images.' : undefined}
            onKeyDown={event => { if (images.length > 1 && ['ArrowLeft', 'ArrowRight'].includes(event.key)) { event.preventDefault(); changeImage(activeImage + (event.key === 'ArrowRight' ? 1 : -1)); } }}
            onPointerDown={event => { if (event.pointerType !== 'mouse' && !event.target.closest('button')) imageSwipe.current = { id: event.pointerId, x: event.clientX, y: event.clientY }; }}
            onPointerCancel={() => { imageSwipe.current = null; }}
            onPointerUp={event => { const start = imageSwipe.current; imageSwipe.current = null; if (!start || start.id !== event.pointerId || images.length < 2) return; const dx = event.clientX - start.x, dy = event.clientY - start.y; if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.5) changeImage(activeImage + (dx < 0 ? 1 : -1)); }}>
            {selectedImage?.url && !failedImages.includes(selectedImage.url) ? <CatalogImage responsive={product.galleryResponsive?.[selectedImage.url] || (selectedImage.isMain ? product.mainImageResponsive : null)} sizes={productPrimaryImageSizes} src={selectedImage.url} alt={`${product.name}${activeImage ? `, image ${activeImage + 1}` : ''}`} width="900" height="900" loading="eager" fetchPriority={selectedImage.isMain || !product.mainImageUrl && activeImage === 0 ? 'high' : 'auto'} decoding="async" onError={() => setFailedImages((previous) => [...previous, selectedImage.url])} />
              : <span className="catalog-image-placeholder">{preview ? selectedImage ? `${selectedImage.isMain ? 'Main image · ' : ''}Image ${selectedImage.position} · Media not configured` : 'No image references recorded' : 'Image coming soon'}</span>}
            {selectedImage?.url && !failedImages.includes(selectedImage.url) && <button type="button" className="product-image-inspect" onClick={() => setInspection(true)}>View full image</button>}
            {!preview && !enquiryRequired && product.bestSeller === true && <span className="product-image-badge">Best Seller</span>}
            {images.length > 1 && <><button type="button" className="product-gallery-arrow is-previous" aria-label="Previous product image" onClick={() => changeImage(activeImage - 1)}><ChevronLeft size={22} aria-hidden="true"/></button><button type="button" className="product-gallery-arrow is-next" aria-label="Next product image" onClick={() => changeImage(activeImage + 1)}><ChevronRight size={22} aria-hidden="true"/></button></>}
          </div>
          {images.length > 1 && <div ref={thumbnailStrip} className="product-thumbnails" aria-label="Choose product image">
            {images.map((image, index) => <button key={image.position} type="button" className={activeImage === index ? 'is-active' : ''} aria-label={`View image ${image.position}${preview && image.isMain ? ' (main)' : ''}`} aria-pressed={activeImage === index} onClick={() => changeImage(index)}>{image.url ? <CatalogImage defer responsive={product.galleryResponsive?.[image.url]} sizes="72px" src={image.url} alt="" width="72" height="72" loading="lazy" decoding="async" /> : <span className="product-preview-thumbnail">Image {image.position}{image.isMain && <small>Main</small>}</span>}</button>)}
          </div>}
        </section>
        <section className="product-summary" aria-labelledby="product-title">
          {product.category?.name && <p className="catalog-eyebrow">{product.category.name}</p>}
          <ProductHeading id="product-title">{product.name}</ProductHeading>
          <p className="catalog-price product-price"><span>{displayPrice}</span></p>
          <p className={`product-stock-status ${orderingAvailable ? '' : 'is-unavailable'}`}>{preview ? 'Preview only · Ordering disabled' : outOfStock ? 'Out of Stock' : enquiryRequired ? approvedPrice ? 'Online purchase unavailable · Enquire on WhatsApp' : 'Price and availability on request' : orderingAvailable ? (variant?.inventory || product.inventory)?.mode === 'made_to_order' ? 'Made by Request' : 'Available' : 'Currently unavailable'}</p>
          {product.shortDescription && <p className="product-intro">{product.shortDescription}</p>}
          <form ref={purchaseRef} className="product-purchase-section" aria-label="Product options" onSubmit={addProduct} noValidate aria-busy={adding}>
            {variants.length > 0 && <div className="commerce-field"><label htmlFor={variantId}>Choose size / color</label>
              <Select id={variantId} value={variantKey} disabled={adding || uncertain || photoBusy} {...fieldErrorProps(variantId, fieldErrors.variant)} required onChange={(event) => {
                const nextKey = event.target.value;
                const nextVariant = variants.find((item) => item.key === nextKey);
                setVariantKey(nextKey);
                setQuantity((current) => Math.min(current, quantityLimit(nextVariant?.inventory || product.inventory)));
              }}>
                <option value="">Choose an option</option>
                {variants.map((item) => <option key={item.key} value={item.key}>{variantLabel(item)}{!preview && item.orderingAvailable === false ? ' — Sold Out' : ''}</option>)}
              </Select>
              <FieldError id={variantId}>{fieldErrors.variant}</FieldError>
            </div>}
            {!photoEditId && !requiresPersonalization && personalizationFields.length > 0 && <fieldset className="product-personalization"><legend>Personalize your gift</legend><p>Text personalization is free.</p><ConfiguredFields fields={personalizationFields} values={personalization} onChange={setPersonalization} errors={fieldErrors} disabled={preview || adding || uncertain || photoBusy || enquiryRequired} /></fieldset>}
            {!preview && !photoEditId && <SignatureExtras configuration={product.signatureAddOns} hostId={product._id} hostQuantity={quantity} selected={extras} selectedItems={extrasChoices} onChange={acceptExtras} disabled={adding || uncertain}/>}
            {orderingAvailable && extras.length > 0 && <p className="product-estimate" aria-live="polite">{extras.some(row => row.priceState === 'pending') ? 'Confirmed items estimate' : 'Estimated total'} <strong>{formatCatalogPrice((price + extrasAmount(extraItems, extras)) * quantity)}</strong></p>}
            <div className="product-quantity-row">
              <label htmlFor={quantityId}>Quantity</label>
              <div className="product-quantity-controls">
                <button type="button" aria-label="Decrease quantity" disabled={adding || uncertain || photoBusy || quantity <= 1 || !orderingAvailable} onClick={() => changeQuantity(quantity - 1)}><Minus size={16} /></button>
                <input id={quantityId} type="number" inputMode="numeric" min="1" max={maximumQuantity} step="1" value={quantity} disabled={adding || uncertain || photoBusy || !orderingAvailable} onChange={(event) => changeQuantity(Math.floor(Number(event.target.value)))} />
                <button type="button" aria-label="Increase quantity" disabled={adding || uncertain || photoBusy || quantity >= maximumQuantity || !orderingAvailable} onClick={() => changeQuantity(quantity + 1)}><Plus size={16} /></button>
              </div>
            </div>
            {requiresPersonalization && !enquiryRequired && !preview && <>
              <button type="button" className={complete ? 'catalog-secondary-button product-customize-button' : 'button button-dark product-purchase-button'} disabled={adding || uncertain || !orderingAvailable} onClick={() => setCustomizing(true)}>{complete ? 'Edit' : 'Customize This'}</button>
              {complete && <><p className="commerce-muted">Your personalization is ready. Photos are still private on this device until Add to Cart.</p><PersonalizationSummary values={personalization} definitions={personalizationFields} /></>}
            </>}
            {!preview && orderingAvailable && (product.personalization?.acceptCustomerPhotos === true || photoEditId) && <ProductPhotoPurchase product={product} variantKey={variant?.key || null} quantity={quantity} baseFields={personalizationFields} baseValues={personalization} addOns={extras} editId={photoEditId} onMode={setPhotoBuying} onBusy={setPhotoBusy} onHydrate={line => { setVariantKey(line.variantKey || ''); setQuantity(line.quantity); }}/>}
            {enquiryRequired ? <ProductWhatsApp className="button button-dark product-purchase-button" href={enquiryUrl} enquiry/>
              : !photoBuying && (!requiresPersonalization || complete || preview) && <button type="submit" className="button button-dark product-purchase-button" disabled={!orderingAvailable || adding || cart.pending || requiresPersonalization && !personalizationValid && !uncertain} aria-describedby="product-ordering-notice">{preview ? 'Ordering disabled' : adding ? 'Adding…' : uncertain ? 'Retry same Add to Cart' : orderingAvailable ? 'Add to Cart' : 'Out of Stock'}</button>}
            {!preview && !enquiryRequired && <ProductWhatsApp className="catalog-secondary-button product-whatsapp" href={enquiryUrl}/>}
            {uncertain && <p role="alert">The add response is unconfirmed. Retry the same request or review your cart before adding another item. Reloading clears this local retry; check the cart first.</p>}
            {addError && <p role="alert" className="error-text">{addError}</p>}
            {adding && <p className="upload-progress" role="status"><progress aria-label="Adding your gift"/>{uploadStatus || 'Preparing your item…'}</p>}
            <p id="product-ordering-notice" className="product-ordering-notice">{preview ? 'This authenticated preview does not publish the product or enable cart, checkout or customization.' : enquiryRequired ? approvedPrice ? 'Contact our team on WhatsApp about options and availability. Online purchase is unavailable for this selection.' : 'Contact our team on WhatsApp for the price, options and availability. Online purchase is unavailable for this selection.' : personalizationFields.some(field => field.type === 'image') ? 'Your selected photos stay on this device until you press Add to Cart.' : ''}</p>
            {canCustomize && !enquiryRequired && <Link className="catalog-secondary-button product-customize-button" to={`${productHref(product)}/customize`}>Customize This</Link>}
          </form>
          <div className="product-accordions">
            <details open><summary>Description</summary><div>
              <div className="product-description">{product.description || product.shortDescription || 'Ask the store for more about this gift.'}</div>
              {(product.sku || product.subcategory?.name) && <dl className="product-description-facts">
                {product.sku && <div><dt>SKU</dt><dd>{product.sku}</dd></div>}
                {product.subcategory?.name && <div><dt>Subcategory</dt><dd>{product.subcategory.name}</dd></div>}
              </dl>}
            </div></details>
            {(product.commercialCollection === 'signature' || product.contents?.length > 0) && <details>
              <summary>What&apos;s inside</summary>
              <div>{product.contents?.length ? <ul className="product-contents-list">{product.contents.map(({label,quantity},index) => <li key={index}>
                <span>{label}</span>{Number.isInteger(quantity) && quantity > 0 && <span className="product-content-quantity" aria-label={`Quantity ${quantity}`}>&times; {quantity}</span>}
              </li>)}</ul> : <p>The contents haven&apos;t been listed yet. Ask the store what&apos;s included.</p>}</div>
            </details>}
            <ProductDelivery/>
          </div>
        </section>
      </div>
      {inspection && selectedImage?.url && <CatalogDialog title={product.name} className="product-gallery-dialog" onClose={() => setInspection(false)}><img src={selectedImage.url} alt={product.name}/></CatalogDialog>}
      {customizing && <ProductPersonalizationDialog product={product} fields={personalizationFields} values={personalization} onChange={setPersonalization} onComplete={finishPersonalization} onClose={() => setCustomizing(false)} />}
      {!preview && <CustomerWords/>}
      {relatedProducts.length > 0 && <section className="product-related" aria-labelledby="product-related-heading"><h2 id="product-related-heading">You May Also Like</h2><div className="catalog-grid catalog-related-grid">{relatedProducts.slice(0, 4).map((item) => <ProductCard key={item._id} product={item} />)}</div></section>}
      {showSticky && <div className="product-sticky-bar" aria-label="Purchase options">
        <div><p>{product.name}</p><span>{displayPrice}</span></div>
        {enquiryRequired ? <ProductWhatsApp className="button button-dark" href={enquiryUrl} enquiry/>
          : orderingAvailable && requiresPersonalization ? <button type="button" className="button button-dark" disabled={adding || uncertain} onClick={() => complete ? focusOptions() : setCustomizing(true)}>{complete ? 'Review personalization' : 'Customize This'}</button>
          : orderingAvailable && product.requiresOptions ? <button type="button" className="button button-dark" onClick={focusOptions}>Choose Options</button>
          : <button type="button" className="button button-dark" disabled={!orderingAvailable || adding || photoBusy || cart.pending} onClick={() => purchaseRef.current.requestSubmit()}>{orderingAvailable ? 'Add to Cart' : 'Out of Stock'}</button>}
      </div>}
    </Container>
  );
}

export default function ProductPage() {
  const { slug } = useParams();
  const location = useLocation();
  const { checkoutEnabled } = useCart();
  const query = useQuery(productDetailQuery(slug));
  useEffect(() => { if (query.data?.tracking) emitTracking(query.data.tracking); }, [query.data]);
  const metadata = <ProductMetadata product={query.data?.product} loading={query.isLoading} error={Boolean(query.error)} checkoutEnabled={checkoutEnabled}/>;
  if (query.isLoading) return <main className="catalog-product-page catalog-route-opening">{metadata}<LoadingState kind="workspace" label="Loading product"/></main>;
  if (query.isError) return <main className="catalog-product-page">{metadata}<div className="catalog-state" role="alert"><h1>{query.error?.status === 404 ? 'Product not found' : 'We couldn’t load this product'}</h1><p>{query.error?.message || 'Please try again in a moment.'}</p><div className="catalog-state-actions"><Link className="catalog-secondary-button" to="/shop">Back to Shop</Link>{query.error?.status !== 404 && <button type="button" className="button button-dark" onClick={() => query.refetch()}>Try again</button>}</div></div></main>;
  if (!query.data?.product) return <main className="catalog-product-page">{metadata}<div className="catalog-state"><h1>Product not found</h1><Link className="catalog-secondary-button" to="/shop">Back to Shop</Link></div></main>;
  if (location.pathname !== productHref(query.data.product)) return <Navigate replace to={`${productHref(query.data.product)}${location.search}`} />;
  return <>{metadata}<ProductContent key={slug} product={query.data.product} relatedProducts={query.data.relatedProducts || query.data.product.relatedProducts || []}/></>;
}
