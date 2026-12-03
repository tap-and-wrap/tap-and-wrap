import { runtimeSettings } from './deployment.js';
// Operational scripts set this before dynamic imports; their offline paths never load .env.
if (process.env.TAP_WRAP_SKIP_DOTENV !== 'true') await import('dotenv/config');

export function requestIntakeSettings(settings = process.env) {
  return settings.CUSTOM_REQUESTS_ENABLED === 'true' && settings.CUSTOM_REQUESTS_LAUNCH_AUTHORIZED === 'true';
}

export const env = {
  ...runtimeSettings(),
  engravingConfigurationEnabled: process.env.ENGRAVING_CONFIGURATION_ENABLED === 'true',
  engravingEnabled: process.env.ENGRAVING_CONFIGURATION_ENABLED === 'true' && process.env.ENGRAVING_ENABLED === 'true' && process.env.ENGRAVING_LAUNCH_AUTHORIZED === 'true',
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 4000),
  mongoUri: process.env.MONGODB_URI || '',
  databaseTarget: process.env.DATABASE_TARGET || 'local',
  stagingPreviewEnabled: process.env.STAGING_PREVIEW_ENABLED === 'true',
  productAliasesEnabled: process.env.PRODUCT_ALIASES_ENABLED === 'true',
  // Foundation API only; does not enable customer submission, conversion or checkout.
  giftBoxBuilderBackendEnabled: process.env.GIFT_BOX_BUILDER_BACKEND_ENABLED === 'true',
  // OFF by default. Operational enablement is not a substitute for validated
  // component settings, published physical policies, and private artwork.
  giftBoxDirectCommerceEnabled: process.env.GIFT_BOX_DIRECT_COMMERCE_ENABLED === 'true',
  // Independent merchant authorization for flexible, fully priced made-to-order gifts.
  // Never infer this from inventory, imported product state or a public request.
  giftBoxFlexibleMadeToOrderEnabled: process.env.GIFT_BOX_FLEXIBLE_MADE_TO_ORDER_ENABLED === 'true',
  giftBoxPersonalizationOptionsEnabled: process.env.GIFT_BOX_PERSONALIZATION_OPTIONS_ENABLED === 'true',
  // Explicitly OFF until account merge, file retention and end-to-end personalized checkout pass.
  giftBoxPersonalizedCheckoutEnabled: process.env.GIFT_BOX_PERSONALIZED_CHECKOUT_ENABLED === 'true',
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  sessionSecret: process.env.SESSION_SECRET || '',
  // Both gates remain OFF unless an operator explicitly authorizes launch.
  signatureExpandedExtrasEnabled: process.env.SIGNATURE_EXPANDED_EXTRAS_ENABLED === 'true',
  signaturePendingExtrasEnabled: process.env.SIGNATURE_PENDING_EXTRAS_ENABLED === 'true',
  signaturePendingHoldMinutes: process.env.SIGNATURE_PENDING_HOLD_MINUTES ? Number(process.env.SIGNATURE_PENDING_HOLD_MINUTES) : null,
  checkoutEnabled: process.env.CHECKOUT_ENABLED === 'true' && process.env.COMMERCE_LAUNCH_AUTHORIZED === 'true',
  customRequestsEnabled: requestIntakeSettings(),
};
export function assertAuthConfig() {
  if (env.sessionSecret.length < 32 || env.sessionSecret.startsWith('REPLACE_')) {
    throw new Error('SESSION_SECRET must be a non-placeholder random secret at least 32 chars long');
  }
}
