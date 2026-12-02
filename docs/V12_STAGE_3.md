# Tap & Wrap v12 Stage 3

Stage 3 adds reviewed catalogue copy and occasion assignments, responsive public photographs, and a guarded migration. The implementation continues the local React/Vite and Express/Mongoose storefront on `feature/v12-storefront`. The [final release runbook](V12_FINAL_RELEASE_RUNBOOK.md) covers operator verification, migration, deployment and rollback. The [release path manifest](V12_RELEASE_PATHS.json) enumerates additions, edits and deletions across the three stages.

## Source evidence

| Input | Use |
| --- | --- |
| `local-data/TapAndWrap_Website_Product_Master.xlsx` | 1,680 source rows. Product names, stable IDs, source categories, original descriptions and the 4,139-entry Image Index. The workbook SHA-256 is pinned in the enrichment manifest. |
| `C:\Users\youss\Downloads\tapandwrap-Photos-CLEAN.zip` and the extracted `tapandwrap-Photos-CLEAN` directory beside it | The extracted originals supplied the gallery review and eight-image derivative rehearsal. |
| [Audited signature identities](../server/src/catalog/signature-source.json) and [Stage 1 handoff](V12_STAGE_1.md) | Source categories, independently classified product roles, packaging exclusions and withdrawn identity. |
| [Stage 2 handoff](V12_STAGE_2.md) and the prior read-only audit supplied in the Stage 3 brief | Legacy and protected commerce contracts, historical catalogue counts and existing merchant configuration. |

The [versioned enrichment manifest](../server/src/catalog/v12-enrichment.json) joins workbook rows to exact Image Index entries and their existing gallery order. Contact sheets grouped the 95 workbook candidates by external identity. Reviewed views included all 26 gallery shots for the four currently priced signatures. The ignored contact sheets remain under `local-data/v12-stage3/`.

The 85 short and full descriptions describe recognizable details of individual arrangements. Contents labels use recognizable items or presentation details. Quantities remain unspecified where photographs and source text do not establish exact counts. Closed boxes and props limit what can be guaranteed. Photo observations support visual details of the pink initial hatbox, teal teddy drawer box, red heart fragrance box and black heart rose set. For the black heart set, the adjacent display items stay out of the contents list because their identities and inclusion were uncertain. The curated copy does not infer perfume brand or volume, materials, ingredients, precise dimensions or identities of people shown on personalized items.

## Catalogue result on the audited fixture

- **85 Signature Boxes**, **1,509 Other Gifts**, and **one withdrawn product**, `B6-BOX-050`. The four packaging products `B6-BOX-036`, `053`, `055` and `057` stay in Other Gifts.
- **85** signature copy entries and **four** other gifts with occasion and recipient metadata. The latter are two baby gifts and two Parker pen gift sets.
- The plan retains saved collection choices, explicit empty selections, saved content fields, and later merchant copy. Exact documented identity, description and ordered gallery evidence are checked before enrichment. Divergence appears in the review report.

| Occasion | Planned public products |
| --- | ---: |
| Birthday | 40 |
| Love & Anniversary | 40 |
| New Baby | 4 |
| Graduation | 5 |
| Thank You | 10 |
| Corporate | 2 |
| Christmas | 5 |
| Ramadan | 1 |
| Valentine’s Day | 14 |

These overlapping memberships come from the curated/audited fixture. The snapshot plan reports current production counts and the effect of any saved overrides when the operator runs it.

The initial extras candidates are the photographed red rose, yellow rose and first plush option, using `rose-red`, `rose-yellow` and `plush-1`. The plan includes candidates only with current approved positive prices, enabled status and available confirmed inventory. Each candidate is limited to one per gift, with two extras overall. The plan preserves saved global and product policies. The storefront describes accompanying gifts. The builder packing rules remain independent. The audited chocolate options lack pinned selection artwork, so the seed excludes them. Owners can edit the selection through the existing Signature Box extras screen.

## Storefront, media and SEO

- Managed desktop and mobile hero artwork, alt text, occasion artwork and department artwork continue through the existing admin screens. When hero artwork is unavailable, the homepage uses a photographed signature already selected by its bounded catalogue query, then a bundled poster. Active occasions with public eligible members use managed art, then a photograph from that occasion, then the bundled poster. Empty occasions remain available for preparation in admin.
- Product cards, main detail images, thumbnails and catalogue fallback art can use verified 400, 800 and 1,200 pixel widths. The manifest carries intrinsic oriented dimensions. The main image and hero get high loading priority. Full-size inspection still uses the original. A failed alternate source falls back to the original. The archive processing preserves aspect ratio and alpha and skips upscaling.
- Optional responsive media publishes under immutable `catalog-responsive/v1/` keys in the existing public catalogue bucket. The API reads one bounded, SHA-256-pinned manifest at startup. Without a usable manifest, the ordinary URL contract works. Admin-managed images and private storage continue through their existing paths.
- The tokenless SEO export and publication signatures include collection, short description, contents and occasion membership. The generated product document uses verified image dimensions, early main-image loading and visible contents. Home and Shop documents can link to reviewed nonempty occasions, while collection/occasion/search/pagination query routes use the canonical base path and noindex. Refined browse routes avoid up to 20 unnecessary product checks on entry, and canonical address checks skip commerce extras lookup. Product canonicals, aliases, withdrawal, private noindex rules, current media approval and expiry checks remain in force. Unpriced public items show Price on Request with no Offer structured data. The owner’s business-wide 4.9 rating and 10,000+ happy customers statement stays separate from product structured data.
- The existing Cairo delivery preference and recovery flow remains. Without a saved delivery configuration the checkout requests a date and leaves the charge pending. A valid owner save takes effect through the existing shipping screen. Stage 3 seeds no fees and touches no payment destinations.

## Migration contract and evidence

`server/scripts/v12-catalogue.mjs` captures a bounded read-only catalogue snapshot, produces a deterministic offline plan, checks reviewed digests and executes authorized transactional batches of at most 25 operations. It records a receipt in each successful transaction. Verification compares amended fields to the plan, protected catalogue data to the snapshot and replans to check idempotency. Rollback restores recorded fields from committed batches in reverse order and stops on later conflicting edits. The operator retains the snapshot and plan as the before-image journal. Schema initialization must create the occasion and migration receipt collections and all declared indexes before apply or v12 API startup.

The isolated 1,595-product fixture reproduced the audited classification, all nine membership counts and a zero-operation second plan. The offline CLI generated 1,604 operations for a fixture with no eligible extras and confirmed no connection or writes in apply dry-run. The smaller disposable replica-set rehearsal exercised interruption after commit, resumption through receipts, both apply and rollback conflicts, verified rollback and a new plan after reversal. Focused browser verification exercised the homepage and Shop at 320, 390, 440, 768, 1,024 and 1,440 pixels, carousel swipe and keyboard behavior, product gallery inspection, personalization and extras, delivery preference, and the relevant admin screens.

## Checks completed

| Check | Result |
| --- | --- |
| Focused server tests for Stage 3 and prior gifting and commerce contracts | 20 passed |
| Focused Edge Playwright v12 tests | 18 passed |
| SEO generator, publication, renewal and Worker tests | 86 passed |
| Server static check | 325 JavaScript files parsed |
| Changed-scope ESLint, Git whitespace and release-path reconciliation | Passed |
| PowerShell runbook | 12 command blocks parsed |
| Local media rehearsal | 8 originals selected across the archive, 16 derivatives generated and accepted unchanged on a repeat run. The earlier eight-image sample also exercised landscape inputs. |

Earlier checks exposed outdated assumptions about public empty occasions, whether a non-signature fixture populated Shop, and whether filtered routes invoked live authority. The final tests exercise the revised discovery/canonical contracts and preserve authority-failure checks for canonical browse pages.

Production collection contents, current component approvals, private storage, provider delivery, the complete integrated suites, the full derivative batch and a Lighthouse score remain operator verification. The Lighthouse mobile target is 80 or higher. See the runbook for the repeatable measurement profile.

The release remains unstaged and uncommitted on `feature/v12-storefront` at `59651b89590b4bf664d221e6e7486c62581042a4`. The manifest covers 43 additions, 141 modifications and four deletions. It records unrelated untracked paths separately for review. No production database, storage or external provider operation was performed.
