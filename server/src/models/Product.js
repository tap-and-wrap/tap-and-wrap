import { productEngravingConfigurationInput } from '../product-engraving/contracts.js';
import mongoose from 'mongoose';
import { inventorySchema, catalogIdentityFields, importMetadataFields, boundedArray, safeInteger } from '../catalog/fields.js';
import { customerPhotoIssues, photoSpaceIssues, productPersonalizationIssues } from '../../../shared/product-personalization.mjs';

const attributeSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  value: { type: String, required: true, trim: true, maxlength: 120 },
}, { _id: false, strict: 'throw' });
const variantSchema = new mongoose.Schema({
  key: { type: String, required: true, match: /^[a-z0-9][a-z0-9_-]{0,79}$/ },
  sku: { type: String, trim: true, maxlength: 100 },
  attributes: { type: [attributeSchema], validate: boundedArray(10), default: [] },
  pricePiastres: { type: Number, default: null, validate: safeInteger },
  priceApproved: { type: Boolean, default: false },
  inventory: { type: inventorySchema, default: () => ({}) },
}, { _id: false, strict: 'throw' });
variantSchema.pre('validate', function () {
  if (this.priceApproved && (!Number.isSafeInteger(this.pricePiastres) || this.pricePiastres <= 0)) this.invalidate('pricePiastres', 'Variant confirmed price must be positive');
});
const fieldSchema = new mongoose.Schema({
  key: { type: String, required: true, match: /^[a-z][a-z0-9_-]{0,49}$/ },
  label: { type: String, required: true, trim: true, maxlength: 160 },
  type: { type: String, required: true, enum: ['image', 'short_text', 'long_text', 'select'] },
  required: { type: Boolean, default: false },
  minFiles: { type: Number, validate: safeInteger },
  maxFiles: { type: Number, validate: safeInteger },
  maxLength: { type: Number, validate: safeInteger },
  choices: { type: [String], default: [], validate: boundedArray(50) },
  acceptedMimeTypes: { type: [String], default: ['image/jpeg', 'image/png', 'image/webp'], validate: { validator: values => values.length > 0 && values.every(value => ['image/jpeg', 'image/png', 'image/webp'].includes(value)), message: 'Only JPEG, PNG and WebP images are supported' } },
  maxBytes: { type: Number, default: 8 * 1024 * 1024, min: 1, max: 10 * 1024 * 1024, validate: safeInteger },
}, { _id: false, strict: 'throw' });
fieldSchema.pre('validate', function () {
  if (this.type === 'image' && (!Number.isSafeInteger(this.maxFiles) || this.maxFiles < 1 || this.maxFiles > 10 || (this.minFiles ?? 0) > this.maxFiles)) this.invalidate('maxFiles', 'Image fields require a maximum of 1–10 files and a valid minimum');
  if (['short_text', 'long_text'].includes(this.type) && (!Number.isSafeInteger(this.maxLength) || this.maxLength < 1 || this.maxLength > 5000)) this.invalidate('maxLength', 'Text fields require a maximum length of 1–5000');
  if (this.type === 'select' && (!this.choices.length || this.choices.some(x => !x.trim() || x.length > 160) || new Set(this.choices).size !== this.choices.length)) this.invalidate('choices', 'Selection fields require distinct, nonempty choices');
});
const personalizationSchema = new mongoose.Schema({
  acceptCustomerPhotos: { type: Boolean },
  customerPhotosVersion: { type: Number, min: 1, validate: Number.isSafeInteger },
  photoSpacesVersion: { type: Number, min: 1, validate: Number.isSafeInteger },
  photoSpaces: { type: [new mongoose.Schema({ key: { type: String, required: true }, label: { type: String, required: true, maxlength: 160 }, instructions: { type: String, default: '', maxlength: 500 } }, { _id: false, strict: 'throw' })], default: undefined, validate: boundedArray(10) },
  requiredBeforePurchase: { type: Boolean }, optionalTextEnabled: { type: Boolean },
  fields: { type: [fieldSchema], default: [], validate: boundedArray(20) },
}, { _id: false, strict: 'throw' });
const customizationSchema = new mongoose.Schema({
  enabled: { type: Boolean, default: false },
  templateId: { type: mongoose.Schema.Types.ObjectId, ref: 'CustomizationTemplate', default: null },
  serviceKind: { type: String, enum: ['gift_box', 'laser_engraving', 'tray', 'generic', null], default: null },
  serviceEntryEligible: { type: Boolean, default: false },
}, { _id: false, strict: 'throw' });

const schema = new mongoose.Schema({
  productEngravingRevision: { type: Number, min: 0, default: 0 },
  productEngraving: { type: mongoose.Schema.Types.Mixed, default: undefined, validate: value => { if (value == null) return true; const { version, ...input } = value; return Number.isSafeInteger(version) && version > 0 && productEngravingConfigurationInput.safeParse(input).success; } },
  purchaseSetup: { type: new mongoose.Schema({ version: { type: Number, enum: [1], required: true }, options: { type: String, enum: ['single', 'variants', 'unresolved'], required: true } }, { _id: false, strict: 'throw' }), default: undefined },
  ...catalogIdentityFields,
  ...importMetadataFields,
  commercialCollection: { type: String, enum: ['signature', 'other'] },
  occasionSlugs: { type: [String], default: undefined, validate: boundedArray(100) },
  recipientTags: { type: [String], default: undefined, validate: boundedArray(30) },
  shortDescription: { type: String, maxlength: 260 },
  contents: { type: [new mongoose.Schema({ label: { type: String, required: true, maxlength: 80 }, quantity: { type: Number, min: 1, max: 999, default: null, validate: value => value === null || Number.isInteger(value) } }, { _id: false, strict: 'throw' })], default: undefined, validate: boundedArray(40) },
  addOnEligible: Boolean,
  addOnMode: { type: String, enum: ['inherit', 'custom', 'none'] },
  addOnMaxPerBox: { type: Number, default: undefined, min: 1, max: 20, validate: value => value === null || Number.isSafeInteger(value) },
  addOnProductIds: { type: [{type: mongoose.Schema.Types.ObjectId, ref: 'Product'}], default: undefined, validate: boundedArray(50) },
  addOnComponentIds: { type: [String], default: undefined, validate: boundedArray(50) },
  catalogRole: { type: String, enum: ['Product', 'Customizable Product', 'Variant Product'], default: 'Product' },
  pricePiastres: { type: Number, default: null, validate: safeInteger },
  compareAtPiastres: { type: Number, default: null, validate: safeInteger },
  priceApproved: { type: Boolean, default: false },
  inventory: { type: inventorySchema, default: () => ({}) },
  variants: { type: [variantSchema], default: [], validate: boundedArray(30) },
  personalization: { type: personalizationSchema, default: () => ({}) },
  engravingRequest: { enabled: { type: Boolean, default: false }, fonts: { type: [String], default: [], validate: boundedArray(30) }, placements: { type: [String], default: [], validate: boundedArray(30) }, materials: { type: [String], default: [], validate: boundedArray(30) }, maxTextLength: { type: Number, default: 120, min: 1, max: 1000, validate: safeInteger } },
  customization: { type: customizationSchema, default: () => ({}) },
  featured: { type: Boolean, default: false },
  featuredOrder: { type: Number, default: 0, validate: safeInteger },
  bestSeller: { type: Boolean, default: false },
  bestSellerOrder: { type: Number, default: 0, validate: safeInteger },
  status: { type: String, enum: ['draft', 'ready', 'hold'], default: 'draft' },
  // Display permission is independent of purchase publication and launch flags.
  // Missing legacy values fail closed until a separately reviewed transition.
  visibility: { type: String, enum: ['hidden', 'public', 'withdrawn'], default: 'hidden' },
  // Legacy compatibility field; public visibility is authoritative. The original
  // import status/review notes are retained as history, never a price gate.
  published: { type: Boolean, default: false },
  commerceRevision: { type: Number, default: 0, validate: safeInteger },
}, { timestamps: true, strict: 'throw', optimisticConcurrency: true });

schema.pre('validate', function () {
  if (customerPhotoIssues(this.personalization).length) this.invalidate('personalization.acceptCustomerPhotos', customerPhotoIssues(this.personalization)[0]);
  if (photoSpaceIssues(this.personalization).length) this.invalidate('personalization.photoSpaces', photoSpaceIssues(this.personalization)[0]);
  if (this.purchaseSetup?.version === 1 || this.visibility === 'public') for (const issue of productPersonalizationIssues(this.personalization)) this.invalidate('personalization.fields', issue);
  this.published = this.visibility === 'public';
  if (this.galleryKeys.length && this.mainImageKey !== this.galleryKeys[0]) this.invalidate('mainImageKey', 'Main image must be the first gallery reference');
  if (this.mainImageKey && !this.galleryKeys.length) this.invalidate('galleryKeys', 'Main image must be present in the gallery');
  if (this.priceApproved && (!Number.isSafeInteger(this.pricePiastres) || this.pricePiastres <= 0)) this.invalidate('pricePiastres', 'Confirmed prices must be positive');
  if (this.compareAtPiastres != null && (this.pricePiastres == null || this.compareAtPiastres < this.pricePiastres)) this.invalidate('compareAtPiastres', 'Compare-at price must be at least the base price');
  if (new Set(this.variants.map(v => v.key)).size !== this.variants.length) this.invalidate('variants', 'Variant keys must be unique within a product');
  if (new Set(this.personalization.fields.map(f => f.key)).size !== this.personalization.fields.length) this.invalidate('personalization.fields', 'Personalization keys must be unique');
  if ((this.customization.enabled || this.customization.serviceEntryEligible) && (!this.customization.templateId || !this.customization.serviceKind)) this.invalidate('customization', 'Enabled customization requires an explicit service and template');
});
for (const field of ['commercialCollection', 'occasionSlugs', 'recipientTags', 'contents.label']) {
  schema.index({ visibility: 1, [field]: 1, _id: 1 });
}
schema.index({ name: 'text' }, { name: 'product_name_search' });
schema.index({ status: 1, featured: -1, featuredOrder: 1, createdAt: -1, _id: -1 });
schema.index({ status: 1, bestSeller: -1, bestSellerOrder: 1, createdAt: -1, _id: -1 });
schema.index({ status: 1, priceApproved: 1, 'inventory.approved': 1, categoryId: 1, createdAt: -1, _id: -1 });
schema.index({ status: 1, categoryId: 1, subcategoryId: 1, createdAt: -1, _id: -1 });
schema.index({ status: 1, pricePiastres: 1, _id: 1 });
schema.index({ status: 1, name: 1, _id: 1 });
schema.index({ createdAt: -1, _id: -1 });
export const Product = mongoose.model('Product', schema);
