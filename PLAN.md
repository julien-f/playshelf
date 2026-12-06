# Plan: arrivals and departures in lists

Branch `list-arrivals`, worktree `.claude/worktrees/list-arrivals`. Deleted before the merge.

## Goal

A user often wants to see what's new in a list. Each recorded list remembers the day each game first appeared in it and the day one left. The list says "N new since <date>" and "N left", and a **Mark as seen** button clears them (the user chose this over clearing on the next visit or after 7 days, so a quick look on the phone clears nothing).

## Decisions

- **One record per source**, pref key `arrivals:<source>`: `account-owned:<accountId>`, `account-wishlist:<accountId>`, `game-pass:<region>`. Value: `{ since, seenAt, added: { <ISO time>: appids[] }, removed: { <ISO time>: appids[] } }`. Current members = every added appid not removed after its last addition.
- **Synced**, as a debounced key (`DEBOUNCED_PUSH_PREFIXES`), added to `syncedPrefKeys.ts` and `lib/auth.js`'s copy as a pattern like `ranking:`. It's written only when membership changes or on Mark as seen, so pushes stay rare.
- **Size**: about 7 bytes per appid, so 4,000 owned games is about 28 KB, within `PREFS_MAX_BYTES` (2 MB) for some 30 records. Keep at most `ARRIVALS_MAX` (20) records; evict the least recently written, never the ★ or current account's.
- **First load silently sets the baseline**: every game gets `since`, nothing reads as new. The Arrived column shows "before <since>" for them, sorted after dated ones.
- **Recorded only when trustworthy**:
  - for accounts the viewer looked up (in `recentAccounts`), never a `?u=` link's (`showingMyAccount`/`exploringSomeoneElse`);
  - only from a complete, successful load; an empty list is never recorded (Steam answers a private library or wishlist with an empty one), nor a failed or partial one.
- **"New"** = arrived after `seenAt` (an ISO time; Mark as seen sets it to now). So `added`/`removed` are keyed by the ISO time of the load that saw the change, not a day: a game arriving later the same day still counts as new. A load with no change writes nothing.
- **Compare lists**: a game reaches "everyone owns it" when its last player got it, so its arrival = the latest of the players' Owned arrivals; new = after the ★ viewer's Mark as seen on that comparison (its own `seenAt`, key `arrivals-seen:compare:<sorted ids>`).
- **Wishlist** keeps Steam's own Added column; it gets no Arrived column, only the New/Left tiles from its record.

## Items

Each one commit, test first. CHANGELOG entry at the merge.

1. **Record store** (`public/arrivals.ts`): diff a loaded appid set against the record, baseline, eviction, Mark as seen, new/left since `seenAt`; sync key registration (client and `lib/auth.js`). Proven by: `test/arrivals.test.js` (baseline silent; a new game dated now; a removed then re-added game; an empty set ignored; eviction keeps ★/current) and the synced-keys check in `test/server.test.js`.
2. **Record on Owned, Wishlist and PC Game Pass** after a complete load, under the rules above; **Arrived** column (date, `Play Time & Dates`) on Owned and PC Game Pass. Proven by: an e2e scenario loading Owned twice with the mocked API adding a game between loads (its Arrived is today, the others "before …"), plus a `?u=` link and an empty (private) load recording nothing.
3. **New tile and Mark as seen**: hero tile "New N", sub "since <date>", a toggle filtering to the new games (like `/bundles`' New); the Arrived cell highlighted for new rows; **Mark as seen** beside it. Proven by: e2e — tile counts 1, filters to it, Mark as seen zeroes it and survives a reload.
4. **Left tile**: "Left N" opening a popover listing the departed games (name, when it left), each opening its panel. Proven by: e2e with the mock dropping a game between loads.
5. **Compare lists**: arrival per row from its players' records, New tile and Mark as seen. Proven by: e2e with two players, one gaining a game the other owns.
6. **Docs**: `docs/user/features.md` (Lists), `docs/dev/lists-and-accounts.md` (storage schema, sync), `docs/dev/glossary.md` (Arrived, New, Left), `docs/dev/journeys.md`. Proven by: `npm run check` (doc-refs, doc-lint, journeys).

## Dropped

- Clearing "new" on the next visit, or after 7 days: the user chose Mark as seen.
- Manual lists (you add the games yourself), dynamic lists, bundles.
- A purchase date for Owned: no Steam API we call returns one.
- The Home summary (U251): it can read these records later.
- A threshold for floods (a friend's library going public): it reads as "N new", which is true.

## Open questions

- None.
