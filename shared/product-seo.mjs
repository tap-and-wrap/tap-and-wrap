import { productHref } from './product-paths.mjs';
export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// Monotonic write fences prevent hide/unhide (or category withdrawal/reopening)
// from reviving a former SEO publication whose visible content happens to match.
export function productRoutingVersion(product) {
  const revision = value => {
    if (value?.__v == null) return 0; // Explicit legacy missing-version convention.
    if (!Number.isSafeInteger(value.__v) || value.__v < 0) throw new Error('Invalid product routing revision');
    return value.__v;
  };
  return JSON.stringify([String(product._id), revision(product), String(product.categoryId?._id || ''), revision(product.categoryId), product.subcategoryId ? String(product.subcategoryId._id) : null, revision(product.subcategoryId)]);
}
export function cleanText(value, maximum = 160) {
  if (typeof value !== 'string') return '';
  const withoutControls = [...value].map((character) => character.codePointAt(0) < 32 || character.codePointAt(0) === 127 ? ' ' : character).join('');
  return [...withoutControls.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()].slice(0, maximum).join('');
}

export function publicImageUrl(value, allowedOrigins) {
  if (!value || typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return null;
    if (allowedOrigins && !allowedOrigins.includes(url.origin)) return null;
    if (/(?:^|\/)(?:private|temporary|payment-proofs|proofs|personalization|artwork)(?:\/|$)/i.test(url.pathname)) return null;
    return url.href;
  } catch { return null; }
}

export const productPrimaryImageSizes = '(min-width: 1400px) 640px, (min-width: 900px) 47vw, 94vw';

// Accept only a bounded public image set with the original as its widest source.
export function publicPrimaryImageSet(product, allowedOrigins) {
  const image = product?.mainImageResponsive;
  const original = publicImageUrl(product?.mainImageUrl, allowedOrigins);
  if (!image || !original || ![image.width, image.height].every(value => Number.isInteger(value) && value > 0 && value <= 12000)
    || !Array.isArray(image.sources) || image.sources.length < 2 || image.sources.length > 4) return null;
  const origin = new URL(original).origin;
  const sources = image.sources.map(source => ({ url: publicImageUrl(source?.url, [origin]), width: source?.width }));
  if (sources.at(-1).url !== original || sources.at(-1).width !== image.width
    || !sources.every(({ url, width }, index) => url && url.length <= 2048 && !/[\s,]/.test(url)
      && (!index || width > sources[index - 1].width)
      && (index === sources.length - 1 || ([400, 800, 1200].includes(width) && url !== original)))
    || new Set(sources.map(source => source.url)).size !== sources.length) return null;
  return { width: image.width, height: image.height, sources };
}

export function seoGiftingFields(product) {
  const contents = Array.isArray(product?.contents) ? product.contents.slice(0, 40).flatMap(entry => {
    const label = cleanText(entry?.label, 80);
    const quantity = entry?.quantity;
    return label ? [{ label, quantity: Number.isInteger(quantity) && quantity > 0 && quantity <= 999 ? quantity : null }] : [];
  }) : [];
  const occasionSlugs = Array.isArray(product?.occasionSlugs) ? [...new Set(product.occasionSlugs.filter(value => typeof value === 'string' && value.length <= 100 && SLUG.test(value)))].sort().slice(0, 100) : [];
  return { commercialCollection: product?.commercialCollection === 'signature' ? 'signature' : 'other',
    shortDescription: cleanText(product?.shortDescription, 260), contents, occasionSlugs };
}

export function productSeoSignature(product) {
  const responsive = publicPrimaryImageSet(product);
  const category = (value) => value ? { id: String(value._id || ''), name: cleanText(value.name, 160), slug: SLUG.test(value.slug || '') ? value.slug : null } : null;
  const mode = (value) => ['tracked', 'made_to_order'].includes(value?.inventoryMode || value?.inventory?.mode) ? value.inventoryMode || value.inventory.mode : null;
  const price = (value) => Number.isSafeInteger(value) && value >= 0 ? value : null;
  return JSON.stringify({ ...seoGiftingFields(product), ...(responsive && { responsive }), publicPath: product?.slug ? productHref(product) : null, name: cleanText(product?.name, 160), slug: SLUG.test(product?.slug || '') ? product.slug : null, description: cleanText(product?.description, 10000), category: category(product?.category), subcategory: category(product?.subcategory), image: publicImageUrl(product?.mainImageUrl), price: price(product?.pricePiastres), compareAt: Number.isSafeInteger(product?.compareAtPiastres) && product.compareAtPiastres > product?.pricePiastres ? product.compareAtPiastres : null, orderingAvailable: product?.orderingAvailable === true, inventoryMode: mode(product), variants: (product?.variants || []).map((variant) => ({ price: price(variant.pricePiastres), orderingAvailable: product?.orderingAvailable === true && variant.orderingAvailable === true, inventoryMode: mode(variant) })) });
}

