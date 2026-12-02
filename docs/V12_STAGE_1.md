# Tap & Wrap v12 · Stage 1

Stage 1 makes handmade signature boxes the primary shopping destination. The existing catalogue, product and category addresses, Gift Box Builder, standalone engraving and checkout still use their established contracts. The owner supplied the production counts below through an earlier read-only audit. Stage 1 development uses the local master workbook and isolated fixtures.

## Owner workflow

1. Open **Products**, edit a product, and use **Gifting & collections** to select Signature Boxes or Other Gifts. Assign occasions, enter one recipient per line, write a short description and add structured contents with quantities. The original price, stock, gallery, options and visibility controls remain in the same editor.
2. Use **Featured product**, **Best Seller selection** and their display orders on signature products to merchandise the homepage. The page shows up to four public signature products, taking orderable products first. Both candidate requests use a maximum of eight items. A smaller collection produces a smaller row.
3. Open **Categories → Manage occasions**. Create an occasion with a permanent lowercase hyphenated slug. Set its numerical display order, visibility and artwork. Use the product search to assign or remove members. Hiding retains memberships. Deletion requires removing memberships first and reserves the slug to preserve old link meaning. Equal display orders sort by slug.
4. Open **Categories → Manage storefront** to replace either hero image, set its alternative text and edit the hero headline, introduction, announcement, review statement and delivery/help copy. A successful save publishes the setting. Leave an image empty to use fallback photography. Regular department images remain editable in Categories. All three editors use the existing verified public catalogue upload flow.
5. To prepare a product as a future add-on, mark it eligible. On the host gift, select eligible products and configured physical builder components. The selections contain references only. Stage 2 must resolve current prices, availability and order rules server-side. Removing eligibility makes a prior reference ineligible for future sales.

The initial six occasion definitions are Birthday, Love & Anniversary, New Baby, Graduation, Thank You and Corporate. The API serves these defaults even before the data migration. Merchant edits, including hiding or retiring a default, take precedence. Seasonal collections use the same editor. Empty collections can be assigned products without changing code.

## Data and HTTP contracts

All paths below are relative to `/api/v1`. Admin writes require the verified admin session, trusted Origin, CSRF token and an allowed database target. Read the returned revision before an edit. A stale edit returns HTTP 409 and the editor retains the draft.

| Resource | Contract |
| --- | --- |
| Product | Optional `commercialCollection` of `signature` or `other`, `occasionSlugs[]`, `recipientTags[]`, `contents[{label,quantity}]`, `shortDescription`, `addOnEligible`, `addOnProductIds[]` and `addOnComponentIds[]`. Product owns occasion membership. Existing `catalogRole` retains its import meaning. |
| Public product list and detail | Include effective commercial collection, short description, contents and recipients with existing public DTO fields. Internal import metadata and add-on configuration stay private. Current cart discounts and bundles do not establish a public item-level sale. Public compare-at is null. Existing selling prices stay authoritative. |
| `GET /public/products` | Accepts `collection=signature\|other`, `occasion=<slug>`, `recipient=<tag>` and `content=<label>` alongside search, category, subcategory, availability, price, sort and page. Omit collection to query both. The all-collection browser URL uses `collection=all` and omits it in the API request. Product pages are capped at 20. |
| `GET /public/occasions` | Returns `{occasions:[{slug,name,order,active,imageUrl}]}` inside the standard success envelope. Inactive and retired occasions are hidden. |
| `GET /public/gift-facets` | Returns distinct recipient and contents choices from products visible in the active category graph. |
| Occasion | Unique immutable slug, name, active flag, display order, optional image key, retirement flag, revision and a transaction fence shared with membership updates. |
| `/admin/occasions` | GET lists editable occasions and POST creates one. PATCH `/:slug` edits with `expectedRevision`. POST `/:slug/retire` retires an empty collection. Membership uses the existing revision-guarded PATCH `/admin/products/:id`. |
| `GET /admin/add-on-components` | Returns configured eligible flower, plush and chocolate component identities from the builder registry. |
| `GET/PATCH /admin/website/storefront` | Reads and updates the `storefront` subdocument of `SiteContent` key `website-v1`. Media fields are `desktopHeroKey` and `mobileHeroKey`. Copy fields are `heroAlt`, `headline`, `introduction`, `announcement`, `information` and `reviewStatistic`. |
| `GET /public/site-content` | Adds `storefront` with copy and resolved `desktopHeroUrl` and `mobileHeroUrl`. Media writes require completed catalogue upload receipts under `catalog-media/v1/`. Public clients only receive URLs. |
| Indexes | Product visibility with commercial collection, occasion slugs, recipient tags and contents label. Occasion unique slug and active/order/slug. Existing guarded schema tooling manages these separately from normal API startup. |

## Storefront and artwork

Bare `/shop` opens Signature Boxes. Explicit department/subcategory URLs and legacy unscoped search URLs can browse across collections. Collection and filter choices live in the URL. Show more appends bounded pages belonging to the same query. A copied page URL opens that page directly. Clear All preserves search, sort and locked category context. Budget bands in piastres are 1–99,999, 100,000–199,999 and 200,000 upward. Unknown and zero prices fall outside every band.

The split hero places photography first on phones. Configured mobile and desktop artwork, signature product photography and the bundled Gift Box poster provide fallbacks. Occasions use HTML labels over photography. The desktop grid switches to a manual CSS perspective carousel at 700px. Its offset, rotation and depth follow Gallermo's `CategoryCarousel.jsx` and `styles.css` at `3823bddcf8ded13b9f12eac68595860c17c876e1`. The active link, previous/next controls and indicators support keyboard use. Horizontal swipes change the selection and suppress the resulting click. Vertical gestures scroll the page. Reduced motion removes transitions.

Signature cards use 4:5 frames. Packshots fit completely, while near-4:5 signature photography can fill the frame. Product title links, options, enquiry and existing cart actions retain their individual destinations. WhatsApp contact stays in the footer and enquiry cards, outside sticky commerce controls. Owner-confirmed testimonials retain their original text, authors and Arabic direction. The business-wide statement applies solely to the shop.

The visual tokens live in `client/src/design-system.css`. Cream (#FBF7F2), blush (#F3E6DE), sand (#EADBD2), line (#EADFD6), input border (#D8C6BA), cocoa (#4A2E24), ink (#3B2A24), secondary (#5C4A42), muted (#6B5A52), rose (#8A3B3B), availability green (#2F6B4A), green text (#3D6B4F) and white (#FFFFFF) are the current palette. The original 2000 × 667 logo remains the shared brand asset. Cormorant Garamond Latin, DM Sans Latin and Noto Kufi Arabic Arabic-script variable subsets ship from the Fontsource variable distributions v5.3.0. Each font's SIL Open Font License is beside its WOFF2 in `client/public/fonts/gifting/`. The browser loads these locally.

## Stage 3 migration plan and recovery

The local master identifies 90 ordinary products under Gifts & Occasions / Boxes Gifts. The registry in `server/src/catalog/signature-source.json` records each stable external ID against its original import subcategory. The planner requires matching original department and subcategory metadata and verifies the current category graph against immutable import keys where present. It uses original category names as the fallback for historical categories lacking those keys. The four packaging identities are B6-BOX-036, B6-BOX-053, B6-BOX-055 and B6-BOX-057. The withdrawn identity B6-BOX-050 must remain withdrawn. Five component-only archive entries do not participate in product classification.

The expected public result is **85 signature, 1,509 other and one withdrawal**, totalling 1,595 products. Explicit merchant classifications win. Before migration, the same deterministic identity rule serves legacy products on ordinary catalogue requests. Stage 1 infers no recipients, occasion assignments, contents, prices or stock.

The planner reads a previously authorized offline JSON snapshot. Its top-level fields are `database`, `cluster`, `categories`, `products`, `occasions` and `componentSettings`. Export IDs as strings. Include category `_id,name,parentId,active,importCategoryKey`; product `_id,__v,externalCatalogId,categoryId,subcategoryId,catalogSource.mainCategory,catalogSource.subcategory,visibility` and all existing gifting fields; occasion `slug,retired`; and component `componentId`. Preserve the distinction between absent and present fields. Exclude customer and order data, media bytes and credentials. Store operational snapshots in ignored `local-data/`.

```powershell
Set-Location 'C:\Users\youss\Projects\tap-and-wrap\server'
node scripts/plan-gifting.mjs --dry-run --target staging --snapshot ..\local-data\v12-staging-snapshot.json
```

The snapshot must identify the exact target: local `tapandwrap_dev`, staging `tapandwrap_staging`, or production `tapandwrap_production` on `taw-production`. The command has no connection or apply mode. It rejects duplicate identities, inconsistent audited source records, invalid references and an unexpected withdrawal state. Its result includes the audit baseline, actual counts, a comparison flag, missing occasion seeds and field-level conditional changes. Rerunning against the completed state yields zero operations.

For the separately authorized Stage 3 execution:

1. Take a verified backup and complete minimal snapshot, generate the plan and reconcile any count or identity differences. Record the snapshot digest, source commit, counts and target. Schedule schema initialization separately using the existing guarded operations runbook before starting the new API against a persistent database.
2. Use transaction-capable batches with the application's exact target/topology guards. Check the plan's ID, external identity, category relationship, visibility, field absence and revision predicates. Revalidate category and occasion references inside each transaction. Increment the product revision with each write. Insert only missing occasion slugs. Record before and after revisions and exactly which fields and occasions this execution created. A failed match needs a fresh plan.
3. Verify the public counts, every original URL/alias, original category/media relationships and the protected withdrawal. Compare the four pre-existing selling prices, stock, featured/bestseller flags and historical commerce records against the preflight snapshot. Replan to check idempotency. The image archive does not require import.
4. On an interrupted batch, verify its commit outcome from the journal before resuming. For rollback, unset only fields introduced by a committed batch whose current value and revision still match its after-image. Remove seed records created by that run only after checking their revision and absence of memberships. Preserve subsequent merchant edits for manual reconciliation. Reverify public counts and refresh reviewed SEO snapshots using the existing publication pipeline.

## Verification and handoff

From the project root, use the two standalone npm projects. The tests use isolated data. The following includes the longer verification reserved for manual execution.

```powershell
Set-Location 'C:\Users\youss\Projects\tap-and-wrap\server'
node scripts/run-tests.js test/v12-gifting.test.js test/v12-gifting-api.test.js test/catalog-presentation.test.js
npm.cmd run check
npm.cmd test
Set-Location ..\client
node scripts/run-browser-tests.js v12-gifting.spec.js
npm.cmd run lint
npm.cmd run test:seo
npm.cmd test
npm.cmd run test:contracts
npm.cmd run build
```

Stage 2 can consume contents and recipient metadata on the product page, resolve eligible add-on references at quote time and connect delivery settings to the shared information surfaces. Cart pricing, inventory claims, personalization, builder geometry, payment recovery and checkout scheduling stay with their existing implementations until that work. Stage 3 supplies final artwork, curated memberships, guarded persistent schema/data work and reviewed SEO publication. A storefront save updates the live API. Static SEO snapshots still require a fresh authorized publication.

### Checks executed during Stage 1

- Twelve focused backend tests passed against offline inputs and a disposable local replica set. These included a verified public-media receipt, rejected private/unknown keys, revision conflicts and an unchanged builder component after add-on selection.
- Nine focused browser cases passed across the three local runs. They exercised 320px and 1024px layouts, keyboard and touch selection, header geometry across six widths, Show more history, responsive hero fallback, both full-card service links and a gifting-only admin save.
- Seven focused SEO/font cases passed, covering publication signatures and diffs, local fonts, catalogue bounds, empty exports and suppression of nominal sales.
- ESLint checked the changed React source. Node parsed the changed JavaScript modules and PostCSS parsed the changed stylesheets. Git whitespace validation passed.
- The complete browser, connected contract and backend suites and the production build are reserved for manual verification.

## Changed files

### Retired homepage presentation files

- `client/src/components/BrandIconMarquee.css`
- `client/src/components/BrandIconMarquee.jsx`
- `client/src/components/HomeMotion.css`
- `client/src/components/HomeMotion.jsx`

### Project and operator documentation

- `AGENTS.md`
- `README.md`
- `docs/FINAL_OWNER_HANDOVER.md`
- `docs/V12_STAGE_1.md`

### Browser regression tests and fixtures

- `client/e2e/batch2-admin.spec.js`
- `client/e2e/batch2-home-media.spec.js`
- `client/e2e/batch2-reliability.spec.js`
- `client/e2e/batch2-shop.spec.js`
- `client/e2e/batch2-storefront.spec.js`
- `client/e2e/batch3-seo.spec.js`
- `client/e2e/catalog-browser.spec.js`
- `client/e2e/catalog-fixtures.js`
- `client/e2e/commerce.spec.js`
- `client/e2e/customer-handover-polish.spec.js`
- `client/e2e/final-handover.spec.js`
- `client/e2e/final-refinements.spec.js`
- `client/e2e/gift-box-loading.spec.js`
- `client/e2e/hero-mobile-refinements.spec.js`
- `client/e2e/home-featured-fallback.spec.js`
- `client/e2e/homepage-polish.spec.js`
- `client/e2e/media-experience.spec.js`
- `client/e2e/owner-handoff-visual.spec.js`
- `client/e2e/permanent-visibility.spec.js`
- `client/e2e/premium-motion.spec.js`
- `client/e2e/product-personalization.spec.js`
- `client/e2e/production-evidence.spec.js`
- `client/e2e/release3-storefront.spec.js`
- `client/e2e/ribbon-opening.spec.js`
- `client/e2e/service-video-reliability.spec.js`
- `client/e2e/shop-discovery.spec.js`
- `client/e2e/stage-a.spec.js`
- `client/e2e/upload-performance.spec.js`
- `client/e2e/v11-home-polish.spec.js`
- `client/e2e/v12-gifting.spec.js`
- `client/e2e/website-public.spec.js`

### Storefront, navigation and design system

- `client/index.html`
- `client/src/App.jsx`
- `client/src/accessibility.css`
- `client/src/catalog.css`
- `client/src/components/CatalogFilters.jsx`
- `client/src/components/Footer.jsx`
- `client/src/components/Header.jsx`
- `client/src/components/HomeCatalog.css`
- `client/src/components/HomeCatalog.jsx`
- `client/src/components/OccasionTiles.jsx`
- `client/src/components/ProductCard.jsx`
- `client/src/components/PublicContent.jsx`
- `client/src/design-system.css`
- `client/src/home-media.css`
- `client/src/pages/HomePage.jsx`
- `client/src/pages/ProductPage.jsx`
- `client/src/pages/ShopPage.jsx`
- `client/src/services/catalog.js`
- `client/src/storefront.css`
- `client/src/utils/catalog.js`
- `client/src/utils/contact.js`
- `client/src/website.css`

### Self-hosted font assets and licences

- `client/public/fonts/gifting/cormorant-garamond/LICENSE`
- `client/public/fonts/gifting/cormorant-garamond/cormorant-garamond-latin-wght-normal.woff2`
- `client/public/fonts/gifting/dm-sans/LICENSE`
- `client/public/fonts/gifting/dm-sans/dm-sans-latin-wght-normal.woff2`
- `client/public/fonts/gifting/noto-kufi-arabic/LICENSE`
- `client/public/fonts/gifting/noto-kufi-arabic/noto-kufi-arabic-arabic-wght-normal.woff2`

### SEO and browser delivery

- `client/scripts/seo/generator.js`
- `client/src/seo/RouteMetadata.jsx`
- `client/src/seo/metadata.js`
- `client/worker/browser-policy.js`
- `client/worker/seo-worker.js`

### Catalogue and SEO regression tests

- `client/scripts/seo/generator.test.js`
- `client/scripts/seo/publication.test.js`
- `client/scripts/seo/ui-fonts.test.js`
- `server/test/catalog-presentation.test.js`
- `server/test/v12-gifting-api.test.js`
- `server/test/v12-gifting.test.js`

### Administration

- `client/src/admin/GiftingFields.jsx`
- `client/src/admin/catalog-form.js`
- `client/src/admin/query-invalidation.js`
- `client/src/pages/AdminGiftingPage.jsx`
- `client/src/pages/AdminProductFormPage.jsx`
- `client/src/pages/AdminWebsitePage.jsx`

### Offline operations and export

- `server/scripts/export-seo-catalog.js`
- `server/scripts/plan-gifting.mjs`

### Catalogue, settings, public API and authorization

- `server/src/catalog/commercial-collection.js`
- `server/src/catalog/gifting.js`
- `server/src/catalog/plan-gifting.js`
- `server/src/catalog/product-policy.js`
- `server/src/catalog/public-presentation.js`
- `server/src/catalog/seo-publication.js`
- `server/src/catalog/service.js`
- `server/src/catalog/signature-source.json`
- `server/src/catalog/validation.js`
- `server/src/config/schema.js`
- `server/src/models/AdminAudit.js`
- `server/src/models/Occasion.js`
- `server/src/models/Product.js`
- `server/src/models/SiteContent.js`
- `server/src/routes/admin-catalog.routes.js`
- `server/src/routes/admin-media.routes.js`
- `server/src/routes/catalog.routes.js`
- `server/src/website/routes.js`
- `server/src/website/service.js`
- `shared/gifting.mjs`
