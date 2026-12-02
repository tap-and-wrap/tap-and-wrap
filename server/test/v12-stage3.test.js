import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { startTestDatabase } from './helpers/database.js';
import { initializeDatabaseSchema } from '../src/config/schema.js';
import { Category } from '../src/models/Category.js';
import { Product } from '../src/models/Product.js';
import { SiteContent } from '../src/models/SiteContent.js';
import { Occasion } from '../src/models/Occasion.js';
import { V12MigrationBatch } from '../src/models/V12MigrationBatch.js';
import { sourceCategories, sourceDepartment, withdrawnIdentity } from '../src/catalog/commercial-collection.js';
import enrichment from '../src/catalog/v12-enrichment.json' with { type: 'json' };
import { buildV12Plan, digest, migrationVersion, verifyV12State } from '../src/catalog/v12-migration-plan.js';
import { captureV12Snapshot, runV12Migration } from '../src/catalog/v12-migration.js';
import { updateProductSchema } from '../src/catalog/validation.js';
import { mediaUrlForKey, publicProductDetail } from '../src/catalog/public-presentation.js';
import { derivativeKey, loadResponsiveMedia, readResponsiveManifest, responsiveVersion, sha256 } from '../src/catalog/responsive-media.js';
import { productSeoSignature } from '../../shared/product-seo.mjs';

function auditedFixture() {
  const categories = [{ _id: 'root', name: sourceDepartment, active: true }];
  const products = [];
  const addresses = [];
  for (const [id, subcategory] of sourceCategories) {
    if (!categories.some(row => row._id === subcategory)) categories.push({ _id: subcategory, parentId: 'root', name: subcategory, active: true });
    const copy = enrichment.signature[id];
    products.push({ _id: id, externalCatalogId: id, categoryId: 'root', subcategoryId: subcategory, catalogSource: { mainCategory: sourceDepartment, subcategory },
      visibility: id === withdrawnIdentity ? 'withdrawn' : 'public',
      ...(copy && { name: copy.name, description: copy.sourceDescription, mainImageKey: copy.gallery[0], galleryKeys: copy.gallery }) });
  }
  for (const [id, copy] of Object.entries(enrichment.other)) products.push({ _id: id, externalCatalogId: id, categoryId: 'root', visibility: 'public', name: copy.name, catalogSource: { subcategory: copy.sourceCategory } });
  for (let i = products.length; i < 1595; i++) products.push({ _id: 'other-' + i, categoryId: 'root', visibility: 'public' });
  for (const [index, product] of products.entries()) addresses.push({ slug: 'canonical-' + index, canonical: true, productId: product._id }, { slug: 'alias-' + index, canonical: false, productId: product._id });
  const componentSettings = [{ componentId: 'rose-red', displayName: 'Red rose', enabled: true, available: true, inventoryMode: 'made_to_order',
    pricePiastres: 4500, priceApproval: 'paid', priceApprovedAt: '2026-01-01', priceApprovedBy: 'fixture' },
  { componentId: 'plush-1', displayName: 'Plush', enabled: true, available: true, inventoryMode: 'tracked', inventoryQuantity: 0, pricePiastres: 3000 }];
  return { version: migrationVersion, database: 'tapandwrap_production', cluster: 'taw-production', host: 'example.invalid',
    categories, products, addresses, componentSettings, components: [], occasions: [], site: null, shipping: null };
}

test('audited source reconciles 85 signature, 1509 other and one withdrawn with specific content and nine occasions', () => {
  const fixture = auditedFixture();
  const original = digest(fixture);
  const plan = buildV12Plan(fixture, 'production');
  assert.equal(plan.snapshotDigest, original);
  assert.deepEqual(plan.counts, { publicSignature: 85, publicOther: 1509, withdrawn: 1, hidden: 0 });
  assert.deepEqual(Object.values(plan.memberships), [40, 40, 4, 5, 10, 2, 5, 1, 14]);
  assert.deepEqual(plan.selectedExtras, ['rose-red']);
  assert.equal(plan.operations.filter(row => row.kind === 'occasion').length, 9);
  assert.ok(!plan.operations.some(row => row.id === withdrawnIdentity));
  const changed = plan.operations.filter(row => row.set.description);
  assert.equal(changed.length, 85);
  assert.equal(new Set(changed.map(row => row.set.description)).size, 85);
  assert.ok(changed.every(row => row.set.contents.length && row.set.contents.every(item => item.quantity === null)));
  for (const { kind, id, set } of plan.operations) {
    if (kind === 'occasion') fixture.occasions.push(set);
    if (kind === 'site') fixture.site = set;
    if (kind === 'product') Object.assign(fixture.products.find(row => row._id === id), set);
  }
  assert.deepEqual(buildV12Plan(fixture, 'production').operations, []);
});

test('merchant overrides and copy survive while source and address drift fail closed', () => {
  const fixture = auditedFixture();
  const row = fixture.products.find(product => product._id === 'B6-BOX-054');
  Object.assign(row, { description: 'Merchant wording', contents: [], recipientTags: [], occasionSlugs: [] });
  fixture.site = { signatureAddOns: { revision: 7, maxPerBox: 2, items: [] } };
  const plan = buildV12Plan(fixture, 'production');
  assert.deepEqual(plan.operations.find(operation => operation.id === row._id).set, { commercialCollection: 'signature' });
  assert.deepEqual(plan.selectedExtras, []);
  assert.deepEqual(Object.keys(plan.operations.find(operation => operation.kind === 'site').set), ['storefront']);
  assert.ok(plan.conflicts.some(conflict => conflict.id === row._id));
  fixture.addresses[0].productId = 'orphan';
  assert.throws(() => buildV12Plan(fixture, 'production'), /Orphaned/);
  assert.equal(updateProductSchema.safeParse({ expectedRevision: 1, contents: [{ label: 'Roses', quantity: null }] }).success, true);
});

test('atomic receipts resume a partially applied plan, reject drift and scope rollback', async t => {
  const db = await startTestDatabase({ transactions: true });
  t.after(db.stop);
  const configuration = { databaseTarget: 'local', nodeEnv: 'test' };
  const models = [Product, Category, Occasion, SiteContent, V12MigrationBatch];
  await initializeDatabaseSchema(configuration, { authorized: true, models });
  const categoryId = new mongoose.Types.ObjectId();
  const productId = new mongoose.Types.ObjectId();
  await Category.collection.insertOne({ _id: categoryId, active: true, name: 'Gifts', slug: 'gifts' });
  await Product.collection.insertOne({ _id: productId, name: 'Fixture', slug: 'fixture', categoryId, visibility: 'public', pricePiastres: 150000 });
  const identity = { host: '127.0.0.1', cluster: 'local', replicaSet: 'test' };
  const snapshot = async () => ({ ...await captureV12Snapshot(mongoose.connection, configuration, identity), database: 'tapandwrap_dev' });
  const before = await snapshot();
  const plan = buildV12Plan(before, 'local');
  const run = (phase, report) => runV12Migration(mongoose.connection, configuration, plan, before, phase, report);
  await assert.rejects(run('apply', ({ state }) => { if (state === 'committed') throw Error('operator interrupted'); }), /operator interrupted/);
  await Product.collection.updateOne({ _id: productId }, { $set: { pricePiastres: 160000 } });
  await assert.rejects(run('apply'), /Product changed/);
  assert.equal((await Product.collection.findOne({ _id: productId })).pricePiastres, 160000);
  await Product.collection.updateOne({ _id: productId }, { $set: { pricePiastres: 150000 } });
  const resumed = await run('apply');
  assert.equal(resumed.skipped, 1);
  assert.equal(resumed.committed, 2);
  assert.equal((await run('verify')).committed, 3);
  const after = await snapshot();
  verifyV12State(before, after, plan);
  assert.deepEqual(buildV12Plan(after, 'local').operations, []);

  assert.equal((await run('rollback')).committed, 3);
  assert.equal((await run('rollback')).skipped, 3);
  assert.equal((await Occasion.countDocuments()), 0);
  assert.equal((await Product.collection.findOne({ _id: productId })).commercialCollection, undefined);
  await assert.rejects(run('apply'), /rolled back/);
  const rebased = await snapshot();
  const rebasedPlan = buildV12Plan(rebased, 'local');
  await runV12Migration(mongoose.connection, configuration, rebasedPlan, rebased, 'apply');
  await Product.collection.updateOne({ _id: productId }, { $set: { description: 'Later merchant edit' }, $inc: { __v: 1 } });
  await assert.rejects(runV12Migration(mongoose.connection, configuration, rebasedPlan, rebased, 'rollback'), /Product changed/);
  assert.equal((await Product.collection.findOne({ _id: productId })).description, 'Later merchant edit');
  assert.equal((await Occasion.countDocuments()), 9);
});

test('verified responsive entries expose intrinsic dimensions and original fallback, with no raw keys', async t => {
  const original = 'boxes/fixture.webp';
  const sourceDigest = '1'.repeat(64);
  const digestValue = '2'.repeat(64);
  const key = derivativeKey(original, sourceDigest, 400);
  const entry = { sourceDigest, width: 750, height: 900, variants: [{ width: 400, key, bytes: 32, digest: digestValue }] };
  const manifest = { version: responsiveVersion, origin: 'https://media.example/', verified: true, entries: { [original]: entry } };
  const bytes = Buffer.from(JSON.stringify(manifest));
  const manifestDigest = sha256(bytes);
  const before = process.env.CATALOG_MEDIA_BASE_URL;
  process.env.CATALOG_MEDIA_BASE_URL = manifest.origin;
  t.after(() => { if (before === undefined) delete process.env.CATALOG_MEDIA_BASE_URL; else process.env.CATALOG_MEDIA_BASE_URL = before; });
  const product = { _id: 'fixture', name: 'Fixture', slug: 'fixture', visibility: 'public', mainImageKey: original, galleryKeys: [original, 'boxes/other.webp'] };
  assert.equal(publicProductDetail(product).mainImageResponsive, undefined);
  await assert.rejects(loadResponsiveMedia(mediaUrlForKey, { manifestDigest, fetcher: async () => new Response('{}') }), /digest mismatch/);
  assert.throws(() => readResponsiveManifest({ ...manifest, entries: { [original]: { ...entry, width: 200 } } }), /derivative/);
  assert.equal(await loadResponsiveMedia(mediaUrlForKey, { manifestDigest, fetcher: async () => new Response(bytes) }), 1);
  const detail = publicProductDetail(product);
  assert.equal(detail.mainImageResponsive.height, 900);
  assert.deepEqual(detail.mainImageResponsive.sources.map(source => source.width), [400, 750]);
  assert.equal(detail.mainImageResponsive.sources.at(-1).url, detail.mainImageUrl);
  assert.equal(detail.galleryUrls.length, 2);
  assert.equal(detail.galleryResponsive[detail.galleryUrls[1]], undefined);
  assert.notEqual(productSeoSignature(detail), productSeoSignature({ ...detail, contents: [{ label: 'Roses', quantity: null }] }));
});
