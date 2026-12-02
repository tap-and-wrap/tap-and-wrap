import { z } from 'zod';
import { Product } from '../models/Product.js';
import { Category } from '../models/Category.js';
import { SiteContent } from '../models/SiteContent.js';
import { GiftBoxComponentSetting } from '../models/GiftBoxComponentSetting.js';
import { commercialCollection } from '../catalog/commercial-collection.js';
import { inventoryCanOrder, mediaUrlForKey, productCanOrder } from '../catalog/public-presentation.js';
import { publicProductFilter } from '../catalog/product-policy.js';
import { legacyPhotoFields, productPersonalizationFields } from '../../../shared/product-personalization.mjs';
import { getFixedComponent } from '../../../shared/gift-box/definitions.mjs';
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
const unique = rows => new Set(rows.map(identity)).size === rows.length;
// Each wire object is strict. Components never accept product variants.
export const addOnSelections = z.array(z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('product'), id, quantity: limit, variantKey: z.string().min(1).max(80).nullable().optional() }).strict(),
  z.object({ kind: z.literal('component'), id: componentId, quantity: limit }).strict(),
])).max(20).refine(unique, 'Choose each extra once per gift.');
export const addOnSettingsInput = z.object({
  expectedRevision: z.number().int().nonnegative(), maxPerBox: limit,
  items: z.array(z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('product'), id, enabled: z.boolean(), maxQuantity: limit }).strict(),
    z.object({ kind: z.literal('component'), id: componentId, enabled: z.boolean(), maxQuantity: limit }).strict(),
  ])).max(50).refine(unique),
}).strict();
const compatible = component => ['flower', 'plush', 'chocolate'].includes(component?.category);
export const supportsCatalogueAddOn = product => commercialCollection(product) === 'other' && product.addOnEligible === true
  && !product.personalization?.requiredBeforePurchase && !productPersonalizationFields(product.personalization).some(field => field.required || field.minFiles > 0)
  && !legacyPhotoFields(product.personalization).some(field => field.required || field.minFiles > 0)
  && !['gift_box', 'laser_engraving'].includes(product.customization?.serviceKind);
const read = (query, session) => query.session(session || null).lean().maxTimeMS(3000);
const defaults = { revision: 0, maxPerBox: 1, items: [] };

export function validSignatureExtraSnapshots(lines) {
  return lines.every(line => {
    if (line.addOnItems === undefined) return true;
    if (line.kind !== 'product' || !Array.isArray(line.addOnItems) || !line.addOnItems.length || line.addOnItems.length > 20
      || !Number.isSafeInteger(line.baseUnitPricePiastres) || line.baseUnitPricePiastres <= 0
      || !Number.isSafeInteger(line.quantity) || line.quantity < 1 || line.quantity > 99) return false;
    let perBox = line.baseUnitPricePiastres;
    for (const extra of line.addOnItems) {
      if (!extra || typeof extra.name !== 'string' || !extra.name || !limit.safeParse(extra.quantityPerBox).success
        || extra.quantity !== extra.quantityPerBox * line.quantity
        || !Number.isSafeInteger(extra.unitPricePiastres) || extra.unitPricePiastres <= 0
        || (extra.kind === 'product' ? !id.safeParse(extra.id).success
          : extra.kind !== 'component' || !compatible(getFixedComponent(extra.id)) || extra.variantKey != null)) return false;
      perBox += extra.quantityPerBox * extra.unitPricePiastres;
    }
    return unique(line.addOnItems) && Number.isSafeInteger(perBox) && perBox === line.unitPricePiastres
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

export async function saveAddOnSettings({ expectedRevision, items, maxPerBox }, actor) {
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
      site ||= new SiteContent({ key: 'website-v1' });
      site.signatureAddOns = { revision: revision + 1, maxPerBox, items };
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
  if (!custom) return { items: settings.items.filter(row => row.enabled), maxPerBox };
  const byId = new Map(settings.items.map(row => [identity(row), row]));
  const items = [...products.map(id => ({ kind: 'product', id: String(id) })), ...components.map(id => ({ kind: 'component', id }))];
  return { maxPerBox, items: items.filter(row => byId.get(identity(row))?.enabled !== false)
    .map(row => ({ ...row, maxQuantity: byId.get(identity(row))?.maxQuantity ?? host.addOnMaxPerBox ?? 1 })) };
}

async function loadAddOnRecords(items, session) {
  const productIds = items.filter(row => row.kind === 'product').map(row => row.id);
  const componentIds = items.filter(row => row.kind === 'component').map(row => row.id);
  const products = productIds.length ? await read(Product.find({ ...publicProductFilter(), _id: { $in: productIds } }), session) : [];
  const categories = [...new Set(products.flatMap(product => [product.categoryId, product.subcategoryId].filter(Boolean).map(String)))];
  const byCategory = new Map((categories.length ? await read(Category.find({ _id: { $in: categories }, active: true }).select('parentId'), session) : [])
    .map(category => [String(category._id), category]));
  const components = componentIds.length ? await read(GiftBoxComponentSetting.find({ componentId: { $in: componentIds } }), session) : [];
  const eligible = products.filter(product => {
    const main = byCategory.get(String(product.categoryId)), child = byCategory.get(String(product.subcategoryId));
    return main && !main.parentId && (!product.subcategoryId || String(child?.parentId) === String(product.categoryId)) && supportsCatalogueAddOn(product);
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

function resolveExtra(row, records, variantKey = null, quantity = 1) {
  if (row.kind === 'component') {
    const setting = records.components.get(row.id), definition = getFixedComponent(row.id);
    if (!setting?.displayName?.trim() || !compatible(definition)) return null;
    const price = approvedPrice(setting);
    const available = setting.enabled === true && price > 0 && inventoryEligibility(definition, setting, quantity).eligible;
    return { name: setting.displayName, price, available, setting };
  }
  const product = records.products.get(row.id);
  if (!product) return null;
  const variant = product.variants?.find(value => value.key === variantKey);
  const stock = variant?.inventory || product.inventory;
  const price = variant?.pricePiastres == null ? product.pricePiastres : variant.pricePiastres;
  const available = productCanOrder(product) && Boolean(variant) === Boolean(product.variants?.length)
    && (!variantKey || variant) && Number.isSafeInteger(price) && price > 0 && inventoryCanOrder(stock)
    && (stock.mode !== 'tracked' || stock.quantity >= quantity);
  return { name: product.name, price, available: Boolean(available), variant, stock, product };
}

export async function publicSignatureAddOns(host) {
  if (commercialCollection(host) !== 'signature') return undefined;
  const site = await globalSettings();
  const { items, maxPerBox } = signatureAddOnPolicy(host, site?.signatureAddOns);
  const records = await loadAddOnRecords(items);
  return { maxPerBox, items: items.flatMap(row => {
    const product = records.products.get(row.id);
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
  const { items, maxPerBox } = signatureAddOnPolicy(host, site?.signatureAddOns);
  const allowed = new Map(items.map(row => [identity(row), row]));
  const selections = parsed.data.map(row => row.kind === 'product' ? { ...row, variantKey: row.variantKey || null } : row)
    .sort((a, b) => identity(a).localeCompare(identity(b)));
  if (selections.reduce((sum, row) => sum + row.quantity, 0) > maxPerBox
    || selections.some(row => row.quantity > (allowed.get(identity(row))?.maxQuantity ?? 0)))
    throw commerceError(409, 'ADD_ON_LIMIT', 'Review the extras and quantity allowed for each gift.');
  const records = context?.records || await loadAddOnRecords(selections, session);
  const claims = [], snapshots = [];
  let unitAdjustment = 0;
  for (const row of selections) {
    const quantity = row.quantity * hostQuantity;
    const extra = resolveExtra(row, records, row.variantKey, quantity);
    if (!extra?.available) throw commerceError(409, 'ADD_ON_UNAVAILABLE', 'A selected extra is no longer available at this quantity.');
    snapshots.push({ kind: row.kind, id: row.id, name: extra.name, ...(extra.variant ? { variantKey: row.variantKey, variantLabel: extra.variant.attributes.map(value => value.value).join(' / ') } : {}),
      quantityPerBox: row.quantity, quantity, unitPricePiastres: extra.price });
    unitAdjustment = checkedMoney(unitAdjustment + checkedMoney(row.quantity * extra.price));
    if (row.kind === 'component') {
      const setting = extra.setting;
      claims.push({ kind: 'gift_box_component', id: row.id, quantity, mode: setting.inventoryMode,
        stockLimit: setting.inventoryQuantity, expectedRevision: setting.__v ?? 0, unitPricePiastres: extra.price,
        priceApproval: setting.priceApproval, priceApprovedBy: setting.priceApprovedBy, priceApprovedAt: setting.priceApprovedAt });
    } else {
      claims.push({ kind: 'product', id: row.id, variantKey: row.variantKey, quantity, mode: extra.stock.mode,
        stockLimit: extra.stock.quantity, categoryIds: [String(extra.product.categoryId), extra.product.subcategoryId && String(extra.product.subcategoryId)].filter(Boolean) });
    }
  }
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
