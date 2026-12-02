import mongoose from 'mongoose';
import { createHash } from 'node:crypto';
import { Category } from '../models/Category.js';
import { Product } from '../models/Product.js';
import { ProductAddress } from '../models/ProductAddress.js';
import { ComponentOption } from '../models/ComponentOption.js';
import { GiftBoxComponentSetting } from '../models/GiftBoxComponentSetting.js';
import { ShippingConfig } from '../models/ShippingConfig.js';
import { SiteContent } from '../models/SiteContent.js';
import { Occasion } from '../models/Occasion.js';
import { V12MigrationBatch } from '../models/V12MigrationBatch.js';
import { assertDatabaseWriteAllowed } from '../config/database-safety.js';
import { verifyDatabaseSchema } from '../config/schema.js';
import { migrationVersion, productGuardFields, capture, canonicalJson, digest, same } from './v12-migration-plan.js';

const batchSize = 25;
const bound = 20_000;
const pageSize = 200;
const stringId = /^[a-f0-9]{24}$/;
const categoryFields = ['_id', '__v', 'name', 'parentId', 'active', 'importCategoryKey', 'slug', 'imageKey'];
const siteFields = ['_id', 'key', '__v', 'storefront', 'signatureAddOns'];
const settingFields = ['_id', '__v', 'componentId', 'displayName', 'enabled', 'available', 'pricePiastres', 'priceApproval', 'priceApprovedAt', 'priceApprovedBy', 'inventoryMode', 'inventoryQuantity'];
const componentEvidence = ({ priceApprovedBy, ...setting }) => ({ ...setting, priceApprovedBy: Boolean(priceApprovedBy) });
const projection = keys => Object.fromEntries(keys.map(key => [key, 1]));
export class V12MigrationError extends Error {}
const halt = message => { throw new V12MigrationError(message); };
const objectId = id => {
  if (!stringId.test(id)) halt('Invalid snapshot identity.');
  return new mongoose.Types.ObjectId(id);
};

async function readPages(model, keys, session) {
  const all = [];
  let after = null;
  for (;;) {
    const rows = await model.collection.find(after ? { _id: { $gt: after } } : {}, {
      projection: projection(keys), sort: { _id: 1 }, limit: pageSize, session, maxTimeMS: 4000,
    }).toArray();
    all.push(...rows);
    if (all.length > bound) halt('Snapshot exceeded its record limit.');
    if (rows.length < pageSize) return all;
    after = rows.at(-1)._id;
  }
}

export async function captureV12Snapshot(connection, configuration, identity) {
  assertDatabaseWriteAllowed(connection, configuration);
  const session = await connection.startSession();
  try {
    return await session.withTransaction(async () => {
      const products = await readPages(Product, productGuardFields, session);
      const categories = await readPages(Category, categoryFields, session);
      const addresses = await readPages(ProductAddress, ['_id', 'slug', 'productId', 'canonical'], session);
      const occasions = await readPages(Occasion, ['_id', '__v', 'slug', 'name', 'active', 'retired', 'order', 'imageKey'], session);
      const componentSettings = (await readPages(GiftBoxComponentSetting, settingFields, session)).map(componentEvidence);
      const components = await readPages(ComponentOption, ['_id', 'externalCatalogId', 'mainImageKey', 'galleryKeys'], session);
      const site = await SiteContent.collection.findOne({ key: 'website-v1' }, { projection: projection(siteFields), session, maxTimeMS: 3000 });
      const shipping = await ShippingConfig.collection.findOne({ key: 'egypt-v1' }, { projection: { _id: 0, __v: 1, key: 1, approved: 1, deliveryRules: 1, cairoGizaPiastres: 1, otherGovernoratesPiastres: 1 }, session, maxTimeMS: 3000 });
      return JSON.parse(canonicalJson({ version: migrationVersion, ...identity, database: connection.name, products, categories, addresses, occasions, componentSettings, components, site, shipping }));
    }, { readConcern: { level: 'snapshot' } });
  } finally {
    await session.endSession();
  }
}

function compareFields(row, fields) {
  return Object.fromEntries(fields.map(key => [key, Object.hasOwn(row, key) ? { $eq: row[key], $exists: true } : { $exists: false }]));
}

function changedRevision(row) {
  const old = row.__v ?? 0;
  if (!Number.isSafeInteger(old) || old < 0 || old >= Number.MAX_SAFE_INTEGER - 1) halt('Invalid recorded revision.');
  return old + 1;
}

async function assertUpdate(result, operation) {
  if (result.matchedCount !== 1) halt('Migration conflict on ' + operation.kind + ' ' + operation.id + '. Capture and review current state.');
}

async function fenceReferences(operation, snapshot, session) {
  for (const id of [operation.before.categoryId, operation.before.subcategoryId].filter(Boolean)) {
    const expected = snapshot.categories.find(category => category._id === id);
    const actual = await Category.collection.findOne({ _id: objectId(id) }, { projection: projection(categoryFields), session });
    if (!actual || !same(actual, expected)) halt('Category changed for product ' + operation.id + '.');
    await assertUpdate(await Category.collection.updateOne(compareFields(actual, categoryFields), { $inc: { relationshipRevision: 1 } }, { session }), operation);
  }
  for (const slug of operation.set.occasionSlugs || []) {
    const previous = snapshot.occasions.find(value => value.slug === slug);
    const filter = { slug, active: true, retired: { $ne: true }, __v: previous ? previous.__v ?? { $exists: false } : 0 };
    await assertUpdate(await Occasion.collection.updateOne(filter, { $inc: { membershipFence: 1 } }, { session }), operation);
  }
}

async function productOperation(operation, snapshot, phase, session) {
  const { before, set } = operation;
  const filter = { _id: objectId(operation.id) };
  const current = await Product.collection.findOne(filter, { projection: projection(productGuardFields), session });
  const afterRevision = changedRevision(before);
  const snapshotImage = phase === 'apply' ? before : { ...before, ...set, __v: afterRevision };
  if (!current || !same(current, snapshotImage)) halt('Product changed since the recorded ' + phase + ' precondition: ' + operation.id);
  if (phase === 'apply') await fenceReferences(operation, snapshot, session);
  const restore = capture(before, Object.keys(set));
  const unset = Object.fromEntries(Object.keys(set).filter(key => !Object.hasOwn(restore, key)).map(key => [key, '']));
  const update = phase === 'apply'
    ? { $set: { ...set, __v: afterRevision, updatedAt: new Date() } }
    : { $set: { ...restore, __v: afterRevision + 1, updatedAt: new Date() }, ...(Object.keys(unset).length ? { $unset: unset } : {}) };
  await assertUpdate(await Product.collection.updateOne({ ...filter, ...compareFields(current, productGuardFields) }, update, { session }), operation);
}

async function siteOperation(operation, phase, session) {
  const { before, set } = operation;
  const filter = { key: 'website-v1' };
  const current = await SiteContent.collection.findOne(filter, { projection: projection(siteFields), session });
  if (phase === 'apply') {
    if (!same(current, before)) halt('Storefront configuration changed since the snapshot.');
    for (const expected of operation.componentChecks) {
      const actual = await GiftBoxComponentSetting.collection.findOne({ componentId: expected.componentId }, { projection: projection(settingFields), session });
      if (!actual || !same(componentEvidence(actual), expected)) halt('Signature extra settings changed since the snapshot.');
      // Serialize against both merchant saves and inventory consumption without changing the builder revision.
      await assertUpdate(await GiftBoxComponentSetting.collection.updateOne(compareFields(actual, settingFields), { $inc: { signatureMigrationFence: 1 } }, { session }), operation);
    }
    if (!current) await SiteContent.collection.insertOne({ ...filter, ...set, __v: 1, createdAt: new Date(), updatedAt: new Date() }, { session });
    else await assertUpdate(await SiteContent.collection.updateOne(compareFields(current, siteFields), { $set: { ...set, __v: changedRevision(before), updatedAt: new Date() } }, { session }), operation);
    return;
  }
  const expected = { ...(before || filter), ...set, __v: changedRevision(before || {}) };
  if (!current || !same(before ? current : Object.fromEntries(Object.entries(current).filter(([key]) => key !== '_id')), expected))
    halt('Storefront configuration changed after migration.');
  const restore = capture(before || {}, Object.keys(set));
  const unset = Object.fromEntries(Object.keys(set).filter(key => !Object.hasOwn(restore, key)).map(key => [key, '']));
  await assertUpdate(await SiteContent.collection.updateOne(compareFields(current, siteFields), {
    $set: { ...restore, __v: changedRevision(current), updatedAt: new Date() }, ...(Object.keys(unset).length ? { $unset: unset } : {}),
  }, { session }), operation);
}

async function occasionOperation(operation, phase, session) {
  const { set } = operation;
  const existing = await Occasion.collection.findOne({ slug: set.slug }, { session });
  if (phase === 'apply') {
    if (existing) halt('Occasion already exists: ' + set.slug);
    await Occasion.create([set], { session });
    return;
  }
  if (!existing || existing.__v !== 0 || !same(capture(existing, Object.keys(set)), set) || existing.imageKey || existing.retired
    || await Product.collection.findOne({ occasionSlugs: set.slug }, { projection: { _id: 1 }, session }))
    halt('Occasion has merchant edits or memberships: ' + set.slug);
  const removed = await Occasion.collection.deleteOne({ _id: existing._id, __v: 0, membershipFence: existing.membershipFence }, { session });
  if (removed.deletedCount !== 1) halt('Occasion changed before rollback: ' + set.slug);
}

function partition(operations) {
  const batches = [];
  for (const kind of ['occasion', 'product', 'site']) {
    const group = operations.filter(operation => operation.kind === kind);
    for (let index = 0; index < group.length; index += batchSize) batches.push(group.slice(index, index + batchSize));
  }
  return batches;
}
const receiptKey = (plan, phase, index) => createHash('sha256').update([plan.planDigest, phase, index].join(':')).digest('hex');

export async function runV12Migration(connection, configuration, plan, snapshot, phase, onBatch = () => {}) {
  const { disposableTest } = assertDatabaseWriteAllowed(connection, configuration);
  if (!['apply', 'rollback', 'verify'].includes(phase)
    || (connection.name !== plan.database && !(disposableTest && plan.database === 'tapandwrap_dev' && plan.target === 'local'))
    || plan.target !== configuration.databaseTarget || plan.database !== snapshot.database) halt('Migration target mismatch.');
  const { planDigest, ...body } = plan;
  if (digest(body) !== planDigest || digest(snapshot) !== plan.snapshotDigest) halt('Migration digest mismatch.');
  await verifyDatabaseSchema(configuration, { models: [Product, Category, Occasion, SiteContent, V12MigrationBatch] });
  const batches = partition(plan.operations);
  const indices = batches.map((_, index) => index);
  if (phase === 'rollback') indices.reverse();
  const summarize = { phase, planDigest: plan.planDigest, totalBatches: batches.length, committed: 0, skipped: 0 };
  for (const index of indices) {
    assertDatabaseWriteAllowed(connection, configuration);
    const forward = receiptKey(plan, 'apply', index);
    const backward = receiptKey(plan, 'rollback', index);
    if (phase === 'verify') {
      if (!await V12MigrationBatch.exists({ _id: forward }).maxTimeMS(3000) || await V12MigrationBatch.exists({ _id: backward }).maxTimeMS(3000))
        halt('Batch is missing or rolled back: ' + (index + 1));
      summarize.committed++;
      continue;
    }
    const session = await connection.startSession();
    try {
      const state = await session.withTransaction(async () => {
        const applied = await V12MigrationBatch.collection.findOne({ _id: forward }, { session });
        const rolledBack = await V12MigrationBatch.collection.findOne({ _id: backward }, { session });
        if (phase === 'apply' && rolledBack) halt('This plan was rolled back. Review a fresh snapshot and plan.');
        if (phase === 'apply' ? applied : !applied || rolledBack) return 'skipped';
        const group = phase === 'rollback' ? [...batches[index]].reverse() : batches[index];
        for (const operation of group) {
          if (operation.kind === 'product') await productOperation(operation, snapshot, phase, session);
          if (operation.kind === 'occasion') await occasionOperation(operation, phase, session);
          if (operation.kind === 'site') await siteOperation(operation, phase, session);
        }
        await V12MigrationBatch.create([{ _id: phase === 'apply' ? forward : backward, phase, planDigest: plan.planDigest, operationCount: group.length }], { session });
        return 'committed';
      }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, maxCommitTimeMS: 8000 });
      summarize[state]++;
      onBatch({ index: index + 1, phase, state });
    } catch (error) {
      // If commit acknowledgement was lost, a rerun observes the atomic receipt.
      onBatch({ index: index + 1, phase, state: error instanceof V12MigrationError ? 'conflict' : 'outcome-unconfirmed' });
      throw error;
    } finally {
      await session.endSession();
    }
  }
  return summarize;
}
