import { publicSignatureAddOns } from '../commerce/signature-add-ons.js';
import { collectionFilter, commercialCollection, withdrawnIdentity } from './commercial-collection.js';
import { validateGiftingReferences, visibleOccasion } from './gifting.js';
import { mergeInventory } from './inventory-input.js';
import { productBusinessState } from '../../../shared/product-business-state.mjs';
import { productRoutingVersion } from '../../../shared/product-seo.mjs';
import { attachProductPaths, productIdentityFilter, reserveProductAddresses } from './product-addresses.js';
import { categoryPublicPaths } from '../../../shared/category-paths.mjs';
import { validateMediaReferences } from './media.js';
import { Product } from '../models/Product.js';
import { Order } from '../models/Order.js';
import { Category } from '../models/Category.js';
import { ComponentOption } from '../models/ComponentOption.js';
import { publicProductFilter, displayProductFilter, approvedProductPriceFilter, orderableProductStockFilter, soldOutProductStockFilter } from './product-policy.js';
import { mediaUrlForKey, publicProductCard, publicProductDetail, productCanOrder } from './public-presentation.js';
import { adminProductPreviewPresentation, isAdminPreviewEnabled, stagingProductPresentation, isStagingPreviewEnabled } from './staging-preview.js';
import { env } from '../config/env.js';
import { ownerProductInput } from './owner-workflow.js';
import { assertDatabaseWriteAllowed } from '../config/database-safety.js';
import { adminRevision, assertExpectedRevision, prepareAdminRevision, revisionOf } from '../utils/admin-revision.js';
import { recordAdminAudit } from '../commerce/audit.js';
import { validateCatalogCategoryReferences, fenceCategoryRelation } from './category-integrity.js';

const QUERY_TIMEOUT_MS = 3000;
const LIST_FIELDS = '_id name slug visibility categoryId subcategoryId mainImageKey pricePiastres compareAtPiastres priceApproved sku inventory.mode inventory.available inventory.quantity inventory.approved featured featuredOrder bestSeller bestSellerOrder createdAt';
const GIFT_FIELDS = 'commercialCollection catalogSource.mainCategory catalogSource.subcategory externalCatalogId shortDescription contents recipientTags';
const PUBLIC_LIST_FIELDS = `${GIFT_FIELDS} purchaseSetup ${LIST_FIELDS} status published reviewRequired variants.inventory variants.pricePiastres variants.priceApproved personalization.fields personalization.photoSpaces personalization.acceptCustomerPhotos personalization.requiredBeforePurchase personalization.optionalTextEnabled customization.enabled`;
const ADMIN_LIST_FIELDS = `occasionSlugs addOnEligible ${LIST_FIELDS} __v externalCatalogId catalogRole status published priceApproved inventory.quantity inventory.approved reviewRequired updatedAt`;
// Never mix a parent and its dotted child in a MongoDB projection (Path collision).
const PUBLIC_DETAIL_FIELDS = `${GIFT_FIELDS} occasionSlugs addOnMode addOnMaxPerBox addOnProductIds addOnComponentIds purchaseSetup ${LIST_FIELDS} status published reviewRequired description galleryKeys variants personalization customization updatedAt`;
const ADMIN_DETAIL_FIELDS = `catalogSource commercialCollection occasionSlugs recipientTags shortDescription contents addOnMode addOnMaxPerBox addOnEligible addOnProductIds addOnComponentIds purchaseSetup ${ADMIN_LIST_FIELDS} productEngraving productEngravingRevision description galleryKeys variants personalization customization engravingRequest merchantReviewNotes reviewReasons variantSourceNotes catalogConfidence`;
const CATEGORY_FIELDS = '_id name slug parentId imageKey active featured order createdAt updatedAt __v';
const SORTS = {
  featured: { featured: -1, featuredOrder: 1, createdAt: -1, _id: -1 },
  best_sellers: { bestSeller: -1, bestSellerOrder: 1, createdAt: -1, _id: -1 },
  newest: { createdAt: -1, _id: -1 },
  price_asc: { pricePiastres: 1, _id: 1 },
  price_desc: { pricePiastres: -1, _id: -1 },
  name_asc: { name: 1, _id: 1 },
  name_desc: { name: -1, _id: -1 },
};

export function catalogError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function paginationFor(query) {
  const page = query.page ?? 1;
  const limit = Math.min(query.limit ?? 20, 20);
  return { page, limit, skip: (page - 1) * limit };
}

function paginationResult(pagination, total) {
  return { page: pagination.page, limit: pagination.limit, total, pages: Math.ceil(total / pagination.limit) };
}

function sameId(left, right) {
  return String(left ?? '') === String(right ?? '');
}

async function activeCategories() {
  const identities = await Category.find({}).select('_id parentId name slug active').lean().maxTimeMS(QUERY_TIMEOUT_MS);
  const publicPaths = categoryPublicPaths(identities);
  const graph = identities.filter(category => category.active);
  const main = graph.filter((category) => !category.parentId);
  const mainIds = main.map((category) => category._id);
  const rootIds = new Set(mainIds.map(String));
  const children = graph.filter((category) => category.parentId && rootIds.has(String(category.parentId)));
  const childGroups = mainIds.map((id) => ({ categoryId: id, subcategoryId: { $in: children.filter((child) => sameId(child.parentId, id)).map((child) => child._id) } }));
  return { mainIds, childIds: children.map((category) => category._id), childGroups, identities, publicPaths };
}

export async function visibleProductFilter(categories) {
  const { mainIds, childGroups } = categories ?? await activeCategories();
  return {
    $and: [
      displayProductFilter(),
      { $or: [{ categoryId: { $in: mainIds }, subcategoryId: null }, ...childGroups] },
    ],
  };
}

async function categoryFromSlug(slugValue, publicOnly = false) {
  const category = await Category.findOne({ slug: slugValue }).select('_id parentId active').lean().maxTimeMS(QUERY_TIMEOUT_MS);
  if (!category) throw catalogError(404, 'CATEGORY_NOT_FOUND', 'Category not found');
  if (publicOnly) {
    if (!category.active) throw catalogError(404, 'CATEGORY_NOT_FOUND', 'Category not found');
    if (category.parentId) {
      const parent = await Category.findOne({ _id: category.parentId, active: true, parentId: null }).select('_id').lean().maxTimeMS(QUERY_TIMEOUT_MS);
      if (!parent) throw catalogError(404, 'CATEGORY_NOT_FOUND', 'Category not found');
    }
  }
  return category;
}

async function filtersForQuery(query, admin) {
  const filters = {};
  if (query.q) filters.$text = { $search: query.q };
  for (const field of ['featured', 'bestSeller']) {
    if (query[field] !== undefined) filters[field] = query[field];
  }
  if (query.minPrice !== undefined && query.maxPrice !== undefined && query.minPrice > query.maxPrice) {
    throw catalogError(400, 'INVALID_PRICE_RANGE', 'Minimum price cannot exceed maximum price');
  }
  if (query.minPrice !== undefined || query.maxPrice !== undefined) {
    filters.pricePiastres = {};
    if (query.minPrice !== undefined) filters.pricePiastres.$gte = query.minPrice;
    if (query.maxPrice !== undefined) filters.pricePiastres.$lte = query.maxPrice;
  }
  if (query.availability) {
    const available = orderableProductStockFilter();
    // Browse-only records cannot satisfy the Available filter or masquerade as in-stock.
    const orderable = !admin ? { $and: [publicProductFilter(), available] } : available;
    filters.$and = query.availability === 'available' ? [orderable] : [soldOutProductStockFilter()];
  }
  if (!admin && (query.minPrice !== undefined || query.maxPrice !== undefined)) {
    filters.$and = [...(filters.$and || []), approvedProductPriceFilter()];
  }
  if (query.category) {
    const category = await categoryFromSlug(query.category, !admin);
    filters[category.parentId ? 'subcategoryId' : 'categoryId'] = category._id;
  }
  if (query.subcategory) {
    const category = await categoryFromSlug(query.subcategory, !admin);
    if (!category.parentId) throw catalogError(400, 'INVALID_SUBCATEGORY', 'The subcategory filter must identify a subcategory');
    if (filters.categoryId && !sameId(filters.categoryId, category.parentId)) {
      throw catalogError(400, 'INVALID_SUBCATEGORY', 'The subcategory does not belong to the selected category');
    }
    if (filters.subcategoryId && !sameId(filters.subcategoryId, category._id)) {
      throw catalogError(400, 'INVALID_SUBCATEGORY', 'Conflicting subcategory filters');
    }
    filters.subcategoryId = category._id;
  }
  if (admin) {
    if (query.visibility !== undefined) filters.visibility = query.visibility === 'unreviewed' ? { $exists: false } : query.visibility;
    for (const field of ['status', 'priceApproved', 'reviewRequired']) {
      if (query[field] !== undefined) filters[field] = query[field];
    }
    if (query.inventoryApproved !== undefined) filters['inventory.approved'] = query.inventoryApproved;
    if (query.inventoryMode !== undefined) filters['inventory.mode'] = query.inventoryMode;
    if (query.available !== undefined) filters['inventory.available'] = query.available;
  }
  if (query.collection) (filters.$and ??= []).push(collectionFilter(query.collection));
  if (query.occasion) {
    filters.occasionSlugs = query.occasion;
    if (!admin && !await visibleOccasion(query.occasion)) filters._id = { $in: [] };
  }
  if (query.recipient) filters.recipientTags = query.recipient;
  if (query.content) filters['contents.label'] = query.content;
  if (admin && query.addOnEligible !== undefined) filters.addOnEligible = query.addOnEligible;
  return filters;
}

// Stable pseudo-random discovery order. ObjectId counters are mixed twice instead of
// sorting by import time or doing a new $sample for every page request.
// A fixed order is essential to preserve unique products across page navigation.
const DISCOVERY_PRIME = 2147483647;
const DISCOVERY_MULTIPLIER = 48271;
function discoveryOrder() {
  const hex = { $toString: '$_id' };
  const counter = { $add: Array.from({ length: 6 }, (_, i) => ({
    $multiply: [{ $indexOfCP: ['0123456789abcdef', { $substrCP: [hex, 18 + i, 1] }] }, 16 ** (5 - i)],
  })) };
  const scrambled = { $mod: [{ $multiply: [
    { $mod: [{ $multiply: [counter, DISCOVERY_MULTIPLIER] }, DISCOVERY_PRIME] },
    DISCOVERY_MULTIPLIER,
  ] }, DISCOVERY_PRIME] };
  return scrambled;
}

export async function listProducts(query, { admin = false } = {}) {
  const pagination = paginationFor(query);
  const filters = await filtersForQuery(query, admin);
  const graph = admin ? null : await activeCategories();
  const visibility = admin ? null : await visibleProductFilter(graph);
  const filter = admin ? filters : { $and: [visibility, filters] };
  const { pricePiastres: _priceBounds, ...rangeFilters } = filters;
  const rangeFilter = admin ? { $and: [rangeFilters, { pricePiastres: { $type: 'number' } }] } : { $and: [visibility, rangeFilters, approvedProductPriceFilter()] };
  const priceSort = !admin && ['price_asc', 'price_desc'].includes(query.sort);
  const discoverySort = !admin && !query.collection && ['discovery', 'featured'].includes(query.sort ?? 'featured') && !query.q && !query.category && !query.subcategory && !query.availability
    && query.minPrice === undefined && query.maxPrice === undefined && query.featured === undefined && query.bestSeller === undefined;
  const projection = Object.fromEntries(PUBLIC_LIST_FIELDS.split(' ').map(field => [field, 1]));
  const stages = discoverySort ? [
    { $match: filter }, { $project: projection },
    { $addFields: { _discoveryOrder: discoveryOrder() } },
    // Spread each category's first choices through the opening pages. Per-item
    // jitter varies the sequence without random sampling or page-local ranking.
    { $setWindowFields: { partitionBy: { $ifNull: ['$subcategoryId', '$categoryId'] }, sortBy: { _discoveryOrder: 1 }, output: { _categoryRank: { $rank: {} } } } },
    { $addFields: { _mixedOrder: { $add: [{ $multiply: ['$_categoryRank', .6] }, { $divide: ['$_discoveryOrder', DISCOVERY_PRIME] }] }, _ownerFeatured: { $cond: [{ $or: [{ $eq: ['$featured', true] }, { $eq: ['$bestSeller', true] }] }, 1, 0] } } },
    { $sort: { _ownerFeatured: -1, featuredOrder: 1, bestSellerOrder: 1, _mixedOrder: 1, _id: 1 } },
    { $skip: pagination.skip }, { $limit: pagination.limit },
    { $unset: ['_discoveryOrder', '_categoryRank', '_mixedOrder', '_ownerFeatured'] },
  ] : priceSort ? [
{ $match: filter },
    { $addFields: { _confirmedPrice: { $cond: [{ $gt: ['$pricePiastres', 0] }, '$pricePiastres', null] } } },
    { $addFields: { _hasPrice: { $ne: ['$_confirmedPrice', null] } } },
    { $sort: { _hasPrice: -1, _confirmedPrice: query.sort === 'price_asc' ? 1 : -1, _id: 1 } },
    { $skip: pagination.skip }, { $limit: pagination.limit },
    { $project: Object.fromEntries(PUBLIC_LIST_FIELDS.split(' ').map(field => [field, 1])) },
  ] : null;
  const productsQuery = stages ? Product.aggregate(stages).option({ maxTimeMS: QUERY_TIMEOUT_MS })
    .then(products => Product.populate(products, [{ path: 'categoryId', select: 'name slug active' }, { path: 'subcategoryId', select: 'name slug active' }]))
    : Product.find(filter).select(admin ? `${ADMIN_LIST_FIELDS} purchaseSetup variants.inventory variants.priceApproved variants.pricePiastres personalization` : PUBLIC_LIST_FIELDS)
      .populate(admin ? [] : [{ path: 'categoryId', select: 'name slug active' }, { path: 'subcategoryId', select: 'name slug active' }])
      .sort(!admin && query.collection && (!query.sort || query.sort === 'featured') ? {featured:-1,bestSeller:-1,featuredOrder:1,bestSellerOrder:1,_id:1} : SORTS[query.sort === 'discovery' ? 'featured' : query.sort ?? 'newest']).skip(pagination.skip).limit(pagination.limit).lean().maxTimeMS(QUERY_TIMEOUT_MS);
  const [products, total, priceRanges] = await Promise.all([
    productsQuery,
    Product.countDocuments(filter).maxTimeMS(QUERY_TIMEOUT_MS),
    query.includePriceRange === false ? Promise.resolve(null) : Product.aggregate([{ $match: rangeFilter }, { $group: { _id: null, min: { $min: '$pricePiastres' }, max: { $max: '$pricePiastres' } } }])
      .option({ maxTimeMS: QUERY_TIMEOUT_MS }),
  ]);
  const enquiryCategories = admin ? await activeCategories() : null;
  const categoryVisible = product => enquiryCategories !== null && (
    product.subcategoryId == null
      ? enquiryCategories.mainIds.some(id => sameId(id, product.categoryId))
      : enquiryCategories.childGroups.some(group => sameId(group.categoryId, product.categoryId) && group.subcategoryId.$in.some(id => sameId(id, product.subcategoryId)))
  );
  return {
    products: admin ? products.map(product => { const { variants, personalization: _personalization, purchaseSetup: _purchaseSetup, ...summary } = product; const orderingAvailable = categoryVisible(product) && productCanOrder(product); return { ...adminRevision(summary), businessState: productBusinessState(product).state, published: product.visibility === 'public' && categoryVisible(product), hasVariants: Boolean(variants?.length), orderingAvailable, listedForEnquiry: categoryVisible(product) && product.visibility === 'public' && !orderingAvailable }; }) : await attachProductPaths(products.map(publicProductCard)),
    pagination: paginationResult(pagination, total),
    ...(priceRanges === null ? {} : { priceRange: { min: priceRanges[0]?.min ?? null, max: priceRanges[0]?.max ?? null } }),
  };
}

export async function giftFacets() {
  const visible = await visibleProductFilter();
  const values = async field => Product.aggregate([
    {$match: visible}, {$unwind: '$' + field.split('.')[0]}, {$group:{_id:'$' + field}},
    {$match:{_id:{$type:'string',$ne:''}}}, {$sort:{_id:1}},
  ]).option({maxTimeMS:QUERY_TIMEOUT_MS}).then(rows => rows.map(row => row._id));
  const [recipients, contents] = await Promise.all([values('recipientTags'), values('contents.label')]);
  return { recipients, contents };
}
export async function getPublicProduct(slugValue, { includeRelated = true, includeRoutingVersion = false, includeSignatureAddOns = true } = {}) {
  const graph = await activeCategories();
  const visibility = await visibleProductFilter(graph);
  const product = await Product.findOne({ $and: [visibility, await productIdentityFilter(slugValue)] })
    .select(`${PUBLIC_DETAIL_FIELDS} __v`)
    .populate([{ path: 'categoryId', select: 'name slug active __v' }, { path: 'subcategoryId', select: 'name slug active __v' }])
    .lean().maxTimeMS(QUERY_TIMEOUT_MS);
  if (!product) throw catalogError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
  const related = includeRelated ? await Product.find({ $and: [visibility, { categoryId: product.categoryId._id, _id: { $ne: product._id } }] })
    .select(PUBLIC_LIST_FIELDS).sort(SORTS.featured).limit(4)
    .populate([{ path: 'categoryId', select: 'name slug active' }, { path: 'subcategoryId', select: 'name slug active' }])
    .lean().maxTimeMS(QUERY_TIMEOUT_MS) : [];
  const detail = publicProductDetail(product);
  for (const key of ['category', 'subcategory']) if (detail[key]) detail[key].publicPath = graph.publicPaths.get(String(detail[key]._id));
  return { ...(await attachProductPaths([detail]))[0], ...(includeSignatureAddOns && detail.commercialCollection === 'signature' ? { signatureAddOns: await publicSignatureAddOns(product) } : {}), ...(includeRoutingVersion ? { routingVersion: productRoutingVersion(product) } : {}), relatedProducts: await attachProductPaths(related.map(publicProductCard)) };
}

export async function getAdminProduct(id, { session } = {}) {
  const product = await Product.findById(id).select(ADMIN_DETAIL_FIELDS).session(session || null).lean().maxTimeMS(QUERY_TIMEOUT_MS);
  if (!product) throw catalogError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
  const choices = product.addOnProductIds?.length ? await Product.find({_id:{$in:product.addOnProductIds}}).select('name').session(session || null).lean().maxTimeMS(QUERY_TIMEOUT_MS) : [];
  return { ...adminRevision(product), addOnProductNames:Object.fromEntries(choices.map(item => [String(item._id),item.name])), commercialCollection: commercialCollection(product) };
}

// Restore the existing production/staging authenticated admin preview contract.
// A previous catalog-browse patch accidentally dropped this named export.
export async function getAdminProductPreview(id) {
  if (!isAdminPreviewEnabled(Product.db)) throw catalogError(404, 'ADMIN_PREVIEW_UNAVAILABLE', 'The authenticated preview is unavailable for this database target.');
  const product = await Product.findById(id)
    .select(`${PUBLIC_DETAIL_FIELDS} externalCatalogId catalogRole status reviewRequired`)
    .populate([{ path: 'categoryId', select: 'name slug active' }, { path: 'subcategoryId', select: 'name slug active' }])
    .lean().maxTimeMS(QUERY_TIMEOUT_MS);
  if (!product) throw catalogError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
  return adminProductPreviewPresentation(product);
}

export async function getStagingProductPreview(id) {
  if (!isStagingPreviewEnabled(Product.db)) throw catalogError(404, 'STAGING_PREVIEW_UNAVAILABLE', 'Draft preview requires an explicitly enabled, validated staging database.');
  const product = await Product.findById(id)
    .select(`${PUBLIC_DETAIL_FIELDS} externalCatalogId catalogRole status reviewRequired`)
    .populate([{ path: 'categoryId', select: 'name slug active' }, { path: 'subcategoryId', select: 'name slug active' }])
    .lean().maxTimeMS(QUERY_TIMEOUT_MS);
  if (!product) throw catalogError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
  return stagingProductPresentation(product);
}

function normalizeVariants(current, next) {
  return next.map((variant) => {
    const previous = current?.find((entry) => entry.key === variant.key);
    const normalized = { ...variant };
    if (previous && variant.pricePiastres === previous.pricePiastres && variant.priceApproved === undefined) {
      normalized.priceApproved = previous.priceApproved;
    }
    if (previous) normalized.inventory = mergeInventory(previous.inventory, variant.inventory ?? {});
    else if (variant.inventory) normalized.inventory = mergeInventory(undefined, variant.inventory);
    return normalized;
  });
}

async function catalogAudit(actor, type, action, record, input, beforeRevision, session) {
  const fields = Object.keys(input).filter((key) => key !== 'expectedRevision');
  await recordAdminAudit(actor, { action: `catalog.${type}.${action}`, resourceType: type, resourceId: record._id,
    details: { revisionBefore: beforeRevision, revisionAfter: revisionOf(record), changedFields: fields.slice(0, 20), changedFieldCount: fields.length } }, { session });
}

async function catalogTransaction(work, attempt = 0) {
  const session = await Product.db.startSession();
  try {
    let result;
    // Every retry hydrates fresh documents inside work. Connection.transaction's
    // document-reset hook attempts to add __v to strict embedded schemas after
    // rollback; the driver transaction pattern used by commerce avoids that.
    await session.withTransaction(async () => { result = await work(session); });
    return result;
  } catch (error) {
    if (error.code === 11000 && /product_address_unique|product_canonical_unique/.test(error.message) && attempt < 5) return catalogTransaction(work, attempt + 1);
    if (error.code === 20) throw catalogError(503, 'TRANSACTIONS_REQUIRED', 'Catalog mutations require a transaction-capable database.');
    throw error;
  } finally { await session.endSession(); }
}

export async function createProduct(input, { actor } = {}) {
  if (input.productEngraving || input.engravingRequest?.enabled) throw catalogError(410, 'PRODUCT_ENGRAVING_RETIRED', 'Product engraving has been discontinued.');
  input = ownerProductInput(input);
  assertDatabaseWriteAllowed(Product.db, env);
  return catalogTransaction(async (session) => {
    await validateCatalogCategoryReferences(input.categoryId, input.subcategoryId, { session, fence: true });
    if (input.personalization?.acceptCustomerPhotos === true) input.personalization.customerPhotosVersion = 1;
    else if (input.personalization) delete input.personalization.customerPhotosVersion;
    if (input.personalization?.photoSpaces?.length) input.personalization.photoSpacesVersion = 1;
    else if (input.personalization) delete input.personalization.photoSpacesVersion;
    const product = new Product(input);
    await validateGiftingReferences(input, product._id, session);
    if (input.inventory) product.inventory = mergeInventory(undefined, input.inventory);
    if (input.variants) product.variants = normalizeVariants([], input.variants);
    assertDatabaseWriteAllowed(Product.db, env);
    await reserveProductAddresses(product, { session });
    await validateMediaReferences([product.mainImageKey, ...product.galleryKeys], { session });
    await product.save({ session });
    await catalogAudit(actor, 'product', 'created', product, input, null, session);
    return getAdminProduct(product._id, { session });
  });
}

export async function updateProductInventory(id, { inventory, expectedRevision }, { actor } = {}) {
  assertDatabaseWriteAllowed(Product.db, env);
  return catalogTransaction(async (session) => {
    const current = await Product.findById(id).session(session).lean().maxTimeMS(QUERY_TIMEOUT_MS);
    if (!current) throw catalogError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
    assertExpectedRevision(current, expectedRevision);
    const product = Product.hydrate(current);
    const next = mergeInventory(product.inventory, inventory);
    await validateCatalogCategoryReferences(product.categoryId, product.subcategoryId, { session });
    await validateMediaReferences([product.mainImageKey, ...product.galleryKeys], { session });
    product.inventory = next;
    await product.validate();

    if (current.inventory?.mode === 'tracked' && next.mode !== 'tracked') {
      const charge = { kind: 'pending_merchandise', 'merchandise.productId': String(id),
        'merchandise.variantKey': null, 'merchandise.inventoryMode': 'tracked' };
      // Checkout and reacquisition also write this product inside their
      // transaction. A concurrent hold wins the same product write fence.
      const reservation = await Order.exists({ $or: [
        { charges: { $elemMatch: { ...charge, 'reservation.state': 'held' } } },
        { fulfillmentState: { $nin: ['delivered', 'returned', 'cancelled', 'completed_with_changes'] },
          charges: { $elemMatch: { ...charge, 'reservation.state': 'committed' } } },
      ] }).session(session).maxTimeMS(QUERY_TIMEOUT_MS);
      if (reservation) throw catalogError(409, 'INVENTORY_RESERVED', 'Resolve the existing tracked inventory reservation before switching modes.');
    }

    // Hydration and validation above are in-memory only. A document save
    // would persist Mongoose defaults and recompute the legacy published field.
    const revisionFilter = current.__v === undefined ? { $exists: false } : current.__v;
    const result = await Product.updateOne({ _id: product._id, __v: revisionFilter }, {
      $set: { inventory: next, updatedAt: new Date() },
      $inc: { __v: 1, commerceRevision: 1 },
    }, { session, runValidators: true, timestamps: false, maxTimeMS: QUERY_TIMEOUT_MS });
    if (result.matchedCount !== 1) throw catalogError(409, 'EDIT_CONFLICT', 'This record changed. Reload it before saving.');
    await catalogAudit(actor, 'product', 'updated', { _id: product._id, __v: expectedRevision + 1 }, { inventory: next }, expectedRevision, session);
    return getAdminProduct(product._id, { session });
  });
}

export async function updateProduct(id, input, { actor } = {}) {
  if (input.productEngraving || input.engravingRequest?.enabled) throw catalogError(410, 'PRODUCT_ENGRAVING_RETIRED', 'Product engraving has been discontinued.');
  assertDatabaseWriteAllowed(Product.db, env);
  return catalogTransaction(async (session) => {
  const product = await Product.findById(id).session(session).maxTimeMS(QUERY_TIMEOUT_MS);
  if (!product) throw catalogError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
  await prepareAdminRevision(product, input.expectedRevision, { session });
  const beforeRevision = revisionOf(product);
  if (product.externalCatalogId === withdrawnIdentity && input.visibility === 'public') throw catalogError(400, 'WITHDRAWN_PRODUCT', 'This catalogue identity is permanently withdrawn.');
  await validateGiftingReferences(input, id, session);
  input = ownerProductInput(input, product);
  await validateCatalogCategoryReferences(input.categoryId ?? product.categoryId, input.subcategoryId !== undefined ? input.subcategoryId : product.subcategoryId,
    { session, fence: input.categoryId !== undefined || input.subcategoryId !== undefined });
  const { expectedRevision: _expectedRevision, ...patch } = input;
  if (input.pricePiastres !== undefined && input.pricePiastres !== product.pricePiastres && input.priceApproved === undefined) patch.priceApproved = false;
  if (input.compareAtPiastres !== undefined && input.compareAtPiastres !== product.compareAtPiastres && input.priceApproved === undefined) patch.priceApproved = false;
  if (input.inventory) patch.inventory = mergeInventory(product.inventory, input.inventory);
  if (input.variants) patch.variants = normalizeVariants(product.variants, input.variants);
  if (input.customization) patch.customization = { ...product.customization.toObject(), ...input.customization };
  await reserveProductAddresses(product, { session });
  if (Object.hasOwn(patch, 'productEngraving')) {
    patch.productEngravingRevision = Math.max(product.productEngravingRevision || 0, product.productEngraving?.version || 0) + 1;
    if (patch.productEngraving) {
      if (patch.productEngraving.mode !== 'text' && !(patch.galleryKeys || product.galleryKeys).includes(patch.productEngraving.imageKey)) throw catalogError(400, 'INVALID_ENGRAVING_SURFACE', 'Select a surface from this product gallery.');
      patch.productEngraving = { ...patch.productEngraving, version: patch.productEngravingRevision };
    }
  }
  if (patch.personalization) {
    const current = product.personalization?.toObject() || {};
    const spaces = patch.personalization.photoSpaces ?? current.photoSpaces;
    const changed = JSON.stringify(spaces || []) !== JSON.stringify(current.photoSpaces || []);
    patch.personalization = { ...current, ...patch.personalization, ...(spaces !== undefined ? { photoSpaces: spaces } : {}) };
    if (spaces?.length || current.photoSpacesVersion) patch.personalization.photoSpacesVersion = (current.photoSpacesVersion || 0) + (changed ? 1 : 0) || 1;
    else delete patch.personalization.photoSpacesVersion;
    if (patch.personalization.acceptCustomerPhotos === true || current.customerPhotosVersion) patch.personalization.customerPhotosVersion = (current.customerPhotosVersion || 0) + (Boolean(current.acceptCustomerPhotos) !== Boolean(patch.personalization.acceptCustomerPhotos) ? 1 : 0) || 1;
    else delete patch.personalization.customerPhotosVersion;
  }
  product.set(patch);
  assertDatabaseWriteAllowed(Product.db, env);
  await reserveProductAddresses(product, { session });
  await validateMediaReferences([product.mainImageKey, ...product.galleryKeys], { session });
  await product.save({ session });
  await catalogAudit(actor, 'product', 'updated', product, patch, beforeRevision, session);
  return getAdminProduct(product._id, { session });
  });
}

async function categoryCounts(categoryIds, admin, categories) {
  if (!categoryIds.length) return new Map();
  const relevant = { $or: [{ categoryId: { $in: categoryIds } }, { subcategoryId: { $in: categoryIds } }] };
  const filter = admin ? relevant : { $and: [await visibleProductFilter(categories), relevant] };
  const rows = await Product.aggregate([
    { $match: filter },
    { $project: { categories: ['$categoryId', '$subcategoryId'] } },
    { $unwind: '$categories' },
    { $match: { categories: { $in: categoryIds } } },
    { $group: { _id: '$categories', count: { $sum: 1 } } },
  ]).option({ maxTimeMS: QUERY_TIMEOUT_MS });
  return new Map(rows.map((row) => [String(row._id), row.count]));
}

export async function listCategories(query, { admin = false } = {}) {
  const pagination = paginationFor(query);
  const filter = {};
  let categoryVisibility;
  if (!admin) {
    categoryVisibility = await activeCategories();
    const { mainIds, childIds } = categoryVisibility;
    filter._id = { $in: [...mainIds, ...childIds] };
    filter.active = true;
  } else if (query.active !== undefined) filter.active = query.active;
  if (query.parent === 'root') filter.parentId = null;
  else if (query.parent) filter.parentId = (await categoryFromSlug(query.parent, !admin))._id;
  if (query.featured !== undefined) filter.featured = query.featured;
  if (admin && query.search) filter.name = { $regex: query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
  const [categories, total] = await Promise.all([
    Category.find(filter).select(CATEGORY_FIELDS).sort({ order: 1, name: 1, _id: 1 })
      .skip(pagination.skip).limit(pagination.limit).lean().maxTimeMS(QUERY_TIMEOUT_MS),
    Category.countDocuments(filter).maxTimeMS(QUERY_TIMEOUT_MS),
  ]);
  const counts = query.includeProductCounts === false ? null : await categoryCounts(categories.map((category) => category._id), admin, categoryVisibility);
  return {
    categories: categories.map((category) => {
      const { imageKey, __v: _revision, ...publicCategory } = category;
      return { ...(admin ? adminRevision(category) : { ...publicCategory, publicPath: categoryVisibility.publicPaths.get(String(category._id)), browseOnly: false, imageUrl: mediaUrlForKey(imageKey) }), ...(counts ? { productCount: counts.get(String(category._id)) ?? 0 } : {}) };
    }),
    pagination: paginationResult(pagination, total),
  };
}

export async function getPublicCategory(slugValue, childSegment) {
  const graph = await activeCategories();
  const pathname = `/categories/${slugValue}${childSegment ? `/${childSegment}` : ''}`;
  // Legacy identity wins; friendly children resolve only by their full path.
  const legacy = !childSegment && graph.identities.find(category => category.slug === slugValue);
  const identity = legacy || graph.identities.find(category => graph.publicPaths.get(String(category._id)) === pathname);
  if (!identity) throw catalogError(404, 'CATEGORY_NOT_FOUND', 'Category not found');
  const reference = await categoryFromSlug(identity.slug, true);
  const category = await Category.findOne({ _id: reference._id, active: true }).select(CATEGORY_FIELDS).lean().maxTimeMS(QUERY_TIMEOUT_MS);
  if (!category) throw catalogError(404, 'CATEGORY_NOT_FOUND', 'Category not found');
  const parent = category.parentId ? await Category.findOne({ _id: category.parentId, parentId: null, active: true }).select('_id name slug').lean().maxTimeMS(QUERY_TIMEOUT_MS) : null;
  if (category.parentId && !parent) throw catalogError(404, 'CATEGORY_NOT_FOUND', 'Category not found');
  const counts = await categoryCounts([category._id], false, graph);
  const { imageKey, __v: _revision, ...publicCategory } = category;
  return { ...publicCategory, publicPath: graph.publicPaths.get(String(category._id)), browseOnly: false, parent: parent ? { _id: String(parent._id), name: parent.name, slug: parent.slug, publicPath: graph.publicPaths.get(String(parent._id)) } : null, imageUrl: mediaUrlForKey(imageKey), productCount: counts.get(String(category._id)) || 0 };
}

export async function getAdminCategory(id) {
  const category = await Category.findById(id).select(CATEGORY_FIELDS).lean().maxTimeMS(QUERY_TIMEOUT_MS);
  if (!category) throw catalogError(404, 'CATEGORY_NOT_FOUND', 'Category not found');
  return adminRevision(category);
}

async function validateCategoryParent(parentId, id, session) {
  if (!parentId) return;
  if (id && sameId(parentId, id)) throw catalogError(400, 'INVALID_CATEGORY_PARENT', 'A category cannot be its own parent');
  const parent = await Category.findOne({ _id: parentId, parentId: null }).select('_id parentId').session(session).lean().maxTimeMS(QUERY_TIMEOUT_MS);
  if (!parent) throw catalogError(400, 'INVALID_CATEGORY_PARENT', 'Choose an existing main category as parent');
  await fenceCategoryRelation(parent, { session });
}

export async function createCategory(input, { actor } = {}) {
  assertDatabaseWriteAllowed(Category.db, env);
  return catalogTransaction(async (session) => {
    await validateCategoryParent(input.parentId, undefined, session);
    assertDatabaseWriteAllowed(Category.db, env);
    const category = new Category(input);
    await validateMediaReferences([category.imageKey], { session });
    await category.save({ session });
    await catalogAudit(actor, 'category', 'created', category, input, null, session);
    return adminRevision(await Category.findById(category._id).select(CATEGORY_FIELDS).session(session).lean().maxTimeMS(QUERY_TIMEOUT_MS));
  });
}

export async function updateCategory(id, input, { actor } = {}) {
  assertDatabaseWriteAllowed(Category.db, env);
  return catalogTransaction(async (session) => {
  const category = await Category.findById(id).session(session).maxTimeMS(QUERY_TIMEOUT_MS);
  if (!category) throw catalogError(404, 'CATEGORY_NOT_FOUND', 'Category not found');
  await prepareAdminRevision(category, input.expectedRevision, { session });
  const beforeRevision = revisionOf(category);
  if (input.parentId !== undefined && !sameId(input.parentId, category.parentId)) {
    await fenceCategoryRelation(category, { session });
    await validateCategoryParent(input.parentId, id, session);
    const usedByProduct = await Product.exists({ $or: [{ categoryId: id }, { subcategoryId: id }] }).session(session).maxTimeMS(QUERY_TIMEOUT_MS);
    const usedByComponent = await ComponentOption.exists({ $or: [{ categoryId: id }, { subcategoryId: id }] }).session(session).maxTimeMS(QUERY_TIMEOUT_MS);
    const hasChildren = await Category.exists({ parentId: id }).session(session).maxTimeMS(QUERY_TIMEOUT_MS);
    if (usedByProduct || usedByComponent || hasChildren) {
      throw catalogError(409, 'CATEGORY_IN_USE', 'A category referenced by catalog entries or subcategories cannot change its parent');
    }
  }
  const { expectedRevision: _expectedRevision, ...patch } = input;
  category.set(patch);
  assertDatabaseWriteAllowed(Category.db, env);
  await validateMediaReferences([category.imageKey], { session });
  await category.save({ session });
  await catalogAudit(actor, 'category', 'updated', category, patch, beforeRevision, session);
  return adminRevision(await Category.findById(category._id).select(CATEGORY_FIELDS).session(session).lean().maxTimeMS(QUERY_TIMEOUT_MS));
  });
}
