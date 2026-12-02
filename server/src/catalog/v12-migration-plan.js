import { createHash } from 'node:crypto';
import { z } from 'zod';
import enrichment from './v12-enrichment.json' with { type: 'json' };
import { planGifting } from './plan-gifting.js';
import { commercialCollection, sourceCategories, withdrawnIdentity } from './commercial-collection.js';
import { initialOccasions, storefrontDefaults } from '../../../shared/gifting.mjs';
import { getFixedComponent } from '../../../shared/gift-box/definitions.mjs';
import { approvedPrice } from '../gift-box/pricing.js';
import { inventoryEligibility } from '../gift-box/inventory.js';

export const v12Occasions = [...initialOccasions, ...[
  ['christmas', 'Christmas'], ['ramadan', 'Ramadan'], ['valentines-day', 'Valentine’s Day'],
].map(([slug, name], index) => ({ slug, name, order: initialOccasions.length + index, active: true }))];
export const initialExtraCandidates = ['rose-red', 'rose-yellow', 'plush-1'];
export const migrationVersion = 'v12-catalogue-1';

function sorted(value) {
  if (Array.isArray(value)) return value.map(sorted);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted(value[key])]));
}
export const canonicalJson = value => JSON.stringify(sorted(JSON.parse(JSON.stringify(value))));
export const digest = value => createHash('sha256').update(canonicalJson(value)).digest('hex');
export const same = (a, b) => a === undefined || b === undefined ? a === b : canonicalJson(a) === canonicalJson(b);
export const capture = (row, fields) => Object.fromEntries(fields.filter(key => Object.hasOwn(row, key)).map(key => [key, row[key]]));

const labels = z.array(z.object({ label: z.string().min(1).max(80), quantity: z.number().int().min(1).max(999).nullable() }).strict()).min(1).max(40);
const occasions = z.array(z.enum(v12Occasions.map(row => row.slug))).min(1).max(20);
const recipients = z.array(z.string().min(1).max(60)).max(20);
const signatureCopy = z.object({
  name: z.string().min(1).max(240), sourceDescription: z.string().max(10000), gallery: z.array(z.string().min(1).max(500)).min(1).max(23),
  shortDescription: z.string().min(1).max(260), description: z.string().min(1).max(10000), contents: labels,
  occasionSlugs: occasions, recipientTags: recipients,
}).strict();
const otherCopy = z.object({ name: z.string().min(1).max(240), sourceCategory: z.string().min(1).max(160), occasionSlugs: occasions, recipientTags: recipients }).strict();

export const productGuardFields = ['_id', '__v', 'externalCatalogId', 'name', 'slug', 'catalogRole', 'catalogSource', 'categoryId', 'subcategoryId',
  'visibility', 'status', 'published', 'mainImageKey', 'galleryKeys', 'pricePiastres', 'compareAtPiastres', 'priceApproved', 'inventory', 'variants', 'featured', 'featuredOrder', 'bestSeller', 'bestSellerOrder',
  'description', 'shortDescription', 'contents', 'commercialCollection', 'occasionSlugs', 'recipientTags', 'addOnEligible', 'addOnProductIds', 'addOnComponentIds', 'addOnMode', 'addOnMaxPerBox'];

const migratedProductFields = new Set(['description', 'shortDescription', 'contents', 'commercialCollection', 'occasionSlugs', 'recipientTags']);
const protectedProductFields = productGuardFields.filter(key => key !== '__v' && !migratedProductFields.has(key));

export function verifyV12State(snapshot, current, plan) {
  const productView = rows => rows.map(row => capture(row, protectedProductFields));
  if (!same(productView(current.products), productView(snapshot.products))
    || !same(current.categories, snapshot.categories) || !same(current.addresses, snapshot.addresses)
    || !same(current.components, snapshot.components) || !same(current.componentSettings, snapshot.componentSettings)
    || !same(current.shipping, snapshot.shipping))
    throw new Error('Protected catalogue, component or delivery data changed since preflight.');
  const products = new Map(current.products.map(row => [row._id, row]));
  const occasions = new Map(current.occasions.map(row => [row.slug, row]));
  for (const operation of plan.operations) {
    const row = operation.kind === 'product' ? products.get(operation.id) : operation.kind === 'occasion' ? occasions.get(operation.id) : current.site;
    if (!row || !same(capture(row, Object.keys(operation.set)), operation.set))
      throw new Error('A committed operation has a different current value: ' + operation.kind + ' ' + operation.id);
  }
}

function verifyAddresses(snapshot, target) {
  const products = new Map(snapshot.products.map(row => [row._id, row]));
  if (!Array.isArray(snapshot.addresses) || snapshot.addresses.length > 20_000) throw Error('Invalid address snapshot.');
  const slugs = new Set(), canonical = new Map(), counts = new Map();
  for (const address of snapshot.addresses) {
    if (!products.has(address.productId) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(address.slug) || slugs.has(address.slug))
      throw Error('Orphaned, invalid or duplicate product address.');
    slugs.add(address.slug);
    counts.set(address.productId, (counts.get(address.productId) || 0) + 1);
    if (address.canonical === true) {
      if (canonical.has(address.productId)) throw Error('Multiple canonical addresses for one product.');
      canonical.set(address.productId, address.slug);
    }
  }
  if (target === 'production' && [...products.keys()].some(id => !canonical.has(id) || counts.get(id) < 2))
    throw Error('A production product lacks its canonical address or alias.');
}

export function buildV12Plan(snapshot, target, manifest = enrichment) {
  if (snapshot.version !== migrationVersion || typeof snapshot.host !== 'string' || !snapshot.host) throw Error('Invalid Stage 3 snapshot.');
  const baseline = planGifting(snapshot, target, { knownOccasions: v12Occasions, historicalReferences: true });
  verifyAddresses(snapshot, target);
  if (manifest.version !== 1 || !/^[a-f0-9]{64}$/.test(manifest.workbookSha256)) throw Error('Invalid enrichment manifest.');
  const reviewedSignature = new Set([...sourceCategories].filter(([id, category]) => id !== withdrawnIdentity && !category.endsWith('Gift Packaging')).map(([id]) => id));
  if (Object.keys(manifest.signature).length !== reviewedSignature.size || Object.keys(manifest.signature).some(id => !reviewedSignature.has(id)))
    throw Error('Incomplete signature enrichment identities.');
  for (const entry of Object.values(manifest.signature)) signatureCopy.parse(entry);
  for (const entry of Object.values(manifest.other)) otherCopy.parse(entry);
  const classification = new Map(baseline.changes.map(change => [change.match._id, change.set.commercialCollection]));
  const configuredOccasions = new Map(snapshot.occasions.map(row => [row.slug, row]));
  const categories = new Map(snapshot.categories.map(row => [row._id, row]));
  const memberships = Object.fromEntries(v12Occasions.map(row => [row.slug, 0]));
  const operations = v12Occasions.filter(row => !configuredOccasions.has(row.slug)).map(row => ({ kind: 'occasion', id: row.slug, set: row }));
  const conflicts = [];
  for (const row of [...snapshot.products].sort((a, b) => a._id.localeCompare(b._id))) {
    if (row.visibility === 'withdrawn') continue;
    const id = row.externalCatalogId;
    const set = {};
    if (classification.has(row._id)) set.commercialCollection = classification.get(row._id);
    const signature = commercialCollection(row) === 'signature' && manifest.signature[id];
    const entry = signature || manifest.other[id];
    if (row.visibility === 'public' && entry) {
      const galleryMatches = signature && same(row.galleryKeys, signature.gallery) && row.mainImageKey === signature.gallery[0];
      const matches = row.name === entry.name && (signature ? galleryMatches : row.catalogSource?.subcategory === entry.sourceCategory);
      if (!matches) conflicts.push({ id, reason: 'Source name, category or gallery differs from curated evidence' });
      else {
        if (!Object.hasOwn(row, 'occasionSlugs'))
          set.occasionSlugs = entry.occasionSlugs.filter(slug => !configuredOccasions.has(slug) || configuredOccasions.get(slug).active && !configuredOccasions.get(slug).retired);
        if (!Object.hasOwn(row, 'recipientTags') && entry.recipientTags.length) set.recipientTags = entry.recipientTags;
        if (signature) {
          if (row.description === signature.sourceDescription || !row.description || row.description === signature.description) {
            if (row.description !== signature.description) set.description = signature.description;
            if (!Object.hasOwn(row, 'shortDescription')) set.shortDescription = signature.shortDescription;
            if (!Object.hasOwn(row, 'contents')) set.contents = signature.contents;
          } else conflicts.push({ id, reason: 'Merchant description differs from the workbook baseline' });
        }
      }
    }
    if (row.visibility === 'public' && categories.get(row.categoryId)?.active && (!row.subcategoryId || categories.get(row.subcategoryId)?.active))
      for (const slug of new Set(set.occasionSlugs || row.occasionSlugs || [])) {
        const occasion = configuredOccasions.get(slug);
        if (!occasion || occasion.active && !occasion.retired) memberships[slug] = (memberships[slug] || 0) + 1;
      }
    if (Object.keys(set).length) operations.push({ kind: 'product', id: row._id, before: capture(row, productGuardFields), set });
  }
  const site = snapshot.site;
  const eligible = new Map(snapshot.componentSettings.map(row => [row.componentId, row]));
  const extraSettings = initialExtraCandidates.map(id => eligible.get(id)).filter(row => {
    const definition = getFixedComponent(row?.componentId);
    return definition?.selectionAsset && row.enabled === true && row.displayName?.trim() && approvedPrice(row) > 0 && inventoryEligibility(definition, row).eligible;
  });
  const componentChecks = site && Object.hasOwn(site, 'signatureAddOns') ? [] : extraSettings;
  const set = {};
  if (componentChecks.length) set.signatureAddOns = { revision: 1, maxPerBox: 2, items: componentChecks.map(row => ({ kind: 'component', id: row.componentId, enabled: true, maxQuantity: 1 })) };
  const storefront = { ...storefrontDefaults, ...site?.storefront };
  if (!same(storefront, site?.storefront)) set.storefront = storefront;
  if (Object.keys(set).length) operations.push({ kind: 'site', id: site?._id || 'website-v1', before: site, set, componentChecks });
  const plan = { version: migrationVersion, target, database: snapshot.database, host: snapshot.host,
    snapshotDigest: digest(snapshot), enrichmentDigest: digest(manifest), counts: baseline.counts,
    auditedMembers: baseline.auditedMembers, snapshotProducts: snapshot.products.length, memberships, conflicts,
    selectedExtras: componentChecks.map(row => row.componentId), operations };
  return { ...plan, planDigest: digest(plan) };
}
