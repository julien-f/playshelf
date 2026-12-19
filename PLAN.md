# Plan: server-side arrival dates

Branch `server-arrivals`, worktree `.claude/worktrees/server-arrivals`. Closed with `node scripts/merge.js` (one CHANGELOG entry).

## Problem

Arrival dates live in each viewer's prefs (`public/arrivals.ts`), so a friend's library, a `?u=` link and a shared layout's recipient have none: a link filtered on Arrived opens empty, and New only works on accounts the viewer looked up themselves. Goal: dates become the account's, observed by the server.

## Decisions (with the user, 2026-12-19)

- The server records, per Steam account (Owned) and per PC Game Pass market, when each game first appears in **its own** upstream fetches; any visitor's load or ↻ enriches it. Clients never send dates (forgeable). No import of browser records: dates restart from each source's first fetch after deploy.
- No extra upstream request: the library cache keeps its 30-day TTL (user declined a 1-day refetch). Precision is an interval, shown honestly.
- Departures are recorded (a re-arrival is then dated, history isn't lost) but **not shown** here; Owned departures are never shown (refunds, family changes).
- New / Mark as seen stay per viewer (`arrivals-seen:<source>` prefs), now on any account, `?u=` links included.
- Day-level display; a private library deletes its account's dates.

## Items

1. **Server records observations.**
   - Migration 14 (`lib/db.js`): `arrival_sources(source TEXT PK, first_at INT, last_at INT, viewed_at INT)` and `arrivals(source TEXT, appid INT, arrived_at INT NULL /* NULL = baseline */, after_at INT NULL, left_at INT NULL, PRIMARY KEY(source, appid))`. Also deletes synced `arrivals:%` record rows from the prefs table (not `arrivals-seen:%`).
   - New `lib/arrivals.js`: `recordObservation(source, observedAt, appids)` in one transaction. `observedAt` = the cache row's write time (`getCachedAt`), so a cached repeat (`observedAt <= last_at`) and a stale value served after a failed refetch write nothing. First observation: every appid a baseline row, `first_at = last_at = observedAt`. Later: a new appid gets `arrived_at = observedAt`, `after_at = last_at`; a missing one gets `left_at = observedAt`; one back after leaving keeps its date if it was missing from only the previous fetch (`left_at = last_at`; GetOwnedGames drops games briefly), else re-arrives. An empty observation after a non-empty one is skipped.
   - Sources `owned:<steamid>` (one per member: adding a Family member doesn't mark its library new) and `gamepass:<market>`. Hooks: `/api/common-games` per member (`server.js:707`); `/api/game-pass` (`server.js:1160`) only when `failed` is 0, without advancing `last_at` otherwise. A `privateSteamId` failure (`lib/steam.js:181`) deletes `owned:<steamid>`.
   - Retention: `viewed_at` bumped at most once a day on a read; the hourly sweep deletes sources unviewed for `ARRIVALS_RETENTION_DAYS` (default 180, `default.env`).
   - Proven by: `test/arrivals.server.test.js` (in-memory db): baseline, arrival with its interval, cached repeat writes nothing, one-fetch gap keeps the date, real re-arrival, empty-after-full skipped, private deletes, retention sweep; a server test that `/api/game-pass` with `failed` records nothing.

2. **API returns the dates.**
   - `/api/common-games` and `/api/game-pass` add `arrivals: { since: <ms>, at: { <appid>: [arrivedMs, afterMs] } }`, baseline games left out. Family merge per appid: the earliest arrival among members owning it; baseline if any owning member has it in its baseline; `since` = the latest member `first_at`. Absent when no source has been observed. Reading bumps `viewed_at`.
   - `e2e/mockApi.ts` and the mock server answer the field (dated arrivals for ALICE and one Game Pass market).
   - Proven by: server tests of both responses (family merge, baseline omitted, absent before any observation); the e2e suite still green.

3. **The client reads server dates.**
   - `public/ListRoute.tsx`: rows' `arrived`/`arrivedBefore` from the response (`arrivedFields`, :630); the Arrived column whenever `arrivals` is present (:3317), any account, `?u=` included. Value stays the arrival's ISO time, so sorting and value filters are identical for every viewer.
   - Display: the day; when `arrived − after > 1 day`, "by <day>" with title "Arrived between <after day> and <day>" (wording checked against `docs/dev/glossary.md`).
   - New on any account: `ownedArrivalsSource` (:2593) loses its recents/`?u=` gate. A viewer's first visit to a source (no seen key) writes its seen time silently, as a friend's Wishlist does, so New starts empty. Seen keys of `account-owned:`/`game-pass:` get the Wishlist's cap (`public/arrivals.ts:41`).
   - Delete the client record: `nextRecord`, record eviction, `recordArrivals*`, `prefsSyncedInTime`, `SYNC_WAIT_MS`, `ArrivalsRecord`, `arrivalTimes`, `arrivals:` in `DEBOUNCED_PUSH_PREFIXES` (`public/prefs.ts:158`) and in `lib/auth.js:257`'s synced-key pattern (seen keys stay); a prefs schema step deletes local `arrivals:` record keys.
   - Remove the stopgap (commit 646a8ef1, `handleShareView`): Share layout keeps an Arrived filter.
   - Docs: `docs/user/features.md` (Arrived and New on any library, "by <day>", the stopgap's wording), `docs/dev/lists-and-accounts.md#arrivals` rewritten, `docs/dev/data.md` (tables, retention), `docs/user/configuration.md` (`ARRIVALS_RETENTION_DAYS`; the server keeps an arrival history for every account looked up), `docs/dev/journeys.md` L6 "Done when".
   - Proven by: e2e L6 tests rewritten on mocked server dates: Owned and Game Pass show Arrived with "before" and "by" cases; New on a `?u=` link and a friend's library, empty on first visit, then counting a later arrival, Mark as seen clears it; the shared-link test (`e2e/scenarios.spec.ts:12615`) turned into "the recipient sees the same filtered rows"; unit tests for the seen cap and the schema step.

## Dropped

- Clients pushing dates to the server: forgeable, and the prefs push is rate-limited.
- Dates carried in the link, or a frozen appid snapshot: the user wants dates as close as possible to the account's, for everyone.
- A 1-day library refetch for precision: declined by the user (no extra Steam calls).
- A per-account opt-out: needs proof of ownership; Steam's privacy setting is the opt-out.
- Showing departures (a Game Pass "Left" tile): next feature, data already kept.
- Arrived range presets ("last 7 days"), importing browser records, a first-played date, server-side bundle snapshots: later, if wanted.

## Open questions

- None blocking.
