# Animated homepage hero preview

From `client/`, start the existing Vite dev server on loopback:

```powershell
npm.cmd run dev -- --host 127.0.0.1
```

- [Animated homepage](http://127.0.0.1:5173/?previewHero=animated)
- [Managed homepage](http://127.0.0.1:5173/)
- [Animated homepage with the ribbon intro replayed](http://127.0.0.1:5173/?previewHero=animated&previewRibbon=1)

The campaign is a frontend-only loopback preview. A regular production build omits the campaign app chunk. For a local production-build measurement, set `VITE_ANIMATED_HERO_PREVIEW=true` at build time and open the same query on a loopback preview server. Use the project's isolated browser fixtures for catalog and website content during measurements. The preview query leaves product links and the original homepage route intact.

The animated artwork and controls work without an API. The managed hero uses its normal local fallback when site content is unavailable. Live managed content and the other storefront sections require the existing authorized API configuration.

## Approved artwork refinement

The animated section now shares the header's full width. The sections below it retain their studio width. Two filled, scene-colored buttons with centered labels open the Signature Boxes collection and the existing Gift Box Builder route. The product name links to its canonical product page. The progress rail is visual only. Previous and next support pointer and keyboard activation, and autoplay starts a fresh cycle after manual navigation. With reduced motion, the progress display is static and the previous and next buttons remain available.

Removing the manual playback control leaves visitors without an on-page way to stop continuous motion and auto-advancing content. The existing reduced-motion preference and automatic offscreen or background-tab suspension do not replace a user control for WCAG 2.2 Success Criterion 2.2.2 (Level A). The autoplaying preview has an accessibility conformance gap. [W3C guidance on Pause, Stop, Hide](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html)

The [final controls contact sheet](../local-data/animated-hero-qa/test-results/final-minor/comparison.png) shows the three scenes at 1440px and 390px with reduced motion active for consistent framing. All six captures match the prior captures' dimensions.

Final controls verification passed 24 focused browser tests, the production build, and lint with the existing `OccasionTiles.jsx` warning.

The loopback preview discovers the first responsive product from the document head. Its opt-in production bundle also discovers the preview module and its stylesheet early. Later product images still wait for carousel playback or navigation. The normal production build excludes these preview hints and the animated app chunk.

| Cold Edge median | Initial desktop | Refined desktop | Initial mobile | Refined mobile |
| --- | ---: | ---: | ---: | ---: |
| LCP | 524 ms | 396 ms | 5,032 ms | 3,748 ms |
| FCP | 80 ms | 88 ms | 1,168 ms | 1,176 ms |
| CLS | 0.0008 | 0.0008 | 0.0026 | 0.0043 |
| p95 ambient frame interval | 16.7 ms | 16.7 ms | 16.7 ms | 16.7 ms |
| First-scene image transfer | 285,522 B | 285,522 B | 255,298 B | 255,298 B |

The heart-box image remains the mobile LCP element. The same-device baseline waterfall discovered it at 3,449 ms. In the refined runs, median discovery was 212 ms and median transfer completion was 2,470 ms. The preview chunk started at 214 ms, compared with 2,405 ms in the baseline trace. The app entry finished around 2,422 ms. The remaining time between image transfer and LCP includes mounting, decoding, layout and paint. The 2.5-second mobile target remains open. Raw records are in `local-data/animated-hero-qa/refinement-baseline.json` and `refinement-performance.json`.

| Scene | 1440px desktop | 390px mobile |
| --- | --- | --- |
| Wrapped with Love | [Desktop](../local-data/animated-hero-qa/test-results/refinement/desktop-wrapped.png) | [Mobile](../local-data/animated-hero-qa/test-results/refinement/mobile-wrapped.png) |
| Let Love Bloom | [Desktop](../local-data/animated-hero-qa/test-results/refinement/desktop-bloom.png) | [Mobile](../local-data/animated-hero-qa/test-results/refinement/mobile-bloom.png) |
| A Little Extra Love | [Desktop](../local-data/animated-hero-qa/test-results/refinement/desktop-extra.png) | [Mobile](../local-data/animated-hero-qa/test-results/refinement/mobile-extra.png) |

Refinement files include `client/src/pages/HomePage.jsx`, `client/src/components/AnimatedHomeHero.jsx`, `client/src/components/AnimatedHomeHero.css`, `client/src/components/HomeCatalog.css`, `client/vite.config.js`, `client/e2e/animated-home-hero.spec.js` and this report.

The focused browser suite passed 55 of 55 tests, including all three scenes at 320, 375, 390, 440, 768, 1024, 1440 and 1920px. Its first run caught wrapped CTAs at 320 and 375px with desktop scrollbar gutters. The narrower spacing passed the full rerun. The default noindex build passed and rendered the managed hero with zero campaign requests, even with the preview query. Lint passed with the existing `OccasionTiles.jsx` warning. The serial SEO suite passed 92 of 92 tests. Logs are `refinement-final-browser.log`, `refinement-build.log`, `refinement-lint.log` and `refinement-seo.log` in `local-data/animated-hero-qa/`.

## Artwork

The 16 source files total 2,274,734 bytes and all carry alpha. The 19 WebP derivatives total 1,511,700 bytes, including three smaller product variants. The set with one larger derivative per source totals 1,203,960 bytes. The high-density product exports preserve texture and sometimes exceed the corresponding source's encoded size.

Transparent margins were trimmed with padding around the visible bounds. Composites were inspected against blush, cream, mint and a dark diagnostic background. Two detached alpha pixels were cleaned from the gerbera and five from the teddy, along with the adjacent sub-threshold pixels. The remaining contours retained their original alpha edges.

The files below live in `client/public/media/animated-hero/`. Product variants ending in `-mobile` are selected for compact viewports. The standard desktop image selection can also use those variants on lower-density screens.

| WebP file stem | Original dimensions | Derivative dimensions | Encoded bytes |
| --- | ---: | ---: | ---: |
| heart-box | 1312 x 1199 | 1080 x 1012 | 232,830 |
| heart-box-mobile | 1312 x 1199 | 650 x 609 | 95,624 |
| initial-hatbox | 1312 x 1199 | 1040 x 1096 | 243,034 |
| initial-hatbox-mobile | 1312 x 1199 | 640 x 675 | 104,812 |
| teal-teddy-box | 1312 x 1199 | 1080 x 1078 | 285,976 |
| teal-teddy-box-mobile | 1312 x 1199 | 650 x 649 | 107,304 |
| golden-teddy | 1254 x 1254 | 310 x 430 | 49,978 |
| burgundy-rose | 1312 x 1199 | 600 x 527 | 68,326 |
| blush-rose | 1402 x 1122 | 530 x 457 | 56,368 |
| pink-lily | 1254 x 1254 | 525 x 389 | 59,110 |
| white-lily | 1254 x 1254 | 540 x 478 | 49,188 |
| ivory-gerbera | 1254 x 1254 | 465 x 405 | 50,010 |
| crimson-petal | 1254 x 1254 | 190 x 133 | 7,282 |
| blush-petal | 1254 x 1254 | 190 x 153 | 7,928 |
| ivory-petal | 1254 x 1254 | 185 x 162 | 6,014 |
| emerald-leaf | 1254 x 1254 | 250 x 251 | 11,242 |
| burgundy-ribbon | 1254 x 1254 | 440 x 435 | 26,198 |
| gold-ribbon | 1254 x 1254 | 470 x 224 | 21,696 |
| cream-ribbon | 1254 x 1254 | 275 x 386 | 28,780 |

## Initial campaign browser measurements

Three cold headless Edge runs per profile used the opt-in Vite production bundle and intercepted public API responses. Desktop used 1440 x 930 at 1x. Mobile used 390 x 844 at 3x, 4x CPU slowdown, 120 ms latency, and 1.6 Mib/s down. Transfers are from Resource Timing, including response overhead, for the first scene's images.

| Metric | Desktop | Mobile |
| --- | ---: | ---: |
| Initial hero image requests | 7 | 5 |
| Initial hero transfer | 285,522 bytes | 255,298 bytes |
| Median FCP | 80 ms | 1,168 ms |
| Median LCP | 524 ms | 5,032 ms |
| Median CLS | 0.0008 | 0.0026 |
| Median p95 frame interval | 16.7 ms | 16.7 ms |

The first scene's encoded image sum is 420,628 bytes if a desktop browser chooses the larger product image. Frame intervals sample the first scene during ambient motion. The local mobile LCP includes the storefront shell and its application bundles under throttling. The mobile profile is emulated. Raw records are in `local-data/animated-hero-qa/performance.json`.

## Initial campaign visual review

| Scene | 1440px desktop | 390px mobile |
| --- | --- | --- |
| Wrapped with Love | [Desktop](../local-data/animated-hero-qa/test-results/desktop-wrapped.png) | [Mobile](../local-data/animated-hero-qa/test-results/mobile-wrapped.png) |
| Let Love Bloom | [Desktop](../local-data/animated-hero-qa/test-results/desktop-bloom.png) | [Mobile](../local-data/animated-hero-qa/test-results/mobile-bloom.png) |
| A Little Extra Love | [Desktop](../local-data/animated-hero-qa/test-results/desktop-extra.png) | [Mobile](../local-data/animated-hero-qa/test-results/mobile-extra.png) |

Each capture includes the original store header. Playback is paused so the framing can be compared across scenes. The captures and diagnostics are under Git-ignored `local-data/`.

## Regression checks

- The broad isolated browser run completed with 669 passes and eight failures. All 14 campaign tests passed across 320, 375, 390, 768, 1024, 1440 and 1920px. A separate browser check verified desktop parallax, retirement of outgoing layers, and drawer focus containment and restoration in the campaign preview.
- The broad run also recorded a delayed-entry ribbon failure. After moving the first-product preload and scene configuration entirely into the lazy preview, the focused browser run passed 52 of 52 tests, including the delayed-entry and existing ribbon cases.
- Five failures in the full run came from footer assertions. Four looked for the exact name `Contact Us`, while the checked-in link is `Contact us`. The other expected nine links in the Information group, which has five.
- Two full-run failures were in cart and admin extras tests. The cart assertion found the fixture chocolates in hidden details. The admin assertion could not find that fixture text. Baseline checks at `f0785ef` reproduced the two extras failures and both types of footer assertion failure.
- The default noindex build passed. Its managed hero rendered without any campaign requests when opened with the preview query. Lint passed with the existing unused `useId` warning in `OccasionTiles.jsx`.
- The serial SEO suite passed 92 of 92 tests. An overlapping run recorded one SEO output-finalization failure in an isolated publication fixture.

The full browser, final focused and serial SEO logs are `full-browser.log`, `final-browser.log` and `seo-serial.log` in `local-data/animated-hero-qa/`.

## Source files

- `client/src/pages/HomePage.jsx` selects the preview and lazy-loads the campaign.
- `client/src/components/HomeCatalog.css` reserves the campaign stage while the preview chunk loads.
- `client/src/components/AnimatedHomeHero.jsx` preloads the first product, renders the layers and manages playback, keyboard navigation and gestures.
- `client/src/components/AnimatedHomeHero.css` defines the responsive composition and the independent motion layers.
- `client/src/components/animatedHeroScenes.js` defines the artwork, palettes, names and canonical destinations.
- `client/e2e/animated-home-hero.spec.js` covers the campaign and its integration with the existing homepage.
- `client/public/media/animated-hero/` contains the 19 WebPs listed above.
- `docs/ANIMATED_HERO_PREVIEW.md` records the preview and verification evidence.
