import { commercialCollection } from './commercial-collection.js';
import { productPersonalizationFields } from '../../../shared/product-personalization.mjs';

const signatureFields = [
  { key: 'name_initials', label: 'Name or initials', type: 'short_text', required: false, maxLength: 60 },
  { key: 'gift_message', label: 'Gift message', type: 'long_text', required: false, maxLength: 300 },
];

export function cataloguePersonalizationFields(product) {
  const configured = productPersonalizationFields(product.personalization);
  if (commercialCollection(product) !== 'signature') return configured;
  const keys = new Set(configured.map(field => field.key));
  return [...configured, ...signatureFields.filter(field => !keys.has(field.key))];
}
