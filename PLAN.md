# Plan: server-side arrival dates

Branch `server-arrivals`, worktree `.claude/worktrees/server-arrivals`. Closed with `node scripts/merge.js` (one CHANGELOG entry).

## Problem

Arrival dates live in each viewer's prefs (`public/arrivals.ts`), so a friend's library, a `?u=` link and a shared layout's recipient have none: a link filtered on Arrived opens empty, and New only works on accounts the viewer looked up themselves. Goal: dates become the account's, observed by the server.

## Decisions (with the user, 2026-12-19)

- The server records, per Steam account (Owned) and per PC Game Pass market, when each game first appears in **its own** upstream fetches; any visitor's load or ↻ enriches it. Clients never send dates (forgeable). No import of browser records: dates restart from each source's first fetch after deploy.
- No extra upstream request: the library cache keeps its 30-day TTL (user declined a 1-day refetch). Precision is an interval, shown inline.
- Departures are recorded (a re-arrival is then dated, history isn't lost) but **never sent** by the API here; Owned departures are never shown (refunds, family changes).
- New / Mark as seen stay per viewer (`arrivals-seen:<source>` prefs), now on any account, `?u=` links included.
- Day-level display; a private library deletes its account's dates.

## Items

1. **Server records observations.**
   - Migration 14 (`lib/db.js`): `arrival_sources(source TEXT PK, first_at INT, last_at INT, viewed_at INT)` and `arrivals(source TEXT, item TEXT, arrived_at INT NULL /* NULL = baseline */, after_at INT NULL, left_at INT NULL, PRIMARY KEY(source, item))`. Also deletes synced `arrivals:%` record rows from the prefs table, keeping `arrivals-seen:%`.
   - New `lib/arrivals.js`: `recordObservation(source, observedAt, items)` in one transaction. First observation: every item a baseline row, `first_at = last_at = observedAt`. Later: a new item gets `arrived_at = observedAt`, `after_at = last_at`; a missing one `left_at = observedAt`; one back after leaving keeps its date if it was missing from only the previous fetch (`left_at = last_at`; GetOwnedGames drops games briefly), else re-arrives. An empty observation after a non-empty one is skipped; an empty first observation records nothing, so the next non-empty one is the baseline (B5).
   - Value and time from the same read (B1): `createCachedFetch` (`lib/cache.js:202`) gains an opt-in returning `{ value, ts }` (`ts` = the row's write time, also for a stale value served after a failed refetch), so a cached repeat (`ts <= last_at`) writes nothing and another request's ↻ between read and record can't pair an old library with a new time.
   - Sources: `owned:<steamid>` (one per member: adding a Family member doesn't mark its library new), items = appids; `gamepass:<market>`, items = the catalog's own product ids (B3), mapped to appids only when answering, so an ITAD match changing (null → appid, or another appid) makes no false arrival or departure. Hooks: `/api/common-games` per member (`server.js:720`); `/api/game-pass` (`server.js:1160`, catalog from `lib/gamepass.js:109`). A catalog with `failed` lookups is still recorded (product ids don't depend on lookups). A `privateSteamId` failure (`lib/steam.js:181`) deletes `owned:<steamid>`.
   - Retention: `viewed_at` bumped at most once a day on a read; the hourly sweep deletes sources unviewed for `ARRIVALS_RETENTION_DAYS` (default 180, `default.env`). Both deletes remove the source's `arrivals` rows in the same transaction (no foreign keys in node:sqlite) (B4).
   - Proven by: `test/arrivals.server.test.js` (in-memory db): baseline; arrival with its interval; cached repeat writes nothing; a forced write between another request's read and record records nothing wrong (B1); one-fetch gap keeps the date; real re-arrival; empty-after-full skipped; empty-first then full is the baseline; private delete and retention sweep (exactly 180 days kept, 181 gone) remove the source's rows; `viewed_at` written once for two reads the same day; a Game Pass product whose appid match changes keeps its date. `test/db.test.js`: migration 14 drops `arrivals:` pref rows, keeps `arrivals-seen:` (B5).

2. **API returns the dates.**
   - `/api/common-games` and `/api/game-pass` add `arrivals: { since: <ms>, at: { <appid>: [arrivedMs, afterMs] }, unseen?: [appids] }`. Baseline games are left out of `at`; `unseen` lists the response's appids no observed source holds (a Family member with no source yet, a game whose source was deleted) so the client shows "—" for them, not "before" (B2, F1). Family merge per appid: undated if any observed owner has it in its baseline, else the earliest arrival among owners; `since` = the latest observed member's `first_at` (true for every baseline game; per-member precision declined as not worth the payload, B7). Absent when no source has been observed. `left_at` is never sent (U).
   - `e2e/mockApi.ts` and the mock server answer the field (dated arrivals, a range, and unseen games for ALICE and one Game Pass market).
   - `docs/dev/data.md`: the tables, retention, and the volume (one baseline row per game per account looked up, kept `ARRIVALS_RETENTION_DAYS`; anyone can create sources, bounded by the routes' rate limits) (B).
   - Proven by: server tests of both responses: family merge, a member with no source (its games in `unseen`), baseline omitted, absent before any observation, no `left_at` in the body; the e2e suite still green.

3. **The client reads server dates.**
   - Types and plumbing (F2): `CommonGamesResponse` (`public/accountData.ts:62`), `toAccountOverview` (`:307`) and `resolveAccountSlot`'s cache seed (`:436`) carry `arrivals`; `GamePassData` (`public/gamePassData.ts`) too.
   - `public/ListRoute.tsx`: rows' `arrived`/`arrivedBefore` from the response (`arrivedFields`, :630; `unseen` → "—"); the Arrived column whenever `arrivals` is present (:3317), any account, `?u=` included. Server dates held in a signal that `newGames` (:2604) reads, so ↻ updates New (F4); `newSince` (:2623) reads only the seen time. Value stays the arrival's ISO time, so sorting and value filters are identical for every viewer.
   - Display (U2, F5): the day when `after` and `arrived` fall on the same or consecutive local calendar days, else the range inline, "2026-12-01 – 2026-12-14" (ISO, no hover-only information, `docs/dev/ui-guidelines.md:40`); the form added to `docs/dev/glossary.md` next to "before <day>".
   - New on any account: `ownedArrivalsSource` (:2593) loses its recents/`?u=` gate. A viewer's first visit to a source (no seen key) writes its seen time silently, after the rows render, once `whenPrefsSynced()` resolves and only if `getSeenAt` is still empty (F3), so a hung `/api/me` never holds the rows and an account's seen time from another device isn't overwritten; New stays hidden until then (U7). Seen keys of `account-owned:`/`game-pass:` get the Wishlist's cap (`public/arrivals.ts:41`), with `keep` = the ★ and current accounts' keys and `game-pass:<region>` (F6, U7).
   - Delete the client record: `nextRecord`, record eviction, `recordArrivals*`, `prefsSyncedInTime`, `SYNC_WAIT_MS`, `ArrivalsRecord`, `arrivalTimes`, `arrivals:` in `DEBOUNCED_PUSH_PREFIXES` (`public/prefs.ts:158`) and in `lib/auth.js:256-257`'s key pattern, rewritten so seen keys still pass (B6). Prefs `SCHEMA_VERSION` 3→4 (`public/prefs.ts:26`) deletes local `arrivals:` record keys, keeping seen keys (F7). An old tab's `PUT` of an `arrivals:` key then gets a 400: checked it isn't retried in a loop (B6, F7).
   - An Arrived filter selecting values no row has (a link built from browser records before deploy, a library whose dates were deleted) empties the table with a status saying why and a way back, as Bargains' "Prices are still loading" does (U3, F7).
   - Remove the stopgap (commit 646a8ef1, `handleShareView`): Share layout keeps an Arrived filter.
   - Docs (U1, U4, U5, U6, U8): `docs/user/features.md` — Arrived and New on any library, the inline range, :47-51 (a library re-read about monthly unless ↻, a purchase dated by the read that sees it; not "a shared link's" nor "this browser keeps"), :226 (the stopgap's wording), a Game Pass link follows the recipient's region, which dates anyone sees for a public account and that a private profile erases them; `docs/dev/lists-and-accounts.md#arrivals` rewritten; `docs/user/configuration.md` (`ARRIVALS_RETENTION_DAYS`: how long an account's history is kept after anyone last viewed it); `docs/dev/journeys.md` L6 "Done when", and :6/:8's non-goal and constraint per the user's answer; the CHANGELOG entry says dates and unread New restart at deploy.
   - Proven by: e2e L6 rewritten on mocked server dates: Owned and Game Pass show Arrived with "before", a single day and a range; "—" for unseen games; New on a `?u=` link and a friend's library, hidden on first visit, then counting a later arrival after ↻, Mark as seen clears it; with `/api/me` delayed, rows show and a seen key already on the server survives and counts (F3); the shared-link test (`e2e/scenarios.spec.ts:12615`) turned into "the recipient sees the same filtered rows"; an Arrived filter matching no date says why. Unit tests: the day/range boundary (23:00 → 22:00 next day, same day) (F5), the seen cap keeping own keys past 12 (F6), the schema step keeping seen keys (F7).

## Dropped

- Clients pushing dates to the server: forgeable, and the prefs push is rate-limited.
- Dates carried in the link, or a frozen appid snapshot: the user wants dates as close as possible to the account's, for everyone.
- A 1-day library refetch for precision: declined by the user (no extra Steam calls).
- A per-account opt-out: needs proof of ownership; Steam's privacy setting is the opt-out.
- Per-member "before" dates in a Family (B7): a larger payload for a looser-but-true label.
- Hiding Arrived until a library has a dated arrival: it's hidden by default already, and "before <day>" is true.
- Showing departures (a Game Pass "Left" tile): next feature, data already kept.
- Arrived range presets ("last 7 days"), importing browser records, a first-played date, server-side bundle snapshots: later, if wanted.

## Open questions

- None. `docs/dev/journeys.md:6` (non-goal) and `:8` (constraint): the user chose to relax them (2026-12-19) to "nothing private about an account is stored server-side": what the server derives from public data (arrival dates) is allowed; item 3 rewrites both lines so.
