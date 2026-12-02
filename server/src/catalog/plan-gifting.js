import { commercialCollection, sourceCategories, sourceDepartment, withdrawnIdentity } from './commercial-collection.js';
import { getFixedComponent } from '../../../shared/gift-box/definitions.mjs';
import { initialOccasions } from '../../../shared/gifting.mjs';

const targets = { production:'tapandwrap_production', staging:'tapandwrap_staging', local:'tapandwrap_dev' };
const fail = message => { throw new Error(message); };
const index = (rows, key) => {
  if (!Array.isArray(rows)) fail('Missing snapshot list.');
  const byKey = new Map(rows.map(row => [row[key],row]));
  if (byKey.size !== rows.length || [...byKey.keys()].some(id => typeof id !== 'string' || !id)) fail('Missing or duplicate identity: ' + key);
  return byKey;
};

// Input is an operator-exported, minimal catalogue snapshot with string IDs.
// Output is an offline compare-and-set plan. No database client is imported.
export function planGifting(snapshot, target, { knownOccasions = initialOccasions, historicalReferences = false } = {}) {
  if (!Object.hasOwn(targets,target) || snapshot.database !== targets[target] || (target === 'production' && snapshot.cluster !== 'taw-production')) fail('Snapshot target mismatch.');
  const categories = index(snapshot.categories,'_id');
  const products = index(snapshot.products,'_id');
  const occasions = index(snapshot.occasions,'slug');
  const components = index(snapshot.componentSettings,'componentId');
  const sources = new Set();
  const counts = { publicSignature:0, publicOther:0, withdrawn:0, hidden:0 };
  const changes = [];
  for (const product of [...products.values()].sort((a,b) => a._id.localeCompare(b._id))) {
    const root = categories.get(product.categoryId);
    const child = categories.get(product.subcategoryId);
    if (!root || root.parentId || (product.subcategoryId && child?.parentId !== root._id)) fail('Broken category relationship for ' + product._id);
    const identity = product.externalCatalogId;
    if (identity && sources.has(identity)) fail('Duplicate external identity.');
    if (identity) sources.add(identity);
    if (identity === withdrawnIdentity && product.visibility !== 'withdrawn') fail('Withdrawn identity has unexpected visibility.');
    const sourceChild = sourceCategories.get(identity);
    if (sourceChild) {
      const matches = (record, path, name) => record && (record.importCategoryKey ? record.importCategoryKey === JSON.stringify(path.map(value => value.toLowerCase())) : record.name === name);
      if (product.catalogSource?.mainCategory !== sourceDepartment || product.catalogSource?.subcategory !== sourceChild ||
        !matches(root,[sourceDepartment,''],sourceDepartment) || !matches(child,[sourceDepartment,sourceChild],sourceChild)) fail('Audited source/category mismatch for ' + identity);
    }
    for (const slug of product.occasionSlugs || []) if (occasions.get(slug)?.retired || (!occasions.has(slug) && !knownOccasions.some(item => item.slug === slug))) fail('Unknown occasion reference.');
    for (const id of product.addOnProductIds || []) if (!(historicalReferences ? products.has(id) : products.get(id)?.addOnEligible === true) || id === product._id) fail('Invalid add-on product reference.');
    for (const id of product.addOnComponentIds || []) if (!components.has(id) || !['flower','plush','chocolate'].includes(getFixedComponent(id)?.category)) fail('Invalid component setting.');
    if (Object.hasOwn(product,'commercialCollection') && !['signature','other'].includes(product.commercialCollection)) fail('Unrecognized merchant collection.');
    const collection = commercialCollection(product);
    if (product.visibility === 'withdrawn') { counts.withdrawn++; continue; }
    if (product.visibility === 'public' && root.active && (!child || child.active)) counts[collection === 'signature' ? 'publicSignature':'publicOther']++;
    else counts.hidden++;
    if (Object.hasOwn(product,'commercialCollection')) continue;
    const match = { _id:product._id, ...(identity ? {externalCatalogId:identity} : {}), categoryId:root._id, subcategoryId:child?._id ?? null,
      visibility:product.visibility, __v:product.__v ?? {$exists:false}, commercialCollection:{$exists:false} };
    changes.push({ match, set:{commercialCollection:collection}, before:{fieldAbsent:true} });
  }
  const auditedMembers = [...sourceCategories.keys()].filter(id => sources.has(id)).length;
  if (target === 'production' && (auditedMembers !== 90 || !sources.has(withdrawnIdentity))) fail('Incomplete audited source group.');
  const auditBaseline = {publicSignature:85, publicOther:1509, withdrawn:1, hidden:0};
  const matchesAuditBaseline = Object.entries(auditBaseline).every(([key, value]) => counts[key] === value);
  return { mode:'offline-plan', target, database:snapshot.database, auditedMembers, counts, auditBaseline, matchesAuditBaseline,
    snapshotProducts:products.size,
    changes, createOccasions:initialOccasions.filter(item => !occasions.has(item.slug)) };
}
