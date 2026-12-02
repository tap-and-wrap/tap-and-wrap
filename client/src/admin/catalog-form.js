import { productPersonalizationIssues } from '../../../shared/product-personalization.mjs';
export function catalogId(value) {
  if (typeof value === 'string') return value;
  return value?.id || value?._id || '';
}

export function priceInput(value) {
  if (value === null || value === undefined) return '';
  const amount = BigInt(value);
  return `${amount / 100n}.${String(amount % 100n).padStart(2, '0')}`;
}

export function parsePriceInput(value, label = 'Price') {
  const input = String(value).trim();
  if (!input) return null;
  if (!/^\d+(?:\.\d{1,2})?$/.test(input)) {
    throw priceValidationError(`${label} must be a non-negative EGP amount with up to two decimal places.`, label);
  }
  const [whole, fraction = ''] = input.split('.');
  const amount = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (amount > BigInt(Number.MAX_SAFE_INTEGER)) throw priceValidationError(`${label} is too large.`, label);
  return Number(amount);
}

function priceValidationError(message, label) {
  const error = new Error(message);
  const variant = /^Variant (\d+) price$/.exec(label);
  error.details = [{ field: variant ? `variants.${Number(variant[1]) - 1}.pricePiastres` : label === 'Compare-at price' ? 'compareAtPiastres' : 'pricePiastres', message }];
  return error;
}

export function integerInput(value, label) {
  const input = String(value).trim();
  if (!/^\d+$/.test(input) || !Number.isSafeInteger(Number(input))) {
    throw new Error(`${label} must be a non-negative whole number.`);
  }
  return Number(input);
}

function inventoryDraft(inventory = {}) {
  return {
    mode: inventory.mode || 'tracked',
    quantity: inventory.approved !== true || inventory.mode === 'made_to_order' ? '' : (inventory.quantity == null ? '' : String(inventory.quantity)),
    originalQuantity: inventory.quantity ?? 0,
    approved: inventory.approved === true,
    available: inventory.available !== false,
  };
}

export function inventoryChoice(inventory) {
  if (inventory.choice) return inventory.choice;
  if (inventory.available === false) return 'unavailable';
  return inventory.approved ? inventory.mode : 'unconfirmed';
}

export function selectInventoryAvailability(inventory, choice) {
  if (choice === 'made_to_order') return { ...inventory, choice, mode: 'made_to_order', quantity: '', approved: true, available: true };
  if (choice === 'tracked') return { ...inventory, choice, mode: 'tracked', quantity: '', approved: false, available: true };
  if (choice === 'unavailable') return { ...inventory, choice, available: false };
  return { ...inventory, choice: 'unconfirmed', approved: false, available: false };
}

export function createProductDraft(product = {}) {
  return {
    commercialCollection:product.commercialCollection || 'other',
    occasionSlugs:product.occasionSlugs || [], recipientText:(product.recipientTags || []).join('\n'),
    contents:product.contents || [], shortDescription:product.shortDescription || '',
    addOnMode: product.addOnMode || ((product.addOnProductIds?.length || product.addOnComponentIds?.length) ? 'custom' : 'inherit'),
    addOnMaxPerBox: product.addOnMaxPerBox ?? '',
    addOnEligible:product.addOnEligible === true, addOnProductIds:product.addOnProductIds || [], addOnComponentIds:product.addOnComponentIds || [],
    giftingEdits:[],
    personalization: structuredClone(product.personalization || { fields: [] }),
    personalizationEdited: false,
    optionStructure: product.purchaseSetup?.options || (product.variants?.length ? 'variants' : 'single'),
    name: product.name || '',
    slug: product.slug || '',
    description: product.description || '',
    categoryId: catalogId(product.categoryId || product.category),
    subcategoryId: catalogId(product.subcategoryId || product.subcategory),
    price: priceInput(product.pricePiastres),
    compareAt: priceInput(product.compareAtPiastres),
    priceApproved: product.priceApproved === true,
    sku: product.sku || '',
    status: product.status || 'draft',
    visibility: product.visibility || 'hidden',
    inventory: inventoryDraft(product.inventory),
    galleryKeys: [...(product.galleryKeys || [])],
    variants: (product.variants || []).map((variant) => ({
      key: variant.key || '',
      sku: variant.sku || '',
      attributes: (variant.attributes || []).map((attribute) => ({ name: attribute.name, value: attribute.value })),
      price: priceInput(variant.pricePiastres),
      priceApproved: variant.priceApproved === true,
      inventory: inventoryDraft(variant.inventory),
    })),
    reviewRequired: product.reviewRequired === true,
    featured: product.featured === true,
    bestSeller: product.bestSeller === true,
    featuredOrder: String(product.featuredOrder ?? 0),
    bestSellerOrder: String(product.bestSellerOrder ?? 0),
  };
}

function inventoryPayload(inventory, label) {
  return {
    mode: inventory.mode,
    quantity: inventory.mode === 'made_to_order' ? null : !inventory.approved && inventory.quantity === '' ? inventory.originalQuantity ?? 0 : integerInput(inventory.quantity, `${label} quantity`),
    approved: inventory.approved,
    available: inventory.available,
  };
}

export function createProductPayload(draft, original) {
  const gifting = Object.fromEntries((draft.giftingEdits || []).map(key => {
      if (key === 'recipientText') return ['recipientTags',draft.recipientText.split('\n').map(s => s.trim()).filter(Boolean)];
      if (key === 'addOnMaxPerBox') return [key, draft.addOnMaxPerBox === '' ? null : Number(draft.addOnMaxPerBox)];
      if (key === 'contents') return [key,draft.contents.map(({label,quantity}) => ({label:label.trim(),quantity:quantity === '' || quantity == null ? null : Number(quantity)}))];
      return [key,draft[key]];
    }));
  if (original && draft.giftingEdits?.length) {
    const initial = createProductDraft(original);
    const edited = new Set(['giftingEdits', ...draft.giftingEdits]);
    const onlyGifting = Object.keys(initial).every(key => edited.has(key) || JSON.stringify(initial[key]) === JSON.stringify(draft[key]));
    if (onlyGifting) return gifting;
  }
  const issues = productPersonalizationIssues(draft.personalization);
  if (draft.personalizationEdited && issues.length) {
    const error = new Error(issues[0]); error.details = [{ field: 'personalization.requiredBeforePurchase', message: issues[0] }]; throw error;
  }
  const galleryKeys = draft.galleryKeys.map((value) => value.trim()).filter(Boolean);
  if (galleryKeys.length > 23) throw new Error('A product can have at most 23 image references.');
  if (new Set(galleryKeys).size !== galleryKeys.length) throw new Error('Image references must be unique.');
  const pricePiastres = parsePriceInput(draft.price);
  const compareAtPiastres = parsePriceInput(draft.compareAt, 'Compare-at price');
  if (draft.priceApproved && (!Number.isSafeInteger(pricePiastres) || pricePiastres <= 0)) throw priceValidationError('Enter a confirmed price above zero.', 'Price');
  if (compareAtPiastres !== null && pricePiastres !== null && compareAtPiastres < pricePiastres) {
    throw priceValidationError('Compare-at price must be at least the product price.', 'Compare-at price');
  }
  return {
    ...gifting,
    ...(draft.personalizationEdited ? { personalization: Object.fromEntries(Object.entries(draft.personalization).filter(([key]) => !['photoSpacesVersion','customerPhotosVersion'].includes(key))) } : {}),
    ownerWorkflow: true,
    optionStructure: draft.optionStructure,
    name: draft.name.trim(),
    slug: draft.slug.trim(),
    description: draft.description,
    categoryId: draft.categoryId,
    subcategoryId: draft.subcategoryId || null,
    pricePiastres,
    compareAtPiastres: pricePiastres > 0 ? compareAtPiastres : null,
    priceApproved: draft.priceApproved,
    sku: draft.sku.trim(),
    status: draft.status,
    visibility: draft.visibility,
    inventory: inventoryPayload(draft.inventory, 'Product'),
    mainImageKey: galleryKeys[0] || null,
    galleryKeys,
    variants: draft.variants.map((variant, index) => {
      const variantPrice = parsePriceInput(variant.price, `Variant ${index + 1} price`);
      if (variant.priceApproved && (!Number.isSafeInteger(variantPrice) || variantPrice <= 0)) throw new Error(`Enter a confirmed price above zero for variant ${index + 1}.`);
      return {
        key: variant.key.trim(),
        sku: variant.sku.trim(),
        attributes: variant.attributes.map(({ name, value }) => ({ name: name.trim(), value: value.trim() })),
        pricePiastres: variantPrice,
        priceApproved: variant.priceApproved,
        inventory: inventoryPayload(variant.inventory, `Variant ${index + 1}`),
      };
    }),
    reviewRequired: draft.reviewRequired,
    featured: draft.featured,
    bestSeller: draft.bestSeller,
    featuredOrder: integerInput(draft.featuredOrder, 'Featured order'),
    bestSellerOrder: integerInput(draft.bestSellerOrder, 'Best Seller order'),
  };
}

export function adminErrorMessage(error) {
  const status = error?.status || error?.response?.status;
  if (status === 503) return 'The catalog service is temporarily unavailable. Try again shortly.';
  if (status === 401) return 'Your session has expired. Sign in again before saving.';
  if (status === 403) return 'Administrator permission is required for this action.';
  return error?.response?.data?.error?.message || error?.message || 'The request could not be completed. Please try again.';
}

export function slugFromName(name) {
  return name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
