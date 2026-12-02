# Tap & Wrap v12 · Stage 2

## Storefront and owner workflow

- The product page opens on the selected main image while keeping catalogue gallery order in the thumbnails. It supports swipe, arrow buttons, keyboard navigation and full-image inspection in the shared modal. The purchase area uses the Stage 1 palette and adds short descriptions and structured contents when the records contain them. Product cards and detail pages use the shared WhatsApp destination and canonical product paths.
- Signature Boxes offer optional **Name or initials** (60 Unicode characters) and **Gift message** (300). In the product editor, **Offer optional free text personalization** exposes the product’s configured short and long text fields as optional. The existing **Requires Customization Before Purchase** mode and required image fields remain available. A previously disabled field set stays disabled until its owner enables a mode.
- **Products → edit → Gifting & collections** controls which ordinary products can be extras and how a Signature Box gets its selection. A box can inherit the global settings, offer explicitly selected products and components, or offer no extras. A per-box total limit can override the global total. Older hosts with saved reference lists use those lists as overrides.
- **Categories → Manage storefront → Signature Box extras** is the global list. The owner controls enablement, display order, per-extra limits and the maximum number of extras per box. Choices are other ordinary products and existing physical builder flowers, plush toys and chocolates. Global settings start empty. Enable only combinations and quantities that fit the physical box.
- **Orders → Delivery rates** configures both rate zones and scheduling. Saving active exact rates applies them to new quotes. Scheduling can be saved independently with supported governorates, same-day status and Cairo cutoff, tomorrow and future options, minimum and made-to-order preparation days, horizon, and blocked dates.
- The order list has a requested delivery date range. The order detail shows text, grouped extras, private photo view controls, payment and fulfillment, and a revision-protected action to confirm the requested date. The confirmation screen, owned order detail, guest tracking and order emails distinguish requests from confirmed delivery.

## Personalization, photos and retired engraving

The regular `personalization` map remains part of each cart line. Signature defaults supplement the saved fields and keep configured keys authoritative when the keys overlap. Server validation checks each field and input type, counts Unicode characters, keeps whitespace and line breaks in nonblank text, rejects unsupported control characters and leaves the price unchanged. A line identity includes selections, so two gifts with different messages or extras have distinct quantities. Optional photo mode uses the existing private upload and photo-edit flows, including owned files, allowed MIME types, the existing file limit, temporary expiry, replacement tokens and upload-on-add. Text and extras remain attached when photos change. Customer text stays in the draft and order views and is excluded from the WhatsApp message, which can include public extra names and quantities.

New ordinary-product engraving configurations, artwork uploads, quotes, adds, replacements and catalogue engraving request conversions return `PRODUCT_ENGRAVING_RETIRED`. Legacy cart lines are unavailable and removable. Legacy request and order snapshots, scoped history and private file access are retained. Existing Laser Engraving at `/customize/laser-engraving` uses its independent configuration, artwork, custody and payment flows. Gift Box Builder step labels and layout use the existing sequence. Its packing, geometry, prices, components, stickers, photo prints, ribbons, cards, draft and cart contracts remain in place. Stage 1 homepage, navigation, collection and occasion work and service films are preserved.

## Pricing, inventory and order snapshots

Extras are per box, with one product variant per extra identity. The cart stores the parent line and an array of extra identities, variant keys and quantities. Identical configurations can merge through Add to Cart. Cart editing preserves the line ID, text and existing private photos. An edit uses the cart line token and rejects an intervening change or a duplicate configuration. Removing the gift removes all of its extras.

The server resolves current selection policies and real integer piastre prices on every quote. Ordinary extras require eligible public goods in active coherent categories, configured options, a positive price and confirmed stock or made-to-order availability. Builder extras require compatible component identities and current enabled, available, priced and approved inventory settings. Signature Boxes and items requiring their own purchase customization cannot nest as extras. The server validates selection limits, variants, unpriced goods and aggregate stock. An ordinary extra shares inventory with the same standalone product and variant. A builder extra shares stock with the same component in Gift Box Builder. Add-to-cart performs checks without reserving stock.

Grouped pricing adds extras once to a box’s unit price. Discount eligibility and minimum subtotal use the ordinary product spend excluding extras. Checkout order snapshots retain the base amount, extra identity, display name, variant, quantity per box, total quantity and unit price. Inventory consumption, uploaded file retention, payment binding, discount redemption and order creation are transactional. Cancellation and return workflows restore the consumed source quantities using the original stock claims, with the existing revision and restock guards.

## Delivery, checkout and recovery

Delivery uses ISO date-only strings and the `Africa/Cairo` calendar. Same-day and tomorrow are distinct methods. Scheduled dates are at least two Cairo calendar days out. For a configured destination, the server applies the cutoff, preparation days (including made-to-order claims), horizon and blackout dates. With no scheduling settings, the checkout offers optional requests up to 30 Cairo calendar days out and leaves timing for store confirmation. No saved rates means delivery charges remain pending under the existing accounting flow.

Quotes include the chosen date, destination and settings revision when delivery is selected. Quote sequencing and order idempotency use the established checkout intent. A COD order is repriced against the current cart and calendar at submission. InstaPay instructions bind to the quoted date and amount. A date change, expiry or restriction conflicts with that reference and routes the customer to the existing recovery controls. A saved proof remains associated with the original reference. Old checkout intents without delivery keep the no-selection fingerprint format and old orders need no delivery data backfill. The final order date is immutable and the separate confirmation timestamp is audited and revision-fenced.

## API changes

| Endpoint | Contract |
| --- | --- |
| `GET /api/v1/public/products/:slug` | Effective personalization fields and `signatureAddOns: { maxPerBox, items }` for Signature Boxes. Items use public identities, variant labels, availability and price, with catalogue or builder media as appropriate. |
| `GET/PATCH /api/v1/admin/signature-add-ons` | Global ordered `items: [{ kind, id, enabled, maxQuantity }]` and `maxPerBox`. PATCH requires the loaded `expectedRevision`. |
| `POST/PATCH /api/v1/admin/products[/:id]` | Existing extra product and component IDs plus optional `addOnMode: inherit\|custom\|none`, nullable `addOnMaxPerBox` and `personalization.optionalTextEnabled`. Existing extra references remain intact when omitted. |
| `POST /api/v1/commerce/cart/items` | Optional bounded `addOns: [{ kind, id, quantity, variantKey? }]`. Quantity is per box. Amounts and configuration metadata come from the server. |
| `PATCH /api/v1/commerce/cart/items/:id/add-ons` | New selection and `expectedToken` from the owned cart line. Use an empty array to remove extras. |
| `GET/PATCH /api/v1/admin/commerce/shipping` | Existing exact rates and `approved` toggle plus nullable `deliveryRules`. On an empty store the admin revision is zero, then positive after the first save. |
| Checkout quote, payment preparation and order creation | Optional `delivery: { method: same_day\|tomorrow\|scheduled, date: YYYY-MM-DD }`. Quotes return available choices. Stale dates return `DELIVERY_DATE_UNAVAILABLE` with replacement choices, or payment reconciliation when instructions exist. |
| `GET /api/v1/admin/commerce/orders` | Optional inclusive `deliveryFrom` and `deliveryTo` date filters. |
| `PATCH /api/v1/admin/commerce/orders/:id/delivery` | Confirms the saved requested `date` with the loaded order `revision`. |

## Files changed by purpose

Stage 2 changes below are layered on the existing Stage 1 working tree.

- **Product, photos and builder:** `client/src/pages/ProductPage.jsx`, `client/src/components/ProductCard.jsx`, `client/src/utils/contact.js`, `client/src/catalog.css`, `client/src/commerce/ConfiguredFields.jsx`, `client/src/commerce/PersonalizationSummary.jsx`, `client/src/product-photos/ProductPhotoPurchase.jsx`, `client/src/gift-box/BuilderStepper.jsx`, `client/src/gift-box/gift-box.css`, `server/src/catalog/personalization.js`, `server/src/catalog/public-presentation.js`, `server/src/catalog/service.js`, `server/src/catalog/gifting.js`, `server/src/catalog/validation.js`, `server/src/models/Product.js`, `shared/product-personalization.mjs`.
- **Extras, cart and pricing:** `client/src/commerce/SignatureExtras.jsx`, `client/src/commerce/EditSignatureExtras.jsx`, `client/src/commerce/CartContext.jsx`, `client/src/commerce/CartLine.jsx`, `client/src/pages/CartPage.jsx`, `client/src/commerce/commerce.css`, `server/src/commerce/signature-add-ons.js`, `server/src/commerce/cart-contract.js`, `server/src/commerce/cart.js`, `server/src/commerce/pricing.js`, `server/src/commerce/pricing-context.js`, `server/src/commerce/product-photos.js`, `server/src/commerce/inventory.js`, `server/src/commerce/promotions.js`, `server/src/models/Cart.js`, `server/src/models/SiteContent.js`, `server/src/routes/admin-catalog.routes.js`, `shared/order-summary.mjs`.
- **Checkout, delivery and orders:** `client/src/commerce/DeliveryPreference.jsx`, `client/src/commerce/CheckoutInstaPay.jsx`, `client/src/commerce/OrderSuccess.jsx`, `client/src/pages/CheckoutPage.jsx`, `client/src/pages/OrdersPage.jsx`, `client/src/pages/TrackOrderPage.jsx`, `server/src/app.js`, `server/src/commerce/delivery.js`, `server/src/commerce/checkout-payment.js`, `server/src/commerce/orders.js`, `server/src/commerce/order-presentation.js`, `server/src/commerce/tracking-presentation.js`, `server/src/commerce/routes.js`, `server/src/commerce/notifications.js`, `server/src/email/templates.js`, `server/src/models/ShippingConfig.js`, `server/src/models/CheckoutIntent.js`, `server/src/models/Order.js`.
- **Owner administration and retirement:** `client/src/admin/GiftingFields.jsx`, `client/src/admin/SignatureAddOnsSettings.jsx`, `client/src/admin/catalog-form.js`, `client/src/admin/ProductPersonalizationEditor.jsx`, `client/src/admin/DeliveryRulesFields.jsx`, `client/src/admin/OrderTable.jsx`, `client/src/pages/AdminGiftingPage.jsx`, `client/src/pages/AdminProductFormPage.jsx`, `client/src/pages/AdminShippingPage.jsx`, `client/src/pages/AdminOrdersPage.jsx`, `client/src/pages/AdminOrderPage.jsx`, `client/src/pages/AdminEngravingPage.jsx`, `client/src/pages/AdminRequestsPage.jsx`, `server/src/commerce/configuration.routes.js`, `server/src/commerce/uploads.js`, `server/src/commerce/service-request.routes.js`, `server/src/commerce/service-requests.js`, `server/src/product-engraving/routes.js`.
- **Verification and handoff:** `server/test/v12-stage2.test.js`, `server/test/product-engraving.test.js`, `server/test/service-requests.test.js`, `server/test/commerce-configuration-api.test.js`, `server/test/batch3-commerce.test.js`, `client/e2e/v12-stage2.spec.js`, `client/e2e/v11-stage3.spec.js`, `client/e2e/product-personalization.spec.js`, `client/e2e/gift-box-release-checkout.spec.js`, `client/e2e/catalog-fixtures.js`, `client/e2e/commerce-fixtures.js`, `README.md`, and this handoff.

## Verification commands

Run focused checks from the project root in PowerShell:

```powershell
Push-Location server
npm.cmd run check
npm.cmd test -- test/v12-stage2.test.js test/product-engraving.test.js test/checkout-payment.test.js test/service-requests.test.js test/commerce-configuration-api.test.js test/gift-box-runtime-commerce.test.js test/v12-gifting-api.test.js
Pop-Location
Push-Location client
npm.cmd test -- e2e/v12-stage2.spec.js e2e/v11-stage3.spec.js e2e/product-personalization.spec.js --workers=2
npm.cmd test -- --config playwright.gift-box-phase4.config.js e2e/gift-box-release-checkout.spec.js --grep 'priced flexible gift|Gift Box confirmation centers and preserves removal at 320x740' --workers=1
Pop-Location
git -c core.safecrlf=false diff --check
git status --short --branch
```

The tests use loopback disposable MongoDB and in-memory private storage or isolated browser API fixtures. The new focused cases cover personalizations, private uploads, extra selection and stock, integer accounting, restocks, Cairo calendar, quote conflicts and retained payment proofs. The browser scenarios exercise the product gallery and focus lifecycle, WhatsApp, cart extras, checkout and order administration. Old tests expecting new ordinary-product engraving purchases or a second shipping activation checkbox were adapted to retirement, historical compatibility and one-save activation.

The expanded focused backend run passed 85 cases, and the eight Stage 2 cases passed again after the final per-box quantity change. The focused storefront run passed 16 cases, including overflow checks at 320px, 390px, 440px, 768px and 1440px on product and checkout screens. Two separate Gift Box Builder checks passed, covering InstaPay checkout and the 320px removal dialog. Server syntax checks passed for 320 JavaScript files. ESLint passed on the changed frontend sources and focused fixtures. The Git whitespace check passed.

Browser retries verified a centered gallery backdrop, restored focus and the visible mobile breadcrumb. The builder removal assertion now uses the Stage 1 cocoa color. Earlier backend failures came from fixture assumptions about historical COD permissions, Arabic text encoding and the retired options response. The fixtures now represent those contracts.

Run complete verification after Stage 3:

```powershell
Push-Location server
npm.cmd run check
npm.cmd test
Pop-Location
Push-Location client
npm.cmd run lint
npm.cmd test
npm.cmd run test:contracts
npm.cmd run test:seo
npm.cmd run build
Pop-Location
git -c core.safecrlf=false diff --check
```

## Stage 3 and working tree

The checked-out branch is `feature/v12-storefront`, based on `59651b89590b4bf664d221e6e7486c62581042a4`. The working tree contains both stages unstaged and uncommitted and includes the existing unrelated untracked resources. The final status had 136 modified tracked paths, four Stage 1 tracked deletions and 117 untracked entries. Stage 2 adds optional fields on existing collections and needs no backfill for legacy checkout intents, orders or retired engraving. The production catalogue migration, enriched descriptions, structured contents, occasion mapping, responsive product media and reviewed SEO publication remain Stage 3 deliverables.

Before release, exercise configured extras with approved real catalogue photography and version-matched builder assets, and verify practical per-box limits with the owner’s physical packing. Live delivery needs saved owner rules and rates. Configured dates are requests until confirmed. Live storage, email delivery and merchant payment providers need separate operational verification. No merchant database, persistent import, schema initialization, provider operation, commit, push or deployment was performed.
