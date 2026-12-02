import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { startTestDatabase } from './helpers/database.js';
import { env } from '../src/config/env.js';
import { Product } from '../src/models/Product.js';
import { Category } from '../src/models/Category.js';
import { SiteContent } from '../src/models/SiteContent.js';
import { Order } from '../src/models/Order.js';
import { Cart } from '../src/models/Cart.js';
import { Upload } from '../src/models/Upload.js';
import { addCartItem, cartResponse, readCart, mergeGuestCart, removeCartItem } from '../src/commerce/cart.js';
import { quoteCartLine } from '../src/commerce/pricing.js';
import { prepareCheckout, placeOrder } from '../src/commerce/orders.js';
import { quoteProductEngraving, productEngravingPrice } from '../src/product-engraving/service.js';
import { productEngravingCartInput } from '../src/product-engraving/contracts.js';
import { productSurfaceId } from '../../shared/product-engraving.mjs';
import { EngravingServiceConfiguration } from '../src/models/EngravingServiceConfiguration.js';
import { publishConfiguration } from '../src/engraving/configuration.js';
import { engravingQuote } from '../src/engraving/pricing.js';
import { updateProduct } from '../src/catalog/service.js';
import { INITIAL_ENGRAVING_TYPES, ICON_REGISTRY, FONT_REGISTRY } from '../../shared/engraving/definitions.mjs';
import { signUpload, completeUpload, openPrivateUpload } from '../src/commerce/uploads.js';
import { commerceOwnerContext } from '../src/commerce/ownership.js';
import { createMemoryStorage, setStorageForTests } from '../src/commerce/storage.js';
import { publicProductEngraving } from '../src/catalog/public-presentation.js';
import { presentOrder } from '../src/commerce/order-presentation.js';
const owner = `guest:${'a'.repeat(64)}`, other = `guest:${'b'.repeat(64)}`, previous = { ...env };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADElEQVQImWO4NbsXAARVAgOYIL6CAAAAAElFTkSuQmCC', 'base64');
let database, product, storage;
before(async () => { database = await startTestDatabase({ transactions: true }); await SiteContent.createCollection(); await SiteContent.createIndexes(); await EngravingServiceConfiguration.createCollection(); await EngravingServiceConfiguration.createIndexes(); });
after(async () => { Object.assign(env, previous); setStorageForTests(); await database?.stop(); });
beforeEach(async () => {
  for (const model of Object.values(mongoose.models)) await model.deleteMany({});
  env.checkoutEnabled = true; process.env.CATALOG_MEDIA_BASE_URL = 'https://media.example.test';
  storage = createMemoryStorage(); setStorageForTests(storage);
  const category = await Category.create({ name: 'Synthetic', slug: 'synthetic' });
  product = await Product.create({ name: 'Synthetic product', slug: 'synthetic-product', categoryId: category._id, mainImageKey: 'fixture/item.webp', galleryKeys: ['fixture/item.webp', 'fixture/other.webp'], visibility: 'public', status: 'ready', reviewRequired: false, priceApproved: true, pricePiastres: 35000, inventory: { mode: 'tracked', quantity: 10, approved: true, available: true }, productEngraving: { version: 1, imageKey: 'fixture/item.webp', width: 900, height: 600, fontIds: FONT_REGISTRY.map(font => font.id), materials: ['Wood'], placements: ['Front'] } });
});
const customer = { name: 'Synthetic Customer', email: 'synthetic@example.test', phone: '01012345678', governorate: 'cairo', address: 'Disposable fixture address' };
async function visualEntry({ artworkId } = {}) {
  const designKey = randomUUID();
  const layers = [{ id: 'words', type: 'text', text: 'For Nour', fontId: FONT_REGISTRY[0].id, color: 'grey', x: .5, y: .4, width: .4, aspectRatio: 3 }];
  if (artworkId) layers.push({ id: 'art', type: 'image', assetId: artworkId, x: .6, y: .7, width: .2, aspectRatio: 1 });
  const specification = { contractVersion: 'product-engraving-v1', designKey, configurationVersion: 1, material: 'Wood', placement: 'Front',
    design: { version: 'visual-engraving-v1', surface: { assetId: productSurfaceId(product._id, 1), aspectRatio: 1.5 }, layers } };
  const quote = await quoteProductEngraving(product.toObject(), specification, owner, { preview: true, files: false, basePricePiastres: product.pricePiastres });
  return { productId: String(product._id), quantity: 1, operationKey: randomUUID(), productEngraving: { ...specification, reviewFingerprint: quote.reviewFingerprint } };
}

test('plain purchases preserve variant pricing, visibility, stock and checkout gates', async () => {
  const input = { productId: String(product._id), quantity: 1 };
  assert.equal((await quoteCartLine(input, owner)).unitPricePiastres, 35000);
  assert.equal((await quoteCartLine(input, owner)).productEngravingSnapshot, undefined);
  product.variants = [{ key: 'gold', attributes: [{ name: 'Color', value: 'Gold' }], pricePiastres: 42000, priceApproved: true,
    inventory: { mode: 'tracked', quantity: 2, approved: true, available: true } }];
  await product.save();
  const variant = { ...input, variantKey: 'gold' };
  assert.equal((await quoteCartLine(variant, owner)).unitPricePiastres, 42000);
  await assert.rejects(quoteCartLine({ ...variant, quantity: 3 }, owner), { code: 'INSUFFICIENT_STOCK' });
  await assert.rejects(quoteCartLine(input, owner), { code: 'VARIANT_REQUIRED' });
  await addCartItem(owner, variant);
  const checkoutKey = randomUUID();
  env.checkoutEnabled = false;
  await assert.rejects(prepareCheckout(owner, { checkoutKey, paymentMethod: 'cod' }), { code: 'CHECKOUT_DISABLED' });
  env.checkoutEnabled = true;
  await prepareCheckout(owner, { checkoutKey, paymentMethod: 'cod', governorate: 'cairo' });
  const order = await placeOrder(owner, { checkoutKey, paymentMethod: 'cod', customer });
  assert.equal(order.paymentState, 'unpaid');
  assert.deepEqual(order.allowedPaymentMethods, ['cod', 'instapay']);
  await Product.updateOne({ _id: product._id }, { $set: { visibility: 'withdrawn' } });
  await assert.rejects(addCartItem(owner, variant), { code: 'PRODUCT_UNAVAILABLE' });
});

test('archived visual specifications reject injected prices, geometry, assets and lettering', async () => {
  const value = await visualEntry();
  for (const mutate of [s => s.price = 1, s => s.design.layers[0].x = -1, s => s.design.layers[0].fontId = 'fake',
    s => s.design.layers[0].type = 'icon', s => s.design.layers[0].url = 'https://private.invalid']) {
    const spec = structuredClone(value.productEngraving);
    mutate(spec);
    assert.equal(productEngravingCartInput.safeParse(spec).success, false);
  }
  for (const mutate of [s => s.configurationVersion++, s => s.design.surface.assetId = 'another-product',
    s => s.design.surface.aspectRatio = 1, s => s.material = 'Fake', s => s.placement = 'Fake']) {
    const spec = structuredClone(value.productEngraving);
    mutate(spec);
    await assert.rejects(quoteProductEngraving(product.toObject(), spec, owner, { files: false, basePricePiastres: 35000 }));
  }
});

test('the retired workflow rejects new writes, stale cart replacements and guest cart bypasses', async () => {
  const value = await visualEntry();
  await assert.rejects(addCartItem(owner, value), { code: 'PRODUCT_ENGRAVING_RETIRED' });
  await assert.rejects(signUpload(owner, { purpose: 'artwork', fieldKey: 'product_engraving_artwork', productId: String(product._id),
    designKey: value.productEngraving.designKey, ownerContext: commerceOwnerContext(owner), mimeType: 'image/png', sizeBytes: png.length }),
  { code: 'PRODUCT_ENGRAVING_RETIRED' });
  const id = randomUUID();
  await Cart.create({ owner, expiresAt: new Date(Date.now() + 60_000), items: [
    { id, kind: 'product', identity: 'archived', productId: product._id, quantity: 1, productEngraving: value.productEngraving },
  ] });
  const saved = (await cartResponse(owner)).cart.items[0];
  assert.equal(saved.valid, false);
  assert.equal(saved.errorCode, 'PRODUCT_ENGRAVING_RETIRED');
  assert.equal(saved.productEngraving, undefined);
  await assert.rejects(addCartItem(owner, { ...value, replaceLineId: id, replaceFingerprint: 'a'.repeat(64) }), { code: 'PRODUCT_ENGRAVING_RETIRED' });
  await assert.rejects(mergeGuestCart(owner, 'user:' + new mongoose.Types.ObjectId()), { code: 'PRODUCT_ENGRAVING_RETIRED' });
  assert.equal((await readCart(owner)).items.length, 1);
  await assert.rejects(prepareCheckout(owner, { checkoutKey: randomUUID(), paymentMethod: 'cod' }), { code: 'PRODUCT_ENGRAVING_RETIRED' });
  await removeCartItem(owner, id);
  assert.equal((await readCart(owner)).items.length, 0);
});

test('an unrelated catalogue edit preserves the legacy configuration and a new engraving setup is rejected', async () => {
  const actor = { _id: new mongoose.Types.ObjectId(), role: 'admin' };
  await assert.rejects(updateProduct(product._id, { expectedRevision: product.__v,
    productEngraving: { mode: 'text', fontIds: ['engraving-amiri-v1'], colorIds: ['black'], materials: ['Wood'] } }, { actor }), { code: 'PRODUCT_ENGRAVING_RETIRED' });
  const edited = await updateProduct(product._id, { expectedRevision: product.__v, description: 'Updated description' }, { actor });
  assert.deepEqual(edited.productEngraving, product.toObject().productEngraving);
  assert.equal(edited.pricePiastres, 35000);
  assert.equal(edited.inventory.quantity, 10);
});

for (const method of ['cod', 'instapay']) test(`mixed standalone/product ${method} keeps engraving independent after catalogue retirement`, async () => {
  Object.assign(env, { engravingEnabled: true, engravingConfigurationEnabled: true });
  const admin = { _id: new mongoose.Types.ObjectId(), role: 'admin', active: true };
  const configuration = await publishConfiguration({ ...INITIAL_ENGRAVING_TYPES[0], pricePiastres: 13750, status: 'active', assetsApproved: true, fontIds: FONT_REGISTRY.map(font => font.id), iconIds: [ICON_REGISTRY[0].id], placements: [] }, 0, admin);
  const itemKey = randomUUID(), signed = await signUpload(owner, { purpose: 'engraving_service', ownerContext: commerceOwnerContext(owner), engravingItemKey: itemKey, fieldKey: 'item_photo', mimeType: 'image/png', sizeBytes: png.length });
  const photo = await Upload.findById(signed.upload.id).select('+temporaryKey'); storage.put(photo.temporaryKey, png); await completeUpload(photo._id, owner);
  const specification = { contractVersion: 'engraving-spec-v1', itemKey, typeId: configuration.typeId, configurationVersion: configuration.version, description: '', placement: { kind: 'help' }, content: { mode: 'icons', iconId: ICON_REGISTRY[0].id }, requestedAppearance: 'black', specialRequests: '', itemPhotoUploadId: String(photo._id) };
  await addCartItem(owner, { kind: 'engraving_service_v1', operationKey: randomUUID(), quantity: 1, specification, reviewFingerprint: (await engravingQuote(specification, owner)).reviewFingerprint });
  await addCartItem(owner, { productId: String(product._id), quantity: 1 });
  const checkoutKey = randomUUID(); await prepareCheckout(owner, { checkoutKey, paymentMethod: method, governorate: 'cairo' }); const dto = await placeOrder(owner, { checkoutKey, paymentMethod: method, customer }); const saved = await Order.findById(dto.id).lean();
  assert.equal(saved.accountingVersion, 2); assert.equal(saved.paymentGroups.find(group => group.id === 'engraving').amountPiastres, 13750); assert.equal(saved.paymentGroups.find(group => group.id === 'merchandise').amountPiastres, 35000); assert.equal(saved.engraving.items.length, 1);
});

async function textEntry({ variantKey = null, text = 'For Nour', fontId = 'engraving-rochester-v1', colorId = 'black' } = {}) {
  const specification = { contractVersion: 'product-engraving-v2', designKey: randomUUID(), configurationVersion: product.productEngraving.version, material: 'Wood', text, fontId, colorId };
  const basePricePiastres = product.variants.find(v => v.key === variantKey)?.pricePiastres ?? product.pricePiastres;
  const quote = await quoteProductEngraving(product.toObject(), specification, owner, { preview: true, variantKey, basePricePiastres });
  return { kind: 'product', operationKey: randomUUID(), productId: String(product._id), variantKey, quantity: 1, productEngraving: { ...specification, reviewFingerprint: quote.reviewFingerprint } };
}
async function textConfiguration() { product.productEngraving = { version: 2, mode: 'text', materials: ['Wood'], fontIds: ['engraving-rochester-v1','engraving-amiri-v1'], colorIds: ['black','white'] }; await product.save(); }

for (const version of [1, 2]) test('historical engraving v' + version + ' retains saved accounting and allowlisted design', async () => {
  const artworkId = version === 1 ? new mongoose.Types.ObjectId() : null;
  if (version === 2) await textConfiguration();
  const value = version === 1 ? await visualEntry({ artworkId: String(artworkId) }) : await textEntry();
  const snapshot = await quoteProductEngraving(product.toObject(), value.productEngraving, owner, { files: false, basePricePiastres: 35000 });
  const engraving = { ...snapshot, basePricePiastres: 35000, snapshotVersion: 'product-engraving-order-v' + version };
  const saved = await Order.create({ owner, orderNumber: '123456', requestHash: 'historical-fixture', checkoutKey: randomUUID(), customer,
    paymentMethod: 'cod', paymentState: 'unpaid', accountingVersion: 1, personalized: true, allowedPaymentMethods: ['cod', 'instapay'],
    lines: [{ kind: 'product', name: product.name, productId: String(product._id), quantity: 1, unitPricePiastres: 45000,
      lineTotalPiastres: 45000, productEngraving: engraving, uploadIds: snapshot.uploadIds }],
    totals: { subtotalPiastres: 45000, totalPiastres: 45000, discountPiastres: 0, shippingPiastres: null }, uploadIds: snapshot.uploadIds });
  if (artworkId) {
    const objectKey = 'historical-fixture/artwork.png';
    storage.put(objectKey, png);
    await Upload.create({ _id: artworkId, owner, purpose: 'artwork', state: 'retained', mimeType: 'image/png', sizeBytes: png.length,
      objectKey, signedExpiresAt: new Date(0), expiresAt: new Date('9999-01-01'), orderId: saved._id });
    assert.ok(await openPrivateUpload(String(artworkId), owner));
    await assert.rejects(openPrivateUpload(String(artworkId), other));
    assert.deepEqual(storage.objects.get(objectKey).bytes, png);
  }
  await SiteContent.create({ productEngravingPricePiastres: 15000, productEngravingPriceVersion: 1 });
  assert.equal((await productEngravingPrice()).pricePiastres, 15000);
  const publicLine = presentOrder(saved).lines[0];
  assert.equal(publicLine.productEngraving.surchargePiastres, 10000);
  assert.equal(publicLine.lineTotalPiastres, 45000);
  assert.equal(publicLine.productEngraving.snapshotVersion, 'product-engraving-order-v' + version);
  assert.doesNotMatch(JSON.stringify(publicLine.productEngraving), /imageKey|assetId/);
  assert.equal(presentOrder(saved, { admin: true }).lines[0].productEngraving.surchargePiastres, 10000);
  assert.equal((await Order.findById(saved._id)).lines[0].productEngraving.surchargePiastres, 10000);
});

test('historical text configuration retains supported fonts and Arabic validation', async () => {
  await textConfiguration();
  assert.equal(publicProductEngraving(product).surface, undefined);
  const value = await textEntry();
  for (const patch of [{ text: '' }, { text: '  ' }, { text: 'x'.repeat(501) }, { fontId: 'fake' },
    { colorId: '#ffffff' }, { design: {} }, { artworkUploadIds: ['a'.repeat(24)] }, { surchargePiastres: 0 }])
    assert.equal(productEngravingCartInput.safeParse({ ...value.productEngraving, ...patch }).success, false);
  for (const patch of [{ fontId: 'engraving-allura-v1' }, { colorId: 'grey' }, { material: 'Metal' },
    { configurationVersion: 1 }, { text: 'حب', fontId: 'engraving-rochester-v1' }])
    await assert.rejects(quoteProductEngraving(product.toObject(), { ...value.productEngraving, ...patch }, owner, { files: false, basePricePiastres: 35000 }));
  const arabic = await textEntry({ text: 'بكل الحب', fontId: 'engraving-amiri-v1', colorId: 'white' });
  assert.equal((await quoteProductEngraving(product.toObject(), arabic.productEngraving, owner, { files: false, basePricePiastres: 35000 })).surchargePiastres, 10000);
  await assert.rejects(addCartItem(owner, arabic), { code: 'PRODUCT_ENGRAVING_RETIRED' });
});
