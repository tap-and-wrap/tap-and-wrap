import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  _id: String,
  planDigest: { type: String, required: true },
  operationCount: { type: Number, required: true },
  phase: { type: String, enum: ['apply', 'rollback'], required: true },
}, { timestamps: true, autoCreate: false, autoIndex: false });

export const V12MigrationBatch = mongoose.model('V12MigrationBatch', schema);
