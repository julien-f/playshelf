# Plan: arrivals and departures in lists

Branch `list-arrivals`, worktree `.claude/worktrees/list-arrivals`. Deleted before the merge.

## Problem

A user often wants to see what's new in a list. Owned, Wishlist and PC Game Pass now remember when each game arrived in them and when one left. The hero says "New N" and "Gone N" since you last marked them seen; **Mark as seen** clears both. The user chose this over clearing on the next visit or after 7 days, so a quick look on the phone clears nothing.

## Decisions

- **One record per source**, pref key `arrivals:<source>`: `account-owned:<accountId>`, `account-wishlist:<accountId>`, `game-pass:<region>` (account ids are member ids joined with `+`, `accountsStore.ts:22`). Value: `{ since, added: { <ISO time>: appids[] }, removed: { <ISO time>: appids[] } }`; the baseline's appids sit under `since`. Members = every added appid not removed after its last addition. Keyed by load time, not day, so a game arriving later the same day as a Mark as seen still counts (strict `> seenAt`). A load with no change writes nothing.
- **Seen state in its own key** (U8 round 2), `arrivals-seen:<source>` = `seenAt`: only Mark as seen writes it, so per-key last-write-wins is right for it, and a load from a tab open since yesterday (which the page-load merge never reaches) can't undo another device's Mark as seen. Chosen over merging records on pull (F round 2): no custom merge. Known limit, documented: such a stale tab may restamp a game already recorded and seen, which reads as New once more.
- **Synced** (F5): one strict, length-bounded regex covering `arrivals:` and `arrivals-seen:` in `public/syncedPrefKeys.ts:18` and `lib/auth.js:255`; both prefixes in `DEBOUNCED_PUSH_PREFIXES` (`public/prefs.ts:158`).
- **Recording waits for the sign-in merge** (F2): `authStore.ts` exposes a "prefs synced" promise (resolved at once when signed out); recording and Mark as seen await it, else a load finishing before the merge (`initAuth` is fire-and-forget, `AppShell.tsx:218`) overwrites the other device's Mark as seen.
- **Recorded only when trustworthy**:
  - for an account in `recentAccounts`, with no `?u=` override (F4: `!getAccountOverride()`, not `exploringSomeoneElse` or `showingMyAccount`), Compare records a player only under the same rule (F round 2: a compare is a `?u=` link, so a shared one would record strangers); a player never looked up reads "before";
  - the account id captured when the load starts, recorded only if it still matches (F3, `ListRoute.tsx:3926`);
  - only a complete, successful load: never an empty list (Steam answers a private wishlist with one), a failed fetch, a wishlist with a failed chunk, or Game Pass with `failures`.
- **Bounded** (F1, F6): at most `ARRIVALS_MAX` (12) records; evict the least recently written, never the ★ or current account's, by writing `null` (the tombstone `ranking:<id>` uses, `lists-and-accounts.md:67`), so a sign-in merge doesn't bring it back. Readers treat `null` as absent. Records live in the prefs blob (they must sync); item 1 measures a `setPref` with 12 Owned-sized records and the plan is revisited if it costs over 5 ms.
- **First load sets a silent baseline**: nothing reads as new.
- **What shows** (U2, U3, U4, U9):
  - **New N** tile, sub "since <date>", a toggle filtering to them; **Gone N** tile opening a popover of the departed games (name, when, each opening its panel). Each hidden at 0, on a `?u=` link, and on a list with no record yet.
  - **Mark as seen** shows while the New filter is on and in the Gone popover; it clears both.
  - On the ★ account's own Wishlist only Gone shows: its New would be the games you just added.
  - **Arrived** column (ISO date, "before <since>" for the baseline, sorted after dated rows) on Owned and PC Game Pass, hidden by default, turned on with the New filter (U5).
- **Names** (U3, U6): New, Arrived, Gone in `docs/dev/glossary.md`; New to you's Avoid entry points to them.
- **Compare** (F7, U1): only the "everyone owns it" view (intersect) gets Arrived and New: a row's arrival = the latest of its players' Owned arrivals. A row with a player lacking a record counts as "before" (T5). Its seen key `arrivals-seen:compare:<sorted ids>`; with no ★ account it's still this browser's. Other ops show nothing.

## Items

Each one commit, test first; e2e titles name a `docs/dev/journeys.md` step added in the same commit (T2). CHANGELOG entry at the merge.

1. **Record store** (`public/arrivals.ts`, taking `now` as a parameter), sync key registration (client and server), the "prefs synced" promise. Proven by: `test/arrivals.test.js` — baseline silent; a new game; Mark as seen then a later load the same day still new; an arrival exactly at `seenAt` not new; removed then re-added leaves Gone; a departure before `seenAt` not in Gone; empty set ignored; no change writes nothing; eviction at 12 vs 13 keeps ★/current and writes a tombstone (T6, F8). The `setPref` cost with 12 Owned-sized records timed in a browser and logged, not asserted (F round 2). A test feeding sample keys through the client's `isSyncedPrefKey` and the server's PUT, valid and malformed (T1, F5); a debounce test in `test/prefs.test.js` (T1); merge tests: a server seen key survives a load finishing before the merge; a record write from a stale tab leaves the other device's seen key untouched; a tombstoned key isn't re-adopted (F1, F2, U8).
2. **Record on Owned, Wishlist and PC Game Pass**, with the Arrived column. Proven by: e2e with `page.clock` fixed then advanced 2 days between loads (T3): Owned gains a game, its Arrived is that day, the others "before …"; nothing recorded (checked in `localStorage`, T4) for a `?u=` link, a failed Owned fetch (the mock's 400), `games: []`, Carol's empty wishlist, Game Pass with `failed > 0`; a region switch starts a fresh record; an account switch mid-load records nothing (F3).
3. **New tile and Mark as seen**. Proven by: e2e — tile counts 1, filters to it with Arrived shown, Mark as seen zeroes it in place without a reload (F8) and after a reload, a third unchanged load keeps 0 (T7); no tiles on a first visit, a `?u=` link, at 0 (U2); the ★ Wishlist shows no New, a friend's does (U9, T8).
4. **Gone tile**. Proven by: e2e with the mock dropping a game: Gone 1, popover lists it and opens its panel; re-added, it leaves Gone (T7).
5. **Compare**. Proven by: e2e with an `arrivals` seeding option added to `e2e/state.ts`'s `asPlayer` (T5): two players, one gaining a game the other owns, New 1 on "everyone owns it"; a player with no record reads "before"; a compare link with a player not in recents records nothing for them; group-by-membership shows nothing.
6. **Docs**: `docs/user/features.md` (Lists; a Family gaining a member starts a fresh record, U7), `docs/dev/lists-and-accounts.md` (storage schema, sync gate, tombstones, an adopted record reloads the page (F9), the stale-tab restamp limit, eviction dropping a baseline), `docs/dev/glossary.md`. Proven by: `npm run check` (doc-refs, doc-lint, journeys).

## Dropped

- Clearing "new" on the next visit, or after 7 days: the user chose Mark as seen.
- Merging records per key on pull (U8 round 1, F round 2): the separate seen key covers the case without a custom merge.
- Records outside the prefs blob (F6): they wouldn't sync; kept in it, measured in item 1.
- Manual lists (you add the games yourself), dynamic lists, bundles, Compare's other ops.
- A purchase date for Owned: no Steam API we call returns one.
- "Who bought it" on a Family's New rows (U7): later, if Owned shows owners.
- The Home summary (U251): it can read these records later.
- A threshold for floods (a friend's library going public): "N new" is true.

## Open questions

- None.
