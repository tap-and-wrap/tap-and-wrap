import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import '../src/app.js';
import { env } from '../src/config/env.js';
import { startTestDatabase } from './helpers/database.js';
import { Category } from '../src/models/Category.js';
import { Product } from '../src/models/Product.js';
import { Cart } from '../src/models/Cart.js';
import { Order } from '../src/models/Order.js';
import { DiscountCode } from '../src/models/DiscountCode.js';
import { GiftBoxComponentSetting } from '../src/models/GiftBoxComponentSetting.js';
import { Upload } from '../src/models/Upload.js';
import { ShippingConfig } from '../src/models/ShippingConfig.js';
import { FIXED_COMPONENTS } from '../../shared/gift-box/definitions.mjs';
import { addCartItem, addOnStockErrors, cartResponse, readCart, updateCartAddOns, updateCartQuantity } from '../src/commerce/cart.js';
import { confirmOrderDelivery, prepareCheckout, placeOrder } from '../src/commerce/orders.js';
import { createMemoryStorage, setStorageForTests } from '../src/commerce/storage.js';
import { signUpload, completeUpload } from '../src/commerce/uploads.js';
import { prepareCheckoutPayment, ownedCheckoutPayment, submitCheckoutPaymentProof } from '../src/commerce/checkout-payment.js';
import { publicSignatureAddOns, saveAddOnSettings, signatureAddOnPolicy } from '../src/commerce/signature-add-ons.js';
import { deliveryChoices, deliveryRules, deliveryInput } from '../src/commerce/delivery.js';
import { mutateOrderAccounting } from '../src/commerce/order-accounting.js';
import { photoEditFingerprint } from '../src/commerce/product-photos.js';
import { presentTrackingOrder } from '../src/commerce/tracking-presentation.js';

const previousCheckout = env.checkoutEnabled;
const owner = 'guest:' + '6'.repeat(64);
const actor = { role: 'admin', _id: new mongoose.Types.ObjectId() };
const customer = { name: 'Fixture customer', phone: '01012345678', governorate: 'cairo', address: 'Fixture address only' };
const rules = { sameDay: true, tomorrow: true, scheduled: true, cutoff: '12:00', preparationDays: 0, madeToOrderDays: 2, horizonDays: 7, destinations: ['cairo'], unavailableDates: [] };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADElEQVQImWO4NbsXAARVAgOYIL6CAAAAAElFTkSuQmCC', 'base64');
let fixture, host, extra, component, storage, category;

before(async () => {
  fixture = await startTestDatabase({ models: Object.values(mongoose.models), transactions: true });
  env.checkoutEnabled = true;
});
after(async () => { env.checkoutEnabled = previousCheckout; setStorageForTests(); await fixture?.stop(); });
beforeEach(async () => {
  for (const model of Object.values(mongoose.models)) await model.deleteMany({});
  storage = createMemoryStorage();
  setStorageForTests(storage);
  category = await Category.create({ name: 'Fixture category', slug: 'fixture-category' });
  host = await product('fixture-box', { commercialCollection: 'signature', pricePiastres: 18000 });
  extra = await product('fixture-extra', { addOnEligible: true });
  component = await GiftBoxComponentSetting.create({
    componentId: FIXED_COMPONENTS.find(item => item.category === 'chocolate').id,
    displayName: 'Fixture chocolate', displayOrder: 1, enabled: true, available: true,
    pricePiastres: 700, priceApproval: 'paid', priceApprovedBy: actor._id, priceApprovedAt: new Date(),
    inventoryMode: 'tracked', inventoryQuantity: 3, createdBy: actor._id, updatedBy: actor._id,
  });
});

function product(slug, overrides) {
  return Product.create({ name: slug, slug, categoryId: category._id, visibility: 'public', status: 'ready',
    mainImageKey: 'fixture/' + slug + '.webp', galleryKeys: ['fixture/' + slug + '.webp'], pricePiastres: 3000, priceApproved: true,
    inventory: { mode: 'tracked', quantity: 5, approved: true, available: true }, ...overrides });
}

async function extras() {
  const selections = [{ kind: 'product', id: String(extra._id), quantity: 1 }, { kind: 'component', id: component.componentId, quantity: 1 }];
  const items = selections.map(({ quantity, ...selection }) => ({ ...selection, enabled: true, maxQuantity: quantity + 1 }));
  const settings = await saveAddOnSettings({ expectedRevision: 0, maxPerBox: 3, items }, actor);
  assert.equal(settings.revision, 1);
  return { selections, items };
}

function add(overrides = {}) {
  return addCartItem(owner, { productId: String(host._id), quantity: 1, ...overrides });
}

test('free Arabic text and optional private photos keep distinct line identities', async () => {
  host.personalization.acceptCustomerPhotos = true;
  host.personalization.customerPhotosVersion = 1;
  await host.save();
  const text = '  أهلاً يا نور\nمع الحب  ';
  const withText = { personalization: { gift_message: text } };
  await add(withText);
  await add(withText);
  await add({ personalization: { gift_message: 'Another gift' } });
  const cart = (await add()).cart;
  assert.deepEqual(cart.items.map(item => item.quantity), [2, 1, 1]);
  assert.equal(cart.items[0].personalization.gift_message, text);
  assert.equal(cart.items[0].unitPricePiastres, 18000);
  assert.equal(cart.items[0].photoPurchase.mode, 'as_is');
  await assert.rejects(add({ personalization: { gift_message: 'أ'.repeat(301) } }), { code: 'INVALID_PERSONALIZATION' });
  await assert.rejects(add({ personalization: { gift_message: [] } }), { code: 'INVALID_PERSONALIZATION' });
  const signed = await signUpload(owner, { purpose: 'personalization', productId: String(host._id), fieldKey: 'customer_photos', mimeType: 'image/png', sizeBytes: png.length });
  const image = await Upload.findById(signed.upload.id).select('+temporaryKey');
  storage.put(image.temporaryKey, png);
  await completeUpload(image._id, owner);
  const { selections } = await extras();
  const attached = await add({ operationKey: randomUUID(), photoSelection: { contractVersion: 'product-photos-v2', configurationVersion: 1, mode: 'photos' },
    addOns: [selections[1]], personalization: { gift_message: text, customer_photos: [String(image._id)] } });
  assert.equal(attached.cart.items.at(-1).photoPurchase.mode, 'photos');
  assert.ok((await Upload.findById(image._id)).cartId);
  const saved = (await readCart(owner)).items.at(-1);
  const replaced = await add({ operationKey: randomUUID(), replaceLineId: saved.id, replaceFingerprint: photoEditFingerprint(saved),
    photoSelection: { contractVersion: 'product-photos-v2', configurationVersion: 1, mode: 'as_is' }, addOns: saved.addOns, personalization: { gift_message: text } });
  const edited = replaced.cart.items.find(row => row.id === saved.id);
  assert.equal(edited.photoPurchase.mode, 'as_is');
  assert.equal(edited.addOnItems[0].unitPricePiastres, 700);
  assert.equal(edited.personalization.gift_message, text);
  assert.equal((await Upload.findById(image._id)).cartId, undefined);
});

test('global and per-box policies reject unavailable, unpriced, recursive and client-priced extras', async () => {
  const { selections, items } = await extras();
  const customOnly = signatureAddOnPolicy({ commercialCollection: 'signature', addOnMode: 'custom', addOnMaxPerBox: 2, addOnComponentIds: [component.componentId] });
  assert.equal(customOnly.items[0].maxQuantity, 2);
  assert.deepEqual((await publicSignatureAddOns(host.toObject())).items.map(row => row.pricePiastres), [3000, 700]);
  await assert.rejects(saveAddOnSettings({ expectedRevision: 0, maxPerBox: 1, items }, actor), { code: 'EDIT_CONFLICT' });
  await assert.rejects(add({ addOns: [{ ...selections[0], pricePiastres: 1 }] }));
  await assert.rejects(add({ addOns: [{ ...selections[0], id: String(host._id) }] }), { code: 'ADD_ON_LIMIT' });
  host.addOnMode = 'custom';
  host.addOnComponentIds = [component.componentId];
  await host.save();
  await assert.rejects(add({ addOns: [selections[0]] }), { code: 'ADD_ON_LIMIT' });
  await add({ addOns: [selections[1]] });
  host.addOnMode = 'none';
  await host.save();
  await assert.rejects(add({ addOns: [selections[1]] }), { code: 'ADD_ON_LIMIT' });
  host.addOnMode = 'inherit';
  host.addOnMaxPerBox = null;
  await host.save();
  assert.equal((await publicSignatureAddOns(host.toObject())).maxPerBox, 3);
  extra.pricePiastres = null;
  extra.priceApproved = false;
  await extra.save();
  await assert.rejects(add({ addOns: [selections[0]] }), { code: 'ADD_ON_UNAVAILABLE' });
});

test('ordinary products can expose free optional text without activating archived required fields', async () => {
  extra.personalization = { requiredBeforePurchase: false, optionalTextEnabled: true, fields: [
    { key: 'dedication', label: 'Dedication', type: 'long_text', maxLength: 40, required: true },
    { key: 'reference', label: 'Archived image field', type: 'image', minFiles: 1, maxFiles: 1, required: true },
  ] };
  await extra.save();
  const item = { productId: String(extra._id), quantity: 1 };
  await addCartItem(owner, item);
  const cart = (await addCartItem(owner, { ...item, personalization: { dedication: 'For Sara' } })).cart;
  assert.equal(cart.items.length, 2);
  assert.equal(cart.items[1].personalization.dedication, 'For Sara');
  assert.equal(cart.items[1].unitPricePiastres, 3000);
  await assert.rejects(addCartItem(owner, { ...item, personalization: { reference: [] } }), { code: 'INVALID_PERSONALIZATION' });
});

test('stock combines ordinary extras and builder components by their authoritative source', async () => {
  const { selections } = await extras();
  const cart = (await add({ quantity: 2, addOns: selections })).cart;
  const line = cart.items[0];
  assert.equal(line.lineTotalPiastres, 43400);
  assert.equal((await Product.findById(extra._id)).inventory.quantity, 5);
  await assert.rejects(addCartItem(owner, { productId: String(extra._id), quantity: 4 }), { code: 'ADD_ON_STOCK_EXCEEDED' });
  await assert.rejects(updateCartQuantity(owner, line.id, 4), { code: 'ADD_ON_UNAVAILABLE' });
  const updated = (await updateCartAddOns(owner, line.id, [selections[0]], line.addOnEditToken)).cart.items[0];
  assert.equal(updated.lineTotalPiastres, 42000);
  await assert.rejects(updateCartAddOns(owner, line.id, [], line.addOnEditToken), { code: 'CART_EDIT_CONFLICT' });
  const id = component.componentId;
  const claim = quantity => ({ kind: 'gift_box_component', id, mode: 'tracked', quantity, stockLimit: 3 });
  assert.deepEqual([...addOnStockErrors([{ id: 'gift', valid: true, inventoryClaims: [claim(2)] },
    { id: 'box', valid: true, inventoryClaims: [claim(2)] }])], ['gift', 'box']);
});

test('COD checkout keeps immutable extras, promotions, Cairo delivery and idempotent restocking', async () => {
  const { selections } = await extras();
  await add({ quantity: 2, addOns: selections, personalization: { name_initials: 'ن' } });
  await DiscountCode.create({ code: 'FIXTURE', name: 'Fixture fixed discount', kind: 'percentage', value: 1000, active: true, minimumSubtotalPiastres: 0 });
  const delivery = deliveryChoices('cairo', null, [])[1];
  const input = { checkoutKey: randomUUID(), paymentMethod: 'cod', governorate: 'cairo', delivery, discountCode: 'FIXTURE' };
  const quote = await prepareCheckout(owner, input);
  assert.equal(quote.totals.discountPiastres, 3600);
  assert.deepEqual(quote.summaryRows.map(row => row.amountPiastres), [36000, 7400]);
  assert.equal(quote.totals.shippingPiastres, null);
  const request = { ...input, customer };
  const order = await placeOrder(owner, request);
  assert.equal((await placeOrder(owner, request)).id, order.id);
  assert.equal(order.lines[0].addOnItems.length, 2);
  assert.equal(order.lines[0].addOnItems.find(item => item.kind === 'product').quantity, 2);
  assert.equal(order.lines[0].personalization.name_initials, 'ن');
  assert.equal(order.lines[0].personalizationDefinitions.find(field => field.key === 'name_initials').label, 'Name or initials');
  assert.equal(order.delivery.date, delivery.date);
  assert.equal(order.delivery.state, 'requested');
  assert.equal((await Product.findById(extra._id)).inventory.quantity, 3);
  assert.equal((await GiftBoxComponentSetting.findById(component._id)).inventoryQuantity, 1);
  const confirmed = await confirmOrderDelivery(order.id, { revision: order.revision, date: delivery.date }, actor);
  assert.equal(confirmed.delivery.state, 'confirmed');
  assert.equal(presentTrackingOrder(await Order.findById(order.id).lean()).delivery.state, 'confirmed');
  const cancel = { action: 'cancel', revision: confirmed.revision, publicReason: 'Fixture cancellation' };
  await mutateOrderAccounting(order.id, null, cancel, actor);
  await assert.rejects(mutateOrderAccounting(order.id, null, cancel, actor));
  assert.equal((await Product.findById(extra._id)).inventory.quantity, 5);
  assert.equal((await GiftBoxComponentSetting.findById(component._id)).inventoryQuantity, 3);
  assert.equal((await Order.findById(order.id)).lines[0].addOnItems.length, 2);
});

test('Cairo dates enforce cutoff, destinations, preparation, blackouts and date-only inputs', () => {
  assert.equal(deliveryInput.safeParse({ method: 'same_day', date: '2026-02-30' }).success, false);
  assert.equal(deliveryRules.safeParse({ ...rules, cutoff: null }).success, false);
  const at = new Date('2026-06-30T21:30:00Z');
  assert.deepEqual(deliveryChoices('cairo', rules, [], at).slice(0, 2), [{ date: '2026-07-01', method: 'same_day' }, { date: '2026-07-02', method: 'tomorrow' }]);
  assert.equal(deliveryChoices('cairo', rules, [], new Date('2026-07-01T09:00:00Z'))[0].method, 'tomorrow');
  assert.equal(deliveryChoices('cairo', { ...rules, unavailableDates: ['2026-07-03'] }, [{ inventoryClaims: [{ mode: 'made_to_order' }] }], at)[0].date, '2026-07-04');
  assert.deepEqual(deliveryChoices('giza', rules, [], at), []);
});

test('InstaPay keeps original proof and reference when a selected date changes or becomes unavailable', async () => {
  await add();
  const config = await ShippingConfig.create({ cairoGizaPiastres: 9500, otherGovernoratesPiastres: 12000, approved: true, deliveryRules: rules });
  const delivery = deliveryChoices('cairo', rules, []).find(choice => choice.method === 'tomorrow');
  const input = { checkoutKey: randomUUID(), paymentMethod: 'instapay', governorate: 'cairo', delivery };
  const quote = await prepareCheckout(owner, input);
  const payment = await prepareCheckoutPayment(owner, input.checkoutKey, quote.fingerprint, quote.paymentGroups);
  assert.equal(payment.amountPiastres, 27500);
  const signed = await signUpload(owner, { purpose: 'payment_proof', checkoutKey: input.checkoutKey, mimeType: 'image/png', sizeBytes: png.length });
  const saved = await Upload.findById(signed.upload.id).select('+temporaryKey');
  storage.put(saved.temporaryKey, png);
  await completeUpload(saved._id, owner);
  await submitCheckoutPaymentProof(owner, input.checkoutKey, { uploadId: String(saved._id), senderName: 'Fixture sender' });
  await assert.rejects(prepareCheckout(owner, { ...input, delivery: undefined }), { code: 'CHECKOUT_PAYMENT_CHANGED' });
  config.deliveryRules = { ...rules, unavailableDates: [delivery.date] };
  await config.save();
  await assert.rejects(prepareCheckout(owner, input), { code: 'CHECKOUT_PAYMENT_CHANGED' });
  await assert.rejects(placeOrder(owner, { ...input, customer }), { code: 'CHECKOUT_PAYMENT_REVIEW_REQUIRED' });
  const retained = await ownedCheckoutPayment(owner, input.checkoutKey);
  assert.equal(retained.payment.reference, payment.reference);
  assert.equal(String(retained.payment.proofId), String(saved._id));
  assert.equal(await Order.countDocuments(), 0);
});

test('retired ordinary engraving cannot enter or reprice a cart', async () => {
  await assert.rejects(add({ productEngraving: {} }), { code: 'PRODUCT_ENGRAVING_RETIRED' });
  await add();
  await Cart.collection.updateOne({ owner }, { $set: { 'items.0.productEngraving': { legacy: true } } });
  const item = (await cartResponse(owner)).cart.items[0];
  assert.equal(item.valid, false);
  assert.equal(item.errorCode, 'PRODUCT_ENGRAVING_RETIRED');
  await assert.rejects(updateCartQuantity(owner, item.id, 2), { code: 'PRODUCT_ENGRAVING_RETIRED' });
});
