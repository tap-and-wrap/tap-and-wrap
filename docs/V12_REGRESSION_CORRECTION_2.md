# Tap & Wrap v12 integrated regression correction 2

The original Edge run reported 575 passes and 61 failures. All 61 failure contexts and traces were identified before new runs. A copy of the original `client/test-results` remains in ignored `local-data/v12-regression-2-original/`. Focused runs use separate `client/test-results/v12-regression-2/` output directories. The [case list](V12_REGRESSION_2_BROWSER_CASES.txt) captures the 61 original failures by file and test title, including three titles clarified for v12.

## Findings and corrections

| Original cases | Cause and correction |
| --- | --- |
| 27 storefront expectations | Tests still expected three filter groups, Amiri in the general UI, five footer links, product-page Shipping, old support and navigation labels, ordinary-product engraving, or an empty Made by Request status. The tests now validate the actual filter controls and results, the self-hosted rendered faces and Arabic direction, exact footer URLs, the checkout-only delivery selection and submitted preference, the standalone service link, the retired controls, and variant price and availability. |
| 10 sticker cases | The fixture ran the actual editor with the intended stable rectangle. Default placement is computed when rendering and persisted after a geometry edit. The old tests expected a committed placement from typing alone and expected the editor to resize to the text. The corrected tests check the initial rendered lettering, first-character focus, fixed frame dimensions, SVG glyph sizing/wrapping, RTL, explicit keyboard geometry write with the v2 version, bounded movement and outside deselection. No sticker geometry, font files or versions changed. |
| 4 Gift Box initialization cases | The default launcher set `VITE_GIFT_BOX_BUILDER_ENABLED=false`. Traces showed the legacy quotation page attempting a recovery read that the builder fixture never serves. The four cases now run under the existing enabled `playwright.v11-stage2.config.js` and select the actual Box 2 button. They reach the blank Gift Card, native picker cancellation, and first-character assertions. The two tracking tests from that spec also run in the specialized integrated procedure. |
| 6 admin sign-out cases | The traces ended on a hidden action inside the native Account settings disclosure. The account tests open the disclosure and verify no header sign-out, focus on Stay signed in, cancellation, exactly one logout and cleared session. The account-switching trace also reached the same closed disclosure after the intended role switches. |
| 2 private upload cases | The engraving flow already uses the owner-scoped background job queue. The tests waited for the separate inline personalized-add banner. The corrected tests use the real queue announcement and Cart link and assert busy state, navigation while preparing, exactly one confirmed add, and timeout with retry and no false success. |
| 2 reliability cases | The successful order retry rendered the new `Order #681243` heading. The delayed admin gate rendered `Opening your dashboard`, but its `role=status` overrode the native main landmark. The status announcement now lives inside the busy main. The tests retain delayed focus, no unauthorized destination UI, and verified-customer retry with exactly two reads. |
| 1 homepage cache case | The old category heading had become a department link. Category and product edits already invalidated department and signature queries. They now also invalidate occasions, because occurrence counts and fallback images depend on visible products and categories. A same-document round trip verifies all three cached queries refresh. |
| 1 managed hero case | The test called `new URL(currentSrc)` before the picture had selected and loaded a source. It now waits for decoded dimensions and exercises mobile/desktop sources, eager priority, alt text, original catalogue fallback and the bundled final fallback. |
| 1 SEO browser harness case | The metadata component imports `shared/gifting.mjs`. Its exact Vite path is now in the existing workspace-only allowlist. The test still proves that changed media, prices and stock take a verified snapshot out of indexing. |
| 1 card contrast case | The enabled Add to Cart action on white had a light control border. The scoped card-action border now uses the existing muted cocoa token, with the existing rose hover and green enquiry colors. |
| 6 toast cases | Brand CSS set `pointer-events: none` on the toast body. Original hit tests landed on the breadcrumbs, a span or a label while the toast was present. Restoring Sonner's normal interaction lets the notification receive hover and clicks. Position, offset, close target, announcements and reduced-motion behavior remain covered. |

The focused contrast trace records enabled Add to Cart / Choose Options foreground `rgb(59, 42, 36)`, background `rgb(255, 255, 255)` and border `rgb(107, 90, 82)`. The original enabled Add to Cart used the same foreground and background with `rgb(216, 198, 186)` from the old control token. The measured boundary moved from **1.65:1** to **6.54:1**. Text measured **13.61:1**, and the target measured **44 px**. The toast passed real center hit testing at 320 and 1440 px and stayed visible past its configured duration while hovered in the reduced-motion test. The mobile and desktop after screenshots are named `toast-header.png` in the focused run.

The connected review found three specs still creating ordinary-product engraving. The mixed and payment-policy specs now exercise a genuine free text gift alongside the unchanged photo, Gift Box and standalone engraving families. The product-engraving file checks API retirement, same-operation replay for a regular personalized gift, and read-only historical text and visual designs. The historical fixture is confined to that connected spec's disposable launcher. Its text and visual order records and retained artwork validated offline against the current schemas. Connected browser/API execution remains pending.

## Verification and changed paths

- **36 distinct focused Edge cases passed** after corrections, including all four builder cases. The initial 32-case run had five failures from interim locator, font-face and redirect assumptions. The targeted retake passed those five and the contrast case. A further three-case run passed the strengthened focus/disabled contrast, responsive fallback and checkout composition assertions.
- Playwright listed exactly 57 default cases in 18 files and four enabled-builder cases from the stable selectors. Changed-source ESLint, lightweight syntax and Git whitespace checks passed.
- The full backend, SEO, default browser and connected suites were deferred. The remaining repeated viewport cases and the connected browser/API behavior still need execution.

Application files

- `client/src/admin/query-invalidation.js`
- `client/src/catalog.css`
- `client/src/commerce/commerce.css`
- `client/src/components/RequireAdmin.jsx`
- `client/src/components/brand-toaster.css`

Browser files under `client/e2e/`

- `batch2-admin.spec.js`, `batch2-reliability.spec.js`, `batch2-shop.spec.js`, `batch2-storefront.spec.js`, `batch3-seo.spec.js`
- `catalog-browser.spec.js`, `customer-polish.spec.js`, `final-handover.spec.js`, `information-pages.spec.js`, `mobile-finish.spec.js`
- `owner-handoff-visual.spec.js`, `permanent-visibility.spec.js`, `service-requests.spec.js`, `stage-a.spec.js`, `staggered-menu-v2.spec.js`
- `ui-polish-account.spec.js`, `ui-polish-toast.spec.js`, `upload-performance.spec.js`

Connected and launcher files

- `client/connected-e2e/final-handover-engraving-contracts.spec.js`
- `client/connected-e2e/payment-policy-engraving-contracts.spec.js`
- `client/connected-e2e/product-engraving-contracts.spec.js`
- `client/playwright.config.js`
- `client/scripts/run-contract-tests.js`
- `server/test/helpers/connected-api-server.js`

Release files under `docs/`

- `V12_FINAL_RELEASE_RUNBOOK.md`, `V12_REGRESSION_2_BROWSER_CASES.txt`, `V12_REGRESSION_CORRECTION_2.md`, `V12_RELEASE_PATHS.json`

The release manifest now contains **45 additions, 158 modifications and four deletions** across v12, totaling **207 paths**. Its unrelated exclusions remain intact. The index is empty.

## Replay the 61 cases

From the repository root, run these two batches in order. The checked-in selectors do not depend on Playwright's last-run file. The default configuration selects 57 cases and the enabled builder configuration selects four. Keep the existing isolated Vite runner and a free port 5191.

```
$ErrorActionPreference = 'Stop'
function Invoke-Checked([string]$Tool, [string[]]$Arguments) {
    & $Tool @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Tool failed with exit $LASTEXITCODE" }
}
Push-Location client
try {
    $cases = '../docs/V12_REGRESSION_2_BROWSER_CASES.txt'
    Invoke-Checked npm.cmd @('test','--','--test-list',$cases,'--output','test-results/v12-regression-2/replay-default','--workers=2')
    Invoke-Checked npm.cmd @('test','--','--config','playwright.v11-stage2.config.js',
        '--test-list',$cases,'--output','test-results/v12-regression-2/replay-builder')
} finally { Pop-Location }
```

Two workers ran the focused browser batches on this machine. The launcher owns one Vite process, and tests use distinct browser contexts and intercepted fixture responses. The release defaults stay at one worker because file outputs and longer or specialized suites have wider concurrency considerations. This check does not establish that a larger worker count is safe across all 636 original default cases.

## Remaining specialized verification

After the replay, use the same `Invoke-Checked` function from the repository root. The connected launcher provisions independently guarded disposable fixtures. The phase 4 configuration already covers the individual picker, phase 3.5, cart and order fixture configurations. The final preview performs the production-mode build and default noindex generation.

```
Push-Location client
try {
    Invoke-Checked npm.cmd @('run','test:contracts')
    Invoke-Checked npm.cmd @('test','--','--config','playwright.gift-box-phase4.config.js')
    Invoke-Checked npm.cmd @('test','--','--config','playwright.gift-box-policies.config.js')
    Invoke-Checked npm.cmd @('test','--','--config','playwright.v10-stage4.config.js','v10-stage4.spec.js')
    Invoke-Checked npm.cmd @('test','--','--config','playwright.v11-stage2.config.js','v11-stage2.spec.js','--grep','successful tracking replaces inputs')
    Invoke-Checked npm.cmd @('test','--','--config','playwright.batch2.config.js','premium-cart-photos.spec.js')
    Invoke-Checked npm.cmd @('test','--','--config','playwright.gift-box-loading.config.js')
} finally { Pop-Location }
```

Keep the exact [release manifest](V12_RELEASE_PATHS.json) for staging. The complete browser rerun, connected contracts and remaining specialized verification were left to the operator.
