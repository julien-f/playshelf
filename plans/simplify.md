# Simplify the app, its code and its tests

Branch: `simplify` (from `main` at 76af448f). Each batch is a branch cut from `simplify` and merged back into it with `--no-ff`, so one batch can be reverted alone; `simplify` then merges into `main` once, since the plan and its done count live here.

## Problem

- The pass of 2026-11-15 removed about 770 net lines in 75 small commits; the app and its tests have since grown by about 13,000. Copy-paste isn't the cause: under 2 % of lines sit in identical blocks of 8 lines or more.
- What costs is structure: `ListRoute` is one 4,500-line function holding about 20 signals that each describe part of "the list just loaded", a comparison duplicates what a formula list does, `lightbox.tsx` and `panel.tsx` mix several independent states, two caches hold the same account data, and 667 e2e tests share one file.
- Aim: fewer concepts and less shared state. Line counts are a consequence, not a target; the estimates below come from read-only audits, untested.

## Rules for every item

- What the user sees changes only where the item says so. The user was offered 16 visible changes and accepted four (items 3, 6, 10, 22); the refused ones are under Dropped and aren't reintroduced through a refactor.
- Stored and synced lists, rankings, statuses and layouts keep working, on a second device running the old version too.
- No new dependency, no added upstream request, no weaker rate limit.
- Moving code: tests pass unchanged apart from import paths. A test is edited only when its item changes that behaviour.
- Deleting a test: break the app code it guards, see it fail, see the named covering test fail too, then delete. If the covering test stays green, move the assertion there, or list the behaviour as knowingly dropped in the commit body.

## Items

### Batch 1: test files first, alone

1. Split `e2e/scenarios.spec.ts` by journey, in one mechanical commit done by script: accounts (A1-A5), bundles (B, O1), compare (C1-C7), presentation (C8), sources-down (D), panel, search (F1 nav search, F2), lightbox, lightbox-loading, discover (F3, F4), lists (L), rank (R), share-sync (S, Y), a11y (rest of I). F1 and I2 span several files, so they need a title map. Shared helpers move to `e2e/rows.ts`, `e2e/lightbox.ts` and `e2e/state.ts`; the page-error and `mockApi` hooks (lines 23-31) become a fixture in `e2e/test.ts`, keeping panel-contract's stricter console check. The `reducedMotion: 'no-preference'` describe (12195-12981) is repeated where its tests land. Update `.claude/skills/fix/SKILL.md:28`, `docs/dev/testing.md`, and the backlog's C348 and C360. Proven by: the sorted list of `playwright test --list` titles and tags is identical before and after for both widths, `node scripts/journey-coverage.js` prints the same coverage, and one full e2e run.

### Batch 2: independent changes, in parallel lanes

2. Lane A. Shrink the unit tests that repeat themselves: `test/steam.test.js` one-field `getAppDetails` tests (1033-1050, 1117-1366) into one full-output assertion, keeping 1052, 1107, 1151, 1205, 1287, 1298 and one `is_free: true` case; its eight "caches result" tests (482, 529, 1817, 1883, 2132, 2219, 2262, 2374) and four "throws isUpstream" tests (541, 613, 672, 2366); `test/listTable.test.js` 60-440 literals written through `keys('…')` with defaults for `groupBy` and `sort`; `test/server.test.js` 400, 502 and missing-ITAD-key tests as tables. Keep the ones found to be the only protection: steam.test.js 494, 601, 650, 694, 2211, 2254. Proven by: the deliberate breaks above, scripted, each still turning at least one remaining test red.
3. Lane B. Deleting a folder always moves its contents up one level, with no dialog: today Cancel in the confirm deletes the folder too (`public/HomeRoute.tsx`, `handleDeleteFolder`). Removes `deleteFolder`'s `mode` and its recursion (`public/listsStore.ts:231-270`). Proven by: the unit test of 'promote', extended to an empty folder, a nested one and one holding a soft-deleted list, plus an e2e test that a folder's list is still there one level up after the delete.
4. Lane B, after 3. Home's list tree reads `getFolders()`/`getLists()` through memos, dropping the copied signals and `refreshTree` (C347, `public/HomeRoute.tsx:107-113`). The tree then follows another tab's write; it must not rebuild a row being renamed. Proven by: a two-tab e2e test, including a rename in progress when the other tab writes.
5. Lane B. One delete path for lists and accounts: always stamp `deletedAt`/`removedAt`, then run the existing sweep, which purges what nothing references (`deleteList`, `removeRecentAccount`, `clearRecentAccounts`). Removes the branch that decides beforehand and the `softRemoved` result only tests read. Stored data is unchanged. Proven by: the existing soft-delete tests of listsStore and accountsStore, for a referenced and an unreferenced item.
6. Lane C. Remove the picture-growing transitions: `public/viewTransition.ts`, `openPanelFromRow` (`public/panel.tsx:732-750`), `openLightboxFrom` and the morph half of `closeLightbox` (`public/lightbox.tsx:1990-2081`), `isMorphUpdating`, and their rules in `panel.css` and `lightbox.css`. The existing slide and fade, already used from the keyboard, replace them. Update `docs/dev/ui-guidelines.md:101`. Proven by: the focus and Back assertions of the two morph e2e tests (12456, 12499), kept without the transition, for a mouse and a keyboard open.
7. Lane C, after 6. The panel's header menus become the existing `Popover` (C193): removes `openHeaderMenu`, its document click and window Esc listeners (`public/panel.tsx:300-349`) and the menu placement CSS. They still close when focus leaves. "Add to list" may open slightly further left, kept on screen by `clampPopoverLeft`. Proven by: the existing header-menu e2e tests (11349, 11381, 4899, 4879), plus one opening the lightbox with a menu open.
8. Lane A. Remove the second "ended early" lookup of `/api/game-offers` (`server.js:1262-1274`, `revivedIds`), which `getGameBundles` asking ITAD for expired bundles made redundant. Dropped from the plan if a covering test needs changing. Proven by: `test/server.test.js:3648` and `:3794` unchanged, and one test for an early-ended Fanatical bundle with no Fanatical feed cached, showing the same answer as before.
9. Lane A, after 2. `listTable()` builds its columns in one pipeline (base columns, then rank, playtime or per-player columns, tier price, prices) instead of the precombined `USER_`/`RANKED_`/`SHARED_` × `PRICED`/`TIERED` constants (`public/listTable.ts:306-312, 464-478`) and `KIND_SOURCES`. Proven by: `test/listTable.test.js` asserting the full ordered keys of every list kind, checked to do so before the change.

### Batch 3: comparison as a combined list

10. A comparison becomes a shared formula (C174). `/lists/compare` becomes a small route: it shows `ComparePlayersForm` (kept, not folded into `CombineForm`), resolves `?u=` names to ids, reports failures, duplicates, private players and "Compare the other N", then replaces itself with `/lists/shared?f=group-by-membership:(o:…;o:…)`, carrying `tv`, `game` and `shot`. Edit players opens the same form for an all-Owned formula. Removes the `kind === 'compare'` loading path and cases from `public/ListRoute.tsx` and the `COMPARE_PATH` cases of `public/accountOverride.ts:118, 125`. To keep: the title "Alice vs. Bob", `compareListView` for a formula with players so saved layouts apply, drafts per set of players, the chat preview (`linkPreview` in `server.js` has no `/lists/shared` case), the comparison's table and Players section. Old links and Home's several-`?u=` links redirect. U229 stays separate. Proven by: the existing C1, C2, C3 and C7 e2e tests through the redirect, "S1 edge: a comparison's shared layout survives the link's rewrite", a server test of the shared link's preview, and tests for one player, a duplicate, an unknown name and a private library.

### Batch 4: split the large files, in three lanes

11. Lane D. The signals and `let`s of `ListRoute.tsx` that describe the loaded list (516-601, 985-1044, reset by hand at 2317-2402) become one `loaded` signal, replaced whole when a load lands; a refresh keeps the old value until then. No new file. Proven by: the e2e suite unchanged, plus tests that a refresh keeps selection, scroll and title, that a failed refresh keeps the list, and that a load landing after navigation is ignored (added first where missing).
12. Lane D, after 11. The loading branches move to `public/listLoad.ts`: async functions returning the `loaded` object, owning no signal. Proven by: the e2e suite unchanged and `tsc`.
13. Lane D, after 12. `PlayersSection.tsx` (3700-3962) and `OwnedProfile.tsx` (3981-4076) become components owning their open and target state. Then `SelectionBar.tsx` (1189-1278, 4783-4911), only if it receives fewer than about six props. Proven by: the C, A5 and L e2e tests unchanged.
14. Lane E. The lightbox redraws when its item changes, not when the media list does (the effect at `public/lightbox.tsx:2526`), dropping the state that only stops a redrawn trailer restarting (`sameItem`, `held`, `heldAt`, `lbWaits` where nothing else needs them). The live mode's `linked()` redraws must keep working. Proven by: e2e tests 2890 and 9843 unchanged, the live-mode tests of C8, and a new "zoom survives a details refresh".
15. Lane E, after 14. The lightbox holds its DOM parts in one object set at mount instead of finding them again (31 `getElementById`, about 85 `querySelector` lines), then `lightboxGestures.ts` and `lightboxTrailer.ts` take their own state; the picture pipeline keeps its behaviour and moves only if it shares no state with the rest. Proven by: the F1, M and C8 e2e tests unchanged, and `node scripts/lightbox-measure.js` before and after with no loss beyond its own spread.
16. Lane F. `panel.tsx` gives up `randomPick.ts`, `panelResources.ts`, `PanelAchievements.tsx`, `PanelPrice.tsx` and `PanelHero.tsx`, each receiving a `game()` accessor rather than the module-level values. The Rating, To beat, Tags, News, DLC and Owners bodies stay. Proven by: the F and panel-contract e2e tests unchanged.

### Batch 5: two mechanisms that exist twice, one after the other

17. One account cache instead of two: `public/accountData.ts`'s `versions`/`settles`/`previous`/`unannounced` and `public/myOwnership.ts`'s own promises and flags become one entry per kind and account (value, sequence, promise in flight, failed). A response is stored only if it started later than the one shown; a failed refresh leaves the value. `myOwnership` derives from it. Abandoned if a race test can't pass unchanged in meaning. Proven by: the existing race tests of both modules run against the new version before any is deleted, and "reads the account once for any number of rows".
18. A request counts against its route's limit when it first reaches an upstream (C308), replacing the 13 cache-hit `skip` functions (`server.js:434-706`), `cachedSteamIds` and `isGamePassCached`. The per-request store holds the limiter; the first outbound call charges it on entering the queue, not at the send, or a burst would pass uncounted; over the limit it raises the existing client-budget refusal. `auth`, `me` and `prefs` keep express-rate-limit, and so does a cheap ceiling on requests that never reach an upstream if today's limiters provide one. A shared in-flight lookup must not hand one route's refusal to another. Closes C321; C200 goes with it. Visible only over the limit: a game's details come back with sources marked refused instead of a 429. Proven by: one table-driven test per route (cached requests never count, the N+1th uncached one is refused with no upstream call, a burst behind a full semaphore is still limited, a refused shared lookup doesn't refuse another route).

### Batch 6: tests last, one agent per file group

19. Delete the e2e tests that are subsets of another (18 cases, about 290 lines, C348 included) and merge those sharing a setup (about 190 lines), moving any lone assertion to the test that stays. Cases about behaviour the user kept (live on TV, zoom, swipe) are in scope only as exact subsets. Proven by: the deliberate breaks above, and `journey-coverage.js` losing no step.
20. e2e helpers where they net out smaller: `present()` for the presentation's opening, `patchJson`/`patchStreamEvent` for route edits, `swipe`/`tap` over CDP, the existing `gate()` for hand-rolled promises. Proven by: a full e2e run with the same number of tests.
21. Remove comments and docs that describe code no longer there ("ported from bundles.tsx", `nav.js`, `myOwnership.ts:9-22`), only where false or historical; other long comments stay, per CLAUDE.md. Proven by: `git diff` touching comments only, and `npm run check`.
22. Delete the e2e tests that check looks only, accepted by the user: CSS constants, hero contrast except the first and its helper, and entry animations except the two that guard a function (12219, 12245). The commit body lists each dropped check. Proven by: `journey-coverage.js` losing no step beyond those listed, and a full e2e run.

### Batch 7: keep it simple

23. The `feature` skill's steps gain one before the merge: look at what the branch makes redundant, in code and tests, and remove it. One line, no new check. Proven by: `npm run check:setup`.

## Dropped

Refused by the user on 2026-12-23, not to be proposed again without new evidence:

- one stored "my account" with everyone else through `?u=` (C175);
- `/search` as a redirect to the closest match;
- removing the live lightbox, sending trailers to the TV from 0, a single zoom level;
- removing the Fanatical bookmarklet, the Wilson Score and Production Tier columns, sorting by similarity, "Show only these";
- plain re-ranking, no swipe to close the panel, removing the little-used scripts.

Left out by choice:

- New as "the last 30 days": the user chose the explicit Mark as seen.
- A new picture pipeline in the lightbox: quick steps would show an empty frame, and its timers bought measured gains.
- Treating a removed bundle's games as its snapshot only (C177, bundles): two devices could lose a snapshot that can't be fetched again.
- One cache table (C311): the migration costs more than it returns.
- Dropping the raw store page row: a field added later would need a refetch from Steam.
- Visible changes found but not offered: one banner for shared and draft layouts, resetting per-player sorts when a saved comparison's players change, the shortcuts dialog leaving the history, dropping the panel's art tint.

## Open questions

- Item 10: does a shared comparison link need the player names in its preview, given `/lists/shared` carries ids only and the server would have to look them up?
- Item 18: do cached or invalid requests need a ceiling of their own once they no longer count?
