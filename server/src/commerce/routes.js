import { remainingInventoryClaims } from './pending-extras.js';
import { presentTrackingOrder } from './tracking-presentation.js';
import { CheckoutIntent } from '../models/CheckoutIntent.js';
import { prepareCheckoutPayment, presentCheckoutPayment, submitCheckoutPaymentProof, cancelCheckoutPayment } from './checkout-payment.js';
import { deliveryInput } from './delivery.js';
import { checkoutCustomer as customer } from './checkout-customer.js';
import { Product } from '../models/Product.js';
import { legacyPhotoFields, optionalPhotoFields } from '../../../shared/product-personalization.mjs';
import { photoEditFingerprint } from './product-photos.js';
import { productEngravingRoutes, adminProductEngravingRoutes } from '../product-engraving/routes.js';
import { isEngravingKind, UPFRONT_ENGRAVING_POLICY } from '../../../shared/engraving/definitions.mjs';
import { initialPaymentGroups } from './payment-groups.js';
import { engravingCollectionAllowed } from '../engraving/payment-policy.js';
import { engravingRoutes, adminEngravingRoutes } from '../engraving/routes.js';
import { whatsappQuotation } from './whatsapp-quotation.js';
import { serviceRequestRoutes, adminServiceRequestRoutes } from './service-request.routes.js';
import { operationsRoutes } from './operations.js';
import { accountingInput } from './accounting-validation.js';
import { mutateOrderAccounting, orderAccounting } from './order-accounting.js';
import { Router } from 'express';
import { attachProductPaths } from '../catalog/product-addresses.js';
import { productHref } from '../../../shared/product-paths.mjs';
import { z } from 'zod';
import { rateLimit } from 'express-rate-limit';
import { pipeline } from 'node:stream/promises';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { csrfProtection } from '../middleware/csrf.js';
import { env } from '../config/env.js';
import { isDatabaseReady } from '../config/db.js';
import { Order } from '../models/Order.js';
import { OrderSettlement } from '../models/OrderSettlement.js';
import { fingerprint } from './pricing.js';
import { commerceOwner, guestOwner, rotateGuestCookie } from './ownership.js';
import { addOnSelections, discoverSignatureExtras, extrasDiscoveryInput, publicExtraSnapshot, quoteSignatureAddOns } from './signature-add-ons.js';
import { displayProductFilter } from '../catalog/product-policy.js';
import { collectionFilter } from '../catalog/commercial-collection.js';
import { readCart, cartResponse, addCartItem, updateCartQuantity, updateCartAddOns, removeCartItem, clearCart, mergeGuestCart } from './cart.js';
import { checkoutQuote, previewManualCheckout, validateCheckoutDiscount, prepareCheckout, placeOrder, normalizePhone, presentOrder, getOwnedOrder, changeOrderState, confirmOrderDelivery, orderFiles, findOwnedCheckoutSubmission } from './orders.js';
import { GOVERNORATES, shippingForGovernorate } from './promotions.js';
import ShippingConfig from '../models/ShippingConfig.js';

import { openPrivateUpload } from './uploads.js';
import { commerceError } from './errors.js';
import { publicConfigurationRoutes } from './configuration.routes.js';
import uploadsRouter from './uploads.routes.js';
import { captureAction, currentConsent, monetaryParameters, ownedPurchaseReceipt } from '../tracking/service.js';
import { presentOrderSummary, approvedInstaPayDestination } from './order-presentation.js';
import { ownerOrderView } from './order-list.js';
import { CommerceJobRun } from '../models/CommerceJobRun.js';
import { NotificationEvent } from '../models/NotificationEvent.js';
import { MetaEvent } from '../models/MetaEvent.js';
import { Upload } from '../models/Upload.js';
import { cartItemInput, cartQuantity } from './cart-contract.js';

const id = z.string().regex(/^[a-f0-9]{24}$/i);
const uuid = z.string().uuid();
const paymentMethod = z.enum(['cod', 'instapay']);
const discountCode = z.string().trim().max(40).optional();

// Initial merchandise/services contain no delivery charge. The final order's
// customer schema still requires a valid Egyptian destination.
const checkoutSchema = z.object({ checkoutKey: uuid, paymentMethod, governorate: customer.shape.governorate.optional(), discountCode, delivery: deliveryInput.optional(), quoteSequence: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER).optional() }).strict();
const manualPaymentVersion = z.literal(2).optional();
const quoteFingerprint = z.string().regex(/^[a-f\d]{64}$/);
const observedQuoteSequence = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const candidateSchema = checkoutSchema.omit({ quoteSequence: true }).extend({
  discountCode: discountCode.unwrap().min(1),
  manualPreview: z.literal(true).optional(),
  manualPaymentVersion,
  base: z.object({ fingerprint: quoteFingerprint, quoteSequence: observedQuoteSequence, discountCode }).strict().optional(),
});
const orderSchema = z.object({ checkoutKey: uuid, customer, paymentMethod, discountCode, delivery: deliveryInput.optional(), paymentProofId: id.optional(), pendingExtrasAcknowledgedFingerprint: quoteFingerprint.optional(),
  manualCheckout: z.object({ version: manualPaymentVersion, fingerprint: quoteFingerprint, senderName: z.string().trim().min(2).max(100).regex(/^[^\p{Cc}]+$/u).optional() }).strict().optional(),
}).strict();
const states = z.object({ revision: z.number().int().nonnegative(), fulfillmentState: z.enum(['received', 'confirmed', 'preparing', 'out_for_delivery', 'delivered', 'delivery_failed', 'returned', 'cancelled']).optional(),
  paymentState: z.enum(['unpaid', 'awaiting_transfer', 'awaiting_verification', 'partially_paid', 'paid', 'rejected', 'refunded']).optional(), reason: z.string().trim().max(500).optional(), internalNote: z.string().trim().max(500).optional(), publicReason: z.string().trim().max(500).optional() }).strict();
const pageSchema = z.object({ page: z.coerce.number().int().min(1).max(200).default(1), limit: z.coerce.number().int().positive().transform(value => Math.min(value, 20)).default(20),
  q: z.string().trim().max(100).optional(), fulfillmentState: states.shape.fulfillmentState, paymentState: states.shape.paymentState,
  action: z.enum(['awaiting_transfer', 'proof_review', 'shipping_pending', 'follow_up_overdue', 'cancellation_requested', 'refund_review']).optional(),
  sort: z.enum(['newest', 'oldest']).default('newest') }).strict();
const adminPageSchema = pageSchema.extend({ deliveryFrom: z.iso.date().optional(), deliveryTo: z.iso.date().optional(), view: z.enum(['all', 'requires_action', 'unpaid', 'verification', 'preparing', 'completed', 'cancelled']).optional(), type: z.enum(['product', 'gift_box', 'engraving', 'mixed']).optional() });
const shoppingLimit = rateLimit({ windowMs: 60000, limit: 90, standardHeaders: 'draft-8', legacyHeaders: false });
const checkoutLimit = rateLimit({ windowMs: 15 * 60000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false });
const discountCandidateLimit = rateLimit({ windowMs: 15 * 60000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false,
  message: { ok: false, error: { code: 'DISCOUNT_RATE_LIMIT', message: 'Too many discount checks. Wait a few minutes and try again.' } } });
const trackingLimit = rateLimit({ windowMs: 15 * 60000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false });
const cartPhotoLimit = rateLimit({ windowMs: 5 * 60000, limit: 100, standardHeaders: 'draft-8', legacyHeaders: false });
const submissionStatusLimit = rateLimit({ windowMs: 5 * 60000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false });
// Isolated suites reset counters between independent simulated clients. Runtime
// rate limits remain unchanged, including inside rate-limit acceptance tests.
export function resetCommerceLimitsForTests() {
  if (process.env.NODE_ENV !== 'test') throw new Error('Rate-limit reset is restricted to isolated tests.');
  for (const limiter of [shoppingLimit, checkoutLimit, discountCandidateLimit, trackingLimit, submissionStatusLimit, cartPhotoLimit]) limiter.resetKey('127.0.0.1');
}
export function requireCommerceDatabase(req, res, next) {
  if (!isDatabaseReady()) throw commerceError(503, 'COMMERCE_UNAVAILABLE', 'Commerce database is unavailable.');
  next();
}
async function listOrders(filter, query, admin) {
  const direction = query.sort === 'oldest' ? 1 : -1;
  const [orders, total] = await Promise.all([
    Order.find(filter).select(`_id orderNumber delivery deliveryConfirmedAt customer.name customer.governorate totals accountingVersion charges financialSummary followUpDueAt cancellationRequestedAt paymentMethod paymentState fulfillmentState createdAt updatedAt revision${admin ? ' lines.kind engraving.items.stage engraving.items.inCustody engraving.collectionAuthorized initialContactAt serviceRequestId responseState proofReviewRequired' : ''}`).sort({ createdAt: direction, _id: direction }).skip((query.page - 1) * query.limit).limit(query.limit).lean().maxTimeMS(3000),
    Order.countDocuments(filter).maxTimeMS(3000),
  ]);
  return { orders: orders.map(order => presentOrderSummary(order, { admin })), pagination: { page: query.page, limit: query.limit, total, pages: Math.ceil(total / query.limit) } };
}
function orderFilter(query) {
  const filter = {};
  if (query.q) { if (!/^[1-9][0-9]{5}$/.test(query.q)) throw commerceError(400, 'ORDER_SEARCH_INVALID', 'Search by the exact six-digit order number.'); filter.orderNumber = query.q; }
  if (query.deliveryFrom || query.deliveryTo) {
    if (query.deliveryFrom && query.deliveryTo && query.deliveryFrom > query.deliveryTo)
      throw commerceError(400, 'DELIVERY_DATE_RANGE_INVALID', 'Enter an end date on or after the start date.');
    filter['delivery.date'] = { ...(query.deliveryFrom ? { $gte: query.deliveryFrom } : {}), ...(query.deliveryTo ? { $lte: query.deliveryTo } : {}) };
  }
  if (query.fulfillmentState) filter.fulfillmentState = query.fulfillmentState;
  if (query.paymentState) filter.paymentState = query.paymentState;
  if (query.action === 'awaiting_transfer') filter.paymentState = 'awaiting_transfer';
  if (query.action === 'proof_review') filter.proofReviewRequired = true;
  if (query.action === 'shipping_pending') filter.charges = { $elemMatch: { kind: 'shipping', state: { $in: ['pending', 'offered', 'declined'] } } };
  if (query.action === 'follow_up_overdue') { filter.initialContactAt = null; filter.serviceRequestId = null; filter.createdAt = { $lte: new Date(Date.now() - 12 * 3600000) }; filter.fulfillmentState = { $nin: ['cancelled', 'returned', 'delivered'] }; }
  if (query.action === 'cancellation_requested') { filter.cancellationRequestedAt = { $ne: null }; filter.fulfillmentState = { $nin: ['cancelled', 'returned'] }; }
  if (query.action === 'refund_review') filter['financialSummary.refundReviewRequired'] = true;
  return filter;
}
async function streamUpload(req, res, uploadId, owner, adminUser) {
  const controller = new AbortController();
  const abort = () => { if (!res.writableFinished) controller.abort(); };
  req.once('aborted', abort); res.once('close', abort);
  try {
    const upload = await openPrivateUpload(uploadId, owner, { adminUser, signal: controller.signal });
    res.set('Cache-Control', 'private, no-store'); res.set('X-Content-Type-Options', 'nosniff');
    res.set('Content-Security-Policy', "default-src 'none'; sandbox");
    res.type(upload.mimeType || upload.contentType); res.set('Content-Disposition', 'inline');
    if (upload.sizeBytes) res.set('Content-Length', String(upload.sizeBytes));
    const body = upload.body || upload.stream;
    if (!body?.pipe) throw commerceError(503, 'PRIVATE_FILE_UNAVAILABLE', 'Private file content is unavailable.');
    await pipeline(body, res, { signal: controller.signal });
  } catch (error) { if (res.headersSent) res.destroy(); else throw error; }
  finally { req.removeListener('aborted', abort); res.removeListener('close', abort); }
}
async function optionalPurchaseReceipt(order, req) {
  try { return await ownedPurchaseReceipt(order, req); }
  catch { return null; }
}
export const commerceRoutes = Router();
commerceRoutes.use(requireCommerceDatabase, shoppingLimit, commerceOwner, csrfProtection);
async function extrasHost(hostId) {
  const host = await Product.findOne({ _id: id.parse(hostId), $and: [displayProductFilter(), collectionFilter('signature')] }).lean().maxTimeMS(3000);
  if (!host) throw commerceError(404, 'ADD_ON_HOST_UNAVAILABLE', 'This gift is no longer available.');
  return host;
}

commerceRoutes.get('/signature-extras/:hostId', async (req, res) => {
  const query = extrasDiscoveryInput.parse(req.query);
  res.set('Cache-Control', 'private, no-store');
  res.json({ ok: true, data: await discoverSignatureExtras(await extrasHost(req.params.hostId), query) });
});
const extrasPreview = z.object({ addOns: addOnSelections, quantity: cartQuantity }).strict();
commerceRoutes.post('/signature-extras/:hostId/validate', async (req, res) => {
  const { addOns, quantity } = extrasPreview.parse(req.body);
  const result = await quoteSignatureAddOns(await extrasHost(req.params.hostId), addOns, quantity);
  res.json({ ok: true, data: { selections: result.selections, items: result.snapshots.map(publicExtraSnapshot), unitAdjustment: result.unitAdjustment } });
});
commerceRoutes.get('/cart', async (req, res) => res.json({ ok: true, data: await cartResponse(req.commerceOwner) }));
commerceRoutes.get('/cart/items/:id/gift-photos/:index', cartPhotoLimit, async (req, res) => {
  const lineId = uuid.parse(req.params.id);
  const index = z.coerce.number().int().min(0).max(47).parse(req.params.index);
  const cart = await readCart(req.commerceOwner);
  const line = cart?.items?.find(item => item.id === lineId && item.kind === 'gift_box_v2');
  const photo = line?.configuration?.personalizationIntent?.photoPrints?.[index];
  if (!photo?.uploadId) throw commerceError(404, 'PRIVATE_FILE_UNAVAILABLE', 'This photo is unavailable.');
  res.set('X-Robots-Tag', 'noindex, nofollow, noarchive'); res.vary('Cookie');
  await streamUpload(req, res, photo.uploadId, req.commerceOwner);
});
commerceRoutes.post('/cart/items', async (req, res) => res.status(201).json({ ok: true, data: await addCartItem(req.commerceOwner, cartItemInput.parse(req.body), {
  onAdded: async (item) => {
    // Builder contents/messages/configuration hashes have no approved public
    // Product tracking identity. Do not construct or dispatch a gift receipt.
    if (item.kind === 'gift_box_v2' || isEngravingKind(item.kind)) return null;
    const parameters = monetaryParameters([item], item.unitPricePiastres * item.quantity);
    const [product] = await attachProductPaths([{ _id: item.productId, slug: item.slug }]);
    const sourcePath = productHref(product);
    const event = await captureAction(req, 'AddToCart', parameters, { sourcePath });
    const customized = item.customized ? await captureAction(req, 'CustomizedAddToCart', parameters, { sourcePath }) : null;
    return [event, customized].filter(Boolean);
  },
}) }));
commerceRoutes.patch('/cart/items/:id/add-ons', async (req, res) => {
  const { addOns, expectedToken } = z.object({ addOns: addOnSelections, expectedToken: z.string().regex(/^[a-f0-9]{64}$/) }).strict().parse(req.body);
  res.json({ ok: true, data: await updateCartAddOns(req.commerceOwner, uuid.parse(req.params.id), addOns, expectedToken) });
});
commerceRoutes.patch('/cart/items/:id', async (req, res) => res.json({ ok: true, data: await updateCartQuantity(req.commerceOwner, uuid.parse(req.params.id), z.object({ quantity: cartQuantity }).strict().parse(req.body).quantity) }));
commerceRoutes.delete('/cart/items/:id', async (req, res) => res.json({ ok: true, data: await removeCartItem(req.commerceOwner, uuid.parse(req.params.id)) }));
commerceRoutes.delete('/cart', async (req, res) => res.json({ ok: true, data: await clearCart(req.commerceOwner) }));
commerceRoutes.post('/cart/merge', requireAuth, async (req, res) => {
  z.object({}).strict().parse(req.body || {});
  const result = await mergeGuestCart(guestOwner(req), `user:${req.user._id}`); rotateGuestCookie(res);
  res.json({ ok: true, data: result });
});
commerceRoutes.get('/checkout/config', async (req, res) => {
  const shipping = await ShippingConfig.findOne({ key: 'egypt-v1' }).lean().maxTimeMS(3000);
  res.json({ ok: true, data: { enabled: env.checkoutEnabled === true, discountCandidateValidation: true, manualCheckout: true, manualPaymentVersion: 2, governorates: GOVERNORATES,
    destinationRequired: Boolean(shipping?.deliveryRules),
    shippingStatus: 'pending_confirmation',
    shippingPiastres: null, instaPayNumber: approvedInstaPayDestination } });
});
commerceRoutes.get('/checkout/submissions/:checkoutKey', submissionStatusLimit, async (req, res) => {
  z.object({}).strict().parse(req.query);
  const order = await findOwnedCheckoutSubmission(uuid.parse(req.params.checkoutKey), req.commerceOwner);
  res.set('Cache-Control', 'private, no-store');
  res.json({ ok: true, data: { order: order ? presentOrder(order) : null, tracking: order ? await optionalPurchaseReceipt(order, req) : null } });
});
commerceRoutes.post('/checkout/discount-candidate', discountCandidateLimit, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  res.json({ ok: true, data: await validateCheckoutDiscount(req.commerceOwner, candidateSchema.parse(req.body), req.user?._id) });
});
commerceRoutes.post('/checkout/preview', checkoutLimit, async (req, res) => {
  const input = checkoutSchema.omit({ quoteSequence: true }).extend({ manualPaymentVersion }).parse(req.body);
  res.set('Cache-Control', 'private, no-store');
  res.json({ ok: true, data: await previewManualCheckout(req.commerceOwner, input, req.user?._id) });
});
commerceRoutes.post('/checkout/quote', checkoutLimit, async (req, res) => {
  const input = checkoutSchema.extend({ expectedQuoteSequence: observedQuoteSequence.optional() }).parse(req.body);
  const result = await prepareCheckout(req.commerceOwner, input, req.user?._id);
  const parameters = { currency: 'EGP', value: result.totalPiastres / 100, payment_method: input.paymentMethod };
  const tracking = await Promise.all([
    captureAction(req, 'InitiateCheckout', parameters, { sourcePath: '/checkout', dedupKey: input.checkoutKey }),
  ]);
  res.json({ ok: true, data: { ...result, tracking: tracking.filter(Boolean) } });
});
commerceRoutes.get('/checkout/payments/:checkoutKey', submissionStatusLimit, async (req, res) => {
  const intent = await CheckoutIntent.findOne({ owner: req.commerceOwner, checkoutKey: uuid.parse(req.params.checkoutKey) }).lean();
  const acceptedDiscount = intent?.state === 'open' && intent.quote?.applied?.find(entry => entry.kind === 'discount')?.code;
  res.set('Cache-Control', 'private, no-store');
  res.json({ ok: true, data: { payment: intent?.payment ? presentCheckoutPayment(intent) : null, state: intent?.state || null, paymentMethod: intent?.paymentMethod || null, delivery: intent?.delivery || null, discountCode: acceptedDiscount || null, paymentRecoverable: intent?.payment?.state === 'prepared', cancelledNoTransfer: intent?.payment?.state === 'cancelled_no_transfer', canCancel: Boolean(intent?.state === 'open' && ['prepared','cancelled_no_transfer'].includes(intent.payment?.state) && !intent.payment?.proofId), orderId: intent?.orderId ? String(intent.orderId) : null, quoteSequence: intent?.quoteSequence || 0 } });
});
commerceRoutes.post('/checkout/payments', checkoutLimit, async (req, res) => {
  const input = checkoutSchema.extend({ expectedFingerprint: quoteFingerprint.optional(),
    pendingExtrasAcknowledgedFingerprint: quoteFingerprint.optional() }).parse(req.body);
  // Preparing instructions may not overwrite a newer payment-method/cart quote.
  // The UI obtains the current authoritative quote first; the transaction below
  // fences it again before creating any transfer instruction.
  const quote = await checkoutQuote(req.commerceOwner, input, { userId: req.user?._id });
  if (input.expectedFingerprint && input.expectedFingerprint !== quote.fingerprint)
    throw commerceError(409, 'CHECKOUT_CHANGED', 'Your checkout changed before transfer details could be prepared. Check your current total.');
  const payment = await prepareCheckoutPayment(req.commerceOwner, input.checkoutKey, quote.fingerprint, initialPaymentGroups(quote.cart.items, quote.totals, input.paymentMethod, UPFRONT_ENGRAVING_POLICY), input.pendingExtrasAcknowledgedFingerprint);
  res.json({ ok: true, data: { payment } });
});
commerceRoutes.post('/checkout/payments/:checkoutKey/proof', checkoutLimit, async (req, res) => {
  const input = z.object({ uploadId: id, senderName: z.string().trim().min(2).max(100) }).strict().parse(req.body);
  const payment = await submitCheckoutPaymentProof(req.commerceOwner, uuid.parse(req.params.checkoutKey), input);
  res.json({ ok: true, data: { payment } });
});
commerceRoutes.post('/checkout/payments/:checkoutKey/cancel', checkoutLimit, async (req, res) => {
  z.object({ noTransferConfirmed: z.literal(true) }).strict().parse(req.body);
  res.json({ ok: true, data: await cancelCheckoutPayment(req.commerceOwner, uuid.parse(req.params.checkoutKey)) });
});
commerceRoutes.post('/orders', checkoutLimit, async (req, res) => {
  // An unverified/unavailable optional consent defaults to no tracking; it must
  // not prevent recovery of an order that already committed under this key.
  let consent = null;
  try { consent = await currentConsent(req); } catch { /* Fail closed for tracking only. */ }
  const order = await placeOrder(req.commerceOwner, orderSchema.parse(req.body), req.user?._id, { trackingConsentId: consent?._id || null });
  let tracking = null, paymentTracking = null;
  // Everything below order acceptance is optional receipt work. A failed lookup
  // or adapter must not turn an already committed order into a false failure.
  try {
    const record = consent ? await getOwnedOrder(order.id, req.commerceOwner) : null;
    paymentTracking = record && engravingCollectionAllowed(record) && String(record.trackingConsentId) === String(consent._id)
      ? await captureAction(req, 'AddPaymentInfo', { currency: 'EGP', value: record.totals.totalPiastres / 100, payment_method: record.paymentMethod }, { sourcePath: '/checkout', dedupKey: `order:${record._id}` }) : null;
    tracking = record ? await optionalPurchaseReceipt(record, req) : null;
  } catch { /* The order and durable transactional event remain authoritative. */ }
  res.status(201).json({ ok: true, data: { order, tracking, paymentTracking } });
});
commerceRoutes.post('/orders/track', trackingLimit, async (req, res) => {
  const input = z.object({ orderNumber: z.string().regex(/^[1-9][0-9]{5}$/), phone: z.string().min(10).max(25) }).strict().parse(req.body);
  const phone = normalizePhone(input.phone);
  const order = await Order.findOne({ orderNumber: input.orderNumber, 'customer.phone': phone }).select('orderNumber delivery deliveryConfirmedAt fulfillmentState paymentState charges accountingVersion createdAt updatedAt lines.name lines.kind lines.quantity totals.totalPiastres').lean().maxTimeMS(3000);
  if (!order) throw commerceError(404, 'TRACKING_NOT_FOUND', 'No matching order was found. Check both details.');
  res.json({ ok: true, data: { order: presentTrackingOrder(order) } });
});
commerceRoutes.get('/orders', requireAuth, async (req, res) => { const query = pageSchema.parse(req.query); res.json({ ok: true, data: await listOrders({ ...orderFilter(query), userId: req.user._id }, query, false) }); });
commerceRoutes.get('/orders/:id', async (req, res) => {
  const order = await getOwnedOrder(id.parse(req.params.id), req.commerceOwner);
  res.json({ ok: true, data: { order: { ...presentOrder(order), accounting: await orderAccounting(order) }, tracking: await optionalPurchaseReceipt(order, req) } });
});
commerceRoutes.post('/orders/:id/accounting', async (req, res) => { const order = await mutateOrderAccounting(id.parse(req.params.id), req.commerceOwner, accountingInput.parse(req.body), req.user); res.json({ ok: true, data: { order: { ...presentOrder(order), accounting: await orderAccounting(order) } } }); });
commerceRoutes.post('/orders/:id/cancel', async (req, res) => { const input = z.object({ revision: states.shape.revision, reason: states.shape.reason }).strict().parse(req.body); const record = await getOwnedOrder(id.parse(req.params.id), req.commerceOwner); const order = [1, 2].includes(record.accountingVersion) ? presentOrder(await mutateOrderAccounting(record._id, req.commerceOwner, { ...input, action: 'request_cancel' }, req.user)) : await changeOrderState(record._id, req.commerceOwner, { ...input, fulfillmentState: 'cancelled' }, req.user); res.json({ ok: true, data: { order } }); });

commerceRoutes.get('/product-photos/cart/:lineId', async (req, res) => {
  const cart = await readCart(req.commerceOwner), line = cart?.items.find(item => item.id === uuid.parse(req.params.lineId) && item.kind === 'product' && !item.productEngraving);
  if (!line) throw commerceError(404, 'CART_ITEM_NOT_FOUND', 'This ready-made product is unavailable.');
  const product = await Product.findById(line.productId).select('personalization').lean().maxTimeMS(3000);
  if (!line.photoSelection && !optionalPhotoFields(product?.personalization).length && !legacyPhotoFields(product?.personalization).length) throw commerceError(404, 'CART_ITEM_NOT_FOUND', 'This product has no personal photo choices.');
  const modern = optionalPhotoFields(product?.personalization).length > 0;
  const photoSelection = line.photoSelection || { contractVersion: modern ? 'product-photos-v2' : 'product-photos-v1', mode: 'as_is', configurationVersion: modern ? product.personalization.customerPhotosVersion : product.personalization.photoSpacesVersion };
  res.json({ ok: true, data: { line: { ...line, photoSelection }, addOns: line.addOns || [], editFingerprint: photoEditFingerprint(line) } });
});
commerceRoutes.use(engravingRoutes);
commerceRoutes.use(productEngravingRoutes);
commerceRoutes.use(publicConfigurationRoutes);
commerceRoutes.use(serviceRequestRoutes);
commerceRoutes.use('/uploads', uploadsRouter);
export const adminCommerceRoutes = Router();
adminCommerceRoutes.use(requireCommerceDatabase, requireAuth, requireAdmin, csrfProtection);
adminCommerceRoutes.use(adminEngravingRoutes);
adminCommerceRoutes.use(adminProductEngravingRoutes);
adminCommerceRoutes.use(operationsRoutes);
adminCommerceRoutes.use(adminServiceRequestRoutes);
adminCommerceRoutes.get('/checkout-payments', async (req, res) => {
  const { reference } = z.object({ reference: uuid.optional() }).strict().parse(req.query);
  const rows = await CheckoutIntent.find({ ...(reference ? { 'payment.reference': reference } : {}), state: 'open', payment: { $exists: true },
    'payment.state': reference ? { $in: ['prepared', 'cancelled_no_transfer'] } : 'prepared' }).sort({ createdAt: -1 }).limit(20).lean().maxTimeMS(3000);
  res.json({ ok: true, data: { payments: rows.map(row => presentCheckoutPayment(row, { admin: true })) } });
});
adminCommerceRoutes.get('/checkout-payments/:checkoutKey/proof', async (req, res) => {
  const intent = await CheckoutIntent.findOne({ 'payment.reference': uuid.parse(req.params.checkoutKey), 'payment.proofId': { $exists: true } }).lean();
  if (!intent) throw commerceError(404, 'PROOF_NOT_FOUND', 'No checkout payment proof was found.');
  const file = await openPrivateUpload(intent.payment.proofId, intent.owner, { adminUser: req.user });
  res.set('Content-Type', file.mimeType); res.set('Content-Length', String(file.sizeBytes));
  res.set('X-Content-Type-Options', 'nosniff'); res.set('Content-Security-Policy', "default-src 'none'; sandbox");
  await pipeline(file.body, res);
});

adminCommerceRoutes.get('/settlements/lookup', async (req, res) => {
  const input = z.object({ method: paymentMethod, reference: z.string().trim().min(3).max(120).regex(/^[A-Za-z0-9/_-]+$/) }).strict().parse(req.query);
  const entry = await OrderSettlement.findOne({ referenceKey: fingerprint({ method: input.method, reference: input.reference.toUpperCase() }) }).lean().maxTimeMS(3000);
  const order = entry ? await Order.findById(entry.orderId).select('orderNumber').lean().maxTimeMS(3000) : null;
  res.json({ ok: true, data: { settlement: entry ? { id: String(entry._id), orderId: String(entry.orderId), orderNumber: order?.orderNumber || null, direction: entry.direction, amountPiastres: entry.amountPiastres, method: entry.method } : null } });
});
adminCommerceRoutes.post('/orders/:id/accounting', async (req, res) => { const order = await mutateOrderAccounting(id.parse(req.params.id), null, accountingInput.parse(req.body), req.user); res.json({ ok: true, data: { order: { ...presentOrder(order, { admin: true }), accounting: await orderAccounting(order, { admin: true }) } } }); });
adminCommerceRoutes.get('/jobs', async (req, res) => {
  const query = z.object({ page: z.coerce.number().int().min(1).max(200).default(1), limit: z.coerce.number().int().min(1).max(20).default(20) }).strict().parse(req.query);
  const [runs, total, notificationDead, notificationUncertain, trackingDead, cleanupReview] = await Promise.all([
    CommerceJobRun.find().select('runId state startedAt finishedAt leaseUntil stages').sort({ startedAt: -1, _id: -1 }).skip((query.page - 1) * query.limit).limit(query.limit).lean().maxTimeMS(3000),
    CommerceJobRun.countDocuments().maxTimeMS(3000), NotificationEvent.countDocuments({ state: 'dead' }).maxTimeMS(3000),
    NotificationEvent.countDocuments({ state: 'uncertain' }).maxTimeMS(3000), MetaEvent.countDocuments({ state: 'dead' }).maxTimeMS(3000),
    Upload.countDocuments({ cleanupReviewRequired: true }).maxTimeMS(3000),
  ]);
  res.set('Cache-Control', 'private, no-store');
  res.json({ ok: true, data: { runs, pagination: { page: query.page, limit: query.limit, total, pages: Math.ceil(total / query.limit) }, attention: { notificationDead, notificationUncertain, trackingDead, cleanupReview } } });
});
adminCommerceRoutes.get('/orders', async (req, res) => {
  const query = adminPageSchema.parse(req.query);
  const filters = [orderFilter(query), ownerOrderView(query.view)];
  const kind = { product: 'product', gift_box: 'gift_box_v2', engraving: 'engraving_service_v1' }[query.type];
  if (kind === 'product') filters.push({ lines: { $elemMatch: { kind: { $nin: ['gift_box_v2', 'engraving_service_v1', 'engraving_service_v2'] } } } });
  else if (query.type === 'engraving') filters.push({ 'lines.kind': { $in: ['engraving_service_v1', 'engraving_service_v2'] } });
  else if (kind) filters.push({ 'lines.kind': kind });
  if (query.type === 'mixed') filters.push({ $expr: { $gt: [{ $size: { $setUnion: [{ $map: { input: { $ifNull: ['$lines', []] }, as: 'line', in: { $ifNull: ['$$line.kind', 'product'] } } }, []] } }, 1] } });
  res.json({ ok: true, data: await listOrders({ $and: filters }, query, true) });
});
function adminInventoryClaims(order) {
  return remainingInventoryClaims(order).map(claim => {
    const label = claim.kind === 'product'
      ? order.lines.find(line => String(line.productId) === String(claim.id))?.name
        || order.lines.flatMap(line => line.addOnItems || []).find(item => item.id === String(claim.id) && (item.variantKey || null) === (claim.variantKey || null))?.name
        || 'Product requiring source review'
      : claim.kind === 'gift_box_component'
        ? order.lines.filter(line => line.kind === 'gift_box_v2').flatMap(line => Array.isArray(line.giftBox?.components) ? line.giftBox.components : []).find(component => component.componentId === claim.id)?.displayName || 'Builder component requiring source review'
        : claim.kind === 'component'
          ? order.lines.flatMap(line => line.customization?.selections || []).find(selection => String(selection.componentId) === String(claim.id))?.componentName || 'Component requiring source review'
          : 'Unknown inventory source requiring review';
    return { sourceId: String(claim.id), label, kind: claim.kind, variantKey: claim.variantKey,
      quantity: claim.quantity, mode: claim.mode, ...(claim.consumedQuantity !== undefined ? { consumedQuantity: claim.consumedQuantity } : {}) };
  });
}
adminCommerceRoutes.get('/orders/:id', async (req, res) => { const order = await getOwnedOrder(id.parse(req.params.id), null, { admin: true }); const accounting = await orderAccounting(order, { admin: true }); res.json({ ok: true, data: { order: { ...presentOrder(order, { admin: true }), accounting, quotation: whatsappQuotation(order, accounting), inventoryClaims: adminInventoryClaims(order), files: await orderFiles(order) } } }); });
adminCommerceRoutes.patch('/orders/:id/delivery', async (req, res) => {
  const input = z.object({ revision: z.number().int().nonnegative(), date: z.iso.date() }).strict().parse(req.body);
  res.json({ ok: true, data: { order: await confirmOrderDelivery(id.parse(req.params.id), input, req.user) } });
});
adminCommerceRoutes.patch('/orders/:id/state', async (req, res) => res.json({ ok: true, data: { order: await changeOrderState(id.parse(req.params.id), null, states.parse(req.body), req.user) } }));
adminCommerceRoutes.get('/orders/:id/proof', async (req, res) => {
  const order = await getOwnedOrder(id.parse(req.params.id), null, { admin: true });
  if (!order.paymentProofId) throw commerceError(404, 'PROOF_NOT_FOUND', 'No payment proof is attached.');
  await streamUpload(req, res, order.paymentProofId, null, req.user);
});
adminCommerceRoutes.get('/orders/:id/files/:uploadId', async (req, res) => {
  const order = await getOwnedOrder(id.parse(req.params.id), null, { admin: true }); const uploadId = id.parse(req.params.uploadId);
  if (!order.uploadIds.some(value => String(value) === uploadId)) throw commerceError(404, 'UPLOAD_NOT_FOUND', 'Upload not found.');
  await streamUpload(req, res, uploadId, null, req.user);
});
