# Plan: find and retry the games an upstream didn't answer for

Branch `failed-games-retry`, worktree `.claude/worktrees/failed-games-retry`, closed by `node scripts/merge.js` (`--no-ff`). Feature log slug: `feature:failed-games-retry`.

## Need

A list's status line says "HowLongToBeat didn't answer for 1 game — Refresh details in a game's panel retries" but not which game: in a table of thousands of rows the user must hunt for ⚠ cells, and then retry one panel at a time. Journey D2 (an upstream is down); every persona hits it.

## Decisions (user-chosen 2026-12-18)

- **Retry + Show** on the failure lines; a filter, not a popover of names.
- Also in this change: **U275** (refused ≠ didn't answer) and **U188** (retry in the panel's Price card).
- Retry never forces: failures aren't cached (`lib/cache.js` `createCachedFetch`), so re-streaming the failed appids re-asks only the failed sources; the others are cache hits. Forcing would refetch all 5 sources of N games and bypass the protections ([integrations.md](docs/dev/integrations.md#trust-tiers)).
- Show uses the New tile's pattern (`newColumn`, `setNewOnly`, `NEW_KEY` in `layoutDraft`'s temporary filters): never saved in a view, the banner or `?tv=`.

## Items

One commit each, test first.

1. **U275 — a refused source isn't "didn't answer".**
   - Server: `settleSources` (`server.js` ~875) returns `refused: [sources]` (rejections with `isClientBudgetExhausted`) apart from `failed`, which no longer lists them; `fetchGameDetails` (~1000) merges both parts' `refused`. The stream and `GET /api/game-details/:appid` pass it on; `e2e/mockApi.ts` mirrors it.
   - Client: `applyDetailsEvent` (`public/detailsEvent.ts`) keeps `row.refusedSources` per part like `failedSources`; `Game` (`public/types.ts`) gains it.
   - Cells (`markFailedSources`, `public/gameColumns.ts` ~832) and panel chips/summaries (`public/panel.tsx` ~1534, `public/panelSummaries.ts` `missing`) show a refused source as not fetched, with the server's refusal reason (the `limited` message): no ⚠ "didn't answer", no retry invite.
   - `failedSummary` (`public/ListRoute.tsx` ~985) counts `failedSources` only; when the only problems are refusals it shows the `detailsLimited` message as today.
   - Proven by: `test/detailsEvent.test.js` (refused kept per part, cleared by a later answer); `test/panelSummaries.test.js` (refused → not "didn't answer"); a server test that a budget-exhausted rejection lands in `refused`, not `failed`; the e2e "D2 edge: past its share of lookups…" (`e2e/scenarios.spec.ts` ~5808) extended to the cells' and panel chips' text.

2. **Retry on the details failure line.**
   - `failedSummary` becomes structured: the counts text plus the failed appids. The line renders `HowLongToBeat didn't answer for 3 games` then a **Retry** button (wording per `docs/dev/ui-guidelines.md` ~134 and the glossary); the "— Refresh details in a game's panel retries" tail goes.
   - `retryFailedDetails()`: streams the rows with any `failedSources` through `streamGameDetails` (`public/ListRoute.tsx` ~2022) in a retry mode that leaves the load's progress counters (`answered`/`loaded`/`total`) alone and, when cut short, leaves rows as they were (no `NO_DETAILS` fallback wiping good parts).
   - Disabled while running ("Retrying…"); hidden while the list's own stream runs (`STREAM_MAX_PER_IP` = 2) and while `detailsLimited()` is set.
   - Cell tooltips (`public/gameColumns.ts` ~851) point to the status line's Retry as well as the panel's Refresh details.
   - Proven by: e2e "D2: Retry on the status line refetches only the failed games and clears the ⚠" (mock: HLTB fails for 2 games on the first stream, answers on the second; the second request's body holds just those appids and no `refresh`; cells filled, line gone); e2e edge: a retry cut short keeps the rows' other columns; e2e edge: no Retry past its share; e2e edge: a retry that fails again keeps the line and re-enables Retry.

3. **Show — filter the table to those games.**
   - A hidden computed column (`failedColumn`, `filterable:false`, not sortable/groupable) whose value lists the row's failure groups: `details` (any `failedSources`) and/or `prices` (`pricesFailed`) — an array if the include filter matches arrays (as Tags), else one value per line.
   - **Show** beside Retry toggles its value in the include filter (`aria-pressed`), registered as a temporary filter in `bindLayout`'s `filters` next to `NEW_KEY` (`public/ListRoute.tsx` ~2257), on every list kind.
   - An effect clears the filter once that line's count reaches 0, so a successful retry doesn't leave an empty table.
   - Proven by: e2e "D2: Show filters the table to the games an upstream didn't answer for" (pressed → only those rows; no "Unsaved changes"; Retry succeeds → filter gone, full table back); edge: one failed game.

4. **U188 — prices: Retry on the price line and in the Price card.**
   - The price status line (`priceStatusText`, failed state, `public/ListRoute.tsx` ~4820) gets **Retry** (unforced `loadPrices` of the rows with `pricesFailed`, disabled while running) and **Show** (item 3's `prices` value).
   - The panel's Price card "IsThereAnyDeal didn't answer." (`public/panel.tsx` ~1003) gets a Retry (that game's price, unforced), as the panel's other failed cards do; not when the price was refused (`priceRefusal`).
   - Cell tooltip for prices (`public/gameColumns.ts` ~850) points to the status line's Retry instead of the Prices tile.
   - Proven by: `test/priceLoading.test.js` if the retry subset logic lands there; e2e "D2: a failed price batch retries from the list and from the Price card" (mock ITAD fails once then answers); edge: a refused price shows no Retry.

5. **Docs.**
   - `docs/user/features.md`: the status line's Retry/Show; the Price card's retry. `docs/dev/journeys.md` D2: step 3 and Done when → Retry from the status line, Show to find the games. `docs/dev/improvements.md`: U275 and U188 removed. `docs/dev/glossary.md` if a new label needs it. CHANGELOG: one entry at the merge.
   - Proven by: `npm run check` (doc-refs, doc-lint, journeys) passing.

## Dropped

- A popover listing the failed games' names: a new popover, poor past ~10 games; Show covers it with the table.
- A forced batch retry: refetches every source of N games and bypasses the client share and HLTB's hold.
- Retry for a bundle's or PC Game Pass's games Steam didn't answer for: not rows, needs a new server path; reload works.

## Open questions

- HowLongToBeat holds a failed lookup 10 minutes (`lib/hltb.js` `failedLookups` ~175): a Retry within that window fails again at once. Proposed: accept; the line simply stays.
