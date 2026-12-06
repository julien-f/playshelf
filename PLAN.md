# Plan: arrivals in lists

Branch `list-arrivals`, worktree `.claude/worktrees/list-arrivals`. Deleted before the merge.

## Problem

A user often wants to see what's new in a list. Owned and PC Game Pass now remember when each game arrived; a friend's Wishlist uses Steam's own Added date. The hero says "New N since <date>"; **Mark as seen** clears it on every device. The user chose this over clearing on the next visit or after 7 days, so a quick look on the phone clears nothing.

## Decisions

- **One record per source**, pref key `arrivals:<source>`: `account-owned:<accountId>`, `game-pass:<region>` (account ids are member ids joined with `+`, `accountsStore.ts:22`). Value: `{ since, at: { <ISO time>: appids[] } }`; the baseline's appids sit under `since`. A load adds its new appids under its own time and deletes departed ones from their bucket (an empty bucket goes): a game that comes back is new again. A load with no change writes nothing. Keyed by load time, not day, so a game arriving later the same day as a Mark as seen still counts (strict `> seenAt`).
- **Seen state in its own key**, `arrivals-seen:<source>` = ISO time (sources also `account-wishlist:<accountId>`): only Mark as seen writes it, so per-key last-write-wins is right for it, and a load from a tab open since yesterday (which the page-load merge never reaches) can't undo another device's Mark as seen. Known limit, documented: such a tab may restamp a game already recorded and seen, which reads as New once more.
- **Synced** (F5): one strict, length-bounded regex covering `arrivals:` and `arrivals-seen:` in `public/syncedPrefKeys.ts:18` and `lib/auth.js:255`; `arrivals` in `DEBOUNCED_PUSH_PREFIXES` (`public/prefs.ts:158`).
- **Recording waits for the sign-in merge** (F2): `authStore.ts` exposes a "prefs synced" promise (resolved at once when signed out); recording awaits it, else a load finishing before the merge (`initAuth` is fire-and-forget, `AppShell.tsx:218`) would re-baseline and overwrite the account's record.
- **Recorded only when trustworthy**:
  - for an account in `recentAccounts`, with no `?u=` override (F4: `!getAccountOverride()`, not `exploringSomeoneElse` or `showingMyAccount`);
  - the account id captured when the load starts, recorded only if it still matches (F3, `ListRoute.tsx:3926`);
  - only a complete, successful load: never an empty list (Steam answers a private library with one), a failed fetch, or Game Pass with `failures`.
- **Bounded** (F1, F6): at most `ARRIVALS_MAX` (12) records; evict the least recently written, never the ★ or current account's, by writing `null` (the tombstone `ranking:<id>` uses, `lists-and-accounts.md:67`), so a sign-in merge doesn't bring it back. Readers treat `null` as absent. Records live in the prefs blob (they must sync); item 1 times a `setPref` with 12 Owned-sized records, logged, revisited above 5 ms.
- **First load sets a silent baseline**: nothing reads as new.
- **What shows** (U2, U5, U9):
  - **New N** tile, sub "since <date>", a toggle filtering to them; hidden at 0, on a `?u=` link, on a list with no record yet, and on the ★ account's own Wishlist (its New would be the games you just added).
  - **Mark as seen** shows while the New filter is on.
  - **Arrived** column (ISO date, "before <since>" for the baseline, sorted after dated rows) on Owned and PC Game Pass, hidden by default, turned on with the New filter. The Wishlist keeps its Added column.
- **Names** (U6): New and Arrived in `docs/dev/glossary.md`; New to you's Avoid entry points to them.

## Items

Each one commit, test first; e2e titles name a `docs/dev/journeys.md` step added in the same commit (T2). CHANGELOG entry at the merge.

1. **Record store** (`public/arrivals.ts`, taking `now` as a parameter), sync key registration (client and server), the "prefs synced" promise. Proven by: `test/arrivals.test.js` — baseline silent; a new game; Mark as seen then a later load the same day still new; an arrival exactly at `seenAt` not new; a departed game deleted, and new again when it returns; empty set ignored; no change writes nothing; eviction at 12 vs 13 keeps ★/current and writes a tombstone (T6, F8). The `setPref` cost with 12 Owned-sized records timed in a browser and logged, not asserted. A test feeding sample keys through the client's `isSyncedPrefKey` and the server's PUT, valid and malformed (T1, F5); a debounce test in `test/prefs.test.js` (T1); merge tests: a server record survives a load finishing before the merge; a tombstoned key isn't re-adopted (F1, F2).
2. **Record on Owned and PC Game Pass**, with the Arrived column. Proven by: e2e with `page.clock` fixed then advanced 2 days between loads (T3): Owned gains a game, its Arrived is that day, the others "before …"; nothing recorded (checked in `localStorage`, T4) for a `?u=` link, a failed Owned fetch (the mock's 400), `games: []`, Game Pass with `failed > 0`; a region switch starts a fresh record; an account switch mid-load records nothing (F3).
3. **New tile and Mark as seen** on Owned, PC Game Pass and a friend's Wishlist (Steam's Added against its seen key). Proven by: e2e — tile counts 1, filters to it with Arrived shown, Mark as seen zeroes it in place without a reload (F8) and after a reload, a third unchanged load keeps 0 (T7); no tile on a first visit, a `?u=` link, at 0 (U2); the ★ Wishlist shows none, a friend's counts games added after its seen time (U9, T8).
4. ~~**Gone tile**~~ — dropped: the user chose to simplify; departures need their own history and a popover fetching names of games no longer in the list.
5. ~~**Compare**~~ — dropped for now: its own rules (latest player's arrival, per-comparison seen state, shared links) for one view; can come back on these records.
6. **Docs**: `docs/user/features.md` (Lists; a Family gaining a member starts a fresh record, U7), `docs/dev/lists-and-accounts.md` (storage schema, sync gate, tombstones, an adopted record reloads the page (F9), the stale-tab restamp limit, eviction dropping a baseline), `docs/dev/glossary.md`. Proven by: `npm run check` (doc-refs, doc-lint, journeys).

## Amended in implementation

- A friend's Wishlist writes its seen key on the first visit, as its baseline: without one, New never shows and Mark as seen can't be reached.
- The current region's Game Pass record is kept from eviction too, like the ★ and current account's.
- An account switch mid-load needs no test: the record's source is taken from the account the load started with.

## Dropped

- Clearing "new" on the next visit, or after 7 days: the user chose Mark as seen.
- Device-local marks without sync: the user kept sync.
- Gone (departures) and Compare: see items 4 and 5.
- Recording the Wishlist: Steam's Added date already says when each game arrived.
- Merging records per key on pull (U8 round 1, F round 2): the separate seen key covers the case without a custom merge.
- Records outside the prefs blob (F6): they wouldn't sync; kept in it, timed in item 1.
- Manual lists (you add the games yourself), dynamic lists, bundles.
- A purchase date for Owned: no Steam API we call returns one.
- "Who bought it" on a Family's New rows (U7): later, if Owned shows owners.
- The Home summary (U251): it can read these records later.
- A threshold for floods (a friend's library going public): "N new" is true.

## Open questions

- None.
