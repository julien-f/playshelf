# Plan: find and retry the games an upstream didn't answer for

Branch `failed-games-retry`, worktree `.claude/worktrees/failed-games-retry`, closed by `node scripts/merge.js` (`--no-ff`). Feature log slug: `feature:failed-games-retry`.

## Need

A list's status line says "HowLongToBeat didn't answer for 1 game — Refresh details in a game's panel retries" but not which game: in a table of thousands of rows the user must hunt for ⚠ cells, and then retry one panel at a time. Journey D2 (an upstream is down); every persona hits it.

## Decisions (user-chosen 2026-12-18)

- **Retry + Show only these** on the failure lines; a filter, not a popover of names.
- Also in this change: **U275** (refused ≠ didn't answer) and **U188** (retry in the panel's Price card).
- Retry never forces: failures aren't cached (`lib/cache.js` `createCachedFetch`), so re-streaming the failed appids re-asks only the failed sources; the others are cache hits. Forcing would refetch all 5 sources of N games and bypass the protections ([integrations.md](docs/dev/integrations.md#trust-tiers)).
- Show uses the New tile's pattern (`newColumn`, `setNewOnly`, `NEW_KEY` in `layoutDraft`'s temporary filters): never saved in a view, the banner or `?tv=`.
- HowLongToBeat's 10-minute hold on a failed lookup (`lib/hltb.js` ~175), an open circuit breaker or a global budget make a retry fail again at once: accepted, no server change; the line says so (item 2). [B4, U2, F open question]

## Items

One commit each, test first.

1. **U275 — a refused source isn't "didn't answer".**
   - Server: `settleSources` (`server.js` ~875) returns `refused: [sources]` — every rejection with `isClientBudgetExhausted` (`.filter`, not `.find`) — apart from `failed`, which no longer lists them; `limited` stays one message (read by `dedupDetails`' `isRefused`, ~866). HLTB and tags refused because appdetails was (`namedPromise`, ~911/923) carry the flag and rightly land in `refused`. `fetchGameDetails` (~1000) merges both parts' `refused`; the stream and `GET /api/game-details/:appid` pass it on. [B2]
   - Mock: `client-limited` (`e2e/mockApi.ts` ~368) moves its sources from `failed` to `refused`. [B3, F7]
   - Client: `applyDetailsEvent` (`public/detailsEvent.ts`) keeps `row.refusedSources` per part like `failedSources`; `Game` (`public/types.ts`) gains it.
   - Cells (`markFailedSources`, `public/gameColumns.ts` ~832): a refused source shows a muted `⊘` titled `Not looked up: <limit message>`; panel chips/summaries (`public/panel.tsx` ~1534, `public/panelSummaries.ts` `missing`) likewise, no retry invite. [U5]
   - `failedSummary` (`public/ListRoute.tsx` ~985) counts `failedSources` only and no longer hides them behind the limit message: `<limit message> · HowLongToBeat didn't answer for 3 games`. [U5]
   - Proven by: `test/clientBudget.test.js` ~399 and ~430 flipped to `refused` with `failed` absent, plus a part with one refused and one failed source (each in its list) and a stream keeping `refused` per row while `limited` is sent once [B1]; `test/detailsEvent.test.js` (refused kept per part, cleared by a later answer); `test/panelSummaries.test.js` (refused → not "didn't answer"); e2e "D2 edge: past its share of lookups…" (`e2e/scenarios.spec.ts` ~5808) extended to the cells' ⊘ and the panel chips; e2e with refused and failed sources at once.

2. **Retry on the details failure line.**
   - `failedSummary` becomes structured: the counts text plus the failed appids. After all the parts joined by " · ", one nowrap group of `.btn--sm` buttons: **Retry** (and item 3's Show), wrapping together below the text at 390 px. The "— Refresh details in a game's panel retries" tail goes. [U4]
   - `retryFailedDetails()`: streams the rows with any `failedSources` through `streamGameDetails` (`public/ListRoute.tsx` ~2022) in a retry mode that leaves the load's progress counters alone, doesn't let `updateStatus` clear `statusText` (~1689), and when cut short or answered with an error (429, network) leaves rows as they were (no `NO_DETAILS` fallback) and keeps the error on the failed line, not in `statusText` (~2090). [B5, F6, F9]
   - While running the button reads `Retrying… 120 / 500` (disabled); the state resets in a `finally`, including on a stale generation (reload, view switch). [U6, F6]
   - When it ends: `loadedRows` re-snapshot (`loadedRowsDue = true`, ~983/1701) so Similarity, profiles and fits see the new values [F5]; if no failure cleared, the line reads `HowLongToBeat still didn't answer for 3 games — try again in a few minutes`, Retry enabled again [U2]; if `limited` arrives mid-retry, Retry goes and the limit message shows.
   - Hidden while the list's own stream runs (`STREAM_MAX_PER_IP` = 2) and when every failure is a refusal.
   - Cell tooltip (`public/gameColumns.ts` ~851): `HowLongToBeat didn't answer — Retry above the table, or Refresh details in the game's panel`. [U]
   - Mock: a per-appid failure state (HLTB fails for 2 named appids; the rest answer), brought back with a second `mockApi(page)` as D2.3 does, documented in the header and covered in `test/mockApi.test.js`. [B3, F7]
   - Proven by: e2e "D2: Retry on the status line refetches only the failed games and clears the ⚠" (second request's body holds just those 2 appids, no `refresh`; cells filled; line gone); edges: a retry that fails again shows the "still didn't answer" text and re-enables Retry; the retry stream answers 429 → rows unchanged, line kept, Retry enabled [B5]; reload mid-retry → no stuck "Retrying…" [F6]; `limited` mid-retry; no Retry when only refusals.

3. **Show only these — filter the table to those games.**
   - A hidden computed column (`failedColumn`, `filterable:false`, not sortable/groupable) whose value lists the row's failure groups: `details` (any `failedSources`) and/or `prices` (`pricesFailed` and not refused) — an array if the include filter matches arrays (as Tags), else one value per line.
   - **Show only these** (`aria-pressed`) beside Retry toggles its value in the include filter, registered as a temporary filter in `bindLayout`'s `filters` next to `NEW_KEY` (`public/ListRoute.tsx` ~2257), on every list kind. [U4]
   - While on, it shows the failing sources' columns that were hidden, and hides them again when turned off, as `setNewOnly` does with Arrived (`arrivedShownByNew`, ~2404). [U1]
   - An effect clears it once that line's count reaches 0 (an open panel stays open).
   - `shareTableView` (`public/tableViewPrefs.ts` ~53) drops temporary keys (`withoutTemporary`), which also fixes New's filter leaking into `?tv=`. [F3]
   - With other filters active it can show 0 rows while the count is above 0: accepted; the table's existing empty state applies. [U7, F8]
   - Proven by: e2e "D2: Show only these filters the table to the games an upstream didn't answer for" (pressed → only those rows; HLTB's column hidden beforehand is shown; no "Unsaved changes"; Retry succeeds → filter gone, column hidden again, full table back); edges: one failed game; Share while pressed → link without the filter [F3]; a panel Refresh details fixing the last failed row while pressed (panel stays open); Show on the price line; Show with a search matching none of them (empty state).

4. **U188 — prices: Retry on the price line and in the Price card.**
   - A refused price batch (`refusalMessage(err)`, ~2141/2143) no longer sets `pricesFailed`: rows get `pricesRefused` (or a list signal), so the price line, Show and the cells' ⚠ appear only for real failures. [F2]
   - The price line's failed text `PRICES_FAILED` (`public/priceLoading.ts` ~25) becomes `IsThereAnyDeal didn't answer for prices of N games`, with **Retry** and **Show only these**. [U3]
   - Retry: `retryFailedPrices()` builds its subset from `priceTargets()` (~901, keeps a bundle's gids) filtered by `pricesFailed`, runs `loadPrices` unforced in a retry mode that keeps the line's text until a result comes in (`setPriceStatusText('')` ~2107 skipped); disabled while it or `refreshingPrices()` runs. The subset logic lives in `public/priceLoading.ts` as a pure function. [F4, B8]
   - Price card (`public/panel.tsx` ~1003): "IsThereAnyDeal didn't answer." gets a Retry through a host callback beside `onRefresh` (`public/AppShell.tsx` ~264), `routeHandlers.retryPrice(game)` → the list's unforced `loadPrices([{appid, gid}], gen)`; a standalone game uses `refetchPrice(false)` (a bare `refetch()` forces, `isForced` ~466). No Retry when refused, by the list's state or `priceRefusal`. [F1]
   - Cell tooltip for prices (`public/gameColumns.ts` ~850) points to the Retry above the table.
   - Proven by: `test/priceLoading.test.js` for the subset (none, one, all failed; a bundle's gids kept) [B8]; e2e "D2: a failed price batch retries from the list and from the Price card" opening a game from the list (mock: ITAD fails on the first `/api/prices`, answers next); edges: on a bundle [F4]; `client-limited` → price line shows the refusal, no Retry, no ⚠ [F2]; the Price card of a standalone lookup.

5. **Docs.**
   - `docs/user/features.md`: the status line's Retry/Show only these; the Price card's retry. `docs/dev/journeys.md` D2: step 3 and Done when → Retry from the status line, Show only these to find the games; HLTB's pause noted. `docs/dev/integrations.md` request volume: a retry re-asks only the failed sources, the rest are cache hits, appdetails stays under `STORE_DETAILS_MAX_PER_5_MIN` [B7]. `docs/dev/improvements.md`: U275 and U188 removed. `docs/dev/glossary.md` if a new label needs it. CHANGELOG: one entry at the merge.
   - Proven by: `npm run check` (doc-refs, doc-lint, journeys) passing.

6. **A whole-game stream fallback says the game failed.** The stream's fallback for a game whose `fetchGameDetails` threw (`server.js` ~1580) sends no `failed`, so it reads as "no data" and is never a retry target. Send `failed: [...FAST, ...STORE]` there. [B6]
   - Proven by: a server test of that fallback carrying every source in `failed`.

## Dropped

- A popover listing the failed games' names: a new popover, poor past ~10 games; Show only these covers it with the table.
- A forced batch retry: refetches every source of N games and bypasses the client share and HLTB's hold.
- Retry for a bundle's or PC Game Pass's games Steam didn't answer for: not rows, needs a new server path; reload works.
- A per-game `retryAt` from the server for HLTB's hold: widens the protocol for little gain. [B4]
- Counting only rows that pass the other filters in the line: the line reports the list, not the view. [F8]

## Open questions

None.
