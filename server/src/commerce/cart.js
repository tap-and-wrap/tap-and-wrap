import { addOnSelections } from './signature-add-ons.js';
import { photoEditFingerprint } from './product-photos.js';
import { productArtworkIds } from '../../../shared/product-engraving.mjs';
import { isEngravingKind } from '../../../shared/engraving/definitions.mjs';
import { Order } from '../models/Order.js';
import { engravingQuote, quoteEngravingLine, publicEngravingLine } from '../engraving/pricing.js';
import { engravingUploadIds } from '../../../shared/engraving/definitions.mjs';
import { createHash, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { Cart } from '../models/Cart.js';
import { env } from '../config/env.js';
import { assertDatabaseWriteAllowed } from '../config/database-safety.js';
import { quoteCartLine, publicCartLine, fingerprint } from './pricing.js';
import { createPricingContext } from './pricing-context.js';
import { transferUploadOwnership, attachUploadsToCart, detachUnusedCartUploads, assertUploadOwner } from './uploads.js';
import { commerceError, checkedMoney } from './errors.js';
import { attachProductPaths } from '../catalog/product-addresses.js';
import { cartItemInput, cartLineKind, cartQuantity } from './cart-contract.js';
import { identifyGiftBoxConfiguration } from '../gift-box/commerce-contract.js';
import { createGiftBoxCartPricingContext, quoteGiftBoxCartLine, giftBoxCartStockErrors,
  giftBoxCartSummary, publicGiftBoxCartLine, giftCartError, giftBoxOrderInventoryClaims } from '../gift-box/cart-pricing.js';
import { assertGiftBoxCheckoutCapability } from '../gift-box/checkout-guard.js';
import { giftBoxRuntimeCommerceOpen } from '../gift-box/runtime-commerce.js';

const expiresAt = () => new Date(Date.now() + 30 * 86400000);
export async function readCart(owner, { session } = {}) {
  assertUploadOwner(owner);
  return Cart.findOne({ owner, expiresAt: { $gt: new Date() } }).session(session || null).lean().maxTimeMS(3000);
}
export async function quoteCart(owner, options = {}) { return quoteCartCore(owner, options); }
export async function quoteCartForGiftBoxDisposableCheckout(owner, { session, capability } = {}) {
  assertGiftBoxCheckoutCapability(capability, owner);
  return quoteCartCore(owner, { session, strict: true }, capability);
}
async function quoteCartCore(owner, { session, strict = false, workingCart } = {}, capability = null) {
  if (capability) assertGiftBoxCheckoutCapability(capability, owner);
  const cart = workingCart || await readCart(owner, { session });
  const lines = cart?.items || [];
  // This gate is unconditional, including synthetic policy fixtures. Existing
  // checkout/order services use strict quotes and can never consume gift claims.
  if (strict && !capability && !giftBoxRuntimeCommerceOpen(env) && lines.some(line => line.kind === 'gift_box_v2')) throw commerceError(409, 'GIFT_BOX_CHECKOUT_DISABLED', 'Gift-box checkout is not available. Ordinary products can be ordered separately.');
  if (!session && lines.some(line => line.kind === 'gift_box_v2' || line.addOns?.length)) {
    return mongoose.connection.transaction(readSession => quoteCartCore(owner, { session: readSession, strict }, capability), { readConcern: { level: 'snapshot' } });
  }
  if (strict && !capability && !env.giftBoxPersonalizedCheckoutEnabled
    && lines.some(line => line.kind === 'gift_box_v2' && line.configuration?.personalizationIntent))
    throw commerceError(409, 'GIFT_BOX_PERSONALIZED_CHECKOUT_DISABLED', 'Personalized Gift Box checkout is not yet available. Your cart and photos remain saved.');
  const context = await createPricingContext(lines.filter(line => line.kind === undefined || line.kind === 'product'), owner, { session });
  const giftContext = await createGiftBoxCartPricingContext(lines, { session, owner, cartId: cart?._id });
  const items = [];
  for (const item of lines) {
    try {
      const kind = cartLineKind(item);
      const quoted = isEngravingKind(kind) ? await quoteEngravingLine(item, owner, { session, allowClosed: !strict }) : kind === 'gift_box_v2' ? quoteGiftBoxCartLine(item, giftContext) : { ...await quoteCartLine(item, owner, { session, context }), kind: 'product' };
      if (kind === 'gift_box_v2') quoted.inventoryClaims = giftBoxOrderInventoryClaims(quoted).map(claim =>
        ({ ...claim, stockLimit: giftContext.settings.get(claim.id).inventoryQuantity }));
      const expiries = quoted.uploadIds.map(id => (kind === 'gift_box_v2' ? giftContext?.giftUploads : context.uploads)?.get(String(id))?.expiresAt).filter(Boolean);
      items.push({ ...quoted, ...(kind === 'product' && (quoted.addOnHost || item.addOns?.length) ? addOnEditData(item) : {}), ...(expiries.length ? { attachments: { status: 'temporary', expiresAt: new Date(Math.min(...expiries.map(date => date.getTime()))), replacementRequired: false } } : {}) });
    }
    catch (error) {
      if (strict || !error.status || error.status >= 500) throw error;
      if (isEngravingKind(item.kind)) { items.push({ id: item.id, kind: item.kind, name: item.name, quantity: 1, valid: false, error: error.message, errorCode: error.code, unitPricePiastres: null, lineTotalPiastres: null, attachments: { replacementRequired: error.code === 'INVALID_UPLOAD_REFERENCES' } }); continue; }
      if (item.kind === 'gift_box_v2') {
        items.push({ id: item.id, kind: 'gift_box_v2', name: 'Build Your Gift Box', quantity: item.quantity,
          valid: false, error: error.message, errorCode: error.code,
          giftBox: giftBoxCartSummary(item.configuration, giftContext?.savedSettings), unitPricePiastres: null, lineTotalPiastres: null });
        continue;
      }
      const uploadedFields = [...Object.entries(item.personalization || {}), ...Object.entries(item.customization?.fields || {})]
        .filter(([key, value]) => /^[a-z][a-z0-9_-]{0,79}$/i.test(key) && Array.isArray(value) && value.length > 0).map(([key]) => key);
      items.push({ id: item.id, kind: item.kind || 'product', productId: String(item.productId), name: item.name || 'Unavailable product', slug: item.slug || null, mainImageUrl: item.mainImageUrl || null, quantity: item.quantity, ...(item.photoSelection ? { photoSelection: item.photoSelection } : {}), ...(!item.productEngraving && addOnSelections.safeParse(item.addOns).success ? addOnEditData(item) : {}), valid: false, error: error.message, errorCode: error.code || 'CART_ITEM_UNAVAILABLE',
        ...(error.code === 'INVALID_UPLOAD_REFERENCES' && uploadedFields.length ? { attachments: { status: 'unavailable', replacementRequired: true, fieldKeys: [...new Set(uploadedFields)], expiresAt: null } } : {}), unitPricePiastres: null, lineTotalPiastres: null });
    }
  }
  const stockErrors = giftBoxCartStockErrors(items, giftContext);
  if (lines.some(line => line.addOns?.length)) {
    for (const id of addOnStockErrors(items)) stockErrors.set(id,
      commerceError(409, 'ADD_ON_STOCK_EXCEEDED', 'The combined quantity of this gift or extra exceeds current stock.'));
  }
  for (const [id, error] of stockErrors) {
    if (strict) throw error;
    const item = items.find(line => line.id === id);
    Object.assign(item, { valid: false, error: error.message, errorCode: error.code, unitPricePiastres: null, lineTotalPiastres: null });
  }
  // Advisory UI bounds only. Every mutation and checkout still reprice and
  // validate stock on the server, including aggregate Gift Box demand.
  for (const item of items.filter(line => line.valid)) {
    if (item.kind === 'gift_box_v2') {
      item.maxQuantity = Math.min(99, ...item.giftComponents.map(component => {
        const setting = giftContext.settings.get(component.componentId);
        if (setting.inventoryMode !== 'tracked') return 99;
        const otherDemand = items.filter(line => line.valid && line.kind === 'gift_box_v2' && line.id !== item.id)
          .reduce((sum, line) => sum + (line.giftComponents.find(value => value.componentId === component.componentId)?.quantityForLine || 0), 0);
        return Math.max(1, Math.floor((setting.inventoryQuantity - otherDemand) / component.quantityPerBox));
      }));
    } else if (item.kind === 'product') {
      const otherDemand = items.filter(line => line.valid && line.kind === 'product' && line.id !== item.id
        && String(line.productId) === String(item.productId) && line.variantKey === item.variantKey).reduce((sum,line) => sum + line.quantity,0);
      item.maxQuantity = item.stockQuantityLimit === null ? 99 : Math.min(99, Math.max(1, item.stockQuantityLimit - otherDemand));
    }
  }
  return { document: cart, items, subtotalPiastres: checkedMoney(items.reduce((sum, item) => sum + (item.valid ? item.lineTotalPiastres : 0), 0)), quantity: items.reduce((sum, item) => sum + item.quantity, 0) };
}
export async function cartResponse(owner) {
  const quote = await quoteCart(owner);
  const items = quote.items.map(item => isEngravingKind(item.kind) ? item.valid ? publicEngravingLine(item) : item : item.kind === 'gift_box_v2' ? publicGiftBoxCartLine(item) : publicCartLine(item));
  const pendingRows = items.reduce((count, item) => count + (item.addOnItems || []).filter(extra => extra.priceState === 'pending').length, 0);
  const checkoutIssue = pendingRows > 20 ? 'Your cart has more than 20 pending-price choices. Edit extras on any gift to remove some before checkout.' : null;
  const hasEngraving = items.some(item => isEngravingKind(item.kind));
  const mixedCheckout = hasEngraving && items.some(item => !isEngravingKind(item.kind));
  const hasGifts = items.some(item => item.kind === 'gift_box_v2');
  const paths = await attachProductPaths(items.filter(item => item.kind === 'product' && item.slug).map(item => ({ _id: item.productId, slug: item.slug })));
  const byProduct = new Map(paths.map(product => [String(product._id), product.publicPath]));
  return { cart: { items: items.map(item => item.kind === 'product' && item.slug && byProduct.get(String(item.productId)) ? { ...item, publicPath: byProduct.get(String(item.productId)) } : item), subtotalPiastres: quote.subtotalPiastres, quantity: quote.quantity, ...(checkoutIssue ? { checkoutIssue } : {}) }, mixedCheckout, checkoutEnabled: !checkoutIssue && env.checkoutEnabled === true && items.every(item => item.valid) && (!hasEngraving || env.engravingEnabled === true) && (!hasGifts || giftBoxRuntimeCommerceOpen(env) && items.filter(item => item.kind === 'gift_box_v2').every(item => item.checkoutAllowed === true)), giftBoxCheckoutBlocked: hasGifts && (!giftBoxRuntimeCommerceOpen(env) || items.some(item => item.kind === 'gift_box_v2' && item.checkoutAllowed !== true)),
    // A UI scope identifier only, never an authorization credential or raw owner.
    checkoutOwnerKey: createHash('sha256').update(`checkout-context:${owner}`).digest('hex') };
}
async function changeCart(owner, operation) {
  assertUploadOwner(owner);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    assertDatabaseWriteAllowed(Cart.db, env);
    try {
      await mongoose.connection.transaction(async session => {
        let cart = await Cart.findOne({ owner }).session(session);
        if (!cart) cart = new Cart({ owner, items: [], expiresAt: expiresAt() });
        if (cart.expiresAt < new Date()) { cart.items = []; cart.addOperations = []; }
        await operation(cart, session); cart.expiresAt = expiresAt();
        const referenced = cart.items.flatMap(item => [
          ...Object.values(item.personalization || {}), ...Object.values(item.customization?.fields || {})
        ].filter(Array.isArray).flat().concat(productArtworkIds(item.productEngraving)).concat(isEngravingKind(item.kind) ? engravingUploadIds(item.specification) : []).concat(item.kind === 'gift_box_v2'
          ? (item.configuration?.personalizationIntent?.photoPrints || []).map(photo => photo.uploadId) : []));
        await detachUnusedCartUploads(cart._id, [...new Set(referenced)], owner, { session });
        assertDatabaseWriteAllowed(Cart.db, env); await cart.save({ session });
      }, { readConcern: { level: 'snapshot' } });
      return;
    }
    catch (error) {
      if ((error instanceof mongoose.Error.VersionError || error.code === 11000) && attempt < 4) continue;
      if (error.code === 20 || error.codeName === 'IllegalOperation') throw commerceError(503, 'TRANSACTIONS_REQUIRED', 'Cart changes require a transaction-capable dedicated database.');
      throw error;
    }
  }
}
export function addOnStockErrors(lines) {
  const demand = new Map();
  for (const line of lines.filter(item => item.valid)) {
    for (const claim of line.inventoryClaims.filter(item => item.mode === 'tracked' && Number.isSafeInteger(item.stockLimit))) {
      const key = [claim.kind, claim.id, claim.variantKey || ''].join(':');
      const record = demand.get(key) || { quantity: 0, limit: claim.stockLimit, ids: new Set() };
      record.quantity += claim.quantity;
      record.limit = Math.min(record.limit, claim.stockLimit);
      record.ids.add(line.id);
      demand.set(key, record);
    }
  }
  return new Set([...demand.values()].filter(row => row.quantity > row.limit).flatMap(row => [...row.ids]));
}

function pendingChoiceCount(items) {
  return items.reduce((total, line) => total + (line.addOns || []).filter(extra => extra.priceState === 'pending').length, 0);
}

function checkPendingChoiceIncrease(items, previous) {
  const current = pendingChoiceCount(items);
  if (current > 20 && current > previous) throw commerceError(409, 'PENDING_EXTRAS_LIMIT',
    'An order can include 20 pending-price choices. Edit extras in your cart to make room. Your saved selections are unchanged.');
}

function addOnEditData(line) {
  return { addOnEditToken: fingerprint({ id: line.id, identity: line.identity, quantity: line.quantity }),
    ...(line.addOns?.length ? { addOns: line.addOns } : {}) };
}

async function validateAddOnDemand(cart, owner, session, id) {
  if (!cart.items.some(line => line.addOns?.length)) return;
  const quote = await quoteCartCore(owner, { session, workingCart: cart.toObject() });
  const failure = quote.items.find(line => (!id || line.id === id) && line.errorCode === 'ADD_ON_STOCK_EXCEEDED');
  if (failure) throw commerceError(409, failure.errorCode, failure.error);
}

const plainLine = line => typeof line.toObject === 'function' ? line.toObject() : line;
function storedLine(quote, id = randomUUID()) {
  return isEngravingKind(quote.kind) ? { id, kind: quote.kind, identity: quote.identity, name: quote.name, quantity: 1, specification: quote.specification, reviewFingerprint: quote.reviewFingerprint } : quote.kind === 'gift_box_v2'
    ? { id, kind: 'gift_box_v2', identity: quote.identity, configurationId: quote.configurationId, configuration: quote.configuration, name: quote.name, quantity: quote.quantity }
    : { id, kind: 'product', identity: quote.identity, productId: quote.productId, name: quote.name, slug: quote.slug, mainImageUrl: quote.mainImageUrl,
      variantKey: quote.variantKey, quantity: quote.quantity, personalization: quote.personalization, customization: quote.customization || null, ...(quote.photoSelection ? { photoSelection: quote.photoSelection } : {}), ...(quote.addOns ? { addOns: quote.addOns } : {}) };
}
function sameLine(item, quote) {
  if (cartLineKind(item) !== quote.kind || item.identity !== quote.identity) return false;
  return quote.kind !== 'gift_box_v2' || item.configurationId === quote.configurationId && JSON.stringify(item.configuration) === JSON.stringify(quote.configuration);
}
async function validateGiftLines(lines, session, suppliedContext, owner, cartId) {
  const gifts = lines.filter(line => line.kind === 'gift_box_v2');
  if (!gifts.length) return;
  const context = suppliedContext || await createGiftBoxCartPricingContext(gifts, { session, owner, cartId });
  const quotes = gifts.map(line => quoteGiftBoxCartLine(plainLine(line), context));
  const failure = giftBoxCartStockErrors(quotes, context).values().next().value;
  if (failure) throw failure;
}
export async function addCartItem(owner, raw, { onAdded } = {}) {
  if (raw?.productEngraving) throw commerceError(410, 'PRODUCT_ENGRAVING_RETIRED', 'Product engraving has been discontinued. Add the gift without engraving.');
  const input = cartItemInput.parse(raw);
  if (input.kind === 'gift_box_v2') input.configuration = identifyGiftBoxConfiguration(input.configuration).configuration;
  // Old Product operation receipts did not include a discriminator. Preserve
  // those request hashes while new gift receipts hash canonical configuration.
  const { kind, ...legacyProductInput } = input;
  const requestHash = fingerprint(kind === 'product' ? legacyProductInput : input);
  let added, alreadyOrdered;
  await changeCart(owner, async (cart, session) => {
    added = null; alreadyOrdered = null;
    if (input.operationKey && (isEngravingKind(kind) || input.photoSelection || input.addOns?.length || Object.keys(input.personalization || {}).length)) {
      const accepted = await Order.findOne({ owner, 'cartAddOperations.key': input.operationKey }).session(session).select('_id cartAddOperations').lean().maxTimeMS(3000);
      if (accepted) {
        if (accepted.cartAddOperations.find(entry => entry.key === input.operationKey)?.requestHash !== requestHash) throw commerceError(409, 'CART_OPERATION_CONFLICT', 'This add operation is already associated with an order.');
        alreadyOrdered = String(accepted._id); return;
      }
    }
    if (input.operationKey) {
      const previous = cart.addOperations.find(entry => entry.key === input.operationKey);
      if (previous) {
        if (previous.requestHash !== requestHash) throw commerceError(409, 'CART_OPERATION_CONFLICT', 'This add request was already used for a different item. Review the cart.');
        return;
      }
      if (cart.addOperations.length >= 60) throw commerceError(409, 'CART_OPERATION_LIMIT', 'Review your cart before starting another personalization session.');
    }
    if (isEngravingKind(kind) && await Order.exists({ owner, 'lines.engraving.specification.itemKey': input.specification.itemKey }).session(session).maxTimeMS(3000)) throw commerceError(409, 'ENGRAVING_ITEM_ORDERED', 'This physical-item key already belongs to an order. Start a new engraving for another item.');
    const giftContext = kind === 'gift_box_v2' ? await createGiftBoxCartPricingContext([...cart.items, input], { session, owner, cartId: cart._id }) : null;
    const quote = isEngravingKind(kind) ? await quoteEngravingLine(input, owner, { session, fence: true }) : kind === 'gift_box_v2' ? quoteGiftBoxCartLine(input, giftContext, { stored: false }) : { ...await quoteCartLine(input, owner, { session }), kind: 'product' };
    const previousPending = pendingChoiceCount(cart.items);
    added = { kind, ...(kind === 'product' ? { productId: quote.productId, slug: quote.slug } : {}), quantity: input.quantity, unitPricePiastres: quote.unitPricePiastres, customized: Boolean(quote.customization) };
    if (input.replaceLineId) {
      const index = cart.items.findIndex(item => item.id === input.replaceLineId && item.kind === kind && (input.photoSelection ? !item.productEngraving && String(item.productId) === input.productId : item.specification.itemKey === input.specification.itemKey));
      if (index < 0) throw commerceError(409, 'ENGRAVING_EDIT_CONFLICT', 'The engraving line changed or was removed. Review your cart.');
      if (input.replaceFingerprint !== (input.photoSelection ? photoEditFingerprint(cart.items[index]) : fingerprint({ specification: cart.items[index].specification, reviewFingerprint: cart.items[index].reviewFingerprint }))) throw commerceError(409, 'ENGRAVING_EDIT_CONFLICT', 'This line was edited in another tab. Your draft is retained.');
      cart.items.splice(index, 1);
    }
    const existing = cart.items.find(item => isEngravingKind(kind) && isEngravingKind(item.kind) ? item.specification.itemKey === input.specification.itemKey : sameLine(item, quote));
    if (existing && input.replaceLineId) throw commerceError(409, 'PHOTO_EDIT_CONFLICT', 'An identical item is already in the cart. Remove the old item or keep its design.');
    if (existing && isEngravingKind(kind)) throw commerceError(409, 'ENGRAVING_ITEM_EXISTS', 'This physical item is already in the cart. Edit it or start a new item.');
    const newId = input.replaceLineId || randomUUID();
    if (existing) {
      const quantity = existing.quantity + input.quantity;
      cartQuantity.parse(quantity);
      if (kind === 'product') await quoteCartLine({ ...input, quantity }, owner, { session });
      existing.quantity = quantity;
    } else {
      if (cart.items.length >= 30) throw commerceError(400, 'CART_LIMIT', 'A cart can contain at most thirty items.');
      cart.items.push(storedLine(quote, newId));
    }
    if (kind === 'gift_box_v2') await validateGiftLines(cart.items, session, giftContext, owner, cart._id);
    await attachUploadsToCart(quote.uploadIds, owner, cart._id, { session });
    checkPendingChoiceIncrease(cart.items, previousPending);
    await validateAddOnDemand(cart, owner, session, existing?.id || newId);
    if (input.operationKey) cart.addOperations.push({ key: input.operationKey, requestHash });
  });
  const response = await cartResponse(owner);
  if (alreadyOrdered) response.alreadyOrdered = alreadyOrdered;
  // Cover parameter construction, path lookup and callback execution, not just
  // provider dispatch. Optional tracking cannot reverse an acknowledged write.
  if (onAdded && added) { try { response.tracking = await onAdded(added); } catch { response.tracking = null; } }
  return response;
}
export async function updateCartQuantity(owner, id, quantity) {
  cartQuantity.parse(quantity);
  await changeCart(owner, async (cart, session) => {
    const item = cart.items.find(line => line.id === id);
    if (!item) throw commerceError(404, 'CART_ITEM_NOT_FOUND', 'Cart item not found.');
    const kind = cartLineKind(item);
    if (isEngravingKind(kind)) throw commerceError(400, 'ENGRAVING_QUANTITY_FIXED', 'Each engraving line covers one physical item.');
    const quote = kind === 'gift_box_v2' ? null : await quoteCartLine({ ...item.toObject(), quantity }, owner, { session }); item.quantity = quantity;
    if (kind === 'gift_box_v2') await validateGiftLines(cart.items, session, null, owner, cart._id);
    if (quote) await attachUploadsToCart(quote.uploadIds, owner, cart._id, { session });
    await validateAddOnDemand(cart, owner, session, id);
  });
  return cartResponse(owner);
}
export async function updateCartAddOns(owner, id, addOns, expectedToken) {
  await changeCart(owner, async (cart, session) => {
    const index = cart.items.findIndex(line => line.id === id);
    const item = cart.items[index];
    if (!item || cartLineKind(item) !== 'product' || item.productEngraving || addOnEditData(item).addOnEditToken !== expectedToken)
      throw commerceError(409, 'CART_EDIT_CONFLICT', 'This gift changed. Reload your cart before editing its extras.');
    const quote = { ...await quoteCartLine({ ...item.toObject(), addOns }, owner, { session }), kind: 'product' };
    const identical = cart.items.find(line => line.id !== id && sameLine(line, quote));
    if (identical) throw commerceError(409, 'CART_EDIT_CONFLICT', 'An identical gift is already in your cart. Adjust its quantity or keep this gift distinct.');
    const previousPending = pendingChoiceCount(cart.items);
    cart.items[index] = storedLine(quote, id);
    checkPendingChoiceIncrease(cart.items, previousPending);
    await validateAddOnDemand(cart, owner, session, id);
  });
  return cartResponse(owner);
}
export async function removeCartItem(owner, id) {
  await changeCart(owner, cart => { cart.items = cart.items.filter(item => item.id !== id); });
  return cartResponse(owner);
}
export async function clearCart(owner) {
  assertUploadOwner(owner);
  assertDatabaseWriteAllowed(Cart.db, env);
  await mongoose.connection.transaction(async session => {
    const cart = await Cart.findOne({ owner }).session(session);
    if (!cart) return;
    await detachUnusedCartUploads(cart._id, [], owner, { session });
    assertDatabaseWriteAllowed(Cart.db, env); await Cart.deleteOne({ _id: cart._id }, { session });
  });
  return cartResponse(owner);
}
export async function mergeGuestCart(fromOwner, toOwner) {
  assertUploadOwner(toOwner);
  if (!fromOwner || fromOwner === toOwner) return { ...await cartResponse(toOwner), skipped: 0 };
  if (!/^guest:[a-f0-9]{64}$/i.test(fromOwner) || !/^user:[a-f0-9]{24}$/i.test(toOwner)) throw commerceError(403, 'CART_MERGE_OWNER_INVALID', 'Merge only the current guest cart into the verified account.');
  let skipped = 0;
  assertDatabaseWriteAllowed(Cart.db, env);
  await mongoose.connection.transaction(async session => {
    skipped = 0;
    const source = await readCart(fromOwner, { session });
    if (!source) return;
    let target = await Cart.findOne({ owner: toOwner }).session(session);
    if (!target) target = new Cart({ owner: toOwner, items: [], expiresAt: expiresAt() });
    if (target.expiresAt < new Date()) { target.items = []; target.addOperations = []; }
    const receipts = new Map(target.addOperations.map(entry => [entry.key, entry.requestHash]));
    for (const receipt of source.addOperations || []) {
      // Historical receipts have no per-line provenance, so even equal hashes
      // cannot justify summing two lines that may represent the same add.
      if (receipts.has(receipt.key)) throw commerceError(409, 'CART_OPERATION_CONFLICT', 'An add operation already exists in both carts. Review both carts before combining them.');
      receipts.set(receipt.key, receipt.requestHash);
    }
    if (receipts.size > 60) throw commerceError(409, 'CART_OPERATION_LIMIT', 'Review your carts before combining more add operations.');
    // Personal photos must be priced and verified under their CURRENT owner and
    // cart before any transfer. A shared context cannot authenticate files from
    // two different sessions. The final combined cart is re-quoted after the
    // atomic owner+cart transfer, before either cart is persisted.
    const sourceGiftContext = await createGiftBoxCartPricingContext(source.items, { session, owner: fromOwner, cartId: source._id });
    const existingGiftContext = await createGiftBoxCartPricingContext(target.items, { session, owner: toOwner, cartId: target._id });
    const combinedHasPersonalPhotos = [...source.items, ...target.items].some(line => line.kind === 'gift_box_v2' && line.configuration?.personalizationIntent);
    if (combinedHasPersonalPhotos) await validateGiftLines(target.items, session, existingGiftContext, toOwner, target._id);
    const legacyGiftContext = combinedHasPersonalPhotos ? null : await createGiftBoxCartPricingContext([...source.items, ...target.items], { session });
    const transferredUploads = new Set();
    for (const item of source.items) {
      const personalizedGift = Boolean(item.productEngraving || item.photoSelection?.mode === 'photos') || isEngravingKind(item.kind) || item.kind === 'gift_box_v2' && Boolean(item.configuration?.personalizationIntent);
      let quote;
      try { quote = isEngravingKind(cartLineKind(item)) ? await quoteEngravingLine(item, fromOwner, { session, allowClosed: true }) : cartLineKind(item) === 'gift_box_v2' ? quoteGiftBoxCartLine(item, sourceGiftContext) : { ...await quoteCartLine(item, fromOwner, { session }), kind: 'product' }; }
      catch (caught) {
        const error = giftCartError(caught);
        // Never silently discard a personalized line and delete its guest cart.
        if (personalizedGift || !error.status || error.status >= 500) throw error;
        skipped += 1; continue;
      }
      const existing = target.items.find(line => isEngravingKind(quote.kind) && isEngravingKind(line.kind) ? line.specification.itemKey === quote.specification.itemKey : sameLine(line, quote));
      if ((!existing && target.items.length >= 30) || (existing && existing.quantity + item.quantity > 99)) {
        if (personalizedGift) throw commerceError(409, 'GIFT_BOX_PERSONAL_MERGE_LIMIT', 'The personalized gift cannot fit in the account cart. Both carts remain unchanged.');
        skipped += 1; continue;
      }
      try {
        if (quote.kind === 'gift_box_v2' && !combinedHasPersonalPhotos) {
          const proposed = target.items.map(plainLine);
          if (existing) proposed.find(line => line.id === existing.id).quantity += item.quantity;
          else proposed.push(storedLine(quote, item.id));
          await validateGiftLines(proposed, session, legacyGiftContext);
        } else if (quote.kind === 'product' && existing) await quoteCartLine({ ...item, quantity: existing.quantity + item.quantity }, fromOwner, { session });
      } catch (caught) {
        const error = giftCartError(caught);
        if (personalizedGift || !error.status || error.status >= 500) throw error;
        skipped += 1; continue;
      }
      if (existing && isEngravingKind(quote.kind)) throw commerceError(409, 'ENGRAVING_ITEM_EXISTS', 'This item exists in both carts. Both carts remain unchanged.');
      if (existing) existing.quantity += item.quantity;
      else target.items.push(quote.kind === 'gift_box_v2' ? storedLine(quote, item.id) : item);
      quote.uploadIds.forEach(id => transferredUploads.add(id));
    }
    // Do not leave private uploads bound to the deleted guest Cart ID. The
    // ownership, quota counters and attachment bind share one transaction.
    await transferUploadOwnership([...transferredUploads], fromOwner, toOwner, { session, cartId: target._id });
    await attachUploadsToCart([...transferredUploads], toOwner, target._id, { session });
    // Repricing after the transfer validates every uploaded image under the
    // receiving account, as well as the merged physical stock demand.
    if (combinedHasPersonalPhotos) await validateGiftLines(target.items, session, null, toOwner, target._id);
    for (const line of target.items.filter(item => isEngravingKind(item.kind))) {
      const checked = await engravingQuote(line.specification, toOwner, { session, allowClosed: true });
      line.reviewFingerprint = checked.reviewFingerprint;
    }
    target.expiresAt = expiresAt();
    target.addOperations = [...receipts].map(([key, requestHash]) => ({ key, requestHash }));
    await validateAddOnDemand(target, toOwner, session);
    assertDatabaseWriteAllowed(Cart.db, env); await target.save({ session });
    assertDatabaseWriteAllowed(Cart.db, env); await Cart.deleteOne({ _id: source._id }, { session });
  }, { readConcern: { level: 'snapshot' } });
  return { ...await cartResponse(toOwner), skipped };
}
