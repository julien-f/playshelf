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
   - `server.js`: `POST /api/recently-played` `{ members }`, `?refresh=1` forces → `{ games: [{ appid, name, recentMinutes, totalMinutes, inLibrary }] }`. Members are unioned, minutes summed; `inLibrary` is true when any member owns the game.
   - Ownership comes from `getOwnedGames`' cached library. When a game is in none and a member's copy is over a day old, that member's library is refetched once (`force`), so last week's purchase isn't marked. A library that fails or is private leaves `inLibrary: null` on the games not found: no mark rather than a false one.
   - Its own limiter, shaped like `friendsLimit` (`server.js`:460) with `FRIENDS_RATE_LIMIT_MAX`, skipping a request answered from cache. Not `searchLimit`: its skip reads the `games:` key for any path but the wishlist, and Home already spends two of its ten requests per account.
   - Docs: `architecture.md` (route), `data.md` (key and lifetime), `integrations.md` (the call, its reply, the private/idle assumption, one call per member per hour at most).
   - Proven by: `test/server.test.js`, one test covering a game owned, one not owned, and one bought since a library copy over a day old (refetched, not marked); one covering a failed library (`inLibrary: null`).
2. **Home: the section.**
   - `public/accountData.ts`: `fetchRecentlyPlayed(members, { refresh })`. `public/HomeRoute.tsx`: called from `loadAccountData` (:149), so a switch of account, a `?u=` link and ↻ (Updated) cover it; superseded loads are dropped like its two other fetches.
   - Under the account card's Updated line: heading **Playing lately**, "last 2 weeks" beside it, then one link per game to `/game/<appid>` (`accountLink`, so `?u=` stays) with "7.3 h · 18 h in all" (`fmtHours`); the total is left out when it equals the two weeks'.
   - Games not in the library come first, marked **Not in library**, whose tooltip and accessible description say "Borrowed through Steam Family, or a demo: Steam doesn't say which". Then by two-week time. Five show; a **N more** button shows the rest in place.
   - Nothing shows while it loads, when it's empty, or when it fails: the card's counts and lists don't depend on it. It renders below the card's existing lines so they don't move as it lands.
   - `e2e/mockApi.ts`: the route, from `Player.recent` (:514), with a game Alice doesn't own; the details mock already answers any known game.
   - Docs: `docs/user/features.md` (Accounts), `docs/dev/glossary.md` (Playing lately, Not in library), `docs/dev/journeys.md` (A1's or A5's step). CHANGELOG, Added: "Home's account card shows what the account played over the last two weeks, borrowed games and demos included".
   - Proven by: an e2e test (`A5: …`): the marked game first, its hours, its link opening the panel; the same test with the route failing shows the card without the section. Screenshots of Home at desktop and phone width on `npm run dev:mock`, with more than five games.

## Dropped

- **A list beside Owned and Wishlist** (~330 lines over ~20 files): mostly repeats Owned's Recently played view for about ten games, and its content changes under rankings and shared links. The server part is what it would need, so it stays possible.
- **Rows in Owned**: everything reading that data as ownership (comparisons, New to you, counts, taste, arrivals) would be wrong.
- **Remembering games past two weeks**: it only sees what was played in the two weeks before someone loads the page, so gaps are silent and permanent; and it would keep a play history of every account looked up.
- **The full borrowed history** (`ClientGetLastPlayedTimes`): undocumented, and it only answers for the API key's owner.
- **Saying "Borrowed"** or **"Demo"**: Steam's reply tells neither; the game's own panel shows its type.
- **Feeding Compare's Playing lately from this call**: one more call per player for a card that works; propose it after this ships.
- **Who played, in a Family**: minutes are summed; add names if a household asks.

## Open questions

None for the user.
