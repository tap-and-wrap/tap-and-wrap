# Tap & Wrap v12 regression correction 5

The operator’s acceptance run passed preflight and Gift Box policies (3/3) and stopped at V10 Stage 4 (4/5). Stages 3–12 remained pending. The original acceptance directory, including `source-hashes.txt` and `checkpoints.txt`, was preserved. The failed V10 case’s `error-context.md` and `trace.zip` were copied to ignored `local-data/v12-regression-5-original/`. Both SHA-256 hashes matched the originals.

## Cause and browser evidence

The local test matched the Git baseline and still required `Boolean(film.querySelector('button[aria-label*="Laser Engraving video"]'))`. The original trace showed the labeled Laser Engraving video rendered with `src="/media/tap-wrap-laser-engraving.mp4"`, `poster="/media/tap-wrap-laser-engraving-poster.webp"`, inline and loop attributes, and no control button in its card. Both direct asset checks returned HTTP 200 with the expected WebP and MP4 content types. The browser’s MP4 range request returned 206. The absent button alone kept the video branch at `waiting` for 12 seconds. The archived trace captures markup and requests. The replay measures the media element’s decoder and playback state.

`ServiceFilm.jsx` implements the approved decorative, automatic service films without play/pause buttons. `CustomizePage.jsx` supplies the accessible Laser Engraving link and `home-media.css` extends its hit target across the card.

The test now scopes to the article headed **Laser Engraving**. It preserves both asset HTTP status and content-type checks. The video starts offscreen with its exact poster and no MP4 source. In view, the test requires the exact MP4, decoded frames, positive intrinsic dimensions and advancing playback time. It verifies mute, inline and loop properties, no manual or native controls, and pausing under reduced motion. The passing replay’s trace attachment recorded `readyState: 4`, 360 × 646 decoded video, `paused: false` and playback time advancing to 0.0781 s.

A fresh navigation with the exact MP4 request aborted produced `net::ERR_FAILED` and replaced the video with the exact 360 × 646 decoded poster. A genuine pointer click in the middle of that poster followed the card link to `/customize/laser-engraving`. The normal-playback branch cannot pass on fallback or an unloaded video. An initial local replay reached the fallback reload but hit a detached card during session bootstrap. The final test re-resolves the card while scrolling and listens for the failed request across the reload.

## Checkpoint and audit

All 210 saved file hashes matched before editing. After the correction, the only changed saved files are the release manifest and runbook. The newly changed V10 spec matched the shared Git baseline before the correction. The Gift Box policies spec, specialized config, owned runner, fixture server, and baseline admin route components have no diff from that baseline. The shared base Playwright config, commerce fixture and application files listed in the saved hashes still match. The 3/3 Gift Box policies checkpoint therefore remains valid. Keep the earlier checkpoint and hash inventory as acceptance evidence.

The remaining specialized sources were reviewed for compound predicates, including the v11 Gift Card selection and estimate payload, tracking reset and sticker dimensions, premium cart thumbnail decoding and private URL disposal, production-preview queued cart write and lazy CSS failure, and relevant Phase 4 cart and media checks. No additional stale compound condition was confirmed. These source reviews do not replace the pending suite runs.

## Changed files

- `client/e2e/v10-stage4.spec.js` verifies the existing playback, failure and accessible navigation contracts.
- `docs/V12_REGRESSION_CORRECTION_5.md` records trace evidence, checkpoint verification and replay commands.
- `docs/V12_FINAL_RELEASE_RUNBOOK.md` records the operator checkpoint and resume instructions.
- `docs/V12_RELEASE_PATHS.json` adds the handoff and newly modified spec. The release scope is 216 paths with 49 additions, 163 modifications, four deletions and all 95 unrelated exclusions.

Application code, fixture code, media and launchers were unchanged. Verification uses the guarded loopback fixture. The acceptance archives and new diagnostics are Git-ignored.

## Focused verification

The corrected case passed 1/1, the full V10 Stage 4 file passed 5/5, and the existing media experience and service-video reliability checks passed 6/6. The three owned browser fixtures stopped cleanly. Syntax, changed-file ESLint, Git whitespace and release-manifest checks passed. The branch is `feature/v12-storefront` at `59651b89590b4bf664d221e6e7486c62581042a4` with an empty index.

Run from `client`. Use a fresh output directory on further replays to preserve the traces.

```powershell
npm.cmd test -- --config playwright.v10-stage4.config.js v10-stage4.spec.js --grep 'engraving media references protected local poster and video' --output test-results/v12-regression-5/media --trace on
npm.cmd test -- --config playwright.v10-stage4.config.js v10-stage4.spec.js --output test-results/v12-regression-5/stage4 --trace on
npm.cmd test -- service-video-reliability.spec.js media-experience.spec.js --grep 'both service films autoplay|delayed service responses|service films load only when visible|failed service films preserve|hero controls remain keyboard accessible' --output test-results/v12-regression-5/reliability --trace on
node --check e2e/v10-stage4.spec.js
.\node_modules\.bin\eslint.cmd e2e/v10-stage4.spec.js
git -c core.safecrlf=false diff --check
```

## Resume acceptance

Run from the repository root using the `Invoke-Checked` function in the [final release runbook](V12_FINAL_RELEASE_RUNBOOK.md). The commands below replay V10 Stage 4 and cover the ten pending verification stages. The passing Gift Box policies run remains recorded at its original checkpoint. The loading configuration builds the isolated production preview and generates its noindex SEO output.

```powershell
$env:TAP_WRAP_SKIP_DOTENV = 'true'
$acceptanceOutput = "test-results/v12-acceptance-resume-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
Push-Location client
try {
    Invoke-Checked npm.cmd @('test','--','--config','playwright.v10-stage4.config.js','v10-stage4.spec.js','--output',"$acceptanceOutput/stage4")
    Invoke-Checked npm.cmd @('test','--','--config','playwright.v11-stage2.config.js','v11-stage2.spec.js','--output',"$acceptanceOutput/v11-stage2")
    Invoke-Checked npm.cmd @('test','--','--config','playwright.batch2.config.js','premium-cart-photos.spec.js','--output',"$acceptanceOutput/premium-cart-photos")
    Invoke-Checked npm.cmd @('test','--','--config','playwright.gift-box-loading.config.js','--output',"$acceptanceOutput/loading")
    Invoke-Checked npm.cmd @('test','--','--config','playwright.gift-box-phase4.config.js','--output',"$acceptanceOutput/phase4")
} finally { Pop-Location }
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
