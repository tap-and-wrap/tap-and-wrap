import mongoose from 'mongoose';

const money = { type: Number, default: null, min: 0, max: 100000000, validate: value => value === null || Number.isSafeInteger(value) };
const schema = new mongoose.Schema({
  key: { type: String, enum: ['egypt-v1'], default: 'egypt-v1', unique: true, required: true },
  cairoGizaPiastres: money,
  otherGovernoratesPiastres: money,
  approved: { type: Boolean, default: false },
  deliveryRules: { type: mongoose.Schema.Types.Mixed, default: undefined },
  checkoutFence: { type: Number, default: undefined },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
}, { timestamps: true, strict: 'throw', optimisticConcurrency: true });
schema.pre('validate', function () {
  if (this.approved && ![this.cairoGizaPiastres, this.otherGovernoratesPiastres].every(Number.isSafeInteger))
    this.invalidate('approved', 'Enter both delivery rates before activating them.');
});
export const ShippingConfig = mongoose.models.ShippingConfig || mongoose.model('ShippingConfig', schema);
export default ShippingConfig;
