import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';
import { Product } from '../src/models/Product.js';
import { ProductAddress } from '../src/models/ProductAddress.js';
import { SiteContent } from '../src/models/SiteContent.js';
import { publicProductCard } from '../src/catalog/public-presentation.js';
import { buildContentsPlan, buildExpandedConfigurationPlan, rehearseV121Migration } from '../src/catalog/v121-contents-migration.js';
import { startTestDatabase } from './helpers/database.js';

test('reviewed contents insert and revision preserve exact source and media; receipts resume and conditionally roll back', async () => {
  const db = await startTestDatabase({ transactions: true });
  try {
    await mongoose.connection.createCollection('v121_migration_receipts');
    const fixtures = [];
    for (let index = 1; index <= 7; index++) {
      const externalCatalogId = 'B6-BOX-00' + index;
      const slug = 'contents-fixture-' + index;
      const row = await Product.create({ name: slug, slug, externalCatalogId, commercialCollection: 'signature',
        visibility: 'public', status: 'ready', categoryId: new mongoose.Types.ObjectId(),
        description: 'Merchant fixture copy', pricePiastres: 50000, mainImageKey: 'fixture/main.jpg',
        galleryKeys: ['fixture/main.jpg', 'fixture/second.jpg'], ...(index === 1 ? {} : { contents: [{ label: 'Original label', quantity: null }] }) });
      await ProductAddress.create([{ productId: row._id, slug, canonical: true }, { productId: row._id, slug: slug + '-alias', canonical: false }]);
      fixtures.push({ sourceId: externalCatalogId, productId: String(row._id), canonicalSlug: slug, contents: [{ label: 'Approved fixture roses', quantity: null }] });
    }
    const products = () => Product.collection.find().sort({ externalCatalogId: 1 }).toArray();
    const original = await products(), addresses = await ProductAddress.collection.find().toArray();
    const plan = buildContentsPlan({ products: original, addresses }, fixtures);
    const run = extra => rehearseV121Migration({ plan, approvedDigest: plan.digest, phase: 'apply', ...extra });
    const receipts = mongoose.connection.db.collection('v121_migration_receipts');
    await assert.rejects(run({ approvedDigest: 'invalid' }), /matching reviewed plan/);
    await assert.rejects(run({ afterOperation: ({ batch }) => { if (batch === 0) throw Error('Fixture interrupted during transaction'); } }), /interrupted/);
    assert.deepEqual(await products(), original);
    assert.equal(await receipts.countDocuments(), 0);
    await assert.rejects(run({ afterBatch: ({ batch }) => { if (batch === 0) throw Error('Fixture interrupted after commit'); } }), /interrupted/);
    assert.equal(await receipts.countDocuments(), 1);
    const changed = original.at(-1);
    await Product.collection.updateOne({ _id: changed._id }, { $set: { galleryKeys: ['fixture/merchant-main.jpg'] }, $inc: { __v: 1 } });
    await assert.rejects(run(), /B6-BOX-007/);
    assert.equal((await products())[5].contents[0].label, 'Original label');
    // Restore this synthetic edit solely to exercise resumption on the same
    // snapshot; in real use a changed merchant row needs another review.
    await Product.collection.replaceOne({ _id: changed._id }, changed);
    await run();
    const applied = await products();
    assert.equal(await receipts.countDocuments(), 2);
    assert.deepEqual(publicProductCard(applied[0]).contents, fixtures[0].contents);
    for (const [index, row] of applied.entries()) {
      const { contents, __v, updatedAt, ...fields } = row;
      assert.deepEqual(fields, Object.fromEntries(Object.entries(original[index]).filter(([key]) => !['contents', '__v', 'updatedAt'].includes(key))));
      assert.equal(__v, 1);
      assert.ok(updatedAt);
      assert.deepEqual(contents, fixtures[index].contents);
    }
    assert.deepEqual(await ProductAddress.collection.find().toArray(), addresses);
    await run();
    assert.deepEqual(await products(), applied);
    await Product.collection.updateOne({ _id: applied[1]._id }, { $set: { description: 'Fixture edit after contents apply' }, $inc: { __v: 1 } });
    await assert.rejects(run({ phase: 'rollback' }), /B6-BOX-002/);
    assert.deepEqual((await products())[0], applied[0]);
    await Product.collection.replaceOne({ _id: applied[1]._id }, applied[1]);
    await run({ phase: 'rollback' });
    const rolled = await products();
    assert.equal(Object.hasOwn(rolled[0], 'contents'), false);
    assert.deepEqual(rolled[1].contents, original[1].contents);
    assert.equal(rolled[0].__v, 2);
    await run({ phase: 'rollback' });
    assert.deepEqual(await products(), rolled);
    await assert.rejects(run(), /newly reviewed plan/);
  } finally { await db.stop(); }
});

test('expanded configuration rehearsal keeps legacy settings and never changes the runtime gate', async () => {
  const db = await startTestDatabase({ transactions: true });
  try {
    await mongoose.connection.createCollection('v121_migration_receipts');
    const legacy = { revision: 4, maxPerBox: 2, items: [{ kind: 'component', id: 'rose-red', enabled: false, maxQuantity: 1 }] };
    await SiteContent.create({ key: 'website-v1', signatureAddOns: legacy });
    const read = () => SiteContent.findOne({ key: 'website-v1' }).lean();
    const scope = { scope: 'all_other', categoryIds: [], excludedCategoryIds: [], excludedProductIds: [] };
    const site = await read();
    assert.throws(() => buildExpandedConfigurationPlan({ site }, { ...scope, pendingPrice: true }), /priced expansion/);
    const plan = buildExpandedConfigurationPlan({ site }, scope);
    await rehearseV121Migration({ plan, approvedDigest: plan.digest, phase: 'apply' });
    assert.deepEqual((await read()).signatureAddOns, { ...legacy, expanded: scope, revision: 5 });
    await rehearseV121Migration({ plan, approvedDigest: plan.digest, phase: 'rollback' });
    assert.deepEqual((await read()).signatureAddOns, { ...legacy, revision: 6 });
  } finally { await db.stop(); }
});

test('production-shaped contents CLI rehearses independent phases on the guarded disposable target', async () => {
  const { spawnSync } = await import('node:child_process');
  const { mkdir, mkdtemp, writeFile, readFile } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const db = await startTestDatabase({ transactions: true });
  try {
    const root = fileURLToPath(new URL('../../', import.meta.url));
    const local = join(root, 'local-data');
    await mkdir(local, { recursive: true });
    const dir = await mkdtemp(join(local, 'v121-cli-fixture-'));
    const snapshot = join(dir, 'snapshot.json'), approvals = join(dir, 'approvals.json'), plan = join(dir, 'plan.json');
    const row = await Product.create({ name: 'CLI fixture', slug: 'cli-fixture', externalCatalogId: 'B6-BOX-054', commercialCollection: 'signature',
      visibility: 'public', status: 'ready', categoryId: new mongoose.Types.ObjectId(), description: 'Kept fixture copy',
      mainImageKey: 'fixture/main.jpg', galleryKeys: ['fixture/main.jpg'], pricePiastres: 1400 });
    await ProductAddress.create({ productId: row._id, slug: 'cli-fixture', canonical: true });
    await writeFile(approvals, JSON.stringify({ records: [{ approved: true, sourceId: 'B6-BOX-054', productId: String(row._id),
      canonicalSlug: 'cli-fixture', contents: [{ label: 'Approved fixture label', quantity: null }] }] }));
    const { setName } = await mongoose.connection.db.command({ hello: 1 });
    const environment = Object.fromEntries(['PATH', 'Path', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP'].filter(key => process.env[key]).map(key => [key, process.env[key]]));
    function cli(...args) {
      return spawnSync(process.execPath, [join(root, 'server/scripts/v121-contents.mjs'), ...args, '--target', 'disposable'],
        { cwd: root, encoding: 'utf8', env: { ...environment, NODE_ENV: 'test', V121_DISPOSABLE_URI: db.uri, V121_EXPECT_REPLICA_SET: setName } });
    }
    function ok(...args) { const r = cli(...args); assert.equal(r.status, 0, r.stderr); return r.stdout; }
    assert.notEqual(cli('snapshot', '--output', snapshot).status, 0);
    assert.match(ok('snapshot', '--dry-run'), /"connected":false/);
    ok('snapshot', '--confirm-read', '--output', snapshot);
    ok('plan', '--snapshot', snapshot, '--approvals', approvals, '--output', plan);
    const { digest } = JSON.parse(await readFile(plan, 'utf8'));
    const input = ['--snapshot', snapshot, '--approvals', approvals, '--plan', plan, '--expect-plan', digest];
    assert.match(ok('apply', '--dry-run', ...input), /"writes":false/);
    assert.notEqual(cli('apply', '--confirm-read', '--confirm-writes', ...input).status, 0);
    ok('init', '--confirm-read', '--confirm-writes');
    ok('apply', '--confirm-read', '--confirm-writes', ...input);
    ok('apply', '--confirm-read', '--confirm-writes', ...input);
    ok('verify', '--confirm-read', ...input);
    const changed = await Product.findById(row.id).lean();
    assert.equal(changed.contents[0].label, 'Approved fixture label');
    assert.equal(changed.description, 'Kept fixture copy');
    assert.equal(changed.pricePiastres, 1400);
    assert.deepEqual(changed.galleryKeys, ['fixture/main.jpg']);
    ok('rollback', '--confirm-read', '--confirm-writes', ...input);
    assert.equal(Object.hasOwn(await Product.collection.findOne({ _id: row._id }), 'contents'), false);
    assert.notEqual(cli('verify', '--confirm-read', ...input).status, 0);
  } finally { await db.stop(); }
});
