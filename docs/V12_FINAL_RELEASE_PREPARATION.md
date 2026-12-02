# Tap & Wrap v12 final release preparation

## Scope and evidence

The branch remained `feature/v12-storefront` at `59651b89590b4bf664d221e6e7486c62581042a4`. All 220 previously recorded SHA-256 values matched before edits. The final manifest contains 227 paths with 56 additions, 167 modifications, four deletions and all 95 original exclusions. The 223 current non-deleted paths are recorded in ignored `local-data/v12-final-preparation/candidate-source-hashes.txt`. The Git index is empty.

Prior acceptance and performance artifacts remain under `local-data/v12-acceptance-stage7-20261130-195953/`, `local-data/v12-visual-acceptance/`, `local-data/v12-performance-hardening/` and `local-data/v12-critical-rendering/`. This iteration uses `local-data/v12-final-preparation/`.

## Changes

- Product's immutable publication contains the verified public primary image source set from the existing SEO export. The live product attestation includes that same bounded public source set. The Worker uses its existing signature comparison, so image, manifest, price, stock or visibility drift cannot authorize a stale document. The HTML and React use the same widths, sizes and original. An early image error restores the original while the static document is still active. No Worker network call or private data was added.
- The current managed hero belongs to live site content. The static catalogue render cannot validate that current hero or the live sorted first Shop card from the existing attestations. Those routes keep normal client discovery, including filtered, searched, sorted and paginated Shop URLs.
- Product obtains its initial sticky-form measurement from post-layout ResizeObserver delivery. Scroll, intersection, resize and history updates still reconcile current position. The unsupported-observer path retains a scheduled measurement. The page reserves the existing bottom clearance before route focus restores a saved scroll position, so the restored offset fits before the action appears.
- Shop cards reuse a single EGP formatter, eliminating identical formatter construction for each rendered price. Auth and Customize use the existing lazy route boundary. The first candidate also deferred fixed information pages. That split was reverted after the About-to-Shop trace showed a loading shift before Shop mounted.

## Full media and migration

The existing media generator uses the workbook Image Index and the read-only cleaned tree. Local outputs remain under `local-data/v12-stage3/responsive-release/`. Only the already reviewed catalogue rules apply. Independently managed hero images, service films, and builder media use distinct inventories. The [accelerated runbook](V12_FINAL_RELEASE_RUNBOOK.md#2-responsive-public-media) contains the exact later upload, independent readback, manifest publication and digest activation commands.

The disposable rehearsal uses the real catalogue CLI and schema initializer on a fresh loopback replica set, with an actual synthetic merchant row and historical order sentinel. The existing test suite covers interrupt/resume, merchant conflicts and production-sized offline reconciliation. The [production snapshot, review and migration commands](V12_FINAL_RELEASE_RUNBOOK.md#4-read-only-snapshot-and-reviewed-plan) preserve the reviewed-digest and scoped rollback gates.

### Changed release paths

| Paths | Purpose |
| --- | --- |
| `shared/product-seo.mjs`, `server/src/catalog/seo-publication.js`, `client/scripts/seo/generator.js`, `client/public/boot-appearance.js` | Bind the verified public primary sources to live authority, share the selected source with the document, and keep original fallback during boot. |
| `client/src/pages/ProductPage.jsx`, `client/src/App.jsx`, `client/src/utils/catalog.js` | Move the sticky measurement after layout, preserve history geometry, defer unrelated routes, and reuse the EGP formatter. |
| `client/scripts/seo/generator.test.js`, `server/test/public-seo-publication.test.js`, `client/e2e/v12-performance-hardening.spec.js` | Check source attestation and drift, document generation, and actual scroll positions during keyboard and history coverage. |
| `docs/V12_FINAL_RELEASE_PREPARATION.md`, `docs/V12_FINAL_RELEASE_RUNBOOK.md`, `docs/V12_RELEASE_PATHS.json` | Record the evidence, exact release scope, and controlled direct-to-main procedure. |

## Comparative performance

Run with the existing copied harness from the project root. The loopback TLS Worker fixture uses the checked-in generator and Worker, synthetic revisions, a read-only catalogue API, and generated local catalogue bytes. It gives no evidence about remote upload or production latency. Reserve a fresh first round for a replay.

```powershell
$env:TW_QA_FIRST_ROUND = '10'
$env:TW_QA_ROUNDS = '3'
node local-data/v12-final-preparation/compare.mjs worker
if ($LASTEXITCODE -ne 0) { throw 'Local mobile benchmark did not complete' }
$env:TW_QA_ROUNDS = '1'
node local-data/v12-final-preparation/compare.mjs final
if ($LASTEXITCODE -ne 0) { throw 'Noindex mobile benchmark did not complete' }
Remove-Item Env:TW_QA_FIRST_ROUND,Env:TW_QA_ROUNDS
```

### Final authoritative results

At this earlier checkpoint the mobile performance gate failed on all three routes. Shop reached 80 on one run and its median was 77. The later operator decision is recorded under Final operator reacceptance.

| Route | Run | Score | FCP (s) | LCP (s) | CLS | TBT (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Home | 7 | 73 | 2.31 | 6.43 | 0.014 | 63 |
| Home | 8 | 75 | 2.74 | 5.25 | 0.014 | 50 |
| Home | 9 | 72 | 2.74 | 6.49 | 0.014 | 58 |
| **Home median** | | **73** | **2.74** | **6.43** | **0.014** | **58** |
| Shop | 7 | 80 | 1.71 | 5.11 | 0.000 | 115 |
| Shop | 8 | 77 | 2.73 | 5.00 | 0.000 | 64 |
| Shop | 9 | 71 | 2.77 | 5.33 | 0.000 | 253 |
| **Shop median** | | **77** | **2.73** | **5.11** | **0.000** | **115** |
| Product | 7 | 76 | 2.74 | 5.32 | 0.000 | 38 |
| Product | 8 | 75 | 2.74 | 5.47 | 0.000 | 52 |
| Product | 9 | 77 | 2.29 | 5.47 | 0.000 | 44 |
| **Product median** | | **76** | **2.74** | **5.47** | **0.000** | **44** |

| Route | Raw TTFB / discovery / transfer / render (ms) | Raw median image request start / end (ms) | Selected LCP image | LCP image bytes | Total / image bytes |
| --- | --- | --- | --- | ---: | --- |
| Home | 12 / 379 / 20 / 39 | 393 / 405 | 800 px managed hero | 65,157 | 1,061,537 / 533,461 |
| Shop | 13 / 289 / 11 / 42 | 302 / 317 | 400 px first card | 24,655 | 575,426 / 100,874 |
| Product | 9 / 22 / 81 / 205 | 39 / 112 | 800 px attested primary image | 65,157 | 1,095,234 / 502,019 |

Each final run downloaded its selected LCP resource once with no corresponding full original. Product's document found the same responsive resource used by React. The noindex shell found it at 385 ms versus a 39 ms Worker median. The initial controlled original-only Worker sample and initial responsive runs are retained below for comparison. The earlier 224-path noindex medians were 73, 75 and 76. The final authoritative medians were 73, 77 and 76. Differences between these delivery modes do not establish a causal score gain.

Home still discovers the current hero after app startup and the live site-content response. Early Home layout took 44–70 ms across the three raw traces. Shop still depends on startup and the catalogue response to discover the card. Its outlier grouped a simulated 142 ms API-chunk task with entry tasks of 138, 95 and 78 ms, versus two 82 ms entry and API-chunk tasks in the 77-point run. The final entry transfer was 143,606 bytes. The raw trace separately shows entry callbacks of up to 33 ms and early layout of 24 ms in the Shop outlier. Product waited about 205 ms after its early image transfer before rendering. Its largest late pre-paint layout took 34–38 ms without the prior sticky-form geometry call stack. Local authority and image transfers do not account for those discovery and render delays.

The next performance investigation should isolate the Home entry and live hero critical path, then compare the Shop entry and API-chunk startup callbacks in the clean 77-point trace and 71-point outlier. Product needs a measured reduction in the interval between early image delivery and its React detail paint. The evidence does not justify adding blocking authority calls or changing settled visual behavior. Raw reports and DevTools logs are in `lighthouse-worker/` and `lighthouse-final/` under the evidence directory. `performance-evidence.json` and `trace-task-summary.jsonl` contain the extracted requests and main-thread tasks.

### Final noindex fallback results

The interactive noindex production shell rendered all three routes with the same representative API data and local media. This separate mode has one clean run per route and is excluded from the authoritative median.

| Route | Score | FCP (s) | LCP (s) | CLS | TBT (ms) | Total / image bytes | Raw LCP phases (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| Home | 74 | 2.59 | 5.98 | 0.014 | 48 | 1,042,343 / 529,218 | 36 / 294 / 6 / 47 |
| Shop | 75 | 2.60 | 5.04 | 0.000 | 185 | 555,142 / 99,284 | 48 / 340 / 8 / 41 |
| Product | 76 | 2.62 | 5.15 | 0.000 | 144 | 1,069,560 / 496,189 | 6 / 380 / 3 / 229 |

## Focused verification results

- The 30-case final Shop, information and Product run passed. It exercised normalized cold queries, cancellation, geometry with separately gated responses, history, sticky controls, unpriced purchase restrictions, private-media access, lightbox fallback and extras.
- The separate 30-case final entry and auth run passed. It exercised account navigation, private cache isolation, legacy and canonical paths, service entry, and reduced-motion media. The guarded browser fixture stopped after each run.
- The 1440 px Shop geometry and 320 px sticky keyboard/history cases each passed three repeats. An earlier variant failed both scenarios. Retaining the eager information route resolved the desktop fixture's prior-page loading shift. Reserving Product's sticky clearance before history restoration resolved the clamped scroll position. The keyboard test now establishes real page focus and waits for native End and Home to reach their intended positions. The separate preceding candidate run passed 103 related browser cases.
- The final local Worker probe passed four browser cases. At 1.75× and 3× DPR the browser fetched one 800 px or 1200 px variant respectively and zero originals. A failed derivative restored the decoded original in React and in the document with the React entry blocked. The same local Worker setup checked nine fail-closed and routing cases. See `media-reuse-final.json` and `worker-fail-closed.json`.
- Full client ESLint, production Vite and SEO preview builds, SEO 91/91, focused backend 14/14, backend syntax 325/325 and Git whitespace checks passed. The report preserves all twelve prior acceptance checkpoints as historical evidence. The changed dependencies require final reacceptance.
- New screenshots are in `focused-screenshots/` and the final Playwright result directories. Nineteen fixed-name loose screenshots were restored from verified copies. The account-focused spec refreshed six fixed-name loose screenshots in `client/test-results`; the archived acceptance and visual evidence directories were preserved.

The local validation commands below run from their named directories. Use new ignored output folders on a replay.

```powershell
# Project root
$env:TW_QA_FINAL_PROBE = 'true'
node local-data/v12-final-preparation/compare.mjs probe
Remove-Item Env:TW_QA_FINAL_PROBE
git -c core.safecrlf=false diff --check
# client/
npm.cmd run lint
npm.cmd run test:seo
npm.cmd test -- v12-performance-hardening.spec.js information-pages.spec.js v12-stage2.spec.js --workers=2 --output ../local-data/v12-final-preparation/operator-browser-corrected --trace retain-on-failure
npm.cmd test -- account-alias-focus.spec.js batch1-auth.spec.js service-video-reliability.spec.js --workers=2 --output ../local-data/v12-final-preparation/operator-browser-entry --trace retain-on-failure
# server/
npm.cmd run check
npm.cmd test -- test/public-seo-publication.test.js test/v12-stage3.test.js test/batch3-schema-integration.test.js
```

## Final operator reacceptance

Run the complete sequence once against the frozen 232-path candidate. Earlier integrated results remain historical because development after the 217-path run changed shared client, server and SEO contracts.

The operator expressly accepts the current local Worker measurements for the restored runtime. Home scored 73, 74 and 77 (median 74), Shop 77, 76 and 78 (median 77), and Product 75, 75 and 74 (median 75). The former mandatory 80-point median failed on all three routes. These nine scores are accepted for this release only. The verifier pins the benchmark receipt SHA-256 `23C76A6D1F037B596724E23148C5BA37D797BDD64D3B5C62ACC7DD3866A99077`, its frozen source inventory, emitted-asset inventory, media manifest and the nine report sidecars. It still verifies the report contents, route, browser, Lighthouse version and recorded settings. These results are local evidence. The historical failed-gate record and all original benchmark files are preserved.

The only source differences from the measured inventory are `docs/V12_FINAL_RELEASE_PREPARATION.md`, `docs/V12_FINAL_RELEASE_RUNBOOK.md` and `docs/V12_RENDERING_BOTTLENECK_RESOLUTION.md`. The script verifies the same 232 approved paths and 95 exclusions and records the exact hash changes in `local-data/v12-final-release/documentation-delta.json`. All 225 other non-deleted source hashes match the measured inventory. The finalized 228-file inventory is in `local-data/v12-final-release/source-hashes.txt`.

Run from the repository root in PowerShell.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\local-data\v12-final-release\run-acceptance.ps1
```

Each run prints its unique ignored `local-data/v12-final-release/run-*` evidence directory. It records the source inventory, benchmark acceptance, stage logs and a checkpoint after each successful stage and post-stage source verification. The runner isolates dotenv, uses Edge, requires the fixed fixture ports to be free and rejects inherited database credentials. Connected suites continue to own their dynamically allocated local fixture ports and per-fixture Playwright output.

Resume an interrupted run with its exact directory. Valid checkpoints and stage logs are checked against the same script, source and bound benchmark before the first incomplete stage runs. A changed candidate requires a fresh acceptance run. Leave the prior run intact.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\local-data\v12-final-release\run-acceptance.ps1 -ResumeFrom '<printed run directory>'
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\local-data\v12-final-release\run-acceptance.ps1 -Preflight
```

The twelve stages use the approved commands in this order. Commands run under their respective package directories.

| Stage | Package | npm.cmd arguments |
| --- | --- | --- |
| Backend regression | server | `test` |
| Backend syntax | server | `run check` |
| Client ESLint | client | `run lint` |
| SEO and Worker | client | `run test:seo` |
| Gift Box policies | client | `test -- --config playwright.gift-box-policies.config.js` |
| V10 Stage 4 | client | `test -- --config playwright.v10-stage4.config.js v10-stage4.spec.js` |
| V11 Stage 2 | client | `test -- --config playwright.v11-stage2.config.js v11-stage2.spec.js` |
| Premium cart and photos | client | `test -- --config playwright.batch2.config.js premium-cart-photos.spec.js` |
| Production build and Gift Box loading | client | `test -- --config playwright.gift-box-loading.config.js` |
| Complete Gift Box Phase 4 | client | `test -- --config playwright.gift-box-phase4.config.js` |
| Connected contracts | client | `run test:contracts` |
| Default browser regression | client | `test` |

The script adds unique output directories where the browser launcher accepts them. The loading suite already performs the production build. The completed run must pass the [cutover entry gate](V12_FINAL_RELEASE_RUNBOOK.md#production-cutover-entry-gate).
## Accelerated direct-to-main release

Use the [cutover entry gate and sections 2–7 of the runbook](V12_FINAL_RELEASE_RUNBOOK.md#production-cutover-entry-gate) in one controlled release window. The sequence confirms remote main and source hashes, uploads and verifies the prepared R2 media, fences old writers, confirms a restorable backup, exports and reviews the exact production plan, applies additive schema and verifies the migration, stages exact paths, commits, and pushes directly to main. Then verify the Render commit, activate the verified digest, publish matching Cloudflare/SEO assets, verify the storefront/API/admin and restore authorized configuration. Local preparation made no production or staging database connection, provider call, remote push, upload or publication.

### Offline media result

The full dry-run found 4,139 workbook originals. The full generation produced 7,919 immutable derivatives. The verifier matched all workbook paths and original SHA-256 values against the generated manifest, checked every generated file hash/size, decoded all derivative pixels and verified orientation, dimensions, aspect, no-upscale, WebP format and alpha. It found 239 originals with alpha and 404 derivatives with alpha. Seventy-two originals were already too small for an authorized derivative and remain original-only. The output tree contains the approved derivatives and one manifest. The eight-original repeat validated 16 identical derivatives and left the full manifest unchanged.

| Width | Verified files | Encoded bytes |
| --- | ---: | ---: |
| 400 | 4,067 | 57,394,152 |
| 800 | 2,957 | 127,190,516 |
| 1200 | 895 | 103,795,728 |
| All derivatives | 7,919 | 288,380,396 |

Originals total 363,707,702 bytes. Including original-only fallback, selecting the smallest available image for each source totals 58,602,890 bytes (83.9% smaller), and selecting the largest available derivative totals 185,675,582 bytes (48.9% smaller). The entire derivative directory uses 290,843,897 logical bytes including the 2,463,501-byte manifest. Its local generated digest is `07589f208eda715444d541ba4d9177bd2e9e39deae5eb0ac6828f37271d987fb`. The generated manifest is explicitly unverified for R2. Keep the published digest separate. The original read-only photo tree was used as input only.

```powershell
$work = 'local-data/v12-stage3/responsive-release'
$source = @('--workbook','local-data/TapAndWrap_Website_Product_Master.xlsx','--photos','C:/Users/youss/Downloads/tapandwrap-Photos-CLEAN')
Invoke-Checked node (@('server/scripts/v12-responsive-media.mjs','dry-run') + $source)
Invoke-Checked node (@('server/scripts/v12-responsive-media.mjs','generate') + $source + @('--work',$work,'--output',"$work/generated.json"))
Invoke-Checked node @('local-data/v12-final-preparation/verify-media.mjs')
```

### Disposable migration result

The guarded CLI rehearsal passed all 17 checks. The initializer verified 29 collections. The snapshot contained one synthetic product, one category and two URLs. The applied plan committed three batches and the same-digest repeat skipped all three. Verification matched protected catalogue fields and the subsequent plan had zero operations. The scoped rollback reversed three batches and preserved the synthetic merchant description, price, stock, source identity, gallery order, both URL records and the historical order sentinel. Wrong database, standalone topology, missing schema confirmation and wrong-plan digest were rejected. Supporting tests exercised interruption, atomic receipt resumption, merchant conflicts and audited source counts. This rehearsal establishes local behavior and excludes any claim that the current production data matches the historic inventory.

```powershell
node local-data/v12-final-preparation/rehearse-cli.mjs
Push-Location server
try {
    npm.cmd test -- test/public-seo-publication.test.js test/v12-stage3.test.js test/batch3-schema-integration.test.js
    if ($LASTEXITCODE -ne 0) { throw 'Focused backend regression failed' }
} finally { Pop-Location }
```

The completed CLI evidence is in `local-data/v12-final-preparation/database-rehearsal-GM6vae/results.json`. Every temporary replica set was stopped after its attempt. Only the latest successful run is the rehearsal acceptance record.

### Initial optimized candidate measurements

Chrome 158.0.8127.37 and Lighthouse 12.8.2 ran with clean profiles, default simulated mobile throttling and the same representative catalogue identities. The Worker used local TLS and compressed HTML, CSS and JavaScript. The responsive files came from the full, locally verified output. This topology exercises the real Worker/generator contracts with synthetic authority and omits production WAN, CDN and database latency.

| Route | Run | Score | FCP (s) | LCP (s) | CLS | TBT (ms) | Total bytes | Image bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Home | 4 | 76 | 1.54 | 5.88 | 0.014 | 108 | 1,060,783 | 533,461 |
| Home | 5 | 71 | 2.72 | 6.56 | 0.014 | 28 | 1,060,783 | 533,461 |
| Home | 6 | 72 | 2.74 | 6.46 | 0.014 | 32 | 1,060,783 | 533,461 |
| **Home median** | | **72** | **2.72** | **6.46** | **0.014** | **32** | **1,060,783** | **533,461** |
| Shop | 4 | 77 | 2.74 | 5.00 | 0.000 | 65 | 574,677 | 100,874 |
| Shop | 5 | 77 | 2.74 | 5.00 | 0.000 | 66 | 574,677 | 100,874 |
| Shop | 6 | 76 | 2.89 | 5.01 | 0.000 | 63 | 574,677 | 100,874 |
| **Shop median** | | **77** | **2.74** | **5.00** | **0.000** | **65** | **574,677** | **100,874** |
| Product | 4 | 75 | 2.72 | 5.45 | 0.000 | 68 | 1,094,483 | 502,019 |
| Product | 5 | 75 | 2.74 | 5.46 | 0.000 | 41 | 1,094,483 | 502,019 |
| Product | 6 | 75 | 2.74 | 5.47 | 0.000 | 66 | 1,094,483 | 502,019 |
| **Product median** | | **75** | **2.74** | **5.46** | **0.000** | **66** | **1,094,483** | **502,019** |

The simulated results above and the observed loopback timings below use different clocks. Each phase column is a separate median.

| Route | Raw TTFB / discovery / transfer / render (ms) | Raw LCP image request start / end (ms) | Selected LCP image | Encoded transfer |
| --- | --- | --- | --- | ---: |
| Home | 9 / 311 / 19 / 32 | 317 / 346 | 800 px managed hero | 65,157 B |
| Shop | 9 / 242 / 9 / 36 | 251 / 261 | 400 px first card | 24,655 B |
| Product | 8 / 25 / 67 / 206 | 40 / 103 | 800 px signed primary image | 65,157 B |

The Worker bridge's measured document handling includes local synthetic authority and asset reads and compression. Its successful document samples took roughly 3–12 ms. Separate published dashboards or production WAN behavior were outside this rehearsal. The page traces show one LCP image request and zero corresponding original transfers on all nine runs. Browser probes at 1.75× and 3× selected the 800 px and 1200 px Product variants respectively, requested each selected file once and kept the 1500 × 2000 original available. Forcing a missing derivative selected the original in both the full app and the static document with only the boot script. The existing Worker matched current signatures and rejected the tested drift, expiry, unavailability, aliases, filtered URLs and private routes.

The previous compressed Worker sample recorded Shop at 75 with 161 ms TBT. The initial optimized Worker median was 77 with 65 ms TBT and zero CLS. The cold Shop entry transferred 143,150 bytes versus 145,323 before route splitting. Its first optimized trace had an 83 ms simulated entry task and an 82 ms API-associated task versus 101 ms and 136 ms in the previous Worker sample. A same-process pricing check formatted 4,000 identical EGP amounts in 4 ms with formatter reuse versus 150 ms with reconstruction.

**This earlier candidate failed the mobile performance gate.** Home still waited on entry execution, the live hero configuration and image discovery. Shop reduced blocking but still paid the entry, route and catalogue discovery chain before the first card. Product removed the early original transfer and still waited for React and the detail layout. The later operator decision applies to the restored candidate. The media and migration artifacts are ready for the separately authorized release.

### Initial noindex shell and controlled Product comparison

The separate noindex pass rendered the same interactive storefront on all routes. It used responsive delivery in the API and kept the original fallback. These are single-run diagnostics and do not contribute to the authoritative medians.

| Route | Score | FCP (s) | LCP (s) | CLS | TBT (ms) | Total / image bytes | Raw LCP phases (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| Home | 73 | 2.60 | 6.00 | 0.014 | 49 | 1,041,599 / 529,218 | 47 / 346 / 6 / 33 |
| Shop | 78 | 2.58 | 4.95 | 0.000 | 49 | 554,404 / 99,284 | 33 / 197 / 4 / 36 |
| Product | 76 | 2.58 | 5.43 | 0.000 | 39 | 1,068,821 / 496,189 | 4 / 196 / 3 / 283 |

A separate Worker Product control supplied the previous original-only document using the same fixture catalogue and initial optimized client build. It transferred 195,128 bytes for the primary original, compared with 65,157 bytes for the responsive document. It measured 6.04 s LCP, 1.71 s FCP, zero CLS and 100 ms TBT. Its score was 77 on that single run. The faster FCP meant the overall score was higher even with the heavier image and slower LCP. The responsive Product measured 5.45–5.47 s LCP and transferred about 130 KB less image data.

In responsive Worker Product runs the largest pre-paint layout was 33–40 ms in the browser's rendering task, without the former sticky-form JavaScript stack. The raw hero image still finished over 200 ms before paint. Shop's longest early layouts were about 19–20 ms. The remaining issue is discovery and rendering through the entry and lazy route work. Home run 6 showed a 55 ms layout inside the 75 ms browser task that preceded the hero request. These are raw loopback traces, separate from Lighthouse's simulated timings. Raw Chrome trace files, DevTools logs, per-run build metadata, the actual request evidence and the route breakdowns are under `local-data/v12-final-preparation/`.
