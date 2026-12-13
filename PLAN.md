# Wishlisted games vs 1-year lows

Branch: `wishlist-lows`

## Problem

A bundle can't be judged against waiting for a sale: for the current account's wishlisted, not-owned games in it, nothing says what they cost through the bundle vs the sum of their 1-year lows. Tier value and New to you compare with today's best deals; `/bundles` shows no price for them at all. Chosen with the user: bundle page first, then a `/bundles` column using the same helper.

Decisions:

- Baseline is ITAD's `historyLow.y1` (row `lowY1`, region currency).
- Bundle page: a hero tile, not the tier headers.
- Cost of the wanted games = cheapest base tier holding every wanted base game (`savingTier`, `public/bundleRows.ts:588`, range max honoured) + each add-on tier holding a wanted add-on game, once per add-on tier; Pick & mix = `cheapestPicks(tiers, n)` (`bundleRows.ts:88`). In the cost's currency; lows converted with `convert` (as `sumBestDeals`, `bundleRows.ts:550`), shown with `formatWithEstimate`.
- A package gid counts as wanted when any of its appids is on the wishlist and not all are owned; once per gid (`onePerGid`).
- Unknowns (a wanted game without a 1-year low, a wanted game of unpriced tier, unknown ownership) → no verdict, "N wishlisted · K without a 1-year low"; never a silently short sum. No wanted game → no tile, empty cell.
- The tile ignores a pressed tier chip: its question is what the wishlisted games cost.
- `/bundles` fetches prices once per visit: union of wanted gids across active resolved bundles, deduped, after ownership is known; one `postPrices({gids})` (`public/priceLoading.ts:82`) chunked at 500. ≤1 ITAD call cold, 0 warm (`itad-price:{country}:{gid}`, 12 h, shared with the Wishlist page's load); ITAD is Sanctioned, no volume revisit. Expired bundles: none.
- Wording (glossary): "1-year low(s)", "wishlisted", Tier Price; verdict as `savingsText` (`bundleRows.ts:131`): "saves €19" / "€4 more".

## Items

1. Helper `wishlistVsLows` in `public/bundleRows.ts`: wanted games `{gid, tierPrice, tierPriceMax, addon, lowY1, priceCurrency}`, `BundleTierSummary[]`, `PickTier[]`, region currency → `{count, cost, currency, lows, missing}` or null. Proven by: `test/bundleRows.test.js` cases, seen failing first — tiered (cheapest tier holding all; a range game uses its max), add-on added once, Pick & mix via `cheapestPicks`, a missing low → `lows: null, missing: 1`, a Varies game → no cost, lows in another currency converted, package counted once, nothing wanted → null.
2. Bundle page tile "Wishlisted" in `public/ListRoute.tsx`'s hero beside New to you (`ListRoute.tsx:3457`): value = count, sub = "€12.00 tier vs €31.00 at 1-year lows · saves €19.00", toned like New to you's saving; only with an account, known ownership and loaded prices. Docs: `docs/dev/game-table.md` (hero), `docs/user/features.md`. Proven by: e2e `B1 edge: Wishlisted tile compares the tier with the wishlisted games' 1-year lows` (two wishlisted not-owned games in different tiers, one owned wishlisted game excluded; a variant with a missing low shows "without a 1-year low"), seen failing first; Look on dev:mock at 1440×900 and 390×844.
3. `/bundles` column "vs 1-Year Lows" after New to you, visible by default: `BundleRow` keeps the helper's inputs (tier summary via `bundleTierSummary`, per-gid tier fields via `flattenBundleGames`, pick tiers); `public/BundlesBrowseRoute.tsx` loads the wanted gids' prices once ownership is known; cell = toned verdict, hover = the full sentence; value = saving in region currency (desc = best first, missing last); "…" while loading, "—" with no account, expired or unknown, empty with nothing wanted. Docs: `docs/dev/game-table.md` (`/bundles`), `docs/dev/bundles-and-prices.md` (request volume), `docs/user/features.md`. Proven by: unit test of the row → helper input mapping in `test/bundleRows.test.js`; e2e `B1 edge: /bundles ranks bundles by what their wishlisted games save over 1-year lows`, asserting one prices request carrying only wanted gids, and none without an account; Look at both widths.

## Dropped

- Best deal as baseline: Tier value and New to you already show it. All-time low: too harsh.
- Verdict in the tier headers: they already carry a best-deals verdict; a second "saves" there worsens U255, and a phone shows ~30 characters of a header.
- Scoping the tile to a pressed tier: a press below the wanted games' tier leaves nothing to compare.
- Hover-only total on the Wishlist cell: hover-only information, still needs the price fetch.
- Pricing every game of every bundle on `/bundles`: 3–6 calls and client-side chunking for no use.

## Open questions

- None; U244 (per-tier totals of all lows) and U255 (two "saves") stay out of scope.
