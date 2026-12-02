import { upfrontEngravingPayment, isEngravingKind } from '../../../shared/engraving/definitions.mjs';
import { randomUUID } from 'node:crypto';
import { env } from '../config/env.js';
import { assertDatabaseWriteAllowed } from '../config/database-safety.js';
import { NotificationEvent, ORDER_NOTIFICATION_EVENTS, REQUEST_NOTIFICATION_EVENTS } from '../models/NotificationEvent.js';
import { AccountActionToken } from '../models/AccountActionToken.js';
import { emailSettings, assertSafeEmailRecipient } from '../email/settings.js';
import { createResendProvider } from '../email/resend.js';
export { createResendProvider } from '../email/resend.js';
import { createGmailProvider } from '../email/gmail.js';
import { accountActionUrl } from '../email/action-secrets.js';
import { shouldStop, boundedOperation } from './work-budget.js';
import { enqueueOwnerEvents, ownerEventEligible } from './owner-notifications.js';

const MAX_ATTEMPTS = 6;
const LEASE_MS = 120000;
let testProvider;

function notificationError(code, status = 503) {
  const error = new Error('Order notification delivery is not available.');
  error.code = code;
  error.status = status;
  return error;
}

function writeGuard() { assertDatabaseWriteAllowed(NotificationEvent.db, env); }
function validEmail(value) { return typeof value === 'string' && value.length <= 254 && /^[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]+$/.test(value); }

export function notificationSettings(settings = process.env) {
  return emailSettings(settings);
}

export function assertSafeNotificationRecipient(recipient, settings = notificationSettings()) {
  return assertSafeEmailRecipient(recipient, settings);
}

export function createNotificationProvider(settings = process.env) {
  const provider = notificationSettings(settings).provider;
  if (!['gmail', 'resend'].includes(provider)) throw notificationError('INVALID_EMAIL_PROVIDER');
  return provider === 'gmail' ? createGmailProvider(settings) : createResendProvider(settings);
}

export function setNotificationProviderForTests(provider) {
  if (process.env.NODE_ENV !== 'test') throw notificationError('TEST_PROVIDER_FORBIDDEN');
  testProvider = provider || undefined;
}

function orderItemSnapshot(line) {
  const item = { name: String(line.name || '').slice(0, 160), quantity: line.quantity };
  if (line.kind !== 'gift_box_v2') return item;
  // Email needs a useful purchase summary, never the private message,
  // configuration identity, placements or editable current business settings.
  return { ...item, kind: 'gift_box_v2', giftBox: {
    components: (Array.isArray(line.giftBox?.components) ? line.giftBox.components : []).slice(0, 40)
      .filter(component => ['box', 'flower', 'plush', 'chocolate', 'ribbon', 'gift_card'].includes(component.category))
      .map(component => ({ category: component.category, name: String(component.displayName || '').slice(0, 120), quantity: component.quantityPerBox })),
    giftCardSelected: Boolean(line.giftBox?.configuration?.selection?.giftCard),
  } };
}

export async function enqueueOrderEvent(order, event, { session, eventVersion } = {}) {
  if (!ORDER_NOTIFICATION_EVENTS.includes(event)) throw notificationError('INVALID_ORDER_EVENT', 400);
  await enqueueOwnerEvents(order, 'order', event, { session, eventVersion });
  const orderId = order?._id;
  const recipient = order?.customer?.email;
  const orderNumber = String(order?.orderNumber || order?.publicOrderNumber || '');
  if (orderId && !validEmail(recipient)) return null; // WhatsApp-first quotations may have no usable email.
  if (!orderId || !validEmail(recipient) || !/^\d{6}$/.test(orderNumber)) throw notificationError('INVALID_NOTIFICATION_SNAPSHOT', 400);
  const version = eventVersion ?? order.statusHistory?.length ?? 1;
  if (!Number.isSafeInteger(version) || version < 1 || version > 1000000) throw notificationError('INVALID_EVENT_VERSION', 400);
  const eventKey = `${orderId}:${event}:${version}`;
  writeGuard();
  await NotificationEvent.updateOne({ eventKey }, { $setOnInsert: {
    eventKey, orderId, event, recipient: recipient.toLowerCase(),
    snapshot: { ...(order.accountingVersion === 2 ? {groupedPayments:true,mixedEngraving:order.lines.some(line => isEngravingKind(line.kind)) && order.lines.some(line => !isEngravingKind(line.kind))} : {}), items: (order.lines || []).slice(0, 20).map(orderItemSnapshot), orderNumber, orderChannel: order.orderChannel || 'website', accountingVersion: order.accountingVersion || 0, shippingState: Number.isSafeInteger(order.totals?.shippingPiastres) ? 'included_in_checkout' : order.charges?.find(charge => charge.kind === 'shipping')?.state || null,
      ...(upfrontEngravingPayment(order) ? { engravingPaymentPolicy: order.engravingPaymentPolicy } : {}),
      ...(order.delivery?.date ? { deliveryDate: order.delivery.date, deliveryConfirmed: Boolean(order.deliveryConfirmedAt) } : {}),
      engravingService: order.lines?.some(line => isEngravingKind(line.kind)) === true,
      engravingReviewPending: !upfrontEngravingPayment(order) && order.lines?.some(line => isEngravingKind(line.kind)) && order.engraving?.collectionAuthorized !== true,
      paymentState: order.paymentState,
      ...(order.orderChannel === 'owner_quotation' && Number.isSafeInteger(order.acceptedQuotation?.totalPiastres) ? { acceptedQuotationTotalPiastres: order.acceptedQuotation.totalPiastres } : {}),
      ...([1, 2].includes(order.accountingVersion) ? { financial: { collectedPiastres: order.financialSummary?.collectedPiastres, refundedPiastres: order.financialSummary?.refundedPiastres, outstandingPiastres: order.financialSummary?.outstandingPiastres } } : {}),
      charges: (order.charges || []).slice(0, 30).map(charge => ({ label: charge.label, amountPiastres: charge.amountPiastres, state: charge.state, pricing: charge.pricing, collectionMethod: charge.collectionMethod })),
      ...(Number.isSafeInteger(order?.totals?.totalPiastres) && order.totals.totalPiastres >= 0 ? { totalPiastres: order.totals.totalPiastres } : {}),
      ...(['cod', 'instapay'].includes(order?.paymentMethod) ? { paymentMethod: order.paymentMethod } : {}),
    }, state: 'queued', attempts: 0, nextAttemptAt: new Date(), createdAt: new Date(), updatedAt: new Date(),
  } }, { upsert: true, session, timestamps: false });
  return eventKey;
}

export async function enqueueRequestEvent(record, event, { session, eventVersion = 1 } = {}) {
  if (!REQUEST_NOTIFICATION_EVENTS.includes(event)) throw notificationError('INVALID_REQUEST_EVENT', 400);
  await enqueueOwnerEvents(record, 'request', event, { session, eventVersion });
  if (!validEmail(record.customer?.email)) return null;
  const quote = record.quotations?.at(-1), eventKey = `request:${record._id}:${event}:${eventVersion}`;
  writeGuard();
  await NotificationEvent.updateOne({ eventKey }, { $setOnInsert: { eventKey, requestId: record._id, event, recipient: record.customer.email.toLowerCase(),
    snapshot: { requestReference: record.reference, service: record.service, ...(quote ? { quotationVersion: quote.version, quotationTotalPiastres: quote.totalPiastres, baseUnitPiastres: quote.baseUnitPiastres, quantity: record.details.quantity, discountPiastres: quote.discountPiastres, shippingPiastres: quote.shippingPiastres, charges: quote.charges.map(charge => ({ label: charge.label, quantity: charge.quantity, unitPricePiastres: charge.unitPricePiastres })), allowedPaymentMethods: quote.allowedPaymentMethods } : {}) },
    state: 'queued', attempts: 0, nextAttemptAt: new Date() } }, { upsert: true, session });
  return eventKey;
}

export function retryDelayMs(attempt) {
  return Math.min(6 * 60 * 60 * 1000, 60000 * (2 ** Math.max(0, attempt - 1)));
}

/** Bounded maintenance runs even when delivery is disabled. Never touch an
 * active dispatch: SMTP acceptance can be ambiguous and must not be replayed. */
export async function cleanupNotificationSecrets({ batchSize = 20, now = new Date(), budget } = {}) {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 100) throw notificationError('INVALID_NOTIFICATION_BATCH', 400);
  writeGuard();
  const counts = { cleanedSecrets: 0, dead: 0, uncertain: 0 };
  const stopped = () => { if (shouldStop(budget)) { counts.stopped = true; return true; } return false; };
  if (stopped()) return counts;
  const interrupted = await NotificationEvent.find({ state: 'processing', leaseUntil: { $lte: now }, dispatchStartedAt: { $exists: true } })
    .select('_id dispatchProvider').sort({ leaseUntil: 1, _id: 1 }).limit(batchSize).lean().maxTimeMS(3000);
  for (const provider of ['gmail', 'resend']) {
    const ids = interrupted.filter(event => provider === 'resend' ? event.dispatchProvider === 'resend' : event.dispatchProvider !== 'resend').map(event => event._id);
    if (ids.length) counts.uncertain += (await NotificationEvent.updateMany({ _id: { $in: ids }, state: 'processing', leaseUntil: { $lte: now }, dispatchStartedAt: { $exists: true } },
      { $set: { state: 'uncertain', lastErrorCode: provider === 'resend' ? 'DELIVERY_UNCERTAIN' : 'SMTP_DELIVERY_UNCERTAIN' }, $unset: { leaseToken: 1, leaseUntil: 1, sealedActionToken: 1 } })).modifiedCount;
  }
  if (stopped()) return counts;
  const exhausted = await NotificationEvent.find({ state: { $in: ['queued', 'failed', 'processing'] }, attempts: { $gte: MAX_ATTEMPTS },
    $or: [{ state: { $in: ['queued', 'failed'] } }, { leaseUntil: { $lte: now } }] }).select('_id').sort({ createdAt: 1, _id: 1 }).limit(batchSize).lean().maxTimeMS(3000);
  if (exhausted.length) counts.dead += (await NotificationEvent.updateMany({ _id: { $in: exhausted.map(event => event._id) }, state: { $in: ['queued', 'failed', 'processing'] }, attempts: { $gte: MAX_ATTEMPTS },
    $or: [{ state: { $in: ['queued', 'failed'] } }, { leaseUntil: { $lte: now } }] },
    { $set: { state: 'dead', lastErrorCode: 'RETRY_LIMIT_REACHED' }, $unset: { leaseToken: 1, leaseUntil: 1, sealedActionToken: 1 } })).modifiedCount;
  if (stopped()) return counts;
  const terminal = await NotificationEvent.find({ state: { $in: ['sent', 'dead', 'uncertain', 'suppressed'] }, sealedActionToken: { $exists: true } })
    .select('_id').sort({ createdAt: 1, _id: 1 }).limit(batchSize).lean().maxTimeMS(3000);
  if (terminal.length) counts.cleanedSecrets += (await NotificationEvent.updateMany({ _id: { $in: terminal.map(event => event._id) }, state: { $in: ['sent', 'dead', 'uncertain', 'suppressed'] } },
    { $unset: { sealedActionToken: 1 } })).modifiedCount;
  if (stopped()) return counts;
  const expiredFilter = { expiresAt: { $lte: now }, $or: [{ state: { $in: ['queued', 'failed'] } }, { state: 'processing', leaseUntil: { $lte: now }, dispatchStartedAt: { $exists: false } }] };
  const expired = await NotificationEvent.find(expiredFilter)
    .select('_id').sort({ expiresAt: 1, _id: 1 }).limit(batchSize).lean().maxTimeMS(3000);
  if (expired.length) counts.dead += (await NotificationEvent.updateMany({ _id: { $in: expired.map(event => event._id) }, ...expiredFilter },
    { $set: { state: 'dead', lastErrorCode: 'ACCOUNT_ACTION_EXPIRED' }, $unset: { sealedActionToken: 1, leaseToken: 1, leaseUntil: 1 } })).modifiedCount;
  if (stopped()) return counts;
  // Consumed/replaced account links are no longer useful even before expiry.
  const pending = await NotificationEvent.find({ state: { $in: ['queued', 'failed'] }, sealedActionToken: { $exists: true }, actionTokenId: { $exists: true } })
    .select('_id actionTokenId').sort({ createdAt: 1, _id: 1 }).limit(batchSize).lean().maxTimeMS(3000);
  if (pending.length) {
    const valid = new Set((await AccountActionToken.find({ _id: { $in: pending.map(event => event.actionTokenId) }, consumedAt: null, expiresAt: { $gt: now } }).select('_id').lean()).map(action => String(action._id)));
    const obsolete = pending.filter(event => !valid.has(String(event.actionTokenId))).map(event => event._id);
    if (obsolete.length) counts.dead += (await NotificationEvent.updateMany({ _id: { $in: obsolete }, state: { $in: ['queued', 'failed'] } },
      { $set: { state: 'dead', lastErrorCode: 'ACCOUNT_ACTION_EXPIRED' }, $unset: { sealedActionToken: 1, leaseToken: 1, leaseUntil: 1 } })).modifiedCount;
  }
  return counts;
}

export async function runNotificationBatch({ batchSize = 20, now = new Date(), budget } = {}) {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 100) throw notificationError('INVALID_NOTIFICATION_BATCH', 400);
  const maintenance = await cleanupNotificationSecrets({ batchSize, now, budget });
  const usingMock = process.env.NODE_ENV === 'test' && Boolean(testProvider);
  const config = notificationSettings();
  if (process.env.NODE_ENV === 'test' && !usingMock) return { enabled: false, claimed: 0, sent: 0, failed: 0, ...maintenance };
  if (!usingMock && (!config.enabled || !config.configured || !config.deliveryNotBefore || (!config.production && !config.safeRecipients.length))) {
    return { enabled: false, claimed: 0, sent: 0, failed: 0, ...maintenance };
  }
  const provider = usingMock ? testProvider : createNotificationProvider();
  const counts = { enabled: true, claimed: 0, sent: 0, failed: 0, ...maintenance };
  try {
  for (let index = 0; index < batchSize; index += 1) {
    // Do not start another non-idempotent send with the tail of a cycle budget.
    // Otherwise the global deadline can classify a healthy SMTP send uncertain.
    if (shouldStop(budget) || budget && budget.deadline - budget.clock() < 46000) { counts.stopped = true; break; }
    const leaseToken = randomUUID();
    writeGuard();
    const event = await NotificationEvent.findOneAndUpdate({
      ...(config.deliveryNotBefore ? { createdAt: { $gte: config.deliveryNotBefore } } : {}),
      attempts: { $lt: MAX_ATTEMPTS },
      $or: [
        { state: { $in: ['queued', 'failed'] }, nextAttemptAt: { $lte: now } },
        // A bounded maintenance batch may leave older ambiguous SMTP leases
        // for its next run. Never reclaim those dispatched records for sending.
        { state: 'processing', leaseUntil: { $lte: now }, dispatchStartedAt: { $exists: false } },
      ],
    }, { $set: { state: 'processing', leaseUntil: new Date(now.getTime() + LEASE_MS), leaseToken }, $inc: { attempts: 1 } }, {
      new: true, sort: { nextAttemptAt: 1, _id: 1 },
    }).select('+recipient +leaseToken +sealedActionToken').lean();
    if (!event) break;
    counts.claimed += 1;
    let deliveryAccepted = false;
    try {
      if (!await ownerEventEligible(event, now)) {
        await NotificationEvent.updateOne({ _id: event._id, state: 'processing', leaseToken }, { $set: { state: 'suppressed', lastErrorCode: 'OWNER_ALERT_NO_LONGER_REQUIRED' }, $unset: { leaseToken: 1, leaseUntil: 1 } });
        counts.suppressed = (counts.suppressed || 0) + 1; continue;
      }
      // Even an injected test provider only sees explicit safe test addresses.
      if (usingMock) {
        const safeTestRecipient = /^[^\s@]+@[^\s@]+\.test$/i.test(event.recipient) ? [event.recipient.toLowerCase()] : [];
        assertSafeNotificationRecipient(event.recipient, { production: false, safeRecipients: safeTestRecipient });
      }
      if (event.expiresAt && event.expiresAt <= now) throw Object.assign(notificationError('ACCOUNT_ACTION_EXPIRED'), { terminal: true });
      if (event.actionTokenId) {
        const currentToken = await AccountActionToken.exists({ _id: event.actionTokenId, consumedAt: null, expiresAt: { $gt: now } });
        if (!currentToken) throw Object.assign(notificationError('ACCOUNT_ACTION_EXPIRED'), { terminal: true });
      }
      const actionUrl = accountActionUrl(event);
      {
        writeGuard();
        const dispatch = await NotificationEvent.updateOne({ _id: event._id, state: 'processing', leaseToken }, { $set: { dispatchStartedAt: now, dispatchProvider: provider.supportsIdempotency === false ? 'gmail' : 'resend' } });
        if (dispatch.modifiedCount !== 1) throw notificationError('NOTIFICATION_LEASE_LOST');
      }
      const result = await boundedOperation(signal => provider.send(event, { actionUrl, signal }), { budget, timeoutMs: 45000,
        code: provider.supportsIdempotency === false ? 'SMTP_DELIVERY_UNCERTAIN' : 'DELIVERY_UNCERTAIN' });
      if (!result || typeof result.id !== 'string') throw notificationError('INVALID_PROVIDER_RESPONSE');
      deliveryAccepted = true;
      writeGuard();
      const saved = await NotificationEvent.updateOne({ _id: event._id, state: 'processing', leaseToken }, {
        $set: { state: 'sent', sentAt: new Date(), providerMessageId: result.id },
        $unset: { leaseUntil: 1, leaseToken: 1, lastErrorCode: 1, dispatchStartedAt: 1, sealedActionToken: 1 },
      });
      counts.sent += saved.modifiedCount;
    } catch (error) {
      const uncertain = ['SMTP_DELIVERY_UNCERTAIN', 'DELIVERY_UNCERTAIN'].includes(error.code) || deliveryAccepted;
      const terminal = uncertain || error.terminal === true || event.attempts >= MAX_ATTEMPTS;
      const safeCode = uncertain ? (provider.supportsIdempotency === false ? 'SMTP_DELIVERY_UNCERTAIN' : 'DELIVERY_UNCERTAIN') : ['UNSAFE_DEVELOPMENT_RECIPIENT', 'PROVIDER_RATE_LIMIT', 'INVALID_PROVIDER_RESPONSE',
        'SMTP_DELIVERY_UNCERTAIN', 'SMTP_AUTHENTICATION_FAILED', 'SMTP_MESSAGE_REJECTED', 'SMTP_TRANSIENT_FAILURE',
        'ACCOUNT_ACTION_EXPIRED', 'INVALID_ACCOUNT_ACTION_SECRET'].includes(error.code)
        ? error.code : 'NOTIFICATION_DELIVERY_FAILED';
      writeGuard();
      await NotificationEvent.updateOne({ _id: event._id, state: 'processing', leaseToken }, {
        $set: { state: uncertain ? 'uncertain' : terminal ? 'dead' : 'failed', lastErrorCode: safeCode,
          nextAttemptAt: new Date(now.getTime() + retryDelayMs(event.attempts)) },
        $unset: { leaseUntil: 1, leaseToken: 1, dispatchStartedAt: 1, ...(terminal ? { sealedActionToken: 1 } : {}) },
      });
      counts[uncertain ? 'uncertain' : terminal ? 'dead' : 'failed'] += 1;
    }
  }
  return counts;
  } finally { if (!usingMock) provider.close?.(); }
}
