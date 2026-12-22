# C339 — derive a list's table from its sources

Branch: `c339-list-traits` (worktree `.claude/worktrees/c339-list-traits`), closed with `git merge --no-ff` via `node scripts/merge.js`.

## Problem

`public/ListRoute.tsx` picks columns, default-visible columns, sort and per-player features by route kind (`ListKind`, 9 values): three ternary chains in `load()` (`ListRoute.tsx:3255-3335`) and `kind === 'compare'` 21 times. So the same formula renders differently by the page that opened it:

- a saved comparison (`/lists/<id>`, a dynamic list grouping 2+ Owned sources by membership) has no per-player Played / Recently Played, no Group Fit, no Players profiles and no per-player hours in the panel's Owned by (U237);
- a comparison has no price columns, so pricing what a missing player should buy means opening each panel (U271, journeys.md's C2 "Done when").

Criteria: (1) U237 and U271 closed; (2) one pure function decides the table from what the list is, so saved, shared and live forms of one formula can't drift again; (3) no added request volume beyond what U271 needs, within [integrations.md](../docs/dev/integrations.md#trust-tiers)' tiers; (4) C174 (fold compare into shared) becomes a deletion.

Chosen approach (brainstorm 2026-12-22): **traits**. A pure `listTraits()` derives what a list is from its resolved formula (players, priced, tiered, Game Pass, ranked, pick bundle, grouped by membership, ownership stamped); a pure `listTable(traits, deps)` builds columns, default-visible keys, sort and grouping from them. The route kind keeps only loading, the URL and the hero. Every route kind already maps to a source ref (`currentSource()`, `ListRoute.tsx:1206`), so a kind without a stored formula gets traits from that one source.

U244 (totals on grouped price columns) is a separate fix after this one: independent, it only gains reach from item 4.

## Items

1. Extract the three ternaries verbatim into `public/listTable.ts`: the column-set constants (`OWNED_COLUMNS`…`SHARED_TIERED_COLUMNS`, `*_DEFAULT_VISIBLE`, `*_DEFAULT_SORT`, `ListRoute.tsx:556-836`) and one function of today's inputs (kind, priced, tiered, pick bundle, ranked, compare players, closures for Group Fit / Taste Fit / tag match / similarity) returning `{ columns, defaultVisible, sort, groupBy }`; `load()` calls it. No behaviour change. Proven by: `test/listTable.test.js`, written against the extracted function before any later item, pinning each kind's column keys, default-visible keys, sort and groupBy (priced/unpriced, tiered, ranked, pick bundle, compare with 2 and 3 players); `npm run test:e2e` passing unchanged.
2. `listTraits(kind, list, get, accounts)` in `public/listTable.ts`, pure: `players` (one per top-level `account-owned` source, a Family account counting as one player, only when there are 2+), `priced` (today's `hasPrices()`), `tiered`, `gamePass`, `ranked`, `pickBundle`, `groupedByMembership`, `stampsOwnership`. `listTable` takes traits instead of the kind; the kind leaves `load()`'s column choice. Same output as item 1 for every kind. Proven by: `test/listTable.test.js` — item 1's cases now built through `listTraits`, unchanged expectations; trait cases for one Owned source (no players), a Family plus an account (2 players), a nested user-list source (not a player), Owned + Wishlist mixed (no players, priced), a ranked list over a comparison.
3. Players trait drives every per-player feature wherever it holds: the Played / Recently Played columns and Group Fit (`ListRoute.tsx:3277`), the Players profiles section (`playersSection`, `:4273`), Group Fit's note (`:4438`), `groupFits`/`playerProfiles` (`:4174`, `:4180`), the panel's Owned by (`getOwners`/`hasOwners`, `:4823-4826`) and the membership column's player labels (`:3345`). The user-list and shared load paths collect owners through `createDefaultFetchers`' `onOwners` as the compare path does (`:2921-2936`), into the same `comparePlayers` (renamed `players`). Fixes U237. Proven by: an e2e scenario saving a comparison and opening `/lists/<id>`: per-player Played and Group Fit columns, the Players section, the panel's Owned by with each player's hours; the existing compare scenarios unchanged.
4. Prices where players hold: `priced` also when a list has players and some row is lacked by at least one of them; only those rows are priced (`loadPrices`, `ListRoute.tsx:2297`), so an Intersect (every row owned by all) gets no price columns and a two-library Union prices only the games one side lacks. Best Deal default-visible, the rest in the column picker; sortable like Wishlist's. Without ITAD, no price columns (today's rule). Fixes U271. Proven by: unit test of the rows-to-price selection (Intersect → none, Subtract, Group by membership, a Family as one owner, a row every player owns left unpriced); e2e: a comparison's "missing Bob" group shows Best Deal and sorts by it; with ITAD off, no price columns.
5. The remaining formula checks spelled `kind === 'compare'` go through traits; what stays on the kind is loading (`:2715`, `:2847`), the layout key (`:1748`, `:2449`), the hero's Edit players / mode select / "Players" tile wording and the empty-comparison form (`:3909`, `:3963`, `:4014`, `:4710`, `:4921`, `:4990`, `:5015`). Proven by: a reviewed `grep -n "kind === 'compare'" public/ListRoute.tsx` listing only those; `npm run check` and `npm run test:e2e` passing.
6. Docs and backlogs: [game-table.md](../docs/dev/game-table.md) (a list's table comes from its traits; how a kind maps to them), [lists-and-accounts.md](../docs/dev/lists-and-accounts.md) (a saved comparison keeps players), [taste.md](../docs/dev/taste.md) (Group Fit and Players on saved lists), [features.md](../docs/user/features.md) (prices on comparisons, per-player columns on saved ones), [integrations.md](../docs/dev/integrations.md)/[bundles-and-prices.md](../docs/dev/bundles-and-prices.md#prices) (a comparison's price volume: ⌈lacked rows/500⌉ requests a visit); close C339, U237, U271; C174 rewritten as the deletion it now is, C178 narrowed. CHANGELOG entry at the merge. Proven by: `npm run check` (doc-lint, changelog) passing.

## Dropped

- Targeted patches (add `compare` to the priced branches, reuse the comparison's player columns for saved lists): closes both gaps but adds kind checks, and C174 stays as hard.
- U271 alone (C339's cheaper path): saved and live comparisons keep diverging.
- Folding compare into shared (C174) on this branch: too large together; this branch makes it a deletion.
- Pricing every row of a comparison: rows every player owns need no price, and a Union of two large libraries would cost thousands of lookups.
- Ranking creator and Recently Looked Up pages through traits beyond item 2's mapping: no journey asks yet.

## Open questions

- Players on ops other than Group by membership: a live comparison shows per-player Played for every op; proposed the same rule for saved lists (2+ top-level Owned sources, any op), Players profiles still only for Union and Group by membership.
- A saved comparison whose list already stores a `tableView` keeps its stored visible columns, so the new Played/Group Fit/price columns start hidden there: accept (the picker shows them), or add the new keys once?
- Mixed lists (Owned + someone's Wishlist): proposed no players unless 2+ Owned sources; with 2+ Owned plus other sources, players are the Owned ones only.
