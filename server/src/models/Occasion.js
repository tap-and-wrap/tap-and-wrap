import mongoose from 'mongoose';
import { imageReference } from '../catalog/fields.js';

const schema = new mongoose.Schema({
  slug: { type: String, required: true, immutable: true, unique: true, maxlength: 100, match: /^[a-z0-9]+(?:-[a-z0-9]+)*$/ },
  name: { type: String, required: true, trim: true, maxlength: 100 },
  order: { type: Number, default: 0, min: 0, validate: Number.isSafeInteger },
  imageKey: { type: String, default: null, validate: imageReference },
  active: { type: Boolean, default: true },
  retired: { type: Boolean, default: false },
  membershipFence: { type: Number, default: 0 },
}, { strict: 'throw', timestamps: true, optimisticConcurrency: true });
schema.index({ active: 1, order: 1, slug: 1 });
export const Occasion = mongoose.model('Occasion', schema);
