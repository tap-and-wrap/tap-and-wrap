# Tap & Wrap v12 integrated regression correction 3

The operator replayed all 61 previous browser failures successfully, with 57 default Edge cases and four builder-enabled cases. The subsequent connected run passed 74 of 76 tests and 20 of 22 spec batches. The fail-fast sequence stopped before specialized verification.

The two original failure contexts and trace archives were copied into ignored `local-data/v12-regression-3-original/`. Each copy matched its source SHA-256. The traces below are identified by their original browser output directories.

## Engraving draft navigation

The `browser-57780` snapshot showed the standalone engraving draft open on `Make it personal` after the nine-type catalogue loaded and the legacy cart line was created. The test timed out looking for the retired generic `Customize` header link. The same snapshot showed `Shop All` linking to `/shop?collection=all`. This was a test-contract mismatch.

The corrected test uses the visible `Shop All` link, checks the new URL and absence of the builder, then goes Back to the exact legacy edit URL and checks that the Arabic multiline draft survives. It still exercises the nine types, all modes, responsive layouts, 100 EGP line price, private artwork exclusion, one-line replacement and upfront COD checkout through the guest receipt. The owner-scoped notification still says `Engraving added to cart.` Both saves now use the existing connected helper to require HTTP 201, an identical owner-scoped cart read and the accessible header cart count before checking that notification.

## Catalogue pagination and EGP filters

The `browser-58187` DOM showed `Shop all gifts`, `27 products` and an enabled `Show more` button. The real browser request sent `q=ConnectedCatalogBatch3`, `sort=price_asc`, `page=1`, and `limit=20` with no collection parameter. Its 200 response contained 20 Other Gifts with two pages and a total of 27, matching the direct API request with `limit=99`. The direct page-two request returned seven from the same collection and total. The search URL already resolves to all gifts. The fixture classification did not need changing.

The test was waiting for the retired `Next page` control and expected a replacement page in a flow that appends. It now verifies exact product order against the API, verifies the browser's real request and response for both pages, and checks that `Show more` appends seven to the original 20 while updating the URL. Back restores the exact initial 20. A direct page-two visit shows exactly the seven API products without the initial page. The existing page cap, approval and visibility counts, monetary validation, decimal draft input, price-filter result, and Clear All search/sort checks remain in place.

## Changed files

| Path | Change |
| --- | --- |
| `client/connected-e2e/engraving-contracts.spec.js` | Accessible draft navigation and stronger owner-scoped cart assertions. |
| `client/connected-e2e/operations-contracts.spec.js` | Real browser/API comparison, Show more, direct page two and Back coverage. |
| `docs/V12_FINAL_RELEASE_RUNBOOK.md` | Latest checkpoint and targeted replay. |
| `docs/V12_REGRESSION_CORRECTION_3.md` | Findings, commands and verified scope. |
| `docs/V12_RELEASE_PATHS.json` | Exact paths for the two corrected specs and this handoff. |

The application, fixture data and launcher needed no changes. Verification used the existing disposable runner. No production service, storage, payment or email was called.

## Targeted verification

Run from `client`. The selector for the engraving file excludes other specs ending in `engraving-contracts.spec.js` and activates its normal engraving and checkout fixture. The operations selector uses its existing checkout-disabled fixture.

```
npm.cmd run test:contracts -- '^.*[/\\]engraving-contracts\.spec\.js$' --grep 'connected builder: nine types'
if ($LASTEXITCODE -ne 0) { throw 'Focused engraving case failed' }
npm.cmd run test:contracts -- 'operations-contracts\.spec\.js$' --grep 'real public query contract'
if ($LASTEXITCODE -ne 0) { throw 'Focused catalogue case failed' }
```

Both previously failing cases passed individually and their fixtures stopped cleanly. To replay both complete affected specs, run:

```
npm.cmd run test:contracts -- '[/\\]engraving-contracts\.spec\.js$'
if ($LASTEXITCODE -ne 0) { throw 'Engraving spec failed' }
npm.cmd run test:contracts -- 'operations-contracts\.spec\.js$'
if ($LASTEXITCODE -ne 0) { throw 'Operations spec failed' }
```

| Check | Actual result |
| --- | --- |
| Focused engraving case | 1/1 passed in 18.9 seconds |
| Focused catalogue case | 1/1 passed in 10.4 seconds |
| Complete engraving spec | 5/5 passed in 46.8 seconds |
| Complete operations spec | 5/5 passed in 21.3 seconds |
| Changed-spec ESLint and Node syntax, Git whitespace | Passed |

All four disposable fixture runs stopped cleanly. The release manifest contains 46 additions, 160 modifications and four deletions, totaling 210 paths. The 95 unrelated exclusions were preserved. The index is empty on `feature/v12-storefront` at `59651b89590b4bf664d221e6e7486c62581042a4`.

The subsequent specialized steps and full integrated commands are in [the final release runbook](V12_FINAL_RELEASE_RUNBOOK.md). The earlier 74/76 connected run and focused correction remain separate results. The complete post-correction connected run and pending specialized suites remain operator verification.
