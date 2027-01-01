# Playing lately on Home

Branch: `playing-lately` (worktree `.claude/worktrees/playing-lately`). Started 2027-01-01T10:20:39+01:00, logged as `feature:playing-lately`.

## Problem

A player can't find in the app the games they play without owning them: Owned comes from Steam's `GetOwnedGames`, which leaves out games borrowed through Steam Family Sharing and demos. Steam's `IPlayerService/GetRecentlyPlayedGames/v1` (keyed, sanctioned) lists everything an account played in the last two weeks, owned or not, with its own minutes.

Checked 2027-01-01 on the user's account: `{ total_count: 10, games: [{ appid, name, playtime_2weeks, playtime_forever, … }] }` with `count=0` (all), minutes, no last-played date; 7 owned (same totals as `GetOwnedGames`), 3 not (2 full games, 1 demo). Steam doesn't say whether a game is borrowed or a demo.

Chosen by the user: a section on Home's account card, not a list.

## Items

1. **Server: recently played games.**
   - `lib/steam.js`: `getRecentlyPlayed(steamId, { force })` beside `getOwnedGames` (:173): `GetRecentlyPlayedGames/v1/?key&steamid&count=0`, cached under `recent:<steamid>` with `ttlMs` 1 h (a constant beside it, no setting). A reply without `games` is `[]` (idle and private look the same, assumed); one of another shape throws `upstreamError`, uncached.
   - `lib/cache.js`:33: `recent:` joins the library group's prefixes (no migration).
   - `server.js`: `POST /api/recently-played` `{ members }`, `?refresh=1` forces → `{ games: [{ appid, name, recentMinutes, totalMinutes }], fetchedAt }`, members unioned and their minutes summed. It says nothing of ownership and never reads `getOwnedGames`: a second reply without games in one page load would erase the account's arrival dates (`recordNoGames`, `lib/arrivals.js`:76-84) (F1).
   - Its own limiter, shaped like `friendsLimit` (`server.js`:460) with `FRIENDS_RATE_LIMIT_MAX`, skipping a request whose `recent:` rows are all cached; `?refresh=1` always counts. Not `searchLimit`: its skip reads the `games:` key for any path but the wishlist, and Home already spends two of its ten requests per account.
   - Docs: `architecture.md` (route), `data.md` (`recent:` in the library row, `cacheTiersDoc.test.js` checks it, and its 1 h), `integrations.md` (the call, its reply, the private/idle assumption, one call per member per hour at most, plus ↻).
   - Proven by: `test/server.test.js`, a Family of two whose games overlap (union, summed minutes), and the route added to the invalid-body (:200) and upstream-failure (:247) tables; the limiter's skip beside the friends one (`server-ratelimit-skips.test.js`:107) (U9, F7).
2. **Home: the section.**
   - `public/accountData.ts`: a `recent` kind of `AccountData` with its fetch, started in `HomeRoute.tsx`'s `loadAccountData` (:149) with the other two. The section is a memo over `accountData('recent', members)` and `accountData('owned', members)`, not a new signal: that cache drops overtaken replies and keeps the rows through a ↻, where `isStale` (:163) compares account ids only (F2, U7).
   - **Ownership**: a game is **Not owned** when the owned overview's `gamesById` lacks it. If one is missing and that library's `fetchedAt` is over a day old, it's refetched once per load (`fetchAccountOverview(members, { refresh: true })`), which also updates the card's count and Updated age; if that fails, the previous ones stay. No owned overview, no marks (F1).
   - **Place**: a full-width block between `AccountTiles` and `AccountFriends`, an `<h3>` **Playing lately** with "last 2 weeks" beside it. One line ("Playing lately…") holds its place while loading (U3, F5).
   - **Rows**: one link per game to `/game/<appid>` (`accountLink`, so `?u=` stays), with "7.3h · 18h in total" (`fmtHours`; the total left out when it equals the two weeks', "under 0.1h" where it would round to 0) (U6). Not owned first, then by two-week time.
   - **Mark**: **Not owned** on the row, and one visible line under the list when any is marked, tied to the marks by `aria-describedby`: "Not owned: such as a game borrowed through Steam Family, or a demo. Steam doesn't say which." No tooltip: a phone has none (U2, U5).
   - **Length**: five rows, or every marked one if more; then a toggle, **N more** / **Show fewer**, with `aria-expanded`, which stays in place and keeps the focus (U4).
   - **States**: empty, the section is hidden (idle and private can't be told apart). Failed, the heading stays with "Steam didn't answer" and **Retry**, which reloads this section alone (U1). The card's counts and lists never depend on it.
   - `e2e/mockApi.ts`: the route, from `Player.recent` (:514). Only Erin has one, and a C1 test asserts hers (`compare.spec.ts`:549): give Alice her own, more than five games, some not owned (F6).
   - Docs: `features.md` (Accounts), `glossary.md` (Playing lately, Not owned), a new journey **A6 Find a game I played but don't own** (Curator, Household; edges: idle, private, failed, Family) (U8); the library's once-a-day refetch recorded as an exception where `lists-and-accounts.md`:131 says a 1-day refetch was declined, and in `integrations.md` (F4). CHANGELOG, Added: "Home's account card shows what the account played over the last two weeks, games it doesn't own included".
   - Proven by: e2e, titled by A6's steps (F3): marked games first with their hours and the explanation line, N more keeping the focus, a link opening the panel, `?u=` kept; `A6 edge:` a library over a day old lacking a game now owned is refetched and the mark goes; `A6 edge:` a failed route shows the line and Retry brings the games. The Compare tests, as the mock changes. Screenshots of Home at desktop and phone width on `npm run dev:mock`: loading, loaded, expanded.

## Dropped

- **A list beside Owned and Wishlist** (~330 lines over ~20 files): mostly repeats Owned's Recently played view for about ten games, and its content changes under rankings and shared links. The server part is what it would need, so it stays possible.
- **Rows in Owned**: everything reading that data as ownership (comparisons, New to you, counts, taste, arrivals) would be wrong.
- **Remembering games past two weeks**: it only sees what was played in the two weeks before someone loads the page, so gaps are silent and permanent; and it would keep a play history of every account looked up.
- **The full borrowed history** (`ClientGetLastPlayedTimes`): undocumented, and it only answers for the API key's owner.
- **Saying "Borrowed"** or **"Demo"**: Steam's reply tells neither; the game's own panel shows its type.
- **The server saying what is owned**: see F1; it would also refetch a library Home already shows, leaving its count and age stale.
- **Feeding Compare's Playing lately from this call**: one more call per player for a card that works; propose it after this ships.
- **Who played, in a Family**: minutes are summed, and a game borrowed from another member counts as owned; add names if a household asks.

## Open questions

None for the user.

## Run log so far

For `backlog-run-log.js`: triage 181242 tokens (2 agents); plan 2 agents, 1 round, 64358 tokens, 7 blocking, 9 other, 16 applied.
