# Tap & Wrap v12 performance and interaction hardening

## Scope and baseline

The starting checkout was `feature/v12-storefront` at `59651b89590b4bf664d221e6e7486c62581042a4`, with 217 approved paths and an empty index. All 213 saved SHA-256 values matched before editing. The twelve-stage acceptance evidence remains in `local-data/v12-acceptance-stage7-20261130-195953/`. Phase 4 remains recorded as 133/134 in the original run and 134/134 in combined evidence. The visual report, index, screenshots and original Lighthouse JSON remain in `local-data/v12-visual-acceptance/`. New evidence is under the ignored `local-data/v12-performance-hardening/` directory.

## Confirmed causes and corrections

- **Shop route and occasion shifts.** The previous 412 × 823 diagnostic measured about 0.364 CLS as the footer moved out of the loading viewport and about 0.097 when merchant occasion controls appeared. The latter moved the tools down 164 px. The route and pending catalogue now reserve a viewport of space. The skeleton matches the responsive card columns and image aspect. A hidden, inaccessible sizing row follows the same wrapping rules as the normal default occasion set. It disappears for empty or failed responses and the live controls handle merchant labels and counts. Unusually long labels or a different count can still change the number of rows. A subsequent original-image run exposed the same footer issue on the public product route at CLS 0.392. The route and product query loading states now reserve the same viewport space.
- **Sticky purchase.** At 320 × 740, a direct jump could leave the form entirely outside the viewport before and after the jump, so the original intersection observer never crossed a threshold. The action now measures the form bottom on mount and after scroll, resize, layout and history events, with at most one queued read per frame. Existing inline and sticky actions share the same purchase rules and draft validation.
- **Search and private media.** The mobile placeholder is now “Search gifts” with the full accessible name preserved. The private artwork/proof viewer uses fixed inset centering with the existing viewport and image limits. The viewer still reads only after explicit View and retains the native dialog lifecycle.
- **Critical images.** The first Shop card is eager and high priority. Thumbnails declare their actual 72 px slot. The Home hero and main Product image retain their existing priorities. Catalogue images that account for measured offscreen transfers can opt in to loading when they approach the viewport. Private customer media and the original lightbox entry do not use this mechanism. Managed hero URLs still come from site content. The HTML and publication pipeline are unchanged. API-dependent discovery remains on the measured critical path, and no stale catalogue URL is embedded in the initial HTML.

## Changed release paths

| Path | Purpose |
| --- | --- |
| `client/src/App.jsx` | Shop and public product loading shell |
| `client/src/catalog.css` | Loading shell and placeholder geometry |
| `client/src/pages/ShopPage.jsx` | Pending occasion rail, search hint and image priority |
| `client/src/pages/ProductPage.jsx` | Sticky geometry, loading shell and gallery thumbnails |
| `client/src/components/ProductCard.jsx` | Priority and viewport deferral props |
| `client/src/components/CatalogImage.jsx` | Opt-in near-viewport loading with original fallback |
| `client/src/components/HomeCatalog.jsx` | Defer offscreen cards and department artwork |
| `client/src/components/OccasionTiles.jsx` | Defer below-fold occasion artwork |
| `client/src/admin/v11-admin.css` | Center the private viewer |
| `client/e2e/v12-performance-hardening.spec.js` | Delayed route/API, layout, sticky purchase and private dialog replays |
| `docs/V12_PERFORMANCE_HARDENING.md` | Evidence and remaining gates |
| `docs/V12_FINAL_RELEASE_RUNBOOK.md` | Current performance and reacceptance checkpoint |
| `docs/V12_RELEASE_PATHS.json` | Add new test, report and admin CSS path |

The manifest has 220 paths, with 52 additions, 164 modifications, four deletions and 95 preserved exclusions. The existing app and test fixtures, server source, shared contracts, launchers and original artwork remain at their accepted versions except for the specific application paths above.

## Responsive pilot

The exact inventory is in ignored `inventory.json`. It covers 33 local owner originals, including 27 unique original URLs requested in the prior Lighthouse logs. It includes the LCP art, all first-page Shop cards, all twelve gallery images, the configured hero photos, and observed or adjacent occasion and related art. Department artwork already served from checked-in WebP files stays in that form. This fixture contains the same 85 Signature Boxes and 56 Other Gifts and uses synthetic commerce fields.

The generator read a filtered copy of the workbook Image Index and the original photo tree. It generated 94 WebP derivatives at 400, 800 or 1200 px when smaller than the original. The original bytes totalled 9,570,976 and the smallest generated width per image totalled 1,113,322 bytes. The check decoded each derivative, matched content hashes and dimensions, verified the aspect and no-upscale rules and validated original identity. Pilot inputs were opaque, so this is not an alpha-image sample. See `pilot-verification.json`.

The guarded production preview used `127.0.0.1:5191` and a read-only local fixture API at port 4091. The ignored QA adapter mounted locally verified bytes after parsing the unpublished pilot manifest, attached production-shaped dimensions and sources and kept the same original fallback. The managed hero used the same fixture photo identity with an explicitly configured 800 px mobile and 1200 px desktop source where available. Independent merchant hero assets require their own prepared media. The pilot is local and unpublished and its manifest is unverified for R2.

At 412 px the Shop LCP selected 400/400/800 px at DPR 1/2/3. The product main image selected 400/800/1200 px at the same densities, and the hero used the configured 800 px mobile file. The Shop and product image elements retained 1500 × 2000 intrinsic dimensions for the source artwork. No cold trace fetched the LCP original alongside its successful derivative. The full-image dialog decoded the 1500 × 2000 original, and blocking derivatives forced the product to decode it successfully. Separate missing/invalid manifest cases use the original through the existing guarded contracts. Requested URLs, picture sources, `srcset`, `sizes`, dimensions and decoded fallbacks are in `media-selection-final.json`.

## Offline generation and separately authorized activation

Run from the repository root in PowerShell. The generator reads originals and writes only under the ignored output directory.

```powershell
$work = 'local-data/v12-stage3/responsive-release'
$source = @('--workbook','local-data/TapAndWrap_Website_Product_Master.xlsx','--photos','C:/Users/youss/Downloads/tapandwrap-Photos-CLEAN')
node server/scripts/v12-responsive-media.mjs dry-run @source
if ($LASTEXITCODE -ne 0) { throw 'Offline inventory failed' }
node server/scripts/v12-responsive-media.mjs generate @source --work $work --output "$work/generated.json"
if ($LASTEXITCODE -ne 0) { throw 'Offline generation failed' }
```

Review inventory and immutable identities. Activation still requires a separately authorized public R2 upload, independent original and derivative readback, verified manifest digest review, publish and explicit `CATALOG_RESPONSIVE_MANIFEST_SHA256` configuration. Follow [runbook section 2](V12_FINAL_RELEASE_RUNBOOK.md#2-responsive-public-media). Leave the pilot unpublished. Validate the independently managed hero sources and rerun all three routes on the approved QA configuration with production-equivalent media and isolation before recording release performance.

## Dependency-based reacceptance

Retain backend and backend syntax checkpoints because there are no server/shared changes. The current frontend build, lint and SEO checks are recorded below. Renew the default browser and connected checkpoints because App, catalogue and product behavior changed. Renew specialized UI checkpoints conservatively because they load the shared App and responsive storefront styles. Their former results remain historical evidence.

From `client`, use the runbook's fail-fast wrapper with the following commands, using fresh ignored output directories where Playwright supports them.

```powershell
$out = '../local-data/v12-hardened-reacceptance-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
Invoke-Checked npm.cmd @('test','--','--config','playwright.gift-box-policies.config.js','--output',"$out/policies")
Invoke-Checked npm.cmd @('test','--','--config','playwright.v10-stage4.config.js','v10-stage4.spec.js','--output',"$out/stage4")
Invoke-Checked npm.cmd @('test','--','--config','playwright.v11-stage2.config.js','v11-stage2.spec.js','--output',"$out/stage2")
Invoke-Checked npm.cmd @('test','--','--config','playwright.batch2.config.js','premium-cart-photos.spec.js','--output',"$out/premium")
Invoke-Checked npm.cmd @('test','--','--config','playwright.gift-box-loading.config.js','--output',"$out/loading")
Invoke-Checked npm.cmd @('test','--','--config','playwright.gift-box-phase4.config.js','--output',"$out/phase4")
Invoke-Checked npm.cmd @('run','test:contracts')
Invoke-Checked npm.cmd @('test','--','--output',"$out/default")
```

Review Shop, sticky product purchase and private media visually at the affected sizes and preserve a new acceptance source-hash inventory. Existing migration rehearsal in runbook sections 3–5 remains separately controlled.

## Lighthouse evidence and release gate

All comparisons use Lighthouse 12.8.2, Chrome 158.0.8127.37, clean profiles, simulated default mobile throttling, a production-mode loopback build and the same catalogue and route data. Remote HTTPS requests were blocked and browser DNS resolution was limited to loopback. Round 1 of the original-image rerun preceded the product shell correction. Round 2 used the corrected layout, with original images and before the measured offscreen deferral. The first three responsive rounds preceded offscreen deferral. Responsive rounds 4–6 represent the final candidate. The raw reports for all rounds remain separate.

| Phase | Route | Score | FCP (s) | LCP (s) | CLS | TBT (ms) | Total bytes | Image bytes |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Accepted visual baseline | Home | 69 | 2.73 | 12.42 | 0.014 | 32 | 3,502,989 | 3,015,638 |
| Accepted visual baseline | Shop | 51 | 2.58 | 8.45 | 0.464 | 62 | 5,212,776 | 4,810,492 |
| Accepted visual baseline | Product | 67 | 2.60 | 12.79 | 0.000 | 224 | 4,540,075 | 3,981,150 |
| Corrected shell, originals | Home | 69 | 2.60 | 12.46 | 0.014 | 50 | 3,503,371 | 3,015,638 |
| Corrected shell, originals | Shop | 71 | 2.58 | 11.07 | 0.000 | 22 | 5,213,519 | 4,810,492 |
| Corrected shell, originals | Product | 71 | 2.59 | 12.79 | 0.000 | 79 | 4,540,495 | 3,981,150 |
| Candidate 4 | Home | 71 | 2.58 | 6.57 | 0.014 | 116 | 1,155,116 | 650,776 |
| Candidate 5 | Home | 72 | 2.58 | 6.55 | 0.014 | 33 | 1,155,116 | 650,776 |
| Candidate 6 | Home | 73 | 2.57 | 5.72 | 0.014 | 106 | 1,155,116 | 650,776 |
| **Median** | **Home** | **72** | **2.58** | **6.55** | **0.014** | **106** | **1,155,116** | **650,776** |
| Candidate 4 | Shop | 71 | 2.61 | 5.62 | 0.000 | 236 | 653,633 | 220,842 |
| Candidate 5 | Shop | 76 | 2.58 | 5.45 | 0.000 | 46 | 653,633 | 220,842 |
| Candidate 6 | Shop | 70 | 2.60 | 5.71 | 0.000 | 256 | 653,633 | 220,842 |
| **Median** | **Shop** | **71** | **2.60** | **5.62** | **0.000** | **236** | **653,633** | **220,842** |
| Candidate 4 | Product | 73 | 2.58 | 6.63 | 0.000 | 49 | 1,188,464 | 617,747 |
| Candidate 5 | Product | 71 | 2.59 | 6.57 | 0.000 | 158 | 1,188,464 | 617,747 |
| Candidate 6 | Product | 73 | 2.59 | 6.63 | 0.000 | 92 | 1,188,464 | 617,747 |
| **Median** | **Product** | **73** | **2.59** | **6.63** | **0.000** | **92** | **1,188,464** | **617,747** |

Image transfer fell by 78.4% on Home, 95.4% on Shop and 84.5% on Product against the original baseline. Responsive-only medians were 71/74/72, showing why source changes were measured separately from derivative delivery. Shop's 412 px shift is resolved in comparable Lighthouse runs. The responsive-pilot LCP files transferred 64,627 bytes for Home and Product and 24,125 bytes for Shop. Median actual request start/end, measured on loopback before Lighthouse simulation, were 398/402 ms, 448/450 ms and 554/556 ms respectively. Lighthouse still reports the image URL absent from the initial document on all three routes. It is inserted after the live API and React route execute. Dynamic product/shop state and unpublished media do not belong in unconditional HTML hints. The fixed logo still transfers 167,138 bytes and remains the original asset. Entry JS is approximately 145 kB and the common CSS about 31 kB. Product also loads a deferred route and gallery/purchase dependencies. DM Sans and Cormorant together transfer about 75 kB, and Noto Kufi Arabic another 124 kB on Home and Product. Across these cold measurements there were no exact duplicate request URLs, service film MP4s or HEIC transfers.

As a sensitivity check, round 7 trimmed the ignored fixture's list responses to production card fields and repeated each mode with the final source. In Home/Shop/Product order the original-image scores were 70/74/72 and the responsive scores were 73/77/73. Responsive LCP was 6.40/5.16/6.62 s. This separately paired round confirms that narrower API payloads leave the same performance gate open. Keep it separate from the three direct comparison rounds because the fixture payload sizes differ. Replay this sensitivity check with `TW_QA_STRICT_DTO=true` and `TW_QA_ROUNDS=1`, calling `compare.mjs original responsive` with an unused round number.

**Hold release.** All three medians remain under 80. The remaining measured priorities are earlier discovery of the live hero and product/card image request, and Shop main-thread variability. Reassess the first-load critical path in the approved QA topology with authoritative publication and site-content data. Existing fresh catalogue and publication gates remain in force. The loopback pilot does not establish production performance.

Replay locally from the root with the existing ignored harness and the same Chrome build. Use an unused start round to avoid overwriting evidence.

```powershell
$env:TW_QA_FIRST_ROUND = '8'
node local-data/v12-performance-hardening/compare.mjs responsive
if ($LASTEXITCODE -ne 0) { throw 'Responsive Lighthouse collection failed' }
Remove-Item Env:TW_QA_FIRST_ROUND
$env:TW_QA_ROUNDS = '0'
$env:TW_QA_MEDIA_CHECK = 'true'
node local-data/v12-performance-hardening/compare.mjs responsive
if ($LASTEXITCODE -ne 0) { throw 'Media selection probe failed' }
Remove-Item Env:TW_QA_ROUNDS,Env:TW_QA_MEDIA_CHECK
```

## Focused checks and screenshots

Run browser commands from `client`. These commands use the existing guarded launcher and separate ignored result directories.

```powershell
$out = '../local-data/v12-performance-hardening'
npm.cmd test -- v12-performance-hardening.spec.js batch2-shop.spec.js catalog-browser.spec.js shop-discovery.spec.js v12-gifting.spec.js v12-stage2.spec.js product-personalization.spec.js batch3-seo.spec.js final-handover.spec.js upload-performance.spec.js ui-polish-toast.spec.js --workers=2 --output "$out/browser-candidate" --trace retain-on-failure
npm.cmd test -- commerce.spec.js --grep 'admin proof is fetched|customer sessions cannot open admin|reduced-motion cart feedback' --workers=2 --output "$out/browser-private" --trace retain-on-failure
npm.cmd test -- batch2-shop.spec.js --grep 'shop controls, product grids and drawers remain contained at 375px' --repeat-each=3 --workers=1 --output "$out/browser-network-replay" --trace on
npm.cmd test -- v12-performance-hardening.spec.js --grep 'Shop reserves loading geometry' --workers=1 --output "$out/browser-layout-measurements" --trace on
npm.cmd run lint
npm.cmd run test:seo
```

- The 107-case run passed 106, including all 12 new regressions. The 375 px Shop case failed before rendering because the trace recorded `ERR_NETWORK_CHANGED` on multiple loopback JavaScript modules. The unchanged case passed 3/3 on isolated replay. Preserve both results.
- The private proof, role guard and reduced-motion checks passed 3/3. The Shop layout trace replay passed 6/6. Its measurements in `shop-layout-measurements.json` show zero change in the result top at all six widths. At 412 × 823 it stayed at 569.0625 px, with a cumulative observed unexpected shift of 0.0147 across the controlled loading transitions. All six cases confirmed the Shop footer remained below the viewport during route loading. Desktop used client navigation. Mobile covered both independent API response orders.
- Sticky purchase checks passed at 320 × 740, 390 × 590 and 440 × 956. The checks hold the product response, confirm no purchase control during loading, verify a direct keyboard jump below the form, repeat via normal scrolling and resize the viewport. The 320 px case returns via browser history and verifies the action is visible after scroll restoration. The same suite verifies the desktop private image is requested once after View, centered, and restores focus after Escape. Existing cases cover pricing, purchase rules, dialog behavior and fallback.
- Local production preview built successfully and generated disposable noindex SEO output using the checked-in preview launcher. Full ESLint passed. SEO and Worker tests passed 90/90. From `server`, `npm.cmd test -- test/v12-stage3.test.js test/catalog-media.test.js` passed 12/12. From the root, `node --check client/e2e/v12-performance-hardening.spec.js` and `git -c core.safecrlf=false diff --check` passed.
- The before/after screenshot index is in `local-data/v12-performance-hardening/screenshots/INDEX.md`. The new Shop screenshots use the controlled delayed fixture. The substantive catalogue image and performance results use actual local artwork. The private dialog screenshot is cropped to the viewer and contains synthetic artwork only.

Scope verification compared all 213 accepted hashes again. 203 are identical and the other ten match the intentional changes listed above. The three newly included release paths are the new spec, the report, and the admin CSS. All 216 current non-deleted paths are inventoried in ignored `candidate-source-hashes.txt`. The saved acceptance inventory, its checkpoints and the three baseline Lighthouse files still match their recorded hashes. Branch, HEAD and empty Git index were verified. No production or staging connection, provider call, upload or publish was performed.
