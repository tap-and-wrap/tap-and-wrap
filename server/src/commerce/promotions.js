import { discountEligibility } from '../../../shared/discount-eligibility.mjs';
import { isEngravingKind } from '../../../shared/engraving/definitions.mjs';
import mongoose from 'mongoose';
import DiscountCode from '../models/DiscountCode.js';
import { DiscountRedemption } from '../models/DiscountRedemption.js';
import { configurationError } from './customization.js';
import { env } from '../config/env.js';
import { assertDatabaseWriteAllowed } from '../config/database-safety.js';
import { cartLineKind } from './cart-contract.js';

export const GOVERNORATES = Object.freeze([
  { id: 'cairo', name: 'Cairo' }, { id: 'giza', name: 'Giza' },
  { id: 'alexandria', name: 'Alexandria' }, { id: 'aswan', name: 'Aswan' },
  { id: 'asyut', name: 'Asyut' }, { id: 'beheira', name: 'Beheira' },
  { id: 'beni_suef', name: 'Beni Suef' }, { id: 'dakahlia', name: 'Dakahlia' },
  { id: 'damietta', name: 'Damietta' }, { id: 'faiyum', name: 'Faiyum' },
  { id: 'gharbia', name: 'Gharbia' }, { id: 'ismailia', name: 'Ismailia' },
  { id: 'kafr_el_sheikh', name: 'Kafr El Sheikh' }, { id: 'luxor', name: 'Luxor' },
  { id: 'matruh', name: 'Matruh' }, { id: 'minya', name: 'Minya' },
  { id: 'monufia', name: 'Monufia' }, { id: 'new_valley', name: 'New Valley' },
  { id: 'north_sinai', name: 'North Sinai' }, { id: 'port_said', name: 'Port Said' },
  { id: 'qalyubia', name: 'Qalyubia' }, { id: 'qena', name: 'Qena' },
  { id: 'red_sea', name: 'Red Sea' }, { id: 'sharqia', name: 'Sharqia' },
  { id: 'sohag', name: 'Sohag' }, { id: 'south_sinai', name: 'South Sinai' },
  { id: 'suez', name: 'Suez' }
].map((value) => Object.freeze(value)));

export function shippingForGovernorate(governorate) {
  if (!GOVERNORATES.some(area => area.id === governorate)) throw configurationError('Choose a supported Egyptian governorate.', 'GOVERNORATE_INVALID');
  return { governorate, status: 'pending_confirmation', shippingPiastres: null };
}
export async function getShippingQuote(governorate) {
  return shippingForGovernorate(governorate);
}
export async function lockShippingQuote() { throw configurationError('Delivery fees require order-specific customer acceptance.', 'SHIPPING_POLICY_CHANGED', 409); }

function validDates(rule, now) {
  return rule.active && (!rule.startsAt || new Date(rule.startsAt) <= now) && (!rule.endsAt || new Date(rule.endsAt) > now);
}
function safeSum(a, b) {
  const total = a + b;
  if (!Number.isSafeInteger(total)) throw configurationError('The cart total exceeds supported limits.', 'PRICING_INVALID');
  return total;
}
const percentage = (amount, basisPoints) => Number(BigInt(amount) * BigInt(basisPoints) / 10000n);
function configuredDiscount(amount, kind, value) {
  if (!Number.isSafeInteger(value) || value <= 0 || !['fixed', 'percentage'].includes(kind) || (kind === 'percentage' && value > 10000)) throw configurationError('A promotion configuration is invalid.', 'PROMOTION_UNAVAILABLE', 409);
  return Math.min(amount, kind === 'percentage' ? percentage(amount, value) : value);
}

function matchingTarget(discount, productId, categories) {
  return discount.productIds?.some(id => String(id) === String(productId))
    || discount.categoryIds?.some(id => categories.some(categoryId => String(categoryId) === String(id)));
}

function eligibleAmount(line, kind, total, discount, legacy) {
  const hasTargets = discount.productIds?.length || discount.categoryIds?.length;
  const base = line.promotionalUnitPricePiastres ?? line.unitPricePiastres;
  if (!Number.isSafeInteger(base) || base < 0 || base > line.unitPricePiastres)
    throw configurationError('The cart contains invalid promotion prices.', 'PRICING_INVALID');
  const matchHost = !hasTargets || kind === 'product' && matchingTarget(discount, line.productId,
    [line.categoryId, line.subcategoryId, ...(line.categoryIds || [])].filter(Boolean));
  if (legacy) return kind === 'product' && matchHost ? base * line.quantity : 0;
  if (discountEligibility(discount) === 'all' && !hasTargets && !discount.itemFamilies?.length) return total;

  const families = discount.itemFamilies || [];
  if (!families.length && !hasTargets) return 0;
  const family = kind === 'product' ? line.commercialCollection || 'other' : isEngravingKind(kind) ? 'engraving' : kind;
  let amount = matchHost && (!families.length || families.includes(family)) ? base * line.quantity : 0;
  if (!families.includes('extras')) return amount;

  const extras = total - base * line.quantity;
  if (!hasTargets) return safeSum(amount, extras);
  for (const extra of line.addOnItems || []) {
    if (extra.priceState === 'pending' || extra.kind !== 'product') continue;
    const claim = line.inventoryClaims?.find(item => item.kind === 'product' && String(item.id) === String(extra.id)
      && (item.variantKey ?? null) === (extra.variantKey ?? null) && item.categoryIds);
    if (matchingTarget(discount, extra.id, claim?.categoryIds || []))
      amount = safeSum(amount, extra.unitPricePiastres * extra.quantity);
  }
  if (amount > total) throw configurationError('The cart contains invalid promotion prices.', 'PRICING_INVALID');
  return amount;
}

export function evaluatePromotions(lines, _retiredRules = [], discount = null, { userId = null, now = new Date(), customerRedemptionCount = 0, legacy = false } = {}) {
  if (!Array.isArray(lines) || lines.length > 100) throw configurationError('A bounded cart is required.', 'PRICING_INVALID');
  let subtotalPiastres = 0, qualifyingSubtotalPiastres = 0, engravingEligible = 0, legacyMinimum = 0;
  for (const line of lines) {
    const kind = cartLineKind(line);
    const total = line.quantity * line.unitPricePiastres;
    if (!Number.isSafeInteger(line.quantity) || line.quantity < 1 || line.quantity > 99 || !Number.isSafeInteger(line.unitPricePiastres) || line.unitPricePiastres < 0 || (line.lineTotalPiastres !== undefined && line.lineTotalPiastres !== total))
      throw configurationError('The cart contains invalid prices or quantities.', 'PRICING_INVALID');
    subtotalPiastres = safeSum(subtotalPiastres, total);
    if (!discount) continue;
    const eligible = eligibleAmount(line, kind, total, discount, legacy);
    qualifyingSubtotalPiastres = safeSum(qualifyingSubtotalPiastres, eligible);
    if (isEngravingKind(kind)) engravingEligible = safeSum(engravingEligible, eligible);
    if (legacy && kind === 'product') legacyMinimum = safeSum(legacyMinimum, line.quantity * (line.promotionalUnitPricePiastres ?? line.unitPricePiastres));
  }
  let discountPiastres = 0, engravingDiscountPiastres = 0;
  const applied = [];
  // Bundle rules are retired. The positional argument remains for historical callers.
  if (discount) {
    if (!validDates(discount, now) || (discount.usageLimit !== null && discount.usageLimit !== undefined && discount.usedCount >= discount.usageLimit)) throw configurationError('This discount code is not available.', 'DISCOUNT_UNAVAILABLE', 409);
    if (discount.authenticatedOnly && !userId) throw configurationError('Sign in to use this discount code.', 'DISCOUNT_ACCOUNT_REQUIRED', 409);
    if (discount.perCustomerLimit && customerRedemptionCount >= discount.perCustomerLimit) throw configurationError('Your discount-code usage limit has been reached.', 'DISCOUNT_UNAVAILABLE', 409);
    const minimumBasis = legacy ? legacyMinimum : qualifyingSubtotalPiastres;
    if (minimumBasis < discount.minimumSubtotalPiastres)
      throw Object.assign(configurationError('The cart does not meet this code’s minimum subtotal.', 'DISCOUNT_MINIMUM', 409), {
        minimumSubtotalPiastres: discount.minimumSubtotalPiastres, qualifyingSubtotalPiastres: minimumBasis,
      });
    if (!qualifyingSubtotalPiastres) throw configurationError('This code does not apply to the current cart.', 'DISCOUNT_INELIGIBLE', 409);
    discountPiastres = configuredDiscount(qualifyingSubtotalPiastres, discount.kind, discount.value);
    if (discount.maximumDiscountPiastres != null) discountPiastres = Math.min(discountPiastres, discount.maximumDiscountPiastres);
    // Split the actual capped discount by eligible scope. Merchandise gets
    // the remainder, so the two integer obligations always reconcile exactly.
    engravingDiscountPiastres = Number(BigInt(discountPiastres) * BigInt(engravingEligible) / BigInt(qualifyingSubtotalPiastres));
    applied.push({ kind: 'discount', id: String(discount._id), name: discount.name, code: discount.code, discountPiastres });
  }
  return { subtotalPiastres, discountPiastres, totalPiastres: subtotalPiastres - discountPiastres, applied,
    ...(discount ? { qualifyingSubtotalPiastres } : {}), ...(engravingDiscountPiastres ? { engravingDiscountPiastres } : {}) };
}

export async function calculatePromotions(lines, { code, session, userId, customerRedemptionCount = 0, now = new Date(), legacy = false } = {}) {
  let discount = null;
  if (code !== undefined && code !== null && code !== '') {
    if (typeof code !== 'string' || !/^[A-Z0-9][A-Z0-9_-]{2,39}$/i.test(code.trim())) throw configurationError('Enter a valid discount code.', 'DISCOUNT_INVALID');
    let query = DiscountCode.findOne({ code: code.trim().toUpperCase() }).lean().maxTimeMS(3000);
    if (session) query = query.session(session);
    discount = await query;
    if (!discount) throw configurationError('This discount code is not available.', 'DISCOUNT_UNAVAILABLE', 409);
    if (userId && discount.perCustomerLimit) {
      let redemptions = DiscountRedemption.countDocuments({ discountId: discount._id, userId, reversedAt: null }).maxTimeMS(3000);
      if (session) redemptions = redemptions.session(session);
      customerRedemptionCount = await redemptions;
    }
  }
  return evaluatePromotions(lines, [], discount, { userId, now, customerRedemptionCount, legacy });
}

export async function claimDiscountRedemption(discountId, { session, userId, redemptionCount = 0, now = new Date() } = {}) {
  if (!session?.inTransaction?.()) throw configurationError('Discount claims require the order transaction.', 'CHECKOUT_TRANSACTION_REQUIRED', 503);
  assertDatabaseWriteAllowed(mongoose.connection, env);
  const discount = await DiscountCode.findById(discountId).session(session).lean().maxTimeMS(3000);
  if (!discount || !validDates(discount, now) || (discount.authenticatedOnly && !userId) || (discount.perCustomerLimit && redemptionCount >= discount.perCustomerLimit)) throw configurationError('This discount code is no longer available.', 'DISCOUNT_UNAVAILABLE', 409);
  const filter = { _id: discountId, active: true, usedCount: { $lt: discount.usageLimit ?? 1000000 }, $and: [{ $or: [{ startsAt: null }, { startsAt: { $lte: now } }] }, { $or: [{ endsAt: null }, { endsAt: { $gt: now } }] }] };
  assertDatabaseWriteAllowed(mongoose.connection, env);
  // A new redemption invalidates merchant forms holding older usage/eligibility
  // information, while remaining atomic with the order and usage-limit claim.
  const claimed = await DiscountCode.findOneAndUpdate(filter, { $inc: { usedCount: 1, __v: 1 } }, { session, new: true }).lean().maxTimeMS(3000);
  if (!claimed) throw configurationError('This discount code’s usage limit has been reached.', 'DISCOUNT_UNAVAILABLE', 409);
  return claimed;
}
