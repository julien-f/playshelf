# Wishlisted games vs 1-year lows

Branch: `wishlist-lows`

## Problem

A bundle can't be judged against waiting for a sale: for the current account's wishlisted, not-owned games in it, nothing says whether buying into the bundle beats buying them at their 1-year lows. Tier value and New to you compare with today's best deals; `/bundles` shows no price for them at all. Chosen with the user: bundle page first, then a `/bundles` column using the same helper; then, at the user's invitation to challenge the request, the best tier rather than the one holding every wanted game.

Decisions:

- Baseline is ITAD's `historyLow.y1` (row `lowY1`, region currency): lowest across every shop ITAD tracks; a never-discounted game's equals full price; a free game's 0 is a value, not missing (P4).
- **Best option, not "all of them"**: per priced base tier (cumulative; a range game counts from its `tierPriceMax`, F2), the wanted base games it holds, their lows summed minus the tier price; the largest saving wins, ties to the cheaper tier. Plus each add-on tier whose own wanted games' lows exceed its price. Pick & mix (`bundlePricingModel(tiers) === 'pick'`, branched on first, never reading `tierPrice`, F1): for k = 1…n the k wanted games with the highest lows against `cheapestPicks(picks, k)`'s cost, the largest saving wins; no `picks` → no verdict. Result: games held of wanted, cost, their lows, the difference.
- Sums in the cost's currency; lows converted with `convert` (as `sumBestDeals`, `bundleRows.ts:550`); a `convert` returning null counts as missing (F8). The sort value converted to the region currency likewise, else null.
- Wanted gid (`wantedGids`, beside `bundleOwnership` `bundleRows.ts:214`, F7): any of its appids on the wishlist and not all owned; once per gid; an unresolved or failed gid or unknown ownership → unknown.
- Three states kept apart (F4, P2, U3): loading (`lowY1` undefined), failed (prices request failed or `pricesFailed`, `priceLoading.ts:69`) and no low (null). Any wanted game without a low → no verdict, "1 without a 1-year low" shown visibly (U4); failed → ⚠ with "IsThereAnyDeal didn't answer" (`PRICES_FAILED`'s wording) and a retry. "—" only for no account and expired bundles.
- Wording (U1, U5): the baseline is named, never a bare "saves": "€19.00 under 1-year lows" / "€4.00 over 1-year lows" / "same as 1-year lows". Tile "Wishlist", value "2 of 3" (games held of wanted); column "Wishlist vs Lows". Amounts in the region currency only (≈ when converted, U6).
- The tile ignores a pressed tier chip and says "whole bundle" while one is pressed (U7).
- `/bundles` prices: a `priceByGid` map and `requested` set, cleared when the region or the account changes (F3, P3); an effect `on([wantedGidsKey, regionCode])` (joined-string memo, so an ownership peek bump doesn't refire) requests only wanted gids not yet requested, through `postPrices` chunked at the server's 500 (reusing `loadPrices`' chunk loop, `ListRoute.tsx:2108`, moved to `priceLoading.ts`), behind a `createStaleGuard`. Nothing requested without an account, before ownership is known, or with no wanted gid (F9, P6).
- Volume (P1): `⌈wanted/500⌉` requests per visit (usually 1), `⌈uncached/200⌉` ITAD calls cold (`BATCH_MAX`, `lib/itad.js:29`), 0 warm (`itad-price:{country}:{gid}`, 12 h, shared with the Wishlist page); shares `pricesLimit`'s budget with bundle opens. ITAD is Sanctioned.
- Price age (P5): the column's prices are ≤12 h old like the bundle page's; recorded as an exception in `docs/dev/data.md` instead of a Prices tile on `/bundles`.

## Items

1. Helpers `wishlistVsLows` and `wantedGids` in `public/bundleRows.ts`; widen `BundleListItem`'s tier games (`addon`, slug, title, type) so `flattenBundleGames` takes a list item (F6). Proven by: `test/bundleRows.test.js` cases, seen failing first — best tier beats the one holding all (a pricey tier holding one more game loses), tie → cheaper tier, range game from its max, add-on only (no base game wanted), an add-on with no saving left out, Pick & mix (a row with non-null `tierPrice` still costed by picks; no picks → null), a missing low, a free game's 0 low counted, failed vs missing, `convert` null → missing, a package gid wanted when one appid is wishlisted and not when all owned, unresolved/failed gid → unknown, nothing wanted → null.
2. Bundle page tile "Wishlist" in `public/ListRoute.tsx`'s hero beside New to you (`ListRoute.tsx:3457`): value "2 of 3", sub "€5.00 tier vs €15.00 at 1-year lows · €10.00 under", toned like New to you's saving; states: no account, ownership loading, nothing wishlisted (no tile), failed (⚠), missing low. Docs: `docs/dev/game-table.md` (hero), `docs/user/features.md`, `docs/dev/journeys.md` B1 (U9). Proven by: e2e `B1 edge: Wishlist tile compares the best tier with the wishlisted games' 1-year lows`, seen failing first, on a Family account (Alice+Carol: Carol owns 1426210, F5), the wanted games split over tiers and `lowY1` ≠ best deal through `page.route` overrides (as `scenarios.spec.ts:4595`, U2), exact text asserted; variants: one low missing, `/api/prices` answering 502, a Pick & mix bundle. Look on dev:mock at 1440×900 and 390×844, with a USD bundle.
3. `/bundles` column "Wishlist vs Lows" after New to you, visible by default: `BundleRow` keeps the helper's inputs; `public/BundlesBrowseRoute.tsx` loads prices as decided; cell = toned verdict text, its sentence also in the hover; value = difference in region currency (desc = best first, missing last); "…" loading, ⚠ failed with a note line beside the existing one (`BundlesBrowseRoute.tsx:360`) offering a retry, "1 without a 1-year low" visible, "—" no account/expired, empty with nothing wanted. Docs: `docs/dev/game-table.md` (`/bundles`), `docs/dev/bundles-and-prices.md` and `docs/dev/integrations.md` "Request volume" (P7), `docs/dev/data.md` (P5), `docs/user/features.md`, `docs/dev/journeys.md` B1. Proven by: e2e `B1 edge: /bundles ranks bundles by their wishlisted games against 1-year lows`, seen failing first — exact cells and sort order with a missing-low bundle, one prices request carrying only wanted gids, none without an account, none before ownership is known, none with no wanted gid, a 502 showing ⚠ and its retry succeeding, a region change mid-load dropping the stale reply; unit test of the chunking helper at 500/501 gids. Look at both widths.

## Dropped

- Best deal as baseline: Tier value and New to you show it. All-time low: too harsh.
- Cheapest tier holding every wanted game: one wanted game in the top tier makes a good small tier look bad.
- Verdict in the tier headers: they already carry a best-deals verdict (U255), and a phone shows ~30 characters of a header.
- Scoping the tile to a pressed tier: a press below the wanted games leaves nothing to compare.
- Hover-only total on the Wishlist cell; "—" for a failed or missing low (U4).
- Pricing every game of every bundle on `/bundles`: several calls for no use.
- A per-game "effective bundle price" on the Wishlist: splitting a tier's price among its games is arbitrary.

## Open questions

- None; U244 (per-tier totals of all lows) and U255 (two "saves") stay out of scope.
