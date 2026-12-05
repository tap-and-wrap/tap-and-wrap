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
import { changeOrderState, confirmOrderDelivery, prepareCheckout, placeOrder } from '../src/commerce/orders.js';
import { createMemoryStorage, setStorageForTests } from '../src/commerce/storage.js';
import { signUpload, completeUpload } from '../src/commerce/uploads.js';
import { prepareCheckoutPayment, ownedCheckoutPayment, submitCheckoutPaymentProof } from '../src/commerce/checkout-payment.js';
import { discoverSignatureExtras, publicSignatureAddOns, saveAddOnSettings, signatureAddOnPolicy } from '../src/commerce/signature-add-ons.js';
import { deliveryChoices, deliveryRules, deliveryInput } from '../src/commerce/delivery.js';
import { mutateOrderAccounting, orderAccounting } from '../src/commerce/order-accounting.js';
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
  assert.equal(quote.totals.discountPiastres, 4340);
  assert.equal(quote.totals.totalPiastres, 39060);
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
  assert.equal(payment.amountPiastres, 18000);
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


test('explicit expanded policy paginates discovery, preserves exclusions and multiplies exact variant and component claims', async () => {
  const original = env.signatureExpandedExtrasEnabled;
  env.signatureExpandedExtrasEnabled = true;
  try {
    const excluded = await product('excluded-fixture');
    const anotherBox = await product('nested-fixture', { commercialCollection: 'signature' });
    const stock = { mode: 'tracked', quantity: 6, approved: true, available: true };
    const variants = await product('fixture-colours', { addOnEligible: true, variants: [
      { key: 'one', attributes: [{ name: 'Colour', value: 'Red' }], inventory: stock, pricePiastres: 3000 },
      { key: 'two', attributes: [{ name: 'Colour', value: 'Pink' }], inventory: stock, pricePiastres: 5000 },
    ] });
    for (let index = 0; index < 14; index += 1) await product('additional-fixture-' + index);
    const policy = { scope: 'categories', categoryIds: [String(category._id)], excludedProductIds: [String(excluded._id)], excludedCategoryIds: [] };
    await saveAddOnSettings({ expectedRevision: 0, maxPerBox: 2,
      items: [{ kind: 'product', id: String(variants._id), enabled: true, maxQuantity: 3 }], expanded: policy }, actor);
    const discover = options => discoverSignatureExtras(host.toObject(), { section: 'shop', q: '', quantity: 2, ...options });
    const first = await discover({});
    const second = await discover({ cursor: first.nextCursor });
    assert.ok(first.nextCursor);
    const ids = new Set([...first.items, ...second.items].map(item => item.id));
    assert.equal(ids.size, 16);
    assert.ok(!ids.has(String(host._id)) && !ids.has(String(anotherBox._id)) && !ids.has(String(excluded._id)));
    assert.deepEqual((await discover({ q: 'colours' })).items.map(item => [item.variantKey, item.maxQuantity, item.sharedMaxQuantity]),
      [['one', 3, 3], ['two', 3, 3]]);
    assert.equal((await discover({ section: 'chocolate', q: 'chocolate' })).items[0].id, component.componentId);
    const chosen = [
      { kind: 'product', id: String(variants._id), variantKey: 'one', quantity: 2 },
      { kind: 'product', id: String(variants._id), variantKey: 'two', quantity: 1 },
      { kind: 'component', id: component.componentId, quantity: 1 },
    ];
    const { cart } = await add({ quantity: 2, addOns: chosen });
    assert.equal(cart.items[0].lineTotalPiastres, 59400);
    assert.deepEqual(cart.items[0].addOnItems.map(item => item.quantity), [2, 4, 2]);
    assert.ok(cart.items[0].addOnItems.every(item => !Object.hasOwn(item, 'policyRevision')));
    await assert.rejects(add({ addOns: [chosen[0], { ...chosen[1], quantity: 2 }] }), { code: 'ADD_ON_LIMIT' });
    await assert.rejects(addCartItem(owner, { productId: String(variants._id), variantKey: 'one', quantity: 3 }), { code: 'ADD_ON_STOCK_EXCEEDED' });
    host.addOnMode = 'none';
    assert.equal((await discover({ q: 'colours' })).items.length, 0);
  } finally {
    env.signatureExpandedExtrasEnabled = original;
  }
});


test('pending merchandise retains null pricing, requires current consent, holds stock and settles distinct agreed COD amounts', async () => {
  const flags = [env.signatureExpandedExtrasEnabled, env.signaturePendingExtrasEnabled, env.signaturePendingHoldMinutes];
  Object.assign(env, { signatureExpandedExtrasEnabled: true, signaturePendingExtrasEnabled: true, signaturePendingHoldMinutes: 30 });
  try {
    const pending = await product('pending-watch', { pricePiastres: null, priceApproved: false });
    await saveAddOnSettings({ expectedRevision: 0, maxPerBox: 2, items: [], expanded: {
      scope: 'all_other', categoryIds: [], excludedCategoryIds: [], excludedProductIds: [], pendingPrice: true,
    } }, actor);
    const choice = { kind: 'product', id: String(pending._id), quantity: 2, priceState: 'pending' };
    const discovered = await discoverSignatureExtras(host.toObject(), { section: 'shop', q: 'pending', quantity: 2 });
    assert.equal(discovered.items[0].pricePiastres, null);
    assert.equal(discovered.items[0].priceState, 'pending');
    await assert.rejects(addCartItem(owner, { productId: String(pending._id), quantity: 1 }));
    const { cart } = await add({ addOns: [choice], quantity: 2 });
    assert.equal(cart.items[0].lineTotalPiastres, 36000);
    assert.equal(cart.items[0].addOnItems[0].unitPricePiastres, null);
    const input = { checkoutKey: randomUUID(), paymentMethod: 'cod', customer, governorate: 'cairo' };
    const quote = await prepareCheckout(owner, input);
    assert.equal(quote.totalPiastres, 36000);
    assert.equal(quote.pendingExtrasVersion, 'pending-signature-extras-v1');
    await assert.rejects(placeOrder(owner, input), { code: 'PENDING_EXTRA_ACKNOWLEDGEMENT_REQUIRED' });
    await Product.updateOne({ _id: pending._id }, { $set: { pricePiastres: 2300, priceApproved: true } });
    await assert.rejects(placeOrder(owner, { ...input, pendingExtrasAcknowledgedFingerprint: quote.fingerprint }), { code: 'ADD_ON_PRICE_CHANGED' });
    assert.equal((await Product.findById(pending._id)).inventory.quantity, 5);
    await Product.updateOne({ _id: pending._id }, { $set: { pricePiastres: null, priceApproved: false } });
    const order = await placeOrder(owner, { ...input, pendingExtrasAcknowledgedFingerprint: quote.fingerprint });
    const raw = () => Order.findById(order.id);
    const chargeId = (await raw()).charges.find(charge => charge.kind === 'pending_merchandise').id;
    assert.equal((await Product.findById(pending._id)).inventory.quantity, 1);
    env.signaturePendingExtrasEnabled = false;
    const operation = async body => mutateOrderAccounting(order.id, null, { revision: (await raw()).revision, chargeId, operationKey: randomUUID(), reason: 'Isolated fixture confirmation', ...body }, actor);
    const offer = { revision: (await raw()).revision, chargeId, operationKey: randomUUID(), action: 'pending_offer', reason: 'Fixture quoted amount', collectionMethod: 'cod', unitPricePiastres: 1250 };
    const offered = await mutateOrderAccounting(order.id, null, offer, actor);
    assert.equal(offered.paymentState, 'unpaid');
    assert.equal((await mutateOrderAccounting(order.id, null, offer, actor)).revision, offered.revision);
    await assert.rejects(mutateOrderAccounting(order.id, null, { ...offer, unitPricePiastres: 1300 }, actor), { code: 'ACCOUNTING_REVIEW_REQUIRED' });
    await operation({ action: 'pending_accept', quotationVersion: 1, customerConfirmed: true });
    await operation({ action: 'quote_charge', chargeId: 'shipping', pricing: 'quoted', amountPiastres: 3400, collectionMethod: 'cod' });
    await operation({ action: 'accept_charge', chargeId: 'shipping', accepted: true, customerConfirmed: true, method: 'cod' });
    const summary = await orderAccounting(await raw());
    assert.equal(summary.agreedTotalPiastres, 44400);
    assert.equal(summary.netReceivedPiastres, 0);
    assert.equal(summary.unresolvedCharges, 0);
    for (const fulfillmentState of ['confirmed', 'preparing', 'out_for_delivery'])
      await changeOrderState(order.id, null, { revision: (await raw()).revision, fulfillmentState }, actor);
    await operation({ action: 'collection', scope: 'all_agreed', method: 'cod', amountPiastres: 40000, reconciled: true, reference: 'FIXTURE-PENDING-CASH-1' });
    const unsettled = await orderAccounting(await raw());
    assert.equal(unsettled.outstandingPiastres, 4400);
    assert.equal((await raw()).paymentState, 'partially_paid');
    assert.equal(unsettled.settlements[0].allocations.length, 2);
    await operation({ action: 'collection', scope: 'all_agreed', method: 'cod', amountPiastres: 4400, reconciled: true, reference: 'FIXTURE-PENDING-CASH-2' });
    assert.equal((await raw()).paymentState, 'paid');
  } finally {
    [env.signatureExpandedExtrasEnabled, env.signaturePendingExtrasEnabled, env.signaturePendingHoldMinutes] = flags;
  }
});


test('enhanced InstaPay keeps initial proof and amount through release, reacquisition, cancellation and late reconciliation', async () => {
  const flags = [env.signatureExpandedExtrasEnabled, env.signaturePendingExtrasEnabled, env.signaturePendingHoldMinutes];
  Object.assign(env, { signatureExpandedExtrasEnabled: true, signaturePendingExtrasEnabled: true, signaturePendingHoldMinutes: 30 });
  try {
    const pending = await product('pending-accessory', { pricePiastres: null, priceApproved: false });
    await saveAddOnSettings({ expectedRevision: 0, maxPerBox: 2, items: [], expanded: {
      scope: 'all_other', categoryIds: [], excludedCategoryIds: [], excludedProductIds: [], pendingPrice: true,
    } }, actor);
    await add({ addOns: [{ kind: 'product', id: String(pending._id), quantity: 2, priceState: 'pending' }] });
    const input = { checkoutKey: randomUUID(), paymentMethod: 'instapay', governorate: 'cairo', customer };
    const quote = await prepareCheckout(owner, input);
    await assert.rejects(prepareCheckoutPayment(owner, input.checkoutKey, quote.fingerprint, quote.paymentGroups), { code: 'PENDING_EXTRA_ACKNOWLEDGEMENT_REQUIRED' });
    const payment = await prepareCheckoutPayment(owner, input.checkoutKey, quote.fingerprint, quote.paymentGroups, quote.fingerprint);
    assert.equal(payment.amountPiastres, 18000);
    const signed = await signUpload(owner, { purpose: 'payment_proof', checkoutKey: input.checkoutKey, mimeType: 'image/png', sizeBytes: png.length });
    const saved = await Upload.findById(signed.upload.id).select('+temporaryKey');
    storage.put(saved.temporaryKey, png);
    await completeUpload(saved._id, owner);
    await submitCheckoutPaymentProof(owner, input.checkoutKey, { uploadId: String(saved._id), senderName: 'Fixture sender' });
    const request = { ...input, pendingExtrasAcknowledgedFingerprint: quote.fingerprint };
    const placed = await placeOrder(owner, request);
    assert.equal((await placeOrder(owner, request)).id, placed.id);
    const raw = () => Order.findById(placed.id).lean();
    const stock = async () => (await Product.findById(pending._id)).inventory.quantity;
    assert.equal(await stock(), 3);
    const chargeId = (await raw()).charges.find(charge => charge.kind === 'pending_merchandise').id;
    const action = async (name, extra = {}) => mutateOrderAccounting(placed.id, null,
      { action: name, chargeId, revision: (await raw()).revision, operationKey: randomUUID(), reason: 'Fixture review evidence', ...extra }, actor);
    await assert.rejects(action('pending_expire'), { code: 'PENDING_ITEM_REVIEW' });
    await Order.collection.updateOne({ _id: new mongoose.Types.ObjectId(placed.id), 'charges.id': chargeId },
      { $set: { 'charges.$.reservation.expiresAt': new Date(Date.now() - 1000) } });
    const expired = await action('pending_expire');
    assert.equal(expired.charges.find(charge => charge.id === chargeId).state, 'expired');
    assert.equal(await stock(), 5);
    await assert.rejects(action('pending_expire'), { code: 'PENDING_ITEM_REVIEW' });
    await action('pending_reacquire');
    assert.equal(await stock(), 3);
    await action('pending_remove');
    assert.equal(await stock(), 5);
    await assert.rejects(action('cancel'), { code: 'ACCOUNTING_REVIEW_REQUIRED' });
    await action('cancel', { reconciled: true });
    assert.equal(await stock(), 5);
    const record = await raw();
    assert.equal(record.checkoutPayment.reference, payment.reference);
    assert.equal(record.checkoutPayment.amountPiastres, 18000);
    assert.equal(String(record.proofHistory[0].uploadId), String(saved._id));
    await action('collection', { scope: 'checkout', method: 'instapay', amountPiastres: 18000, reconciled: true,
      exceptionConfirmed: true, reference: 'FIXTURE-LATE-TRANSFER' });
    const financial = await orderAccounting(await raw());
    assert.equal(financial.netReceivedPiastres, 18000);
    assert.equal(financial.refundReviewRequired, true);
    await action('refund', { scope: 'merchandise', method: 'instapay', amountPiastres: 18000, reconciled: true,
      reference: 'FIXTURE-LATE-REFUND', refundOf: financial.settlements[0].id });
    assert.equal((await raw()).paymentState, 'refunded');
    assert.equal(await stock(), 5);
  } finally {
    [env.signatureExpandedExtrasEnabled, env.signaturePendingExtrasEnabled, env.signaturePendingHoldMinutes] = flags;
  }
});


test('concurrent guests cannot reserve the same last pending variant', async () => {
  const flags = [env.signatureExpandedExtrasEnabled, env.signaturePendingExtrasEnabled, env.signaturePendingHoldMinutes];
  Object.assign(env, { signatureExpandedExtrasEnabled: true, signaturePendingExtrasEnabled: true, signaturePendingHoldMinutes: 30 });
  try {
    const inventory = { mode: 'tracked', quantity: 1, approved: true, available: true };
    const pending = await product('pending-last-variant', { pricePiastres: null, priceApproved: false,
      variants: [{ key: 'gold', attributes: [{ name: 'Finish', value: 'Gold' }], inventory },
        { key: 'silver', attributes: [{ name: 'Finish', value: 'Silver' }], inventory }] });
    await saveAddOnSettings({ expectedRevision: 0, maxPerBox: 2, items: [], expanded: {
      scope: 'all_other', categoryIds: [], excludedCategoryIds: [], excludedProductIds: [], pendingPrice: true,
    } }, actor);
    const other = 'guest:' + '7'.repeat(64);
    const line = { productId: String(host._id), quantity: 1, addOns: [
      { kind: 'product', id: String(pending._id), variantKey: 'gold', quantity: 1, priceState: 'pending' },
    ] };
    // Build each guest's cart and quote independently before either submits.
    const submissions = [];
    for (const identity of [owner, other]) {
      await addCartItem(identity, line);
      const input = { checkoutKey: randomUUID(), paymentMethod: 'cod', customer, governorate: 'cairo' };
      const quote = await prepareCheckout(identity, input);
      submissions.push({ identity, input: { ...input, pendingExtrasAcknowledgedFingerprint: quote.fingerprint } });
    }
    const results = await Promise.allSettled(submissions.map(({ identity, input }) => placeOrder(identity, input)));
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
    assert.equal(await Order.countDocuments(), 1);
    const productAfter = await Product.findById(pending._id);
    assert.deepEqual(productAfter.variants.map(variant => variant.inventory.quantity), [0, 1]);
    assert.equal(await Cart.countDocuments(), 1);
  } finally {
    [env.signatureExpandedExtrasEnabled, env.signaturePendingExtrasEnabled, env.signaturePendingHoldMinutes] = flags;
  }
});

test('identical host product IDs retain separate pending charges and release only the selected purchased line', async () => {
  const flags = [env.signatureExpandedExtrasEnabled, env.signaturePendingExtrasEnabled, env.signaturePendingHoldMinutes];
  Object.assign(env, { signatureExpandedExtrasEnabled: true, signaturePendingExtrasEnabled: true, signaturePendingHoldMinutes: 1440 });
  try {
    const pending = await product('pending-distinct-hosts', { pricePiastres: null, priceApproved: false });
    await saveAddOnSettings({ expectedRevision: 0, maxPerBox: 2, items: [], expanded: {
      scope: 'all_other', categoryIds: [], excludedProductIds: [], excludedCategoryIds: [], pendingPrice: true,
    } }, actor);
    const addOns = [{ kind: 'product', id: String(pending._id), quantity: 1, priceState: 'pending' }];
    await add({ quantity: 1, addOns, personalization: { gift_message: 'Fixture recipient one' } });
    const { cart } = await add({ quantity: 2, addOns, personalization: { gift_message: 'Fixture recipient two' } });
    const input = { checkoutKey: randomUUID(), paymentMethod: 'cod', customer, governorate: 'cairo' };
    const quote = await prepareCheckout(owner, input);
    const placed = await placeOrder(owner, { ...input, pendingExtrasAcknowledgedFingerprint: quote.fingerprint });
    assert.ok(!Object.hasOwn(placed.lines[0], 'purchaseLineId'));
    const order = await Order.findById(placed.id).lean();
    const charges = order.charges.filter(charge => charge.kind === 'pending_merchandise');
    assert.deepEqual(order.lines.map(line => line.purchaseLineId), cart.items.map(line => line.id));
    assert.deepEqual(charges.map(charge => charge.merchandise.hostLineId), cart.items.map(line => line.id));
    assert.deepEqual(charges.map(charge => charge.merchandise.quantity), [1, 2]);
    const changed = await mutateOrderAccounting(order._id, null, { revision: order.revision, action: 'pending_remove', chargeId: charges[0].id,
      reason: 'Synthetic decline for the first gift only', operationKey: randomUUID() }, actor);
    assert.equal((await Product.findById(pending._id)).inventory.quantity, 3);
    assert.equal(changed.charges.find(charge => charge.id === charges[1].id).reservation.state, 'held');
  } finally {
    [env.signatureExpandedExtrasEnabled, env.signaturePendingExtrasEnabled, env.signaturePendingHoldMinutes] = flags;
  }
});

test('the pending order limit is enforced before cart acceptance and retains the previous selection', async () => {
  const flags = [env.signatureExpandedExtrasEnabled, env.signaturePendingExtrasEnabled, env.signaturePendingHoldMinutes];
  Object.assign(env, { signatureExpandedExtrasEnabled: true, signaturePendingExtrasEnabled: true, signaturePendingHoldMinutes: 1440 });
  try {
    await saveAddOnSettings({ expectedRevision: 0, maxPerBox: 2, items: [], expanded: {
      scope: 'all_other', categoryIds: [], excludedProductIds: [], excludedCategoryIds: [], pendingPrice: true,
    } }, actor);
    const choices = [];
    for (let index = 0; index < 21; index++) {
      const extra = await product('pending-limit-' + index, { pricePiastres: null, priceApproved: false });
      choices.push({ kind: 'product', id: String(extra._id), quantity: 1, priceState: 'pending' });
    }
    await assert.rejects(add({ addOns: choices }), { code: 'PENDING_EXTRAS_LIMIT' });
    const { cart } = await add({ addOns: choices.slice(0, 20) });
    assert.equal(cart.items[0].addOnItems.length, 20);
    await assert.rejects(add({ addOns: choices.slice(20) }), { code: 'PENDING_EXTRAS_LIMIT' });
    const { cart: saved, checkoutEnabled } = await cartResponse(owner);
    assert.equal(saved.items.length, 1);
    assert.equal(saved.items[0].addOnItems.length, 20);
    assert.equal(checkoutEnabled, true);
    const edited = await updateCartAddOns(owner, saved.items[0].id, choices.slice(0, 19), saved.items[0].addOnEditToken);
    assert.equal(edited.cart.items[0].addOnItems.length, 19);
    assert.equal((await add({ addOns: choices.slice(20) })).cart.items.length, 2);
  } finally {
    [env.signatureExpandedExtrasEnabled, env.signaturePendingExtrasEnabled, env.signaturePendingHoldMinutes] = flags;
  }
});
