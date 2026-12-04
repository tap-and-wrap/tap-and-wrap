import { z } from 'zod';
import { Product } from '../models/Product.js';
import { Category } from '../models/Category.js';
import { SiteContent } from '../models/SiteContent.js';
import { GiftBoxComponentSetting } from '../models/GiftBoxComponentSetting.js';
import { collectionFilter, commercialCollection } from '../catalog/commercial-collection.js';
import { inventoryCanOrder, mediaUrlForKey, productCanOrder } from '../catalog/public-presentation.js';
import { responsiveImageForKey } from '../catalog/responsive-media.js';
import { displayProductFilter, publicProductFilter } from '../catalog/product-policy.js';
import { legacyPhotoFields, productPersonalizationFields } from '../../../shared/product-personalization.mjs';
import { FIXED_COMPONENTS, getFixedComponent } from '../../../shared/gift-box/definitions.mjs';
import { approvedPrice } from '../gift-box/pricing.js';
import { inventoryEligibility } from '../gift-box/inventory.js';
import { commerceError, checkedMoney } from './errors.js';
import { assertDatabaseWriteAllowed } from '../config/database-safety.js';
import { env } from '../config/env.js';
import { recordAdminAudit } from './audit.js';

const id = z.string().regex(/^[a-f0-9]{24}$/);
const componentId = z.string().regex(/^[a-z0-9-]{1,80}$/);
const limit = z.number().int().min(1).max(20);
const identity = row => `${row.kind}:${row.id}`;
const choice = row => `${identity(row)}:${row.variantKey || ''}`;
const uniqueChoices = rows => new Set(rows.map(choice)).size === rows.length;
const maxRows = 40, maxUnits = 80, maxPerSku = 20;
const unique = rows => new Set(rows.map(identity)).size === rows.length;
// Each wire object is strict. Components never accept product variants.
export const addOnSelections = z.array(z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('product'), id, quantity: limit, variantKey: z.string().min(1).max(80).nullable().optional(), priceState: z.literal('pending').optional() }).strict(),
  z.object({ kind: z.literal('component'), id: componentId, quantity: limit }).strict(),
])).max(maxRows).refine(uniqueChoices, 'Choose each extra once per gift.');
const idList = z.array(id).max(200).refine(values => new Set(values).size === values.length);
const expandedPolicyInput = z.object({
  scope: z.enum(['all_other', 'categories']), categoryIds: idList,
  excludedProductIds: idList, excludedCategoryIds: idList, pendingPrice: z.boolean().optional(),
}).strict().refine(policy => policy.scope === 'all_other' || policy.categoryIds.length > 0);
export const addOnSettingsInput = z.object({
  expanded: expandedPolicyInput.nullable().optional(),
  expectedRevision: z.number().int().nonnegative(), maxPerBox: limit,
  items: z.array(z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('product'), id, enabled: z.boolean(), maxQuantity: limit }).strict(),
    z.object({ kind: z.literal('component'), id: componentId, enabled: z.boolean(), maxQuantity: limit }).strict(),
  ])).max(50).refine(unique),
}).strict();
const compatible = component => ['flower', 'plush', 'chocolate'].includes(component?.category);
const compatibleProduct = product => commercialCollection(product) === 'other'
  && !product.personalization?.requiredBeforePurchase && !productPersonalizationFields(product.personalization).some(field => field.required || field.minFiles > 0)
  && !legacyPhotoFields(product.personalization).some(field => field.required || field.minFiles > 0)
  && !['gift_box', 'laser_engraving'].includes(product.customization?.serviceKind);
export const supportsCatalogueAddOn = product => product.addOnEligible === true && compatibleProduct(product);
const regex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const read = (query, session) => query.session(session || null).lean().maxTimeMS(3000);
export function pendingHoldMinutes(expanded) {
  const duration = env.signaturePendingHoldMinutes;
  return expanded?.pendingPrice === true && env.signaturePendingExtrasEnabled && Number.isSafeInteger(duration)
    && duration > 0 && duration <= 31 * 24 * 60 ? duration : null;
}

export function compatiblePendingExtraProduct(product) {
  return compatibleProduct(product) && product.customization?.enabled !== true;
}

export function signatureProductStockFilter() {
  const filter = publicProductFilter();
  delete filter.pricePiastres;
  return { ...filter, ...displayProductFilter() };
}

const defaults = { revision: 0, maxPerBox: 1, items: [] };

export const publicExtraSnapshot = extra => Object.fromEntries([
  'kind', 'id', 'name', 'variantKey', 'variantLabel', 'quantityPerBox', 'quantity',
  'unitPricePiastres', 'priceState', 'imageUrl',
].filter(key => extra[key] !== undefined).map(key => [key, extra[key]]));

export function validSignatureExtraSnapshots(lines) {
  return lines.every(line => {
    if (line.addOnItems === undefined) return true;
    if (line.kind !== 'product' || !Array.isArray(line.addOnItems) || !line.addOnItems.length || line.addOnItems.length > maxRows
      || !Number.isSafeInteger(line.baseUnitPricePiastres) || line.baseUnitPricePiastres <= 0
      || !Number.isSafeInteger(line.quantity) || line.quantity < 1 || line.quantity > 99) return false;
    let perBox = line.baseUnitPricePiastres;
    for (const extra of line.addOnItems) {
      if (!extra || typeof extra.name !== 'string' || !extra.name || !limit.safeParse(extra.quantityPerBox).success
        || extra.quantity !== extra.quantityPerBox * line.quantity
        || (extra.priceState === 'pending' ? extra.kind !== 'product' || extra.unitPricePiastres !== null
          || !['tracked', 'made_to_order'].includes(extra.inventoryMode) || !Number.isSafeInteger(extra.holdMinutes)
          || extra.holdMinutes < 1 || extra.holdMinutes > 31 * 24 * 60
          : !Number.isSafeInteger(extra.unitPricePiastres) || extra.unitPricePiastres < 0
            || extra.unitPricePiastres === 0 && (extra.kind !== 'component' || !Number.isSafeInteger(extra.policyRevision)))
        || (extra.kind === 'product' ? !id.safeParse(extra.id).success
          : extra.kind !== 'component' || !compatible(getFixedComponent(extra.id)) || extra.variantKey != null)) return false;
      if (extra.priceState !== 'pending') perBox += extra.quantityPerBox * extra.unitPricePiastres;
    }
    return uniqueChoices(line.addOnItems) && Number.isSafeInteger(perBox) && perBox === line.unitPricePiastres
      && Number.isSafeInteger(line.lineTotalPiastres) && line.lineTotalPiastres === perBox * line.quantity;
  });
}
async function globalSettings(session) {
  return read(SiteContent.findOne({ key: 'website-v1' }).select('signatureAddOns'), session);
}

async function presentSettings(settings) {
  const products = await read(Product.find({ _id: { $in: settings.items.filter(row => row.kind === 'product').map(row => row.id) } }).select('name'));
  return { ...settings, names: Object.fromEntries(products.map(product => [String(product._id), product.name])) };
}

export async function getAddOnSettings() {
  return presentSettings((await globalSettings())?.signatureAddOns || defaults);
}

export async function saveAddOnSettings({ expectedRevision, items, maxPerBox, expanded }, actor) {
  assertDatabaseWriteAllowed(SiteContent.db, env);
  let settings;
  try {
    settings = await SiteContent.db.transaction(async session => {
      let site = await SiteContent.findOne({ key: 'website-v1' }).session(session).maxTimeMS(3000);
      const revision = site?.signatureAddOns?.revision || 0;
      if (revision !== expectedRevision) throw commerceError(409, 'EDIT_CONFLICT', 'Extras changed. Your draft is retained.');
      const products = items.filter(row => row.kind === 'product' && row.enabled).map(row => row.id);
      const components = items.filter(row => row.kind === 'component' && row.enabled).map(row => row.id);
      if (products.length && (await read(Product.find({ _id: { $in: products } }), session)).filter(supportsCatalogueAddOn).length !== products.length
        || components.some(id => !compatible(getFixedComponent(id)))
        || components.length && await GiftBoxComponentSetting.countDocuments({ componentId: { $in: components } }).session(session) !== components.length)
        throw commerceError(400, 'INVALID_ADD_ON', 'Choose compatible catalogue products or configured builder components.');
      if (expanded) {
        const categories = [...new Set([...expanded.categoryIds, ...expanded.excludedCategoryIds])];
        const categoryCount = await Category.countDocuments({ _id: { $in: categories } }).session(session).maxTimeMS(3000);
        const productCount = await Product.countDocuments({ _id: { $in: expanded.excludedProductIds } }).session(session).maxTimeMS(3000);
        if (categoryCount !== categories.length || productCount !== expanded.excludedProductIds.length)
          throw commerceError(400, 'INVALID_ADD_ON', 'Choose existing categories and products for the extras policy.');
      }
      const nextExpanded = expanded === undefined ? site?.signatureAddOns?.expanded : expanded;
      site ||= new SiteContent({ key: 'website-v1' });
      site.signatureAddOns = { revision: revision + 1, maxPerBox, items, ...(nextExpanded ? { expanded: nextExpanded } : {}) };
      await site.save({ session });
      await recordAdminAudit(actor, { action: 'catalog.signature_add_ons.updated', resourceType: 'configuration', resourceId: site._id, details: { count: items.length } }, { session });
      return site.signatureAddOns;
    });
  } catch (error) {
    if (error.code === 11000) throw commerceError(409, 'EDIT_CONFLICT', 'Extras changed. Your draft is retained.');
    throw error;
  }
  return presentSettings(settings);
}

export function signatureAddOnPolicy(host, settings = defaults) {
  if (commercialCollection(host) !== 'signature' || host.addOnMode === 'none') return { items: [], maxPerBox: 0 };
  settings ??= defaults;
  const maxPerBox = host.addOnMaxPerBox ?? settings.maxPerBox;
  const products = host.addOnProductIds || [], components = host.addOnComponentIds || [];
  const custom = host.addOnMode === 'custom' || (!host.addOnMode && (products.length || components.length));
  if (!custom) {
    const configured = expandedPolicyInput.safeParse(settings.expanded);
    const expanded = env.signatureExpandedExtrasEnabled && configured.success ? configured.data : null;
    return { items: settings.items.filter(row => row.enabled), maxPerBox: expanded ? host.addOnMaxPerBox ?? maxUnits : maxPerBox, expanded };
  }
  const byId = new Map(settings.items.map(row => [identity(row), row]));
  const items = [...products.map(id => ({ kind: 'product', id: String(id) })), ...components.map(id => ({ kind: 'component', id }))];
  return { maxPerBox, items: items.filter(row => byId.get(identity(row))?.enabled !== false)
    .map(row => ({ ...row, maxQuantity: byId.get(identity(row))?.maxQuantity ?? host.addOnMaxPerBox ?? 1 })) };
}

async function loadAddOnRecords(items, session) {
  const productIds = items.filter(row => row.kind === 'product').map(row => row.id);
  const componentIds = items.filter(row => row.kind === 'component').map(row => row.id);
  const products = productIds.length ? await read(Product.find({ ...signatureProductStockFilter(), _id: { $in: productIds } }), session) : [];
  const categories = [...new Set(products.flatMap(product => [product.categoryId, product.subcategoryId].filter(Boolean).map(String)))];
  const byCategory = new Map((categories.length ? await read(Category.find({ _id: { $in: categories }, active: true }).select('parentId'), session) : [])
    .map(category => [String(category._id), category]));
  const components = componentIds.length ? await read(GiftBoxComponentSetting.find({ componentId: { $in: componentIds } }), session) : [];
  const eligible = products.filter(product => {
    const main = byCategory.get(String(product.categoryId)), child = byCategory.get(String(product.subcategoryId));
    return main && !main.parentId && (!product.subcategoryId || String(child?.parentId) === String(product.categoryId)) && compatibleProduct(product);
  });
  return { products: new Map(eligible.map(product => [String(product._id), product])),
    components: new Map(components.map(component => [component.componentId, component])) };
}

export async function readSignatureAddOnContext(lines, session) {
  const selections = new Map();
  for (const line of lines) {
    if (!line.addOns?.length) continue;
    const parsed = addOnSelections.safeParse(line.addOns);
    if (parsed.success) for (const row of parsed.data) selections.set(identity(row), row);
  }
  if (!selections.size) return null;
  const site = await globalSettings(session);
  return { site, records: await loadAddOnRecords([...selections.values()], session) };
}

function resolveExtra(row, records, variantKey = null, quantity = 1, { pending = false, allowComplimentary = false } = {}) {
  if (row.kind === 'component') {
    const setting = records.components.get(row.id), definition = getFixedComponent(row.id);
    if (!setting?.displayName?.trim() || !compatible(definition)) return null;
    const price = approvedPrice(setting);
    const available = setting.enabled === true && (price > 0 || allowComplimentary && price === 0) && inventoryEligibility(definition, setting, quantity).eligible;
    return { name: setting.displayName, price, available, setting };
  }
  const product = records.products.get(row.id);
  if (!product) return null;
  const variant = product.variants?.find(value => value.key === variantKey);
  const stock = variant?.inventory || product.inventory;
  const price = variant?.pricePiastres == null ? product.pricePiastres : variant.pricePiastres;
  const priceState = pending && price == null && product.pricePiastres == null ? 'pending' : 'confirmed';
  const validPrice = priceState === 'pending' ? product.inventory?.available === true
    : productCanOrder(product) && Number.isSafeInteger(price) && price > 0;
  const available = validPrice && Boolean(variant) === Boolean(product.variants?.length)
    && (!variantKey || variant) && inventoryCanOrder(stock) && (stock.mode !== 'tracked' || stock.quantity >= quantity);
  return { name: product.name, price, priceState, available: Boolean(available), variant, stock, product };
}

function categoriesOf(product) {
  return [product.categoryId, product.subcategoryId].filter(Boolean).map(String);
}

function expandedAllows(product, policy, hostId) {
  if (!product || String(product._id) === String(hostId) || !compatiblePendingExtraProduct(product)) return false;
  const categories = categoriesOf(product);
  return !policy.excludedProductIds.includes(String(product._id))
    && !categories.some(value => policy.excludedCategoryIds.includes(value))
    && (policy.scope === 'all_other' || categories.some(value => policy.categoryIds.includes(value)));
}

function allowedExtra(row, records, settings, policy, hostId) {
  const product = records.products.get(row.id);
  if (!policy.expanded) return policy.items.find(item => identity(row) === identity(item))?.maxQuantity ?? 0;
  const override = settings.items.find(item => identity(row) === identity(item));
  if (override?.enabled === false || (row.kind === 'product' && !expandedAllows(product, policy.expanded, hostId))) return 0;
  return override?.maxQuantity ?? maxPerSku;
}

function presentChoice(row, records, variant, hostQuantity, options) {
  const extra = resolveExtra(row, records, variant?.key, hostQuantity, options);
  if (!extra) return null;
  const stockLimit = row.kind === 'component'
    ? extra.setting.inventoryMode === 'tracked' ? extra.setting.inventoryQuantity : null
    : extra.stock?.mode === 'tracked' ? extra.stock.quantity : null;
  return {
    kind: row.kind, id: row.id, name: extra.name, maxQuantity: row.maxQuantity,
    ...(extra.priceState === 'pending' ? { priceState: 'pending' } : {}),
    stockLimit, available: extra.available, pricePiastres: Number.isSafeInteger(extra.price) && (extra.price > 0 || extra.available && extra.price === 0) ? extra.price : null,
    imageUrl: mediaUrlForKey(extra.product?.mainImageKey),
    ...(extra.product && { imageResponsive: responsiveImageForKey(extra.product.mainImageKey, mediaUrlForKey) }),
    ...(variant ? { variantKey: variant.key, variantLabel: variant.attributes.map(value => value.value).join(' / ') } : {}),
  };
}

export const extrasDiscoveryInput = z.object({
  section: z.enum(['shop', 'flower', 'plush', 'chocolate']),
  q: z.string().trim().max(80).default(''), cursor: z.string().regex(/^[a-z0-9-]{1,80}$/).optional(),
  quantity: z.coerce.number().int().min(1).max(99).default(1),
}).strict();

export async function discoverSignatureExtras(host, { section, q, cursor, quantity }) {
  const settings = (await globalSettings())?.signatureAddOns ?? defaults;
  const policy = signatureAddOnPolicy(host, settings);
  const pageSize = 12;
  const pending = pendingHoldMinutes(policy.expanded) !== null;
  const match = q.toLowerCase();
  if (section === 'shop' && cursor && !id.safeParse(cursor).success)
    throw commerceError(400, 'INVALID_ADD_ON_CURSOR', 'Reload the extras choices to continue browsing.');
  let rows;
  let nextCursor = null;
  if (section === 'shop' && policy.expanded) {
    const excluded = [...policy.expanded.excludedProductIds, ...settings.items.filter(row => row.kind === 'product' && !row.enabled).map(row => row.id), String(host._id)];
    const productFilters = [pending ? signatureProductStockFilter() : publicProductFilter(), collectionFilter('other'),
      { 'inventory.available': true, 'customization.enabled': { $ne: true } },
      { _id: { $nin: excluded, ...(id.safeParse(cursor).success ? { $gt: cursor } : {}) } }];
    if (match) productFilters.push({ name: { $regex: new RegExp(regex(match), 'i') } });
    if (policy.expanded.scope === 'categories') {
      const allowed = { $in: policy.expanded.categoryIds };
      productFilters.push({ $or: [{ categoryId: allowed }, { subcategoryId: allowed }] });
    }
    if (policy.expanded.excludedCategoryIds.length) {
      const excluded = { $nin: policy.expanded.excludedCategoryIds };
      productFilters.push({ categoryId: excluded, subcategoryId: excluded });
    }
    const page = await read(Product.find({ $and: productFilters }).select('_id').sort({ _id: 1 }).limit(pageSize + 1));
    rows = page.slice(0, pageSize).map(product => ({ kind: 'product', id: String(product._id) }));
    if (page.length > pageSize) nextCursor = rows.at(-1).id;
  } else {
    const source = policy.expanded
      ? FIXED_COMPONENTS.filter(component => component.category === section).map(component => ({ kind: 'component', id: component.id }))
      : policy.items.filter(row => section === 'shop' ? row.kind === 'product' : row.kind === 'component' && getFixedComponent(row.id)?.category === section);
    const records = await loadAddOnRecords(source);
    rows = source.filter(row => row.id > (cursor || '') && allowedExtra(row, records, settings, policy, host._id)
      && (row.kind === 'component' ? records.components.get(row.id)?.displayName : records.products.get(row.id)?.name)?.toLowerCase().includes(match))
      .sort((a, b) => a.id.localeCompare(b.id));
    if (rows.length > pageSize) nextCursor = rows[pageSize - 1].id;
    rows = rows.slice(0, pageSize);
  }
  const records = await loadAddOnRecords(rows);
  return { nextCursor, items: rows.flatMap(row => {
    const maxQuantity = allowedExtra(row, records, settings, policy, host._id);
    if (!maxQuantity || !policy.expanded && row.kind === 'product' && !legacyPricedProduct(records.products.get(row.id))) return [];
    const variants = records.products.get(row.id)?.variants;
    const sharedMaxQuantity = policy.expanded && variants?.length
      ? settings.items.find(item => identity(item) === identity(row))?.maxQuantity : undefined;
    return (variants?.length ? variants : [null]).map(variant => presentChoice({ ...row, maxQuantity }, records, variant, quantity, { pending, allowComplimentary: Boolean(policy.expanded) }))
      .filter(item => item && (item.available || !policy.expanded))
      .map(item => sharedMaxQuantity == null ? item : { ...item, sharedMaxQuantity });
  }) };
}

const legacyPricedProduct = product => Number.isSafeInteger(product?.pricePiastres) && product.pricePiastres > 0 && supportsCatalogueAddOn(product);

export async function publicSignatureAddOns(host) {
  if (commercialCollection(host) !== 'signature') return undefined;
  const site = await globalSettings();
  const { items, maxPerBox, expanded } = signatureAddOnPolicy(host, site?.signatureAddOns);
  const records = await loadAddOnRecords(items);
  return { maxPerBox, ...(maxPerBox ? { discoveryVersion: 1, expanded: Boolean(expanded), maxRows: expanded ? maxRows : 20 } : {}), items: items.flatMap(row => {
    const product = records.products.get(row.id);
    if (row.kind === 'product' && !legacyPricedProduct(product)) return [];
    const variants = product?.variants?.length ? product.variants : [null];
    return variants.flatMap(variant => {
      const extra = resolveExtra(row, records, variant?.key);
      if (!extra) return [];
      return [{ kind: row.kind, id: row.id, name: extra.name, maxQuantity: row.maxQuantity, available: extra.available,
        pricePiastres: Number.isSafeInteger(extra.price) && extra.price > 0 ? extra.price : null,
        imageUrl: mediaUrlForKey(product?.mainImageKey), ...(variant ? { variantKey: variant.key, variantLabel: variant.attributes.map(value => value.value).join(' / ') } : {}) }];
    });
  }) };
}

export async function quoteSignatureAddOns(host, raw, hostQuantity, { session, context } = {}) {
  if (raw == null || Array.isArray(raw) && !raw.length) return { selections: [], snapshots: [], claims: [], unitAdjustment: 0 };
  const parsed = addOnSelections.safeParse(raw);
  if (!parsed.success) throw commerceError(400, 'INVALID_ADD_ON', 'Choose valid extras and quantities.');
  const site = context ? context.site : await globalSettings(session);
  const settings = site?.signatureAddOns ?? defaults;
  const policy = signatureAddOnPolicy(host, settings);
  const selections = parsed.data.map(row => row.kind === 'product' ? { ...row, variantKey: row.variantKey || null } : row)
    .sort((a, b) => choice(a).localeCompare(choice(b)));
  const records = context?.records || await loadAddOnRecords(selections, session);
  const quantities = new Map();
  for (const row of selections) {
    const key = identity(row);
    const maximum = allowedExtra(row, records, settings, policy, host._id);
    quantities.set(key, (quantities.get(key) || 0) + row.quantity);
    if (row.quantity > maximum || (!policy.expanded || settings.items.some(item => identity(item) === key)) && quantities.get(key) > maximum)
      throw commerceError(409, 'ADD_ON_LIMIT', maximum ? `An extra exceeds its limit of ${maximum} per box. Reduce its quantity and keep your other choices.`
        : 'An extra is outside the allowed choices for this gift. Remove it and keep your other choices.');
  }
  if (selections.reduce((sum, row) => sum + row.quantity, 0) > policy.maxPerBox
    || !policy.expanded && (!unique(selections) || selections.length > 20))
    throw commerceError(409, 'ADD_ON_LIMIT', `Choose up to ${policy.maxPerBox} extras per box. Reduce the quantity or choose fewer options.`);
  const holdMinutes = pendingHoldMinutes(policy.expanded);
  const claims = [], snapshots = [];
  let unitAdjustment = 0;
  for (const row of selections) {
    const quantity = row.quantity * hostQuantity;
    const extra = resolveExtra(row, records, row.variantKey, quantity, { pending: holdMinutes !== null, allowComplimentary: Boolean(policy.expanded) });
    const pending = extra?.priceState === 'pending';
    if (Boolean(row.priceState) !== pending)
      throw commerceError(409, 'ADD_ON_PRICE_CHANGED', 'An extra’s pricing status changed. Remove it and select it again to review the current terms.');
    if (!extra?.available || !policy.expanded && row.kind === 'product' && !supportsCatalogueAddOn(extra.product)) throw commerceError(409, 'ADD_ON_UNAVAILABLE', 'A selected extra is no longer available at this quantity.');
    snapshots.push({ kind: row.kind, id: row.id, name: extra.name, ...(extra.variant ? { variantKey: row.variantKey, variantLabel: extra.variant.attributes.map(value => value.value).join(' / ') } : {}),
      quantityPerBox: row.quantity, quantity, unitPricePiastres: extra.price,
      ...(policy.expanded ? { policyRevision: settings.revision } : {}),
      ...(pending ? { priceState: 'pending', unitPricePiastres: null, holdMinutes,
        imageUrl: mediaUrlForKey(extra.product.mainImageKey), inventoryMode: extra.stock.mode, categoryIds: categoriesOf(extra.product) } : {}) });
    if (!pending) unitAdjustment = checkedMoney(unitAdjustment + checkedMoney(row.quantity * extra.price));
    if (row.kind === 'component') {
      const setting = extra.setting;
      claims.push({ kind: 'gift_box_component', id: row.id, quantity, mode: setting.inventoryMode,
        stockLimit: setting.inventoryQuantity, expectedRevision: setting.__v ?? 0, unitPricePiastres: extra.price,
        priceApproval: setting.priceApproval, priceApprovedBy: setting.priceApprovedBy, priceApprovedAt: setting.priceApprovedAt });
    } else {
      claims.push({ kind: 'product', id: row.id, variantKey: row.variantKey, quantity, mode: extra.stock.mode,
        stockLimit: extra.stock.quantity, ...(pending ? { pendingPrice: true } : {}), categoryIds: [String(extra.product.categoryId), extra.product.subcategoryId && String(extra.product.subcategoryId)].filter(Boolean) });
    }
  }
  if (snapshots.filter(extra => extra.priceState === 'pending').length > 20)
    throw commerceError(409, 'PENDING_EXTRAS_LIMIT', 'Choose up to 20 pending-price options per order. Remove some pending extras and keep your other choices.');
  return { selections, snapshots, claims, unitAdjustment,
    fence: site ? { id: site._id, revision: site.signatureAddOns?.revision } : null };
}

export async function fenceSignatureAddOns(lines, session) {
  const fence = lines.find(line => line.addOnFence)?.addOnFence;
  if (!fence) return;
  assertDatabaseWriteAllowed(SiteContent.db, env);
  const filter = { _id: fence.id, 'signatureAddOns.revision': fence.revision ?? { $exists: false } };
  const result = await SiteContent.updateOne(filter, { $inc: { signatureAddOnFence: 1 } }, { session, timestamps: false });
  if (!result.matchedCount) throw commerceError(409, 'CHECKOUT_CHANGED', 'Extras changed. Review your checkout.');
}
