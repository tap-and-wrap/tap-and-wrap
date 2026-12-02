# Tap & Wrap v12 final release runbook

Run these operator steps in one authorized release window using the existing production access and approved business settings. Keep operational files in the ignored `local-data/` tree and credentials in secure terminal or hosting configuration. The release scope and migration design are recorded in the [exact path manifest](V12_RELEASE_PATHS.json) and [Stage 3 evidence](V12_STAGE_3.md).

## 1. Fail-fast integrated verification

Run once from the repository root in PowerShell with Node 22.12 or later, installed dependencies, the cached disposable MongoDB binary and installed Edge on Windows. Close other fixtures on port 5191. The connected runner uses disposable local ports and its own scrubbed configuration. Its specialized feature modes cover engraving, checkout and Gift Box commerce.

For the targeted replay of the 61 original browser failures and the remaining suites after that replay, see [Integrated regression correction 2](V12_REGRESSION_CORRECTION_2.md).

The operator passed the 57 default and four builder-enabled replays. The next connected run passed 74 of 76 tests before the fail-fast sequence stopped. After [integrated regression correction 3](V12_REGRESSION_CORRECTION_3.md), both failing cases passed individually and both affected connected specs passed 5/5. To replay those specs from `client`, define `Invoke-Checked` as shown below and run:

```
Invoke-Checked npm.cmd @('run','test:contracts','--','[/\\]engraving-contracts\.spec\.js$')
Invoke-Checked npm.cmd @('run','test:contracts','--','operations-contracts\.spec\.js$')
```

The next acceptance run passed its 210-path preflight. Gift Box Phase 4 passed 126 of 133 cases before the operator's fail-fast script stopped. [Integrated regression correction 4](V12_REGRESSION_CORRECTION_4.md) covers the seven failures and the production-preview cart navigation check found in the specialized-suite audit. The seven-case replay passed 7/7, both affected files passed 32/32, and the production-preview loading suite passed 3/3. The updated preflight passed across 214 approved paths with an empty index. The original evidence is archived under ignored `local-data/v12-regression-4-original/`.

To replay the seven original cases and then both complete affected files, run these commands from `client`. Use separate output directories to retain their traces.

```powershell
npm.cmd test -- --config playwright.gift-box-phase4.config.js --test-list ../docs/V12_REGRESSION_4_BROWSER_CASES.txt --output test-results/v12-regression-4/operator-replay --trace on
if ($LASTEXITCODE -ne 0) { throw 'Seven-case replay failed.' }
npm.cmd test -- --config playwright.gift-box-phase4.config.js gift-box-cart.spec.js gift-box-redesign.spec.js --output test-results/v12-regression-4/operator-files --trace on
if ($LASTEXITCODE -ne 0) { throw 'Affected Phase 4 specs failed.' }
npm.cmd test -- --config playwright.gift-box-loading.config.js gift-box-loading.spec.js --output test-results/v12-regression-4/operator-loading --trace on
if ($LASTEXITCODE -ne 0) { throw 'Production-preview loading specs failed.' }
```

The next operator acceptance run passed preflight and Gift Box policies (3/3). It stopped at V10 Stage 4 (4/5) on an obsolete service-film control expectation. The corrected V10 Stage 4 file passed 5/5, with six additional focused media checks passing. The [Correction 5 handoff](V12_REGRESSION_CORRECTION_5.md) records the browser evidence and exact commands to resume from V10 Stage 4. The saved Gift Box policies checkpoint still applies because its application, fixture, test and launcher dependencies match the verified acceptance snapshot or the shared Git baseline. The original checkpoint and source hashes remain in `local-data/v12-acceptance-20261130-192639/`. The updated manifest has 216 release paths.

The resumed operator acceptance retained Gift Box policies (3/3) and passed V10 Stage 4 (5/5), V11 Stage 2 (6/6), premium cart and photos (15/15), and the production build and Gift Box loading (3/3). The full Phase 4 execution recorded 133 passes and one desktop confirmation color failure. The corrected case passed 5/5 repeats and its complete spec passed 10/10. [Correction 6](V12_REGRESSION_CORRECTION_6.md) documents the hover transition, source-hash comparison, and commands to resume at stage 7. Keep the original evidence in `local-data/v12-acceptance-resume-20261130-193717/`. The updated release scope is 217 paths.

The original twelve-stage acceptance completed at the 217-path snapshot. The [performance and interaction hardening handoff](V12_PERFORMANCE_HARDENING.md) covers the 220-path candidate, local responsive-media pilot, mobile performance gate and dependency-based reacceptance. Retain the original evidence and renew frontend integration checkpoints for the changed application. Record three clean comparable mobile runs per representative route and their median when practical.

The [critical rendering performance handoff](V12_CRITICAL_RENDERING_PERFORMANCE.md) records the 224-path candidate, the local Worker document comparison and the former 80-point requirement. The operator decision below governs the frozen 232-path candidate.

Use the [final fail-fast reacceptance sequence](V12_FINAL_RELEASE_PREPARATION.md#final-operator-reacceptance) for the frozen 232-path candidate. The script verifies the source inventory and bound performance evidence before running the twelve stages, then writes each completed checkpoint. The original Phase 4 combined evidence remains historical.

The Gift Box loading configuration compiles the production Vite bundle and generates the default noindex SEO output into an isolated preview directory. A second ordinary build is unnecessary here. The broad Gift Box phase 4 configuration includes the individual picker, handoff, phase 3.5, cart and order suites. The default connected command invokes the individual engraving, visual/review, release, payment and checkout specs with their intended feature fixture.

Inspect the integrated pages at 320, 390, 440, 768 and 1440 pixels. Include home, menu, swipe, scoped Shop, priced and unpriced details, personalization, extras, cart, date selection, both services, approved Arabic and English reviews, tracking and admin. Check focus order and visible focus, Escape/backdrop and restored focus, sticky-header and action clearance, no horizontal scroll, reduced motion, Arabic direction, service film interaction and Gift Card alignment. Use disposable test credentials and fixtures.

The operator explicitly accepted the measured local Worker results for this frozen runtime. Home scored 73, 74 and 77 (median 74), Shop 77, 76 and 78 (median 77), and Product 75, 75 and 74 (median 75). The former mandatory median of 80 failed on all three routes. The operator removed that score threshold as a release blocker for these exact results. The [rendering bottleneck report](V12_RENDERING_BOTTLENECK_RESOLUTION.md) records the measurements and their limits. These are local results. Production performance remains a separate observation.

## Production cutover entry gate

These production steps are operator commands for the eventual controlled release. Verify the push URL with `git remote get-url --push origin` against the intended repository. Before section 2, identify the exact Render service and deploy-on-main setting, intended database and supported replica-set topology, Cloudflare production branch, and provider/worker state. Record which ingress routes and background writers will be fenced and how to restore the prior configuration. If GitHub requires a PR or direct push fails policy, stop and resolve the repository policy through the owner. Keep the normal branch and history protections in force.

Run from the repository root in one release PowerShell session. If the shell blocks local scripts, start that session with `powershell.exe -NoProfile -ExecutionPolicy Bypass`. This applies to that session only. Set `$acceptanceDirectory` to the absolute path of the completed run printed by the acceptance script. The cutover check revalidates the twelve checkpoints, their evidence, the exact source and the operator-accepted Worker reports before any production action.

```powershell
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$releaseBaseline = '59651b89590b4bf664d221e6e7486c62581042a4'
function Assert-RemoteMainBaseline {
    $remote = @(git ls-remote --exit-code origin refs/heads/main)
    if ($LASTEXITCODE -ne 0 -or $remote.Count -ne 1 -or ($remote[0] -split '\s+')[0] -cne $releaseBaseline) {
        throw 'Remote main differs from the audited baseline'
    }
}
Assert-RemoteMainBaseline
& .\local-data\v12-final-release\run-acceptance.ps1 -VerifyCompleted -ResumeFrom $acceptanceDirectory
$acceptedSourceHashes = Join-Path $acceptanceDirectory 'source-hashes.txt'
. .\local-data\v12-final-release\run-acceptance.ps1
```

After this gate, follow sections 2–7 in order. A failed command, unresolved review conflict, unmatched deployment or unverified media response keeps the ingress fence active and stops the cutover. Price, inventory, delivery and launch settings remain under the existing owner controls. The absence of current customer traffic does not change those constraints.

## 2. Responsive public media

Use the extracted master photo tree and original workbook. Run from the repository root.

```
$mediaFolder = 'local-data/v12-stage3/responsive-release'
$sourceArguments = @('--workbook','local-data/TapAndWrap_Website_Product_Master.xlsx',
    '--photos','C:/Users/youss/Downloads/tapandwrap-Photos-CLEAN')
New-Item -ItemType Directory -Force $mediaFolder | Out-Null
Invoke-Checked node (@('server/scripts/v12-responsive-media.mjs','dry-run') + $sourceArguments)
$generation = @('server/scripts/v12-responsive-media.mjs','generate') + $sourceArguments +
    @('--work',$mediaFolder,'--output',"$mediaFolder/generated.json")
Invoke-Checked node $generation
```

Use `--sample 8` and separate output paths for a quick local rehearsal. Generation handles one original and derivative at a time with Sharp limited to two threads. An interrupted run accepts identical local files at the same paths and fills missing outputs. Keep original files read-only. Review the counts and use a separate authorized terminal with scoped public R2 credentials for the next steps. Supply `CATALOG_R2_ACCOUNT_ID`, `CATALOG_R2_ACCESS_KEY_ID`, `CATALOG_R2_SECRET_ACCESS_KEY`, `CATALOG_R2_BUCKET=tapandwrap-catalog` and the configured HTTPS `CATALOG_MEDIA_BASE_URL` through secure configuration.

```
Invoke-Checked node @('server/scripts/v12-responsive-media.mjs','upload','--work',$mediaFolder,
    '--manifest',"$mediaFolder/generated.json",'--confirm-upload')
Invoke-Checked node @('server/scripts/v12-responsive-media.mjs','verify','--manifest',"$mediaFolder/generated.json",
    '--output',"$mediaFolder/verified.json",'--confirm-read')
$mediaDigest = (Get-FileHash "$mediaFolder/verified.json" -Algorithm SHA256).Hash.ToLowerInvariant()
Invoke-Checked node @('server/scripts/v12-responsive-media.mjs','publish','--manifest',"$mediaFolder/verified.json",
    '--expect-digest',$mediaDigest,'--confirm-upload')
```

Upload retries skip objects with matching size/type/digest metadata and use conditional create for missing ones. Verification hashes the public original bytes, checks derivative metadata in R2 and checks each public derivative reference. A retry rechecks public references. Review the verified manifest before publish. Only after activation approval set `CATALOG_RESPONSIVE_MANIFEST_SHA256` to the reviewed digest in Render. A cleared digest or a failed startup fetch gives the original URL fallback. The derivative batch and release stay independent of replacements the owner supplies later.

## 3. Production preparation and backup

1. Rehearse steps 4 and 5 on the exact dedicated `tapandwrap_dev` loopback replica set or `tapandwrap_staging` authorized replica set first. Use matching `DATABASE_TARGET` and `--target` and omit the production confirmation. Provide the expected staging hostname in `V12_STAGING_DATABASE_HOST` and its actual replica-set name in `V12_EXPECT_REPLICA_SET`. The Stage 3 planner never provisions or copies a database.
2. Confirm the intended Atlas project and cluster from the existing console and approved configuration. Keep a separate read-only principal for snapshot and verify. Use elevated, temporary scope for migration and schema initialization only. Review normal Render deployment guards and feature values before initialization, including `PRODUCT_ALIASES_ENABLED`, builder and engraving flags where already used, and media flags.
3. Schedule a maintenance window. Pause scheduled SEO publication and relevant workers and prevent concurrent admin/catalogue and commerce submissions at the existing production ingress. Keep normal recovery access and preserve the current approved payment, storage and provider settings. If the ingress cannot isolate old clients during the release, keep the storefront and API in a controlled maintenance window through migration, v12 API checks and frontend cutover. Confirm that active submissions and writes have drained before taking the snapshot or backup. Fence every older API and background writer, including alternate admin access and workers with direct database access. Verify the recorded operational fence from the intended service topology and keep it active until the matching API and storefront are accepted.
4. Record a restorable Atlas managed backup for this exact database if the approved tier provides it. If unavailable, do a database-scoped dump during the write freeze. Use a protected operator-owned MongoDB Database Tools YAML configuration with the already approved connection URI and secret, and a secured backup destination outside Git. Record size, SHA-256, timestamp, cluster, database and the restore authorization contact. Confirm the recovery procedure on a dedicated authorized disposable target first. Never restore over production as part of the normal release.

```
Invoke-Checked mongodump @('--config',$operatorBackupConfig,'--db','tapandwrap_production',
    "--archive=$approvedBackupArchive",'--gzip')
Get-FileHash -LiteralPath $approvedBackupArchive -Algorithm SHA256
```

## 4. Read-only snapshot and reviewed plan

Run from the repo root. Securely inject `MONGODB_URI` using the read-only principal and the exact database name. Set the real replica-set name from audited Atlas configuration in `V12_EXPECT_REPLICA_SET`. Avoid printing connection strings. A dry-run requires no terminal database credentials.

```
$env:NODE_ENV = 'production'
$env:DATABASE_TARGET = 'production'
$env:PRODUCTION_DATABASE_AUTHORIZED = 'true'
$env:PRODUCTION_DATABASE_HOST = 'taw-production.oialf4z.mongodb.net'
$releaseData = "local-data/v12-stage3/production-$(Get-Date -Format yyyyMMdd-HHmmss)"
New-Item -ItemType Directory -Path $releaseData | Out-Null
$dbTool = 'server/scripts/v12-catalogue.mjs'
$snapshot = "$releaseData/snapshot.json"
$plan = "$releaseData/plan.json"
Invoke-Checked node @($dbTool,'snapshot','--target','production','--dry-run')
Invoke-Checked node @($dbTool,'snapshot','--target','production','--confirm-read','--confirm-production','--output',$snapshot)
Invoke-Checked node @($dbTool,'plan','--target','production','--snapshot',$snapshot,'--output',$plan)
$approvedPlan = Get-Content -LiteralPath $plan -Raw | ConvertFrom-Json
$approvedPlan | Select-Object counts, auditedMembers, memberships, conflicts, selectedExtras, snapshotDigest, enrichmentDigest, planDigest
```

The exporter uses projected, bounded keyset reads in one snapshot transaction. It omits customer records, sessions, proofs, orders and private object contents. Keep the snapshot and reviewed plan restricted. Inspect the protected withdrawn identity, audited packaging and signature IDs, public counts and addresses, content conflicts, selected extra IDs and current delivery state. The historical audit measured 1,595 products, 3,190 addresses, 209 categories and 85 component-only records. Reconcile current differences, including legitimate owner changes. The planner reports curated-source mismatches and leaves affected copy intact. Set `$reviewedPlanDigest` to the exact accepted digest before continuing in this session.

```powershell
if ($reviewedPlanDigest -cne $approvedPlan.planDigest) { throw 'The exact migration plan digest has not been reviewed' }
$planInput = @('--target','production','--snapshot',$snapshot,'--plan',$plan,'--expect-plan',$reviewedPlanDigest)
Invoke-Checked node (@($dbTool,'apply','--dry-run') + $planInput)
```

## 5. Initialize schema, apply, verify and recover

Use the same frozen target and switch privately to authorized write credentials. Run the checked-in schema initializer with matching feature flags and the separately confirmed production schema authorization. It creates missing declared collections/indexes, including `occasions` and `v12migrationbatches` and the public collection/occasion filter indexes. It does not drop indexes. Normal API startup only verifies.

```
Push-Location server
try {
    Invoke-Checked npm.cmd @('run','schema:init')
    Invoke-Checked npm.cmd @('run','schema:init','--','--apply','--target','production',
        '--confirm-schema-writes','--confirm-production-schema')
} finally { Pop-Location }
$readConfirm = @('--confirm-read','--confirm-production')
Invoke-Checked node (@($dbTool,'apply','--confirm-writes') + $planInput + $readConfirm)
# Replace the terminal URI with the read-only principal before verify.
Invoke-Checked node (@($dbTool,'verify') + $planInput + $readConfirm)
Invoke-Checked node @($dbTool,'snapshot','--target','production','--confirm-read','--confirm-production',
    '--output',"$releaseData/after.json")
Invoke-Checked node @($dbTool,'plan','--target','production','--snapshot',"$releaseData/after.json")
```

Only a verified result with reviewed counts, committed receipts, matching protected data and zero pending operations permits cutover. A batch labeled conflict or outcome-unconfirmed stops the command. For an uncertain outcome, keep the exact inputs and rerun the same apply command. It skips atomic receipts and safely resumes missing batches. For a precondition conflict, preserve receipts, snapshot the current state with a fresh filename and review a new plan before any further apply. If a previous plan applied partway, keep both plans and verify the final state before release.

For rollback, use the same reviewed plan and write credentials under the freeze.

```
Invoke-Checked node (@($dbTool,'rollback','--dry-run') + $planInput)
Invoke-Checked node (@($dbTool,'rollback','--confirm-writes') + $planInput + $readConfirm)
```

Rollback processes committed batches in reverse order and journals each reversal. It restores only matching migration fields and advances revisions. A conflict stops rollback at that batch and preserves the newer row. A newly created website settings record may remain as an empty revisioned shell. Counter fences and receipts remain for concurrency and audit. After rollback, export a new read-only snapshot, compare protected data and affected fields to the before-image, and reconcile any merchant edits. A rolled-back plan cannot be reapplied. Review a new snapshot and digest.

## 6. Explicit staging and direct update of main

The baseline is `59651b89590b4bf664d221e6e7486c62581042a4` on `feature/v12-storefront`. Start with an empty index. This sequence checks the exact list and stages in literal path chunks, including deletions. The branch verification and set comparisons prevent unrelated staging.

```
Assert-V12AcceptedTree -Inventory $acceptedSourceHashes
if ((git branch --show-current) -ne 'feature/v12-storefront' -or
    (git rev-parse HEAD) -ne '59651b89590b4bf664d221e6e7486c62581042a4') { throw 'Unexpected release branch or baseline' }
if (git diff --cached --name-only) { throw 'Index already contains staged work' }
$manifest = Get-Content docs/V12_RELEASE_PATHS.json -Raw | ConvertFrom-Json
$approvedPaths = @($manifest.added) + @($manifest.modified) + @($manifest.deleted)
if (@($approvedPaths | Sort-Object -Unique).Count -ne $approvedPaths.Count -or
    @($approvedPaths | Where-Object { $_ -notmatch '^[a-zA-Z0-9._/@-]+$' }).Count) { throw 'Invalid manifest paths' }
$changedTracked = @(git -c core.safecrlf=false diff --name-only)
if ($LASTEXITCODE) { throw 'Cannot read tracked changes' }
if (Compare-Object ($changedTracked | Sort-Object) ((@($manifest.modified) + @($manifest.deleted)) | Sort-Object)) {
    throw 'Tracked changes differ from the reviewed paths'
}
$untracked = @(git ls-files --others --exclude-standard)
if ($LASTEXITCODE) { throw 'Cannot read untracked paths' }
foreach ($entry in $manifest.added) {
    if ($entry -cnotin $untracked) { throw "Missing approved untracked path $entry" }
}
for ($offset = 0; $offset -lt $approvedPaths.Count; $offset += 30) {
    $last = [Math]::Min($offset + 29, $approvedPaths.Count - 1)
    Invoke-Checked git (@('--literal-pathspecs','add','-A','--') + $approvedPaths[$offset..$last])
}
$staged = @(git diff --cached --name-only)
if ($LASTEXITCODE -or (Compare-Object ($staged | Sort-Object) ($approvedPaths | Sort-Object))) {
    throw 'Index does not match the reviewed path set'
}
$unstaged = @(git -c core.safecrlf=false diff --name-only)
if ($LASTEXITCODE -ne 0 -or $unstaged.Count) { throw 'Working tree changed while staging the release' }
Invoke-Checked git @('diff','--cached','--check')
Invoke-Checked git @('diff','--cached','--name-status')
```

Commit and fast-forward remote main inside the same controlled release window. Keep the ingress fence active and retain the audited API, worker and database configuration. A push can trigger Render immediately. The release preflight, responsive upload and verification, restorable backup, and reviewed migration verification in sections 2–5 must have passed. Rerun the remote baseline check immediately before pushing. Git rejects a concurrent remote change with its normal non-force update.

```powershell
Assert-RemoteMainBaseline
Invoke-Checked git @('commit','-m','Release Tap & Wrap v12 storefront')
$releaseCommit = (git rev-parse HEAD)
if ($LASTEXITCODE -or $releaseCommit -notmatch '^[a-f0-9]{40}$') { throw 'Cannot identify the release commit' }
$parent = (git log -1 --format=%P HEAD)
if ($LASTEXITCODE -or $parent -cne $releaseBaseline) { throw 'Release commit must have the audited baseline as its sole parent' }
Assert-RemoteMainBaseline
Invoke-Checked git @('push','origin','HEAD:refs/heads/main')
$remoteRelease = @(git ls-remote --exit-code origin refs/heads/main)
if ($LASTEXITCODE -ne 0 -or $remoteRelease.Count -ne 1 -or ($remoteRelease[0] -split '\s+')[0] -cne $releaseCommit) { throw 'Remote main does not match the release commit' }
```

## 7. Render, Cloudflare and operational checks

1. Keep v11.2 traffic isolated through cutover. The baseline Product, Cart and Order models use strict schemas. v11.2 has no Stage 3 content fields or complete v12 extras, personalization and delivery contracts. Additive DDL is safe to prepare while old writers are fenced. Never rely on an old writer or admin save to round-trip updated v12 data. Keep a matched rollback plan and avoid downgrading an API that has accepted v12 cart/checkout writes.
2. Deploy the reviewed v12 commit to the Render API through the existing main release flow. Check that the Render commit matches the approved source and that the service passed schema verification. Confirm /health/live, /health/ready, /api/v1/status and the intended Atlas target privately. Check public catalogue, active occasions, four priced gifts, an unpriced gift, alias/canonical resolution, a genuine withdrawn 404 and protected gallery order. Review logs for schema, Origin, media and session errors. Check current API against the new frontend before reopening writes.
3. After the matching Render deployment passes readiness, set `CATALOG_RESPONSIVE_MANIFEST_SHA256` to the reviewed digest through the approved Render configuration. Verify the restarted deployment still uses the same source commit and that the public Product API returns the intended verified derivatives. Confirm originals remain available. Only then resume [tokenless SEO renewal](SEO_TOKENLESS_RENEWAL.md) after the new API is healthy. Check that the Cloudflare Git Build production target is `seo-publication` and that it deploys compatible assets and the matching exact publication ID. Dispatch the reviewed main workflow. Watch the resulting run and Cloudflare Worker build and record the Git SHA, Render deployment, Cloudflare version and publication ID/expiry. Query URLs and private paths must stay noindex. Verify robots, sitemap pages, and canonical product HTML. The publication binds the current derivative source set. Old signatures fail closed until the matching publication is live.

```
Invoke-Checked curl.exe @('--fail','--silent','--show-error','https://api.tapandwrap.net/health/live')
Invoke-Checked curl.exe @('--fail','--silent','--show-error','https://api.tapandwrap.net/health/ready')
Invoke-Checked curl.exe @('--fail','--silent','--show-error','https://api.tapandwrap.net/api/v1/public/occasions')
Invoke-Checked gh @('workflow','run','seo-renewal.yml','--ref','main')
Invoke-Checked gh @('run','list','--workflow','seo-renewal.yml','--branch','main','--limit','5')
# Set $renewalRunId to the run just dispatched, then:
Invoke-Checked gh @('run','watch',$renewalRunId,'--exit-status')
Invoke-Checked curl.exe @('--fail','--silent','--show-error',"$approvedStorefrontOrigin/robots.txt")
Invoke-Checked curl.exe @('--fail','--silent','--show-error',"$approvedStorefrontOrigin/sitemap.xml")
Invoke-Checked curl.exe @('--silent','--show-error','--head',"$approvedStorefrontOrigin/shop?collection=other")
Invoke-Checked curl.exe @('--silent','--show-error','--head',"$approvedStorefrontOrigin/checkout")
```

4. Read-only verification includes sample original and derivative object responses, content type and image dimensions, production cookies and noindex headers, installed email configuration presence, payment destination display, COD and InstaPay choice display, delivery request UI, managed media display and role restrictions. Use a known approved owner account only to inspect admin, check a signed-out denial and inspect allowed media/configuration without saving. Never place a live order, reproduce historical payment proof in logs or notify a customer. If an approved provider test needs a private file, use the exact staging CORS origin and a disposable synthetic fixture. Verify type/size checks, object privacy, owner access, explicit admin view, cross-session denial and expiry. This creates staging records and contacts private storage, so authorize it separately. Check R2 logging or console configuration without opening private objects for production read-only acceptance.
5. To verify real email delivery, separately authorize one allowlisted recipient outside the production queue. Follow [the secured Gmail smoke procedure](PHASE_3_WEBSITE_COMPLETION.md) from a configured development terminal.

```
Push-Location server
try {
    Invoke-Checked npm.cmd @('run','email:smoke')
    # After separately authorized send and private terminal configuration:
    Invoke-Checked npm.cmd @('run','email:smoke','--','--send','--confirm-send','--recipient',$allowlistedSmokeRecipient)
} finally { Pop-Location }
```

6. Release ingress and background operations only after the matched surfaces and policies are reviewed. Restore prior approved feature settings as needed and leave unapproved launch options disabled. Review the first authorized real workflow separately. For an incident, close intake, keep historical obligations accessible, preserve checkout recovery and queues, and use the scoped migration rollback or a forward repair with operator review. An expired SEO artifact cannot be a release rollback target.

## Owner workflow

- In **Website**, upload separate desktop and mobile hero images and enter meaningful alternative text. Remove an image selection to use catalogue fallback art.
- In **Gifting**, edit and order occasions, add artwork, and manage the global signature extras list. Future empty occasions stay available in admin.
- In **Products**, edit display copy, contents and optional quantity, occasions, recipient tags, prices and verified stock. Use per-product extras policy as needed. Leave visible unpriced products available for WhatsApp enquiry.
- In **Categories**, replace department artwork. Use existing approved media controls to avoid changing catalogue identity or gallery order.
- In **Shipping**, configure actual rates, availability, date rules and cutoff. Until valid settings exist, use the existing optional requested-date and pending-charge workflow. Keep private uploads, checkout launch, feature flags and provider switches scoped to their approved use.
