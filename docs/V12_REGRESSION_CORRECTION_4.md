# Tap & Wrap v12 integrated regression correction 4

The operator’s first Phase 4 acceptance run passed 126 of 133 cases after the 210-path preflight. The fail-fast sequence stopped before stages 2–11. The seven original error contexts and seven trace archives were preserved in `local-data/v12-regression-4-original/`. All 14 copies matched the originals by SHA-256. The traces contain the original screencast frames. The hash list and extracted screenshot overview are under `client/test-results/v12-regression-4/`.

## Original failures and corrections

| Cases | Evidence and cause | Corrected coverage |
| --- | --- | --- |
| Mixed cart at 320, 390, 768 and 1440 px | Each `GET /api/v1/commerce/cart` returned 200 with `giftCard.selected: true`, the literal fixture message, quantity 1 and 96,000 piastres. In each accessibility snapshot, the expanded details show the `Gift card` term and the complete message as its definition. The obsolete `Selected` text represented that Gift Card. `GiftBoxCartSummary.jsx` and `GiftBoxOrderDetails.jsx` show the message or `Blank card` for a selected card. | Target the Gift card definition and assert the complete message, the absence of an injected bold element, and message privacy before opening and after closing. Retain all component, quantity, ordinary product, price, unavailable checkout and responsive assertions. Add a separate selected blank-card case at the same fixture price. The redesign suite also checks that selecting a card increases the authoritative total and clearing its optional message preserves the paid selection. |
| Purchase bar and estimate backtracking | The original trace recorded both insets at `-3px` and a computed background of `rgb(251, 247, 242)`. The old assertion used `rgb(255, 252, 251)`. The builder pseudo-element in `gift-box.css` uses `var(--tw-bg)`, whose approved value in `design-system.css` is `#FBF7F2`. | Assert the approved hex value and independent expected computed RGB, keep exact insets and real hit testing, and exercise the existing six viewports, scroll containment, screenshots and pending-to-authoritative estimate transition. |
| Natural photo prints at 320 and 390 px | Each original trace shows three `Photo selected in your gift draft.` toasts, emitted with one Sonner ID per decoded photo. The preceding Make It Personal click left the mouse near the header at roughly (230, 150) and (283, 150). Add Soft Toys was tested at about (137, 150) and (166, 150). The Sonner title intercepted the retries at these points. Both traces contain an expanded stack snapshot. Sonner’s mouse handlers expand the stack and pause expiration while hovered. | Assert the confirmation is visible, move the mouse away from the overlay on narrow viewports, and observe its normal expiration. Then click Add Soft Toys and the fixture toy with real pointer actions and verify the toy is present in the workspace. The photo aspect ratios, depth, responsive box switching and screenshots still run. The full files also retain free movement, sticker, saved configuration, upload privacy and checkout assertions. |

The first five failures were outdated expectations. The two photo failures were browser interaction setup issues. The mouse and touch probe used the guarded builder fixture at 390 px. With a 76 px header, the measured toaster top was 120.188 px. The target button occupied approximately `[152,128,28,44]` in viewport pixels and its center hit the toast. A real mouse move into the toast expanded the stack and preserved that hit after 6.2 seconds of browser clock time. The real Close toast control removed the front toast, and the remaining notifications expired after the pointer left. In a coarse-pointer touch context, a tap at the same point initially hit the toast. The stack stayed collapsed and expired by 6.2 seconds without further touch input. The same point then hit Add Soft Toys and a real tap opened the options. This established temporary touch overlap and deliberate mouse hover pausing. No application source or fixture data changed. Existing Sonner pointer events, header offset, duration, announcements, close control and reduced-motion behavior remain in place.

## Preventive specialized-suite audit

- **Gift Box policies.** The default disabled customer builder flag fits the role and legacy route checks. The admin policies route still resolves to Components, and the admin workspace exposes Components and Personalization.
- **v10 Stage 4 and v11 Stage 2.** The explicitly enabled builder supports their review and checkbox flows. Cart uses the Gift card term and message. Checkout and review render the shared Gift Card preview, including the selected blank case. The engraving media test uses the current service hub and checks the protected local poster and video. The picker-cancellation and sticker-focus checks still apply.
- **Batch 2 premium cart photos.** Its enabled-builder config matches the photo picker. The mixed-cart test checks the current disclosures and literal messages. The historical standalone engraving line and its private files remain valid coverage.
- **Gift Box loading.** The audit found one additional stale contract. The production-preview test expected Add to redirect to the cart. The current owner-scoped background add stays on review. The test now uses the shared exact-once add helper, opens the storefront cart link and verifies the saved line and settled preparation state. It still requires one upload, reloads the cart and returns to the builder. The existing cold-font and transient lazy-CSS failure cases exercise the same production preview.
- **Phase 4.** The other relevant cases use the current ribbon selected state, paid blank Gift Card, local photo flow, private saved cart and order presentation. Amiri assertions here target the independent sticker workspace, and the pale backgrounds in calibration specs are explicit synthetic canvases. No additional changes were justified by source review. Full acceptance execution for the suites reviewed by source remains pending.

## Changed files

- `client/e2e/gift-box-cart.spec.js` checks the Gift Card’s semantic field, escaped message and blank paid state.
- `client/e2e/gift-box-redesign.spec.js` checks the approved purchase bar paint and uses normal toast expiration before continuing the narrow mouse workflow.
- `client/e2e/gift-box-loading.spec.js` opens the cart through the storefront after the queued add.
- `docs/V12_REGRESSION_4_BROWSER_CASES.txt` lists the seven original titles and files for stable replay.
- `docs/V12_FINAL_RELEASE_RUNBOOK.md` records the checkpoint and operator replay commands.
- `docs/V12_RELEASE_PATHS.json` adds the two new docs paths and two newly modified specs. The loading spec and runbook were already listed.
- `docs/V12_REGRESSION_CORRECTION_4.md` records the evidence and verification.

## Verification and operator replay

From `client`, the seven-case replay passed 7/7. Both full affected files passed 32/32, comprising 14 cart and 18 redesign cases. The production-preview loading suite passed 3/3, including the isolated Vite build and default noindex SEO output generation. The build emitted the existing large-chunk warning for the HEIC conversion bundle. The touch builder handoff case passed 1/1. The two notification cases and the two private upload cases passed 4/4. They exercise center hit testing, hover lifetime, close controls, announcement and reduced-motion behavior, exactly one cart add during navigation, and timeout without false success. Each owned browser fixture stopped cleanly. Use unique output directories for repeated runs.

```powershell
npm.cmd test -- --config playwright.gift-box-phase4.config.js --test-list ../docs/V12_REGRESSION_4_BROWSER_CASES.txt --output test-results/v12-regression-4/replay --trace on
npm.cmd test -- --config playwright.gift-box-phase4.config.js gift-box-cart.spec.js gift-box-redesign.spec.js --output test-results/v12-regression-4/files --trace on
npm.cmd test -- --config playwright.gift-box-loading.config.js gift-box-loading.spec.js --output test-results/v12-regression-4/loading --trace on
npm.cmd test -- --config playwright.gift-box-phase4.config.js gift-box-handoff.spec.js --grep 'normal controls, photo-card removal and undo work without fullscreen' --output test-results/v12-regression-4/handoff --trace on
npm.cmd test -- ui-polish-toast.spec.js upload-performance.spec.js --grep 'at 390px|toast types, announcements|upload continues during ordinary navigation|a stalled private upload' --output test-results/v12-regression-4/notifications-uploads --trace on
node --check e2e/gift-box-cart.spec.js
node --check e2e/gift-box-redesign.spec.js
node --check e2e/gift-box-loading.spec.js
.\node_modules\.bin\eslint.cmd e2e/gift-box-cart.spec.js e2e/gift-box-redesign.spec.js e2e/gift-box-loading.spec.js
git -c core.safecrlf=false diff --check
```

The temporary mouse and touch probe passed 2/2 with `npm.cmd test -- --config playwright.v12-toast-probe.config.js --output test-results/v12-regression-4/probe-confirmed --trace on`. The temporary launcher was removed. The probe source and traces are retained in its ignored output directory. An earlier setup attempt found no tests because the owned runner fixes the discovery directory to `client/e2e`. The first instrumented run exposed a probe-only null read after the toaster unmounted. The completed probe handles that state and confirms the two outcomes.

Changed-spec syntax, ESLint, Git whitespace and manifest preflight passed. The release manifest now covers 214 paths, comprising 48 additions, 162 modifications and four deletions. All 95 unrelated exclusions were preserved. Branch `feature/v12-storefront` remains at `59651b89590b4bf664d221e6e7486c62581042a4` with an empty index. Runs used guarded loopback browser fixtures with synthetic data. The complete Phase 4 suite and the operator’s remaining acceptance stages are pending. Follow the fail-fast sequence in the [final release runbook](V12_FINAL_RELEASE_RUNBOOK.md).
