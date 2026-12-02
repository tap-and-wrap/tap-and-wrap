# Tap & Wrap v12 critical rendering performance

## Starting snapshot

The branch was `feature/v12-storefront` at `59651b89590b4bf664d221e6e7486c62581042a4` with an empty index. All 216 hashes in the previous candidate inventory matched before work. The earlier acceptance, visual reports, responsive pilot and Lighthouse results remain in their original locations. New local artifacts are under ignored `local-data/v12-critical-rendering/`.

## What the traces show

On the noindex preview, the browser parses the base HTML, fetches the entry script and common CSS, then starts the public site-content request, the session verification and tracking configuration. Cart initialization follows the verified guest response. The public catalogue requests do not depend on the session response. Home is in the entry build and the managed hero comes from site-content. Featured catalogue data covers the fallback and lower merchandising. Shop and Product load their route modules before their page queries can start. On Shop, the product list, facets, occasions and categories proceed independently once that module mounts. Product also loads a route stylesheet.

The earlier three raw Lighthouse JSON reports attribute Shop's 236/46/256 ms TBT variability to main-entry and API-associated tasks. The entry-script tasks at simulated times around 3.9–4.3 s included 173/92/158 ms peaks in those three reports. API-associated tasks reached 84/54/88 ms. Script evaluation was 647/344/673 ms and style/layout 359/225/394 ms. The previous harness saved Lighthouse JSON only, so the original runs lack raw Chrome stacks. New baseline Chrome traces confirmed the mechanisms. Shop run 1 had a 41 ms entry-script FunctionCall task, a 34 ms layout task and a 28 ms pre-paint layout/paint task. Its measured loopback LCP was 476 ms. Shop run 2's largest early tasks were 26 ms layout and 20 ms script, with a 293 ms measured LCP. These raw trace timings and the Lighthouse simulated metrics use different clocks. Chrome's image response for the earlier Shop LCP was about 2–3 ms on loopback. The image transfer size is already small and the measured dependency chain still matters under default mobile throttling.

Lighthouse attributed these candidates to the managed Home hero, the first Shop card and the Product main gallery image. Home and Product normally selected `7b62ae17077c0923f0c0b0abe03661734af8875cd85a8bc9b694ac52ea840672-800.webp`. Shop selected `131853ee7eda21a2a8dc62f8194a9ecbcee25318883d42d02ab0e263d8042c27-400.webp`. The report files contain the full local URLs, initiator chains and trace events.

## Production document delivery, exercised locally

The ignored TLS fixture invokes the checked-in Worker handler and SEO generator. The browser resolves only `tapwrap.fixture.test` to loopback. Its disposable publication uses exact fixture asset hashes and synthetic catalogue revisions, and an isolated authority computes the signatures from the fixture records. The 85 Signature Box and 56 Other Gift API dataset and image identities are shared with the noindex preview. The static document uses a bounded reviewed synthetic subset. Its Home contains four approved fixture cards and Shop seven. The published Product document exposes its primary original eagerly as an HTML image. Home and Shop use lazy catalogue artwork in static HTML, with the managed Home hero absent from that HTML. The app moves static content to its branded boot fallback and replaces it when React supplies the page. The HTML has no checked-in response path that validates the current responsive variant of a live managed hero, sorted first Shop card or Product image.

The first local Worker run exposed a harness transport discrepancy. Vite preview gzips scripts and styles while the initial Node bridge forwarded raw bytes. The comparable Worker replay added gzip for HTML, CSS and JS within the ignored bridge. TLS, the local asset binding, synthetic authority and the local fixture's lack of cloud edge latency still limit comparability. The fixture uses enforce-mode CSP and synthetic same-origin delivery. Its synthetic publication was never published. Its responsive-image objects stay local and no production verification receipt was made.

The Product HTML causes an early original-image request. Chrome can reuse that cached original during React's responsive handoff, which undercuts the intended byte saving for that load. Home and Shop still discover the actual LCP image from the live app. No unconditional merchant resource hints were added. The Worker, publication signature checks, SPA noindex/outage behavior, and API authority implementation remain as before.

## Implemented corrections

- The initial Shop and canonical Product entries attach a React Query observer outside the lazy route boundary. The observer and the route use the same query options and cache. Shop normalization is shared, including collection defaults, legacy category resolution, integer price checks, explicit pages and sorting. SPA search submission remains on the existing user-action path. The observer unmounts on navigation away, allowing an unused request to abort. Neither initial data nor image URLs are added to private routes or HTML.
- The header, drawer, footer, boot shell and static header use one lossless display copy with the original URL as the fallback and high-density option. The source file on disk decodes to 1200 × 400 with alpha and contains 166,868 bytes. The 640 px copy is 45,312 bytes. The local resize-to-WebP round trip showed zero composite pixel error and zero alpha error against the Lanczos resize. Layout attributes, official branding, original file, email logo and structured-data URL stay intact. The normal mobile waterfall transferred 45,580 bytes for the display logo versus 167,138 bytes for the source, with no duplicate original download.
- Product traces from the first candidate identified a 45–51 ms forced layout beneath the first testimonial-carousel `scrollLeft`, `clientWidth` and `scrollWidth` reads. The existing ResizeObserver already reports the initial geometry after layout. It now owns that first measurement, with the same scroll and resize behavior thereafter.
- Font files, shaping and service/HEIC behavior remain unchanged. The Arabic font is needed by the existing Arabic text. No font or ribbon change is included.

## Changed paths and integrity

- `client/src/services/public-route-queries.js`, `client/src/App.jsx`, `client/src/pages/ShopPage.jsx`, `client/src/pages/ProductPage.jsx` share and start the public queries.
- `client/public/tap-wrap-logo-display.webp`, `client/index.html`, `client/src/components/Header.jsx`, `client/src/components/Footer.jsx`, `client/scripts/seo/generator.js` deliver the same logo across boot and interactive surfaces.
- `client/src/components/CustomerWords.jsx` removes the initial forced testimonial layout on Product.
- `client/e2e/v12-performance-hardening.spec.js` tests cold exact requests, deduplication and cancellation while a route module is gated, alongside the established layout and purchase checks.
- `docs/V12_CRITICAL_RENDERING_PERFORMANCE.md`, `docs/V12_FINAL_RELEASE_RUNBOOK.md`, `docs/V12_RELEASE_PATHS.json` record the handoff and exact scope.

The manifest contains 224 paths with 55 additions, 165 modifications, four deletions and 95 exclusions. The current candidate has 220 non-deleted paths in ignored `local-data/v12-critical-rendering/candidate-source-hashes.txt`. Of the 216 hashes checked against the previous candidate, 206 remain identical and ten are intentional edits. The Git index remains empty. The original photo tree, backend, shared schema and Worker are unchanged.

## Reacceptance and release gates

Keep the previous backend and backend syntax checkpoint. Renew the default browser, connected browser and specialized frontend checkpoints for the changed client entry, document generation and storefront images. Use the exact isolated commands and unique result paths under [the previous reacceptance plan](V12_PERFORMANCE_HARDENING.md#dependency-based-reacceptance). Rerun the three mobile performance routes with the final authoritative document/media topology before allowing release. Preserve the existing performance gate of 80 on each route.

Full derivative generation, independently authorized public R2 upload/readback and verified digest activation remain pending under [runbook section 2](V12_FINAL_RELEASE_RUNBOOK.md#2-responsive-public-media). Migration rehearsal and review remain under sections 3–5. No database access, upload, live publication or deployment occurred here.

## Comparative measurements

Lighthouse 12.8.2 and Chrome 158.0.8127.37 used clean profiles, default simulated mobile throttling, locally isolated networking and production-mode builds. Final noindex runs are 4–6. Runs 1–3 captured the logo and query changes before the Product testimonial measurement change. All nine final mobile scores are shown below. Raw JSON, Chrome traces and DevTools logs are in `lighthouse-final/`. The LCP phases and request timestamps below are from the real navigation trace in milliseconds. Simulated FCP/LCP and TBT are the scoring metrics and do not share that clock.

| Route | Run | Score | FCP (s) | LCP (s) | CLS | TBT (ms) | Total bytes | Image bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Home | 4 | 75 | 1.75 | 6.00 | 0.000 | 116 | 1,033,868 | 529,218 |
| Home | 5 | 73 | 2.61 | 5.97 | 0.014 | 86 | 1,033,868 | 529,218 |
| Home | 6 | 73 | 2.59 | 5.96 | 0.014 | 79 | 1,033,868 | 529,218 |
| **Home** | **Median** | **73** | **2.59** | **5.97** | **0.014** | **86** | **1,033,868** | **529,218** |
| Shop | 4 | 75 | 2.59 | 4.87 | 0.000 | 205 | 532,295 | 99,284 |
| Shop | 5 | 75 | 2.61 | 4.90 | 0.000 | 199 | 532,295 | 99,284 |
| Shop | 6 | 74 | 2.61 | 4.92 | 0.000 | 224 | 532,295 | 99,284 |
| **Shop** | **Median** | **75** | **2.61** | **4.90** | **0.000** | **205** | **532,295** | **99,284** |
| Product | 4 | 77 | 2.60 | 5.14 | 0.000 | 66 | 1,067,185 | 496,189 |
| Product | 5 | 76 | 2.61 | 5.21 | 0.000 | 98 | 1,067,185 | 496,189 |
| Product | 6 | 76 | 2.59 | 5.14 | 0.000 | 137 | 1,067,185 | 496,189 |
| **Product** | **Median** | **76** | **2.60** | **5.14** | **0.000** | **98** | **1,067,185** | **496,189** |

| Route | Prior median LCP / score | Prior median phases (ms) | Final median phases (ms) | Final median LCP request start / end (ms) |
| --- | --- | --- | --- | --- |
| Home | 6.55 s / 72 | 7 / 392 / 4 / 38 | 6 / 426 / 3 / 61 | 430 / 433 |
| Shop | 5.62 s / 71 | 7 / 413 / 3 / 45 | 7 / 309 / 4 / 59 | 345 / 350 |
| Product | 6.63 s / 73 | 7 / 548 / 3 / 27 | 6 / 362 / 4 / 232 | 367 / 371 |

Phases in order are TTFB, resource load delay, resource load duration and element render delay. Columns are medians computed independently. The direct baseline replay measured 72/76/75, including a faster Shop environment than the prior published median. In those same-stage Shop baselines the query started 81–121 ms after the module finished, with a median gap of 85 ms. The final gap was 50–53 ms. On Product it fell from 144 ms to 52–72 ms. The separately held module tests establish overlapping execution when that resource is slow, even though the local module transfer usually completed first on loopback. Each measured route issued only one successful matching product/list request.

The first logo/query combination reached medians 73/75/74. Product's median LCP then dropped from 5.97 s to 5.14 s after handing the initial testimonial measurement to ResizeObserver. The final Product traces no longer show the testimonial geometry read as the forced-layout caller. The first large layout still costs about 45–55 ms in runs 4–6. Runs 5 and 6 attribute it to the sticky-form geometry read in the Product route chunk. Its image was already available, so Product now exposes substantial element render delay. The initial Shop layout and entry script continue to compete on the main thread.

The ribbon probe used Chrome local navigation at 412 × 823 with fixed CPU throttling and the normal first-visit and previously-seen states. The hero paint entries were 1.93/1.72/1.84 s with the overlay and 2.10/1.92/2.29 s after it had been seen. The first-visit overlay DOM nodes were removed by 3.18–3.33 s. This probe separates browser paint reporting from the animation's lifetime and provides no measured basis for changing the approved ribbon. All scored Lighthouse runs used the normal first-visit state.

**Release remains on hold.** Every final noindex score was below 80. The next bounded comparison should exercise the authorized document and asset topology with the same current responsive image used by the first document and React. Verify current merchant media authority and browser reuse before promoting a resource hint. Isolate Shop entry evaluation and Product's initial sticky measurement against the first completed layout in those traces. Keep the sticky behavior and prior responsive-media gains intact.

### Worker A/B and local contract evidence

| Route | Gzipped Worker baseline score / LCP | Final Worker score / LCP | Final FCP (s) | Final CLS | Final TBT (ms) | Final bytes total / images | Final raw LCP phases (ms) |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- |
| Home | 73 / 6.06 s | 71 / 5.98 s | 2.79 | 0.0001 | 115 | 1,051,977 / 533,461 | 27 / 485 / 8 / 50 |
| Shop | 73 / 5.68 s | 75 / 5.09 s | 2.75 | 0.000 | 161 | 549,946 / 100,874 | 11 / 334 / 19 / 45 |
| Product | 70 / 7.52 s | 73 / 6.03 s | 2.78 | 0.000 | 96 | 1,222,024 / 631,990 | 17 / 35 / 149 / 326 |

The Worker records are one probe per condition. Round 2 is the gzip-corrected baseline, round 3 adds the logo and query changes and round 4 includes all final code. They are separate from the noindex medians. The final Worker Home and Shop requests found their responsive LCP URLs at 511 and 344 ms. The Product original started at 69 ms, finished at 199 ms and transferred 195,128 bytes. There was no transfer of the corresponding 800 px derivative in that trace. Compare the noindex Product's 64,627-byte derivative. This shows the actual penalty of downloading and reusing the HTML original in the local Worker flow without an exact current responsive hint. There were no exact duplicate requests for that primary image.

The unchanged Worker passed nine isolated cases for filtered Shop, changed product signature, unknown product, canonical alias redirect, withdrawal, private cart, authority outage on Shop and Product, and expiry. See `worker-fail-closed.json`. The font transfer evidence showed the 124,009-byte Noto Kufi Arabic request on Home and Product alongside rendered Arabic testimonials. Shop loaded only the Latin UI and display fonts. There was no initial Arabic-font request to remove from Shop.

Replay from the repository root with unused run numbers and the existing ignored fixture. Preserve any previously captured files.

```powershell
$env:TW_QA_FIRST_ROUND = '7'
node local-data/v12-critical-rendering/compare.mjs final
if ($LASTEXITCODE -ne 0) { throw 'Noindex benchmark failed' }
node local-data/v12-critical-rendering/compare.mjs worker
if ($LASTEXITCODE -ne 0) { throw 'Worker comparison failed' }
Remove-Item Env:TW_QA_FIRST_ROUND
```

## Verification commands

From `client`, with the repository's guarded local fixture runners:

```powershell
$out = '../local-data/v12-critical-rendering'
npm.cmd test -- v12-performance-hardening.spec.js --workers=1 --output "$out/browser-final-hardening" --trace retain-on-failure
npm.cmd test -- batch2-shop.spec.js catalog-browser.spec.js batch3-seo.spec.js v12-gifting.spec.js v12-stage2.spec.js batch2-storefront.spec.js tracking.spec.js stage-a.spec.js ribbon-opening.spec.js storefront-next.spec.js --workers=2 --output "$out/browser-final-related" --trace retain-on-failure
npm.cmd run test:contracts -- 'operations-contracts\.spec\.js$'
npm.cmd run lint
npm.cmd run test:seo
```

The guarded benchmark launcher compiled the production Vite bundle and generated SEO output for each mode. From the root, `node --check client/src/services/public-route-queries.js`, `node --check client/e2e/v12-performance-hardening.spec.js` and `git -c core.safecrlf=false diff --check` cover syntax and whitespace. Run `node local-data/v12-critical-rendering/verify-scope.mjs` to verify the exact approved scope and produce the current source hash inventory.

The clean hardening replay passed 16/16. Its first attempt recorded 15/16 when the dev server applied a testimonial component hot update during the 440 px sticky test. The complete clean run passed for the same test without changing its assertions.

The final related browser suite passed **101/101**, including Shop history and filtering, signed-out/admin isolation, SEO boot and authority loss, the logo and gallery, tracking semantics, and the testimonial keyboard/touch controls. The targeted connected operations spec passed **5/5** with the guarded local API and disposable database. ESLint passed and the full SEO generator and Worker suite passed **90/90**. The full twelve-stage acceptance sequence was left for dependency-based reacceptance. Previous archived evidence and fixed-name browser screenshots were preserved.
