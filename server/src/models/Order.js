import { PENDING_EXTRAS_VERSION, isPendingMerchandise, pendingExtras } from '../commerce/pending-extras.js';
import { ALL_METHODS_POLICY, allPaymentMethods } from '../../../shared/order-payment-policy.mjs';
import { validSignatureExtraSnapshots } from '../commerce/signature-add-ons.js';
import { validProductEngravingSnapshots } from '../product-engraving/contracts.js';
import { isEngravingKind } from '../../../shared/engraving/definitions.mjs';
import { env } from '../config/env.js';
import mongoose from 'mongoose';
import { validOrderLineKinds } from '../gift-box/order-snapshot.js';
const schema = new mongoose.Schema({
  paymentPolicyVersion: { type: String, enum: [ALL_METHODS_POLICY], immutable: true },
  engravingPaymentPolicy: { type: String, enum: ['standalone-checkout-payment-v1'], immutable: true },
  cartAddOperations: { type: [mongoose.Schema.Types.Mixed], default: [], immutable: true },
  paymentGroups: { type: [mongoose.Schema.Types.Mixed], default: undefined, immutable: true },
  engravingDiscountPiastres: { type: Number, min: 0, validate: Number.isSafeInteger, immutable: true },
  merchandiseFulfillment: { type: String, enum: ['received', 'confirmed', 'preparing', 'out_for_delivery', 'delivered', 'delivery_failed', 'returned', 'cancelled'] },
  engraving: { type: mongoose.Schema.Types.Mixed, default: null },
  orderNumber: { type: String, required: true, unique: true, match: /^[1-9][0-9]{5}$/ },
  owner: { type: String, required: true }, userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  checkoutKey: { type: String, required: true }, requestHash: { type: String, required: true },
  checkoutPayment: { type: mongoose.Schema.Types.Mixed, immutable: true, default: undefined },
  customer: { type: mongoose.Schema.Types.Mixed, required: true, immutable: true },
  trackingConsentId: { type: mongoose.Schema.Types.ObjectId, ref: 'TrackingConsent', default: null, immutable: true },
  lines: { type: [mongoose.Schema.Types.Mixed], required: true, immutable: true,
    validate: { validator: lines => validOrderLineKinds(lines) && validProductEngravingSnapshots(lines) && validSignatureExtraSnapshots(lines), message: 'Use a supported order line kind and complete immutable gift snapshot.' } },
  totals: { type: mongoose.Schema.Types.Mixed, required: true, immutable: true },
  deliveryConfirmedAt: { type: Date, default: undefined },
  delivery: { type: mongoose.Schema.Types.Mixed, default: undefined, immutable: true },
  inventoryClaims: { type: [mongoose.Schema.Types.Mixed], default: [], immutable: true },
  paymentMethod: { type: String, enum: ['cod', 'instapay'], required: true, immutable: true },
  paymentState: { type: String, enum: ['unpaid', 'awaiting_transfer', 'awaiting_verification', 'partially_paid', 'paid', 'rejected', 'refunded'], required: true },
  fulfillmentState: { type: String, enum: ['received', 'confirmed', 'preparing', 'out_for_delivery', 'delivered', 'delivery_failed', 'returned', 'cancelled', 'completed_with_changes'], default: 'received' },
  orderChannel: { type: String, enum: ['website', 'owner_quotation'], default: 'website', immutable: true },
  serviceRequestId: { type: mongoose.Schema.Types.ObjectId, ref: 'ServiceRequest', immutable: true },
  acceptedQuotation: { type: mongoose.Schema.Types.Mixed, immutable: true },
  personalized: { type: Boolean, default: false, immutable: true },
  allowedPaymentMethods: { type: [String], enum: ['cod', 'instapay'], default() { return !allPaymentMethods(this) && (this.orderChannel === 'owner_quotation' || this.personalized) ? ['instapay'] : ['cod', 'instapay']; }, immutable: true },
  quotationAcceptedAt: { type: Date, immutable: true },
  codAuthorizedAt: { type: Date, immutable: true },
  pendingExtrasVersion: { type: String, enum: [PENDING_EXTRAS_VERSION], immutable: true },
  pendingExtrasConsent: { type: mongoose.Schema.Types.Mixed, immutable: true },
  accountingVersion: { type: Number, immutable: true },
  financialSummary: mongoose.Schema.Types.Mixed,
  charges: { type: [mongoose.Schema.Types.Mixed], default: [] },
  proofReviewRequired: { type: Boolean, default: false },
  proofHistory: { type: [mongoose.Schema.Types.Mixed], default: [] },
  cancellationRequestedAt: Date,
  followUpDueAt: Date,
  initialContactAt: Date,
  lastQuotationSharedAt: Date,
  responseState: { type: String, enum: ['requires_action', 'waiting_customer', 'clear'], default: 'requires_action' },
  contactHistory: { type: [mongoose.Schema.Types.Mixed], default: [], validate: value => value.length <= 100 },
  paymentProofId: { type: mongoose.Schema.Types.ObjectId, ref: 'Upload', default: null },
  uploadIds: { type: [mongoose.Schema.Types.ObjectId], default: [] },
  history: { type: [mongoose.Schema.Types.Mixed], default: [] },
  restockedAt: { type: Date, default: null }, revision: { type: Number, default: 0 },
}, { timestamps: true, strict: 'throw', optimisticConcurrency: true });
schema.pre('validate', function () {
  const pending = pendingExtras(this.lines);
  if (pending.length || this.pendingExtrasVersion) {
    if (this.pendingExtrasVersion !== PENDING_EXTRAS_VERSION || this.accountingVersion !== 2 || !pending.length
      || !this.pendingExtrasConsent?.at || !/^[a-f0-9]{64}$/.test(this.pendingExtrasConsent.fingerprint)
      || this.charges.filter(isPendingMerchandise).length !== pending.length)
      this.invalidate('pendingExtrasVersion', 'Pending merchandise requires versioned disclosures and one separate obligation per item.');
  }
  if (this.accountingVersion === 2) {
    const groups = this.paymentGroups || [];
    if (!groups.length || groups.length > 2 || new Set(groups.map(group => group.id)).size !== groups.length
      || groups.some(group => !['merchandise','engraving'].includes(group.id) || !['cod','instapay'].includes(group.method) || !Number.isSafeInteger(group.amountPiastres) || group.amountPiastres < 0)
      || groups.reduce((sum, group) => sum + group.amountPiastres, 0) !== this.totals?.totalPiastres
      || !this.allowedPaymentMethods.includes(this.paymentMethod)) this.invalidate('paymentGroups', 'Payment obligations must exactly allocate the immutable order total');
    const engravingAmount = this.lines.filter(line => isEngravingKind(line.kind)).reduce((sum, line) => sum + line.lineTotalPiastres, 0);
    const engravingGroup = groups.find(group => group.id === 'engraving');
    const engravingDiscount = this.engravingDiscountPiastres ?? 0;
    if (engravingDiscount > (this.totals?.discountPiastres ?? 0) || engravingDiscount > engravingAmount
      || (engravingDiscount > 0 && !engravingGroup)
      || (engravingGroup?.amountPiastres ?? 0) !== engravingAmount - engravingDiscount)
      this.invalidate('paymentGroups', 'Engraving must reconcile to its approved service amount and allocated checkout discount.');
    return;
  }
  if (this.accountingVersion !== 1) return;
  if (!this.allowedPaymentMethods.includes(this.paymentMethod)) this.invalidate('paymentMethod', 'Use an accepted available payment method');
  if (this.orderChannel === 'owner_quotation') {
    if (!this.quotationAcceptedAt) this.invalidate('quotationAcceptedAt', 'Custom quotations must be accepted before creating a payable order');
    if (!allPaymentMethods(this) && this.allowedPaymentMethods.includes('cod') && (!this.codAuthorizedAt || this.codAuthorizedAt > this.quotationAcceptedAt)) this.invalidate('codAuthorizedAt', 'Custom COD requires explicit authorization before acceptance');
  }
});
schema.index({ owner: 1, checkoutKey: 1 }, { unique: true });
if (env.engravingConfigurationEnabled) schema.index({ owner: 1, 'cartAddOperations.key': 1 });
schema.index({ createdAt: -1, _id: -1 });
schema.index({ userId: 1, createdAt: -1, _id: -1 });
schema.index({ fulfillmentState: 1, createdAt: -1, _id: -1 });
schema.index({ paymentState: 1, createdAt: -1, _id: -1 });
export const Order = mongoose.model('Order', schema);
