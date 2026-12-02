# Tap & Wrap v12 regression correction 6

The resumed acceptance run passed preflight and retained or completed stages 1–5. The full Gift Box Phase 4 run reported 133 passes and one failure, at 1440 × 900 in the removal confirmation test. All seven original Correction 4 failures and the new paid blank Gift Card case passed in that run. Stages 7–12 remain pending.

The original acceptance inventory and checkpoints remain in `local-data/v12-acceptance-resume-20261130-193717/`. All 212 saved non-deleted release hashes matched before edits. The failure context and trace were copied to ignored `local-data/v12-regression-6-original/`. Both copies matched their originals by SHA-256. The trace includes screencast frames. No standalone screenshot was present because the assertion failed before its screenshot step.

## Root cause

The archived trace recorded the **Add Fixture rose-red** click at (877.03, 534.83). The test then focused the placed rose and pressed Delete without moving the mouse. The desktop Edge diagnostic repeated that exact click location. The portaled native dialog opened with **Remove item** occupying x = 725–921 and y = 492.59–536.59. The browser hit test returned the removal button at the stationary pointer, and its `:hover` state became true. **Keep item** retained initial keyboard focus. The hovered confirmation button was neither active nor keyboard-focused.

`confirmation-dialog.css` sets the default background to `--tw-button` (#4A2E24) and hover to `--tw-ink` (#3B2A24). The `.button` rule in `design-system.css` transitions background color over 180 ms. The diagnostic recorded the default RGB (74, 46, 36), then (70, 45, 36) about 33 ms into the transition and (67, 44, 36) about 50 ms in, followed by settled hover RGB (59, 42, 36). The failure’s RGB (69, 45, 36) falls between those intermediate samples. Moving to (2, 2) cleared hover and returned the background to (74, 46, 36). In the separate reduced-motion probe, both default and hover colors were correct with zero transition duration. The normal-motion failure was an immediate assertion during expected hover animation.

The test now moves the real pointer to (2, 2), checks that the removal control is outside hover, and uses Playwright’s retrying CSS assertion against the independently known default RGB. The normal motion setting remains in place. Centering, **Keep item** initial focus, Shift+Tab and Tab containment, Escape cancellation, focus restoration, selected-item removal, undo, and compact-height coverage are preserved. No application, fixture or launcher changes are part of the release.

## Focused verification

The temporary diagnostic passed 1/1 under the guarded Phase 4 runner at 1440 × 900. Its launcher and spec were moved out of test discovery. The source, trace, screenshot and captured states are retained under ignored `client/test-results/v12-regression-6/probe/`.

The original failing case passed 5/5 consecutive repeats with one worker. The complete affected spec passed 10/10, including all six confirmation viewports and the four existing checkout, pricing and arrangement scenarios. All three local fixtures stopped cleanly. Changed-spec syntax, ESLint, Git whitespace and manifest preflight passed. The Git index is empty on `feature/v12-storefront` at the expected HEAD.

```powershell
# From client
npm.cmd test -- --config playwright.v12-confirmation-probe.config.js --workers=1 --output test-results/v12-regression-6/probe --trace on
npm.cmd test -- --config playwright.gift-box-phase4.config.js gift-box-release-checkout.spec.js --grep 'Gift Box confirmation centers and preserves removal at 1440x900' --repeat-each=5 --workers=1 --output test-results/v12-regression-6/desktop-repeat --trace on
npm.cmd test -- --config playwright.gift-box-phase4.config.js gift-box-release-checkout.spec.js --workers=1 --output test-results/v12-regression-6/complete-file --trace on
node --check e2e/gift-box-release-checkout.spec.js
.\node_modules\.bin\eslint.cmd e2e/gift-box-release-checkout.spec.js
git -c core.safecrlf=false diff --check
```

## Acceptance checkpoints and resume

| Completed stage | Retained result | Dependency review |
| --- | ---: | --- |
| Gift Box policies | 3/3 | Its admin routes, policy spec, commerce fixture, config and launcher are unchanged. |
| V10 Stage 4 | 5/5 | Its Gift Card and media spec, helpers and builder-enabled config are unchanged. |
| V11 Stage 2 | 6/6 | Its tracking and builder spec, fixtures and selected config are unchanged. |
| Premium cart and photos | 15/15 | Its cart, photo and engraving fixture coverage and config are unchanged. |
| Production build and Gift Box loading | 3/3 | Application and build inputs, loading spec, shared checkout fixture and production-preview launcher are unchanged. |

None of these stages selects or imports the modified Phase 4 spec. The Tailwind source scanner found no added or removed CSS-generating candidate when comparing the corrected spec to the prior bytes verified against the saved hash. After editing, 209 of 212 saved files matched. The affected spec, runbook and manifest are the only saved files that differ. The other Phase 4 specs and their application, configuration and fixture dependencies are unchanged. Retain the 124 passes outside the changed spec and use the corrected complete file to supersede the nine prior passes and one failure inside it. This provides combined evidence across all 134 Phase 4 cases. The original full run remains recorded as 133/134. A single clean full Phase 4 execution remains separate evidence.

Resume at stage 7 after verifying the updated manifest. Run from the repository root with the `Invoke-Checked` function in the [final release runbook](V12_FINAL_RELEASE_RUNBOOK.md).

```powershell
$env:TAP_WRAP_SKIP_DOTENV = 'true'
$acceptanceOutput = "test-results/v12-acceptance-stage7-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
Push-Location server
try {
    Invoke-Checked npm.cmd @('test')
    Invoke-Checked npm.cmd @('run','check')
} finally { Pop-Location }
Push-Location client
try {
    Invoke-Checked npm.cmd @('run','lint')
    Invoke-Checked npm.cmd @('run','test:seo')
    Invoke-Checked npm.cmd @('test','--','--output',"$acceptanceOutput/default")
    Invoke-Checked npm.cmd @('run','test:contracts')
} finally { Pop-Location }
Invoke-Checked git @('-c','core.safecrlf=false','diff','--check')
```

For a single clean Phase 4 result, use `npm.cmd test -- --config playwright.gift-box-phase4.config.js --output test-results/v12-regression-6/operator-full-phase4` from `client` before resuming.

## Changed files

- `client/e2e/gift-box-release-checkout.spec.js` makes the exact default-state assertion deterministic across all six viewports.
- `docs/V12_REGRESSION_CORRECTION_6.md` records the diagnostic evidence, focused results and resume commands.
- `docs/V12_FINAL_RELEASE_RUNBOOK.md` records the retained checkpoints and scoped resume.
- `docs/V12_RELEASE_PATHS.json` adds the report. The spec and runbook were already listed.

The release scope is 217 paths with 50 additions, 163 modifications, four deletions and all 95 unrelated exclusions.
