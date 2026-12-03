import mongoose from 'mongoose';
import { z } from 'zod';
import { Product } from '../models/Product.js';
import { ProductAddress } from '../models/ProductAddress.js';
import { addOnSettingsInput } from '../commerce/signature-add-ons.js';
import { SiteContent } from '../models/SiteContent.js';
import { assertConnectedDatabase, assertDatabaseWriteAllowed } from '../config/database-safety.js';
import { capture, digest, productGuardFields, same } from './v12-migration-plan.js';

export const contentsVersion = 'v121-signature-contents-v1';
export const expandedConfigVersion = 'v121-expanded-signature-config-v1';
const id = z.string().regex(/^[a-f0-9]{24}$/);
const labels = z.array(z.object({
  label: z.string().trim().min(1).max(80), quantity: z.number().int().min(1).max(999).nullable(),
}).strict()).min(1).max(40);
const contentsCommand = z.object({ sourceId: z.string().regex(/^B6-BOX-\d{3}$/),
  productId: id, canonicalSlug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), contents: labels }).strict();

const fields = productGuardFields.filter(key => !['contents', '__v'].includes(key));
const projection = Object.fromEntries(productGuardFields.map(key => [key, 1]));
const addressProjection = { _id: 1, productId: 1, slug: 1, canonical: 1 };
const objectId = value => new mongoose.Types.ObjectId(value);
const observed = (row, field) => Object.hasOwn(row, field) ? { present: true, value: row[field] } : { present: false };
const observedFilter = (field, state) => state.present ? { [field]: { $eq: state.value, $exists: true } } : { [field]: { $exists: false } };
const unchanged = (row, operation) => digest(capture(row, fields)) === operation.protectedHash;
const nextRevision = value => {
  if (!Number.isSafeInteger(value) || value < 0 || value >= Number.MAX_SAFE_INTEGER - 1) throw Error('Invalid contents revision.');
  return value + 1;
};

function planWithDigest(phase) {
  return Object.freeze({ ...phase, digest: digest(phase) });
}

export function buildContentsPlan(snapshot, approvals) {
  if (!Array.isArray(approvals) || approvals.length < 1 || approvals.length > 85) throw Error('Supply a bounded list of individually approved contents changes.');
  const approved = approvals.map(row => contentsCommand.parse(row)).sort((a, b) => a.sourceId.localeCompare(b.sourceId));
  if (new Set(approved.map(row => row.sourceId)).size !== approved.length || new Set(approved.map(row => row.productId)).size !== approved.length)
    throw Error('Each source identity can be approved once.');
  const operations = approved.map(review => {
    const row = snapshot.products.find(row => String(row._id) === review.productId && row.externalCatalogId === review.sourceId);
    const addresses = snapshot.addresses.filter(address => String(address.productId) === review.productId).sort((a, b) => a.slug.localeCompare(b.slug));
    if (!row || row.commercialCollection !== 'signature' || row.visibility !== 'public' || review.sourceId === 'B6-BOX-050'
      || addresses.filter(address => address.canonical === true && address.slug === review.canonicalSlug).length !== 1)
      throw Error('Approved contents no longer match the published identity.');
    const before = observed(row, 'contents'), revision = observed(row, '__v');
    return { ...review, before, revision, protectedHash: digest(capture(row, fields)), addressesHash: digest(addresses.map(address => capture(address, Object.keys(addressProjection)))) };
  }).filter(row => !same(row.before.value, row.contents));
  return planWithDigest({ version: contentsVersion, operations });
}

export function buildExpandedConfigurationPlan(snapshot, configuration) {
  const settings = snapshot.site?.signatureAddOns;
  if (!settings) throw Error('Current extras settings and revision are required.');
  const approved = addOnSettingsInput.parse({ expectedRevision: settings.revision, maxPerBox: settings.maxPerBox, items: settings.items, expanded: configuration });
  if (!approved.expanded || approved.expanded.pendingPrice === true) throw Error('This configuration plan approves priced expansion only.');
  const next = { ...settings, expanded: approved.expanded, revision: nextRevision(settings.revision) };
  return planWithDigest({ version: expandedConfigVersion, operations: [{ id: String(snapshot.site._id), before: settings, after: next }] });
}

async function changeContents(operation, phase, session) {
  const filter = { _id: objectId(operation.productId), externalCatalogId: operation.sourceId };
  const current = await Product.collection.findOne(filter, { projection, session, maxTimeMS: 3000 });
  const addresses = await ProductAddress.collection.find({ productId: filter._id }, { projection: addressProjection, session, maxTimeMS: 3000, limit: 200 }).toArray();
  addresses.sort((a, b) => a.slug.localeCompare(b.slug));
  const afterRevision = nextRevision(operation.revision.value ?? 0);
  const want = phase === 'apply' ? operation.before : { present: true, value: operation.contents };
  const revision = phase === 'apply' ? operation.revision : { present: true, value: afterRevision };
  if (!current || !unchanged(current, operation) || digest(addresses) !== operation.addressesHash
    || !same(observed(current, 'contents'), want) || !same(observed(current, '__v'), revision))
    throw Error('Contents conflict for ' + operation.sourceId + '. Capture and review current values.');
  if (phase === 'verify') return;
  const writing = phase === 'apply' ? { present: true, value: operation.contents } : operation.before;
  const update = { $set: { __v: phase === 'apply' ? afterRevision : nextRevision(afterRevision), updatedAt: new Date(),
    ...(writing.present ? { contents: writing.value } : {}) }, ...(!writing.present ? { $unset: { contents: '' } } : {}) };
  const result = await Product.collection.updateOne({
    ...filter, ...observedFilter('__v', revision), ...observedFilter('contents', want),
  }, update, { session });
  if (result.matchedCount !== 1) throw Error('Contents write conflict for ' + operation.sourceId + '.');
}

async function changeExpanded(operation, phase, session) {
  const filter = { _id: objectId(operation.id), key: 'website-v1' };
  const current = await SiteContent.collection.findOne(filter, { projection: { signatureAddOns: 1 }, session, maxTimeMS: 3000 });
  const expected = phase === 'apply' ? operation.before : operation.after;
  if (!same(current?.signatureAddOns, expected)) throw Error('Extras configuration changed since approval.');
  const next = phase === 'apply' ? operation.after : { ...operation.before, revision: nextRevision(operation.after.revision) };
  const result = await SiteContent.collection.updateOne({ ...filter, 'signatureAddOns.revision': expected.revision },
    { $set: { signatureAddOns: next, updatedAt: new Date() } }, { session });
  if (result.matchedCount !== 1) throw Error('Configuration write conflict.');
}

// This entry point is intentionally restricted to test replicas. The digest
// from an offline review is not production permission or a connected target.
export async function rehearseV121Migration({ plan, approvedDigest, phase, afterBatch = () => {}, afterOperation = () => {} }) {
  const connection = Product.db;
  if (process.env.NODE_ENV !== 'test' || !assertConnectedDatabase(connection, { target: 'local', nodeEnv: 'test' }).disposableTest)
    throw Error('v12.1 migration rehearsal requires the disposable test replica.');
  return runMigration(connection, { plan, approvedDigest, phase, afterBatch, afterOperation });
}

export async function runProductionContentsMigration(configuration, identity, options) {
  const connection = Product.db;
  assertDatabaseWriteAllowed(connection, configuration);
  if (configuration.nodeEnv !== 'production' || configuration.databaseTarget !== 'production'
    || new URL(configuration.mongoUri).hostname !== productionContentsHost) throw Error('Use the approved contents migration target.');
  const hello = await connection.db.command({ hello: 1 }, { timeoutMS: 3500 });
  if (hello.setName !== identity.replicaSet || !hello.logicalSessionTimeoutMinutes) throw Error('Replica-set identity mismatch.');
  if (!['apply', 'rollback', 'verify'].includes(options.phase) || options.plan.version !== contentsVersion)
    throw Error('Production supports the contents-only plan.');
  if (options.phase !== 'verify' && (!hello.isWritablePrimary || !options.fenceVerified))
    throw Error('The production writer and a current writer fence are required.');
  return runMigration(connection, options);
}

export const productionContentsHost = 'taw-production.oialf4z.mongodb.net';
export const contentsReceiptsCollection = 'v121_migration_receipts';

async function runMigration(connection, { plan, approvedDigest, phase, afterBatch = () => {}, afterOperation = () => {} }) {
  const { digest: planDigest, ...payload } = plan;
  if (!['apply', 'rollback', 'verify'].includes(phase) || ![contentsVersion, expandedConfigVersion].includes(plan.version)
    || planDigest !== approvedDigest || digest(payload) !== planDigest || !Array.isArray(plan.operations) || plan.operations.length > 85)
    throw Error('A matching reviewed plan and supported rehearsal phase are required.');
  // The fixture creates this collection before use. The receipt's unique _id
  // competes in the same transaction as the changes it certifies.
  const receipts = connection.db.collection(contentsReceiptsCollection);
  const size = 5;
  for (let offset = 0; offset < plan.operations.length; offset += size) {
    const operations = plan.operations.slice(offset, offset + size);
    const batch = offset / size;
    const key = planDigest + ':' + batch;
    await connection.transaction(async session => {
      const receipt = await receipts.findOne({ _id: key }, { session, maxTimeMS: 3000 });
      if (phase === 'verify') {
        if (receipt?.phase !== 'apply') throw Error('Missing committed receipt for batch ' + batch + '.');
        for (const operation of operations) await changeContents(operation, 'verify', session);
        return;
      }
      if (receipt?.phase === phase || phase === 'rollback' && !receipt) return;
      if (phase === 'apply' && receipt || phase === 'rollback' && receipt.phase !== 'apply')
        throw Error('Rollback requires a matching committed receipt; rolled-back batches need a newly reviewed plan.');
      for (const operation of operations) {
        await (plan.version === contentsVersion ? changeContents : changeExpanded)(operation, phase, session);
        await afterOperation({ batch, id: operation.sourceId ?? operation.id });
      }
      const revisionRecord = { phase, at: new Date() };
      if (receipt) await receipts.updateOne({ _id: key, phase: 'apply' },
        { $set: { phase }, $push: { history: revisionRecord } }, { session });
      else await receipts.insertOne({ _id: key, planDigest, batch, phase,
        identities: operations.map(item => item.sourceId ?? item.id), history: [revisionRecord] }, { session });
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
    await afterBatch({ batch, phase });
  }
}
