# Tap & Wrap v12 rendering bottleneck resolution

## Starting point and scope

The 231-path startup candidate matched all 227 saved source hashes. The responsive media inventory and 17-check migration rehearsal remain the existing evidence. The branch is `feature/v12-storefront` at `59651b89590b4bf664d221e6e7486c62581042a4`. All experiments used local fixtures.

## Product reveal

Both installed React packages are 19.3.0. The App route boundary showed a Suspense loading shell before the browser could link the Product module and its stylesheet. The Product query normally received its one adopted response before that module finished. Boot appearance revealed the loading shell as intended.

The diagnostic kept the same stylesheet delay on both builds. It marked the public response and JSON, stylesheet load, module evaluation, fallback and Product commits, image decoding and paint. The two delayed controls committed the shell at 151 and 157 ms. The Product module evaluated at 334 and 339 ms. The timer fired at 452 and 458 ms, 301 ms after the shell committed in both cases. Product committed at 455 and 461 ms and painted at 508 and 512 ms. The timer stack came from the React DOM scheduler. Its deadline matches the installed retry path that schedules a commit at `globalMostRecentFallbackTime + 300`. This reproduced the previous concern under a controlled delay. The undelayed control also showed that a fast route can commit before a scheduled retry fires.

The experimental Product loader rendered the existing shell while the initial route import resolved. The resolved route mounted through React normally. The two delayed comparison runs committed 11–12 ms after module evaluation, down from 121–122 ms, and painted at 444 and 428 ms. No matching retry timer fired. The uninstrumented Lighthouse pair observed 522 → 352 ms raw LCP and 423 → 229 ms element render delay. Its simulated LCP went from 5.60 to 6.59 s, with simulated FCP changing from 2.72 to 1.68 s and scores of 75 and 76. That pair establishes the reduction in raw scheduling delay. The undelayed diagnostic committed at 297 ms with the loader and 260 ms in the control.

The three-run loader build failed verification. Home scored 78, 72 and 73, Shop 77, 78 and 78, and Product 75, 71 and 72. Product captures two and three each made two full HTTP 200 transfers of the 65,157 B primary derivative. The first was parser-initiated and the second was script-initiated. Neither came from disk cache or a service worker. The standalone reuse probe passed. The network audit also found the same repeat in the earlier paired loader capture on review. The loader has been reverted. The existing lazy route and Suspense path are the selected runtime. Loader data and traces remain in `local-data/v12-rendering/lighthouse-worker-final/` and `lighthouse-final-final/`.

The earlier Product bootstrap remains because data arrived before module evaluation in these probes and the established baseline reused the response. Removing either early input would exercise a different bottleneck. Responsive image discovery remains under the existing Worker authority. The new cancellation test covers leaving a direct Product visit while its module and public request are pending.

## CSS and layout experiments

The original entry stylesheet was 160,805 source characters and transferred 31,449 B in the paired control. A selector inventory identified 37,858 characters touching admin or owner selectors, 9,128 touching checkout or order selectors, 1,391 touching builder or engraving selectors and 1,336 touching information selectors. These categories describe selectors, and shared rules limit safe route splitting. The CSS experiment loaded `admin.css` and the v11 admin rules with the admin authorization component. The entry CSS transfer fell to 26,671 B, plus a separate admin load. Home scored 79 → 78 and Shop 78 → 78. Shop's simulated stylesheet blocking fell from 1,065 to 910 ms, but its FCP moved only from 2.60 to 2.59 s. The CSS split was reverted to preserve the existing cascade and avoid a new admin loading dependency for this benefit.

The isolated containment comparison targeted offscreen Home reviews and help and Product recommendations and testimonials. In the follow-up on the original stylesheet, Home spent 62–67 ms in layout before the selected paint was observed, falling to 60–62 ms with containment. Product went from 62–66 ms to 41–42 ms. Two baseline initial paints matched roughly 29,678 and 31,696 of 160,805 entry CSS characters for Home and Product. Initial scroll height shrank 262 px on Home and 691 px on Product. The estimated space could interfere with history restoration and shift content as the sections became visible, so the experiment was discarded. The probe measured initial geometry only.

## Architecture decision

The selected runtime is byte-identical to the startup candidate. Chromium can reach the Product paint earlier when the retry is bypassed, but the tested bypass changes the document-to-app handoff in a way that can repeat the dominant transfer. Moving the tested admin styles reduced CSS bytes without a clear total paint or score gain. Rendering containment reduced Product layout in the probe at the cost of unstable initial document geometry.

Selective SSR is a realistic way to avoid depending on React route initialization for the first meaningful paint. Hydrating the same responsive image and adjacent public markup would preserve the DOM resource through handoff. Server output would need critical above-the-fold styling and trusted data available without significantly increasing TTFB. Product would need publication and price/availability freshness guarantees. Shop would need the same normalized URL, filters and pagination. Home would need managed artwork freshness. Private and transactional state should continue to initialize through the client. This is a separate effort covering a server-render build, request caching and invalidation, CSP, hydration equivalence and regression coverage for authority outages, media changes, focus, history, mobile layout and checkout. The measured results do not predict an 80-point score for that architecture.

## Reacceptance

The operator subsequently accepted the recorded local scores for the exact restored runtime. The measurements below failed the former 80-point gate. The [final integrated command sequence](V12_FINAL_RELEASE_PREPARATION.md#final-operator-reacceptance) verifies these particular reports and the documented release-only differences before running the suites. The [direct-to-main procedure](V12_FINAL_RELEASE_RUNBOOK.md#production-cutover-entry-gate) retains its technical prerequisites.

## Restored candidate evidence

**The historical 80-point gate failed for Home, Shop and Product.** The scored runs used Chrome 158.0.8127.37, Lighthouse 12.8.2, the same local Worker authority, fresh profiles and the verified media inventory. Timed audits ran separately from the browser suites and diagnostic instrumentation. The decision above accepts the known limitations for this candidate only.

| Route | Run | Score | FCP (s) | LCP (s) | Speed Index (s) | CLS | TBT (ms) | Raw paint (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Home | 1 | 73 | 2.90 | 5.56 | 3.62 | 0.014 | 42 | 421 |
| Home | 2 | 74 | 2.73 | 5.62 | 3.57 | 0.014 | 35 | 333 |
| Home | 3 | 77 | 2.28 | 5.37 | 3.48 | 0.014 | 42 | 383 |
| **Home median** | | **74** | **2.73** | **5.56** | **3.57** | **0.014** | **42** | **383** |
| Shop | 1 | 77 | 2.74 | 4.85 | 2.74 | 0.000 | 93 | 263 |
| Shop | 2 | 76 | 2.74 | 4.89 | 2.74 | 0.000 | 154 | 313 |
| Shop | 3 | 78 | 2.73 | 4.81 | 2.73 | 0.000 | 73 | 249 |
| **Shop median** | | **77** | **2.74** | **4.85** | **2.74** | **0.000** | **93** | **263** |
| Product | 1 | 75 | 2.74 | 5.60 | 2.74 | 0.000 | 44 | 546 |
| Product | 2 | 75 | 2.73 | 5.60 | 2.73 | 0.000 | 62 | 301 |
| Product | 3 | 74 | 2.89 | 5.61 | 2.89 | 0.000 | 46 | 492 |
| **Product median** | | **75** | **2.74** | **5.60** | **2.74** | **0.000** | **46** | **492** |

| Route | Median raw public read / route chunk / LCP image start–end (ms) | Median raw TTFB / discovery / transfer / render (ms) | Styles / JS / images transferred (B) |
| --- | --- | --- | --- |
| Home | 39–63 / entry / 76–93 | 9 / 69 / 14 / 266 | 35,490 / 214,646 / 533,461 |
| Shop | 37–67 / 36–91 / 212–222 | 9 / 203 / 10 / 39 | 35,490 / 223,580 / 100,874 |
| Product | 35–62 / 34–87 / 30–80 | 7 / 14 / 60 / 416 | 39,574 / 303,133 / 502,019 |

All nine restored Worker runs made one transfer for the selected derivative and zero transfers for its corresponding original. The separate production image probes used one Product query, one route chunk and one selected derivative at both tested DPRs. Forced derivative failure restored the decoded original with React and in the static document. The noindex preview also rendered every route and made one selected image transfer per run. These scores are outside the Worker gate.

| Noindex route | Score | FCP / LCP / Speed Index (s) | CLS | TBT (ms) |
| --- | ---: | --- | ---: | ---: |
| Home | 77 | 2.57 / 5.08 / 3.52 | 0.014 | 39 |
| Shop | 78 | 2.58 / 4.92 / 2.58 | 0.000 | 77 |
| Product | 78 | 2.58 / 4.97 / 2.58 | 0.000 | 43 |

Final verification passed 71 focused browser cases, three production builder cases, client ESLint, the production build and 91 SEO tests. The final runtime matches the starting inventory. The release manifest contains 232 paths with 58 additions, 170 modifications, four deletions and 95 exclusions. All 228 non-deleted hashes are recorded in `local-data/v12-rendering/candidate-source-hashes.txt`. The index is empty. The earlier backend and migration evidence still applies. The twelve-stage integrated acceptance and production procedure remain pending.

The bound results are in `lighthouse-worker-restored/` and `lighthouse-final-restored/` beneath `local-data/v12-rendering/`. `performance-summary-restored.json` includes per-run request timing, transfer totals and Lighthouse long tasks. `reveal-control.json`, `reveal-resolved-product.json` and `layout-probe-final.json` contain the diagnostic timings. `media-reuse.json` contains the restored production probe. The final files bind the reports to both build and responsive media digests.
