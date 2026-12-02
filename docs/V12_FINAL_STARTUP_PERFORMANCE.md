# Tap & Wrap v12 final startup performance

## Scope

The starting 227-path inventory matched all 223 saved SHA-256 values. This pass keeps the existing Worker authority, responsive Product document, storefront designs and migration artifacts. The 4,139 originals and 7,919 offline-generated derivatives were reused. Their local manifest is `07589f208eda715444d541ba4d9177bd2e9e39deae5eb0ac6828f37271d987fb`. The previous 17/17 disposable migration rehearsal remains the migration evidence.

## Startup diagnosis

The final-preparation Shop runs 7–9 had raw FCP of 96, 100 and 124 ms and simulated FCP of 1.71, 2.73 and 2.77 s. Both of the first two raw paints used the branded opening. The four common render-blocking resources were the same, including the 31.4 KB compiled stylesheet. Lighthouse attributed 920, 1,209 and 1,218 ms of simulated blocking duration to that stylesheet in the three runs. The raw entry, API and CSS requests were already parallel. Raw layout increased from 19–20 ms to 24 ms in the slow Shop run, and Lighthouse attributed long tasks of 142 ms to its API chunk and 138 and 95 ms to its entry. The 80-point run benefited from the faster simulated FCP even with a slower LCP and higher TBT than the 77-point run. Home and Product likewise had comparable real early paint times across runs while simulated FCP varied. These observations identify shared network scheduling, style and startup work without treating simulated differences as locally measured delays.

The early opening and static-document recovery path remain in place. The authoritative static Product body uses a different layout and carries publication-bound commerce content. Showing it during interactive boot would require a visual and freshness contract that the present handoff does not have. The React boot tests continue to exercise delayed API and missing-app behavior.

## Startup changes

- Boot starts one credential-free public read for Home, bare Shop, or an unfiltered Product path. The app consumes it once through the existing query, using the exact Axios URL, same document history and an abort signal. Unknown, private and filtered URLs use the existing path. A failed read falls through to the normal client request. Vite generates the bare Shop query from the same normalizer and list defaults as React.
- Home discovers current managed artwork while the app loads and leaves catalogue fallback until site content settles. The same breakpoint and current approved source are used by the image component. Shop and Product request only the generated JavaScript chunk needed by their route ahead of React mounting.
- The benchmark gate checks source, emitted build assets, media and report identities. The measurement report itself can receive its final results after the frozen build. Every other release-path hash must match the recorded benchmark inventory.

## Local mobile results

Final Worker runs used Lighthouse 12.8.2, Chrome 158.0.8127.37, clean profiles, default simulated mobile throttling, the compressed local Worker topology and the same media inventory as final preparation. No other build, browser suite or media job ran during the audits.

| Route | Run | Score | FCP (s) | LCP (s) | Speed Index (s) | CLS | TBT (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Home | 2 | 78 | 1.53 | 5.58 | 3.39 | 0.014 | 31 |
| Home | 3 | 74 | 2.72 | 5.43 | 3.70 | 0.014 | 31 |
| Home | 4 | 73 | 2.89 | 5.80 | 3.50 | 0.014 | 25 |
| **Home median** | | **74** | **2.72** | **5.58** | **3.50** | **0.014** | **31** |
| Shop | 2 | 77 | 2.73 | 5.02 | 2.73 | 0.000 | 57 |
| Shop | 3 | 79 | 2.74 | 4.66 | 2.74 | 0.000 | 44 |
| Shop | 4 | 77 | 2.72 | 4.94 | 2.72 | 0.000 | 66 |
| **Shop median** | | **77** | **2.73** | **4.94** | **2.73** | **0.000** | **57** |
| Product | 2 | 77 | 2.28 | 5.45 | 2.28 | 0.000 | 40 |
| Product | 3 | 75 | 2.59 | 5.66 | 2.59 | 0.000 | 69 |
| Product | 4 | 75 | 2.74 | 5.61 | 2.74 | 0.000 | 48 |
| **Product median** | | **75** | **2.59** | **5.61** | **2.59** | **0.000** | **48** |

| Route | Median raw TTFB / discovery / transfer / render (ms) | Raw API request start, previous → final (ms) | Raw route chunk start, previous → final (ms) | Final total / image bytes |
| --- | --- | --- | --- | --- |
| Home | 9 / 100 / 35 / 236 | 321 → 83 | Included in entry | 1,063,147 / 533,461 |
| Shop | 9 / 234 / 10 / 46 | 240 → 78 | 185 → 78 | 577,039 / 100,874 |
| Product | 9 / 29 / 71 / 210 | 199 → 54 | 147 → 53 | 1,096,865 / 502,019 |

The focused startup-read-only comparison measured Home 73, Shop 78 and Product 75. Its Shop and Product route chunks started at 177 ms and 157 ms. With the final hints, those medians were 78 ms and 53 ms. The final candidate downloaded the selected primary image once per route on all nine runs (65,157 B Home and Product, 24,655 B Shop). None fetched the corresponding original. Home median simulated LCP fell from 6.43 s to 5.58 s and Shop fell from 5.11 s to 4.94 s. Product median LCP rose from 5.47 s to 5.61 s. Earlier Product data and code availability yielded no observed Product score benefit.

**The gate remains open on all three routes.** The improvement stops before rendering. Home previously spent 379 ms discovering the hero and now spends 100 ms there, but spent another 236 ms after transfer before the final hero paint. The representative Home trace still spent 53 ms in initial layout. Shop's first request and chunk finish early, but the image still waits roughly another 140 ms after the median data response. Its typical simulated FCP is 2.73 s. Product run 3 received the media by 113 ms, decoded at 264 ms, resumed a timer at 500 ms and painted the candidate at 564 ms. The main thread had no task longer than 1 ms from 295 to 500 ms. That pause is consistent with the installed React Suspense fallback timing. The trace does not attribute the timer conclusively. Later layout accounted for about 36 ms of that run. Load order alone has reached its measured limit here. A future pass would need measured work on initial CSS and rendering or the Product reveal schedule. These results do not establish a need to replace the framework or modify the ribbon.

### Noindex shell control

The separate production shell rendered all three routes with the same local catalogue and responsive identities. It is outside the gate.

| Route | Score | FCP / LCP / Speed Index (s) | CLS | TBT (ms) | Raw LCP phases (ms) | Total / image bytes |
| --- | ---: | --- | ---: | ---: | --- | --- |
| Home | 74 | 2.58 / 5.91 / 3.53 | 0.014 | 30 | 10 / 40 / 8 / 257 | 1,043,987 / 529,218 |
| Shop | 78 | 2.58 / 4.85 / 2.58 | 0.000 | 35 | 29 / 219 / 3 / 46 | 556,790 / 99,284 |
| Product | 76 | 2.64 / 5.27 / 2.64 | 0.000 | 40 | 4 / 201 / 3 / 275 | 1,071,210 / 496,189 |

## Verification and release evidence

- The final bootstrap, layout and interaction spec passed 19/19. The wider focused run passed 49/50 before the Strict Mode adoption fix. Its only failing case was duplicate Home data adoption, which passed in the final 19-case run. That wider run also covered SEO boot and authority drift, managed artwork and fallback, Shop filters and history, ribbon and reduced motion, personalization, owner separation, checkout and availability gates.
- Client ESLint, production-mode Vite and SEO preview builds, and all 91 SEO tests passed. The separate production probe fetched one Product read, one route chunk and one selected image at each tested DPR. It restored the original on derivative failure in the app and without the React entry. The local Worker fixture also passed its nine authority and routing checks.
- This pass changed no server or shared module, so no backend test or migration rehearsal was repeated. The previous focused backend evidence still applies to this pass. The final integrated reacceptance from the previous runbook remains pending for the combined release candidate.
- The final release is 231 paths, with 57 additions, 170 modifications, four deletions and all 95 exclusions. The 227 non-deleted files are in `local-data/v12-final-startup/candidate-source-hashes.txt`. The Git index remains empty at `59651b89590b4bf664d221e6e7486c62581042a4` on `feature/v12-storefront`.

Application paths changed in this pass are `client/public/boot-appearance.js`, `client/src/pages/HomePage.jsx`, `client/src/services/api.js`, `client/src/services/catalog.js`, `client/src/services/public-route-queries.js`, `client/src/services/website.js`, `client/src/utils/catalog.js`, and `client/vite.config.js`. The added browser cases are in `client/e2e/v12-performance-hardening.spec.js`. Release paths updated here are this report, `docs/V12_FINAL_RELEASE_PREPARATION.md`, `docs/V12_FINAL_RELEASE_RUNBOOK.md`, and `docs/V12_RELEASE_PATHS.json`.

Keep `local-data/v12-final-startup/lighthouse-worker/` rounds 2–4, `lighthouse-final/` round 2, and `performance-summary.json` with the traces. The production probe is in `media-reuse.json`. The Worker report directory contains the frozen source inventory, emitted-asset inventory, build receipt and per-report sidecars. Use the separate final path inventory for release acceptance. The gate verifies their common source, generated media and report SHA-256 values before checking any scores. The real evidence stopped on all three sub-80 medians. The negative controls rejected an altered report and a different frozen source inventory. See `gate-validation.txt`.

Use a fresh result tag to reproduce the Worker matrix from the project root. After a passing matrix, use the [fail-fast operator command sequence](V12_FINAL_RELEASE_PREPARATION.md#final-operator-reacceptance) with the new evidence directory and first round, then the [direct-to-main runbook](V12_FINAL_RELEASE_RUNBOOK.md#production-cutover-entry-gate). Neither the integrated reacceptance nor the production procedure ran in this pass.

```powershell
$env:TW_QA_RESULTS_TAG = (Get-Date -Format 'yyyyMMdd-HHmmss-fff')
$env:TW_QA_FIRST_ROUND = '1'
$env:TW_QA_ROUNDS = '3'
node local-data/v12-final-startup/compare.mjs worker
if ($LASTEXITCODE -ne 0) { throw 'Worker matrix failed' }
Remove-Item Env:TW_QA_RESULTS_TAG,Env:TW_QA_FIRST_ROUND,Env:TW_QA_ROUNDS
```
