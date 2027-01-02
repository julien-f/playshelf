# Improvements

UX backlog from `ux-review` runs against [journeys.md](journeys.md) and [ui-guidelines.md](ui-guidelines.md); last run 2026-12-18. Each item names the scenarios it blocks or slows. Severity: **blocker** (goal unreachable) · **major** (reached with confusion or a workaround) · **minor** · **polish**. Fix items with the `fix` skill; remove an item once it ships.

- [Sharing](#sharing)
- [Loading and feedback](#loading-and-feedback)
- [Lists and selection](#lists-and-selection)
- [Taste profile](#taste-profile)
- [Comparing](#comparing)
- [Bundles and prices](#bundles-and-prices)
- [Side panel](#side-panel)
- [Phone](#phone)
- [Accounts and first visit](#accounts-and-first-visit)
- [Consistency and polish](#consistency-and-polish)
- [Review tooling](#review-tooling)
- [Not yet reviewed](#not-yet-reviewed)

## Sharing

- **U229 · minor · R3, L1, S1** — manual and ranked lists can't be shared by link ("my top 10 co-op games"); the share grammar has no token for a list of appids or an order ([lists-and-accounts.md](lists-and-accounts.md#ranked-lists)). A snapshot token (appids in order), read-only on arrival. From the Backloggd study (2026-10-30). With it, one Share action carrying formula and layout (`?f=…&tv=…`) instead of today's split (formula without layout on dynamic lists, `?tv=` only on Owned/Wishlist); closes C292 alongside.
- **U239 · polish · S3** — a reload with `?game=` reopens the game only on list routes, `/search` and the rank screen (while it's one of the pair): Home, `/bundles` and `/about` register no route handler with the shell, so `/?game=440` doesn't reopen. Rarely reachable: a lookup from those routes goes to `/game/:appid`.

## Loading and feedback

None open.

## Lists and selection

- **U161 · minor · C1, F3** — excluding a Steam tag drops every game carrying it, even as its 18th tag on a few votes (a "Horror" exclusion loses games with a passing horror level). The table filters raw column values, so: a **Main tags** column (tags ≥ ~30% of the top tag, threshold to measure first), filterable and groupable — excluding there is the soft exclusion, grouping there groups by dominant genre. Alternative: a per-column `filterValues(row)` in `@vates/data-table-core`.
- **U168 · minor · F3, F4** — no way to explore the store by Steam tag ("the best roguelikes I don't own"). `IStoreQueryService/Query` lists appids by `tagids_must_match`, key-less ([integrations.md](integrations.md#a-developers-or-publishers-games--store-search-results)); needs its own volume review like F4's.
- **U318 · minor · F3, F4** — no way to open a hand-picked selection ("the thinky games I don't own, closest to my taste"). A Steam curator as a list kind: paste a curator's URL, get its games with its short review and verdict as columns. Do this first of U318–U320. Looked into 2026-12-30 for [Thinky Games](https://thinkygames.com/), a curated puzzle-game database.
  - Source: `store.steampowered.com/curator/<id>/ajaxgetfilteredrecommendations/render/?start=0&count=100&sort=recent` — HTML in JSON (`results_html`, `total_count`), key-less, undocumented, not disallowed by `robots.txt`. Appids in `data-ds-itemkey`, the review in `recommendation_desc`, its link in `recommendation_readmore`. Thinky Games (44830649): 235 games in 3 requests. Checked on that curator only.
  - Before building: a volume review ([trust tiers](integrations.md#trust-tiers)), with a page cap, since other curators can be far larger and the lists are mostly cold.
  - Not solved: a curator's sub-lists ("Thinky Essentials", `/list/151384`): `listid=` is ignored (all 235 come back) and the list page's HTML holds no games.
- **U320 · minor · F3** — Steam's tags are coarse for puzzle games. Thinky Games' genres (metroidbrainia, sokoban, language deciphering), difficulty and vibes as filterable columns. Blocked on its team's agreement to an API access or an export: write to them first ([contacts](https://thinkygames.com/about/)).
  - No public API found (2027-01-01: web, GitHub, Wikidata). The site runs on Payload CMS, which ships a REST API, so read access may be cheap for them; not probed.
  - Ruled out: scraping or an unannounced internal API. The site answers 403 to automated clients, though its `robots.txt` allows all but `/admin/`.
- **U198 · minor · F3, D3** — no sign that a game got better or worse since release (Steam's "Recent Reviews"). A **Recent rating** from `GetAppReviews`' date range (last 30 days) — one more review call per uncached game, and a shorter TTL than the rating's ([integrations.md](integrations.md)).
- **U199 · minor · F3, R2** — the rating mixes first impressions with long-term verdicts. A **Rating (10 h+)** from `GetAppReviews`' `playtime_min_hours`; one more review call per uncached game, threshold to measure first.
- **U260 · minor · L5, F3** — every filter chip's × is named "Clear filter", whichever column it clears (a sort's says "Remove sort: Weighted Rating"), and a chip or checklist naming a column's empty value prints nothing (Status names its own; Best Deal Shop, for one, doesn't). Both come from @vates/data-table 0.23.0 (the × label is a constant, the empty value stays ""), both fixed on its local main (ca73b79, 2026-12-28), unreleased: upgrade once published. That release also makes every column groupable by default (set `groupable: false` where unwanted), and its "Remove filter: ⟨column⟩" × also matches an e2e lookup by a loose column name.
- **U290 · minor · F3, L1** — the search box matches names, not what a game is about. A hidden-by-default **Description** column from Steam's short store blurb, always searched, shared by the bundle tables. Earlier attempt, now conflicting: `refs/archive/library-description-search` (3d309814).
- **U291 · minor · F3, R2** — Weighted Rating ignores how many people reviewed a game, so a widely loved game and a little-known gem look alike. **Popularity Score** (rating × audience reach) and **Hidden Gem Score** (rating, trusted less past a review-count fade) columns, hidden by default, with their formulas in decisions.md. Earlier attempt: `refs/archive/feat/popularity-hidden-gem-scores` (8ce44964).
- **U312 · minor · F3, R2** — no way to rank by two numbers at once ("good games on a big discount", "cheapest per hour"). User-made **combined score** columns, created, named, edited and deleted by the user. Asked for 2026-12-21.
  - Shape: `A^p × B^q ÷ C^r` over numeric columns (free-form expressions declined: error-prone for little gain), each term optionally its rank (0–1): Weighted Rating only spans 50–100 (use `WR − 50` or its rank), a 0 % discount zeroes a product, ÷ HLTB 0 is missing. Open: a separate two-term difference (Steam % − Metacritic) — `+`/`−` mix badly with ranks and `×`.
  - Presets, best first: `(WR − 50) ÷ Best Deal`, `Best Deal ÷ HLTB`, `Taste Fit × (WR − 50)`, `(WR − 50) ÷ Main`; then `(WR − 50) × HLTB ÷ Best Deal`, `Best Deal ÷ All-Time Low`, `rank(WR)² × rank(Discount)`, `Group Fit × (WR − 50)`, `Taste Fit × WR ÷ Main` (Played = 0), `100% ÷ Main`.
  - U291's scores fit as presets (`WR × log₁₀(Review Count)`, `WR ÷ log₁₀(Review Count)`), closing it; Weighted Rating stays, a `Steam % × log(count)` product rewarding popularity without bound ([decisions.md](decisions.md#ratings--wilson-score-vs-weighted-rating)).
  - Build (agreed with the library's session): app-side `ColumnDef`s (`custom:<hash of formula>`, type number, missing → `undefined` so it sorts last), stable until a definition changes; ranks memoized over all rows, not filtered ones (a range filter would move its own ranks); definitions in an app registry, shared beside `?tv=`.
  - Traps: a range filter on a key the list lacks empties the table, unless `@vates/data-table-core` ships its fix skipping filters on absent columns (on its local main 2026-12-21, unreleased) — until then strip them before applying a view. A sort, group or chip on a missing key still shows: hide a column whose terms this list kind lacks. Editor behind a `toolbarEnd` button: the library's menus have no consumer slot.
- **U292 · minor · L1** — adding or removing games from a manual list through row selection saves at once, so changes can't be tried before keeping them, unlike a view's Save/Revert. Stage them in an in-memory draft per list with Save/Revert. Earlier attempt: `refs/archive/staged-list-edits` (952efe22).
- **U236 · polish · L1** — Home's folder/list tree deletes lists through a plain `window.confirm`, moves only through each row's "Move to…" select (no drag-and-drop), and soft-deleted lists have no trash or restore.

## Taste profile

- **U204 · minor · F3, B1** — idled games (card farming, left running) skew Plays mostly, Taste Fit and Group Fit, and nothing tells them apart from real play. An "exclude from my profile" toggle per game.
- **U230 · minor · R1, C7, F3** — a ranking stays inside its own list: Owned and Compare can't show or use it, and Taste Fit learns from hours, not from what the player said they prefer. A **My rank** column on Owned, and the ranking as a taste signal where one exists. From the Backloggd study (2026-10-30).
- **U231 · polish · A5** — no look back over a year of play (Backloggd's stats pages). Steam gives only the last launch date per game, no history: at best "played this year" with total hours, not per-year hours or first launches. From the Backloggd study (2026-10-30).
- **U294 · polish · A5** — the profile shows tag bars but no overview of the library's genre mix. A genre-breakdown heatmap once details load. Earlier attempt, written before the TypeScript rewrite: `refs/archive/feat/tag-heatmap` (d410a590).

## Comparing

- **U207 · minor · C1, C5, C6** — a comparison's Players section says where tastes meet, not what everyone can run or play together. Add the group's hard constraints: worst ProtonDB tier, co-op modes, controller support.
- **U247 · polish · C3, L2** — an account a saved list uses only through a Wishlist source, and that isn't stored, is named by its steam64 id: the wishlist fetch carries no profile, so opening the list can't store its name as it does for an Owned source (`keepAccountForLists`). Fetch the profile, or have the wishlist route return it.
- **U196 · minor · C5, F1** — a Deck player has only ProtonDB's crowd tier to go on. A **Deck rating** from `GetAppReviews`' `primarily_steam_deck` (Steam reviews by mostly-Deck players), beside ProtonDB; one more review call per uncached game, and many games will have too few reviews — measure how many of a typical library get one first.
- **U197 · minor · C5, F1** — same for desktop Linux: a **Linux rating** from `GetAppReviews`' `hardware_os`, with U196's cost and sparsity caveats.
- **U248 · minor · C4** — the panel's Owned by covers the account's own members or a comparison's players, never the friends who own the game. Needs one library fetch per friend: blocked on a volume review against [integrations.md](integrations.md#trust-tiers)'s trust tiers, before any design.

## Bundles and prices

- **U297 · polish · B2** — no view of IsThereAnyDeal's current giveaways (3–6 a week: mostly Epic, some Steam DLC, GOG, Microsoft Store). A "Free now" built-in list like PC Game Pass: `GET /deals/v2?sort=price` read until the first price above 0 (live 2026-12-08: free entries have `deal.cut` 100, `expiry`, `shop`, `drm`, `url`), gids resolved to Steam, non-Steam ones below the table, cache TTL capped at the earliest expiry; one ITAD call per region per TTL (sanctioned tier). A home card "N free, M on your wishlist" could follow. Weak fit for now: Owned can't see an Epic claim, the list is tiny, and ITAD's own page already shows it.
- **U315 · major · B1** — Fanatical packs ("Creepy Shift Triple Pack") are listed as "not on Steam" though their games are: ITAD has no Steam id for them, and names no contents. 12 of the 21 entries of bundle 17007, about 20 of 520 across the 41 active bundles (2026-12-27), all Fanatical. Postponed by the user, 2026-12-27.
  - Plan: a hand-kept pack → appids table in the repo, read when ITAD has no Steam id (the rows, "package · N games" and one pick per pack already work for Steam packages); a script listing the packs missing from it; the others labelled as packs whose games aren't known, linked to their Fanatical page. Not guessed from the title: Creepy Shift has five candidates for three places.
  - Also missing: Fanatical sells 23 entries in 17007, ITAD lists 21; the feed already read names the other two.
  - Better source, needs Fanatical's agreement: its MCP server (`https://mcp.fanatical.com/mcp`, `get_products`, no key) gave the contents of all 12 packs tried, and Steam ids for 14 of 15 of their games in a second call. Its [terms](https://www.fanatical.com/for-ai) forbid sending product data "to a different service" and point to the [partner feeds](https://www.fanatical.com/feeds/docs/) (contents and Steam ids, display and caching allowed; key for affiliates only).
  - To send first (not sent): ask dev@fanatical.com whether the server may call `get_products` for each new bundle's packs, cache the games and Steam ids and show them to visitors; if not, ask affiliates@fanatical.com for a feed key.
  - Fallbacks: a pack page's `<meta name="description">` names every game for 9 of 12 packs, in prose, sometimes cut; [Barter.vg](https://barter.vg/)'s `/bundles/json` has Steam ids but no pack names, and its robots.txt disallows what its terms allow, so ask first. Refused to scripts: Game Bundle Guardian, GG.deals, SteamDB.
  - Contents found (Steam ids still to check, but for the first two): Creepy Shift = 2955590, 3734400, 3400650; Wired Arcade Action = 1299690, 499890, 3010090, 1388870; Fantasy Action = StormEdge, Into the Necrovale, Machick, Empires in Ruins; Critters, Cargo & Chaos = Cargo, Please!, Donna: The Canine Quest, Yankee Rabbits; Fight & Farm = Fight School Simulator, One Lonely Outpost; Drift Demons = RDS - The Official Drift Videogame, OverDrift Festival; FUR Squadron = FUR Squadron, FUR Squadron Phoenix; GRIP Deluxe+ = the base game and 8 add-ons.
- **U314 · polish · B1** — a bundle page's own **Ends** countdown doesn't tick while the page stays open; `/bundles`' do, each minute (`public/minuteClock.ts`).

## Side panel

- **U295 · minor · F1** — a lightbox trailer always pauses once the page is hidden (`lightboxTrailer.ts`'s `visibilitychange`; a visible but unfocused window keeps playing), so it can't be left playing in the background, as one sometimes wants. Proposed: a "Keep playing in background" toggle in the video controls, lasting until the lightbox closes, so a forgotten one can't play sound on a locked phone later (kept per device like mute only if re-enabling it gets tedious). Dropped: pause only on touch devices (no control on desktop), Picture-in-Picture (Firefox has no API for a page to start it), resume on return (sound restarting on unlock).
- **U317 · minor · F1** — the panel's DLC card misses DLC Steam leaves out of the base game's `dlc` array: Life is Strange (319630) lists only its commentary (432670), not episodes 2–5 (329880, 329910, 329920, 329930), though each one's `fullgame` names it. Checked 2027-01-02; how many games are affected isn't measured.
  - Proposed: add the apps of the packages in the base game's appdetails (`packagedetails`; 56692 has all four), keeping only those of type `dlc` whose `fullgame` is the open game; fetched when the card opens, cached. The tile's count and the DLC Count column read the bare array, so they stay short unless it's filled earlier. Review the added store calls ([integrations.md](integrations.md#trust-tiers)).
  - Ruled out as sources: `api/dlcforapp` (the same single entry), the store's DLC page feed (`/dlc/<appid>/random/ajaxgetfilteredrecommendations`: episodes 4 and 5 only).
- **U319 · polish · F1** — the panel has no link to a game's Thinky Games page (editorial review, finer genres). **View on Thinky Games**, shown only for games known to have one: about 440 Steam games from two sources together (2026-12-30).
  - Wikidata, CC0, one SPARQL query for all: `?g wdt:P13343 ?slug ; wdt:P1733 ?appid` (342 games), the page being `thinkygames.com/games/<slug>/`.
  - U318's curator feed: 202 of its 235 games link their page; 139 of the 235 are in Wikidata too.
- **U287 · polish · F1** — the app has no DLC price or ownership data, so the panel's DLC rows (a capsule and a name, 20 to a page) can't show what decides a purchase: no price, owned mark or release date. Needs a DLC source first.

## Phone

- **U217 · minor · C8** — a host on a phone or tablet can't present on the TV: the presentation window is a computer's (no Present button there). Casting through the Remote Playback API doesn't work: Firefox for Android has no `video.remote`; Chrome for Android finds no cast target for a native HLS trailer (availability false, `prompt()` rejects `NotAllowedError`) even where YouTube casts. Instead, a TV page (`/tv`, in the TV's browser or a computer on HDMI) paired with the phone by QR code or short code, over a server relay; reviewed plan on the `tv-remote` branch (`PLAN.md`).
- **U189 · polish · L1, I1** — on a phone, from 7 accounts on, Home's Accounts tiles (three to a row, 122 px each) still push **Your lists** below the fold, though it comes before Explore once there is a list: its heading starts at 837 px with 7 accounts on an 844 px screen (593 with 1 to 3, 715 with 4 to 6). Fold the tiles past two rows, or make them one scrolling row.
- **U202 · minor · B1** — on a phone, a bundle's table starts at 565 px of 844 (hero 190–204 px, two toolbar rows 89 px, the active bar on two lines 55–62 px, the first group header 41 px), so three or four rows fit above the fold; names wrap in the pinned Name column. The active bar wraps whatever its pills (its row count alone takes ~128 px; @vates/data-table declined folding a group's sort into its pill, measuring it would still wrap). Left: the hero, and the pinned Name width.

## Accounts and first visit

- **U316 · minor · A3** — a Steam Family account unions its members' libraries whatever Steam lets them share, so a game without Family Sharing that one member owns (Squad, Unravel Two, most of Ubisoft's) counts as owned by the whole family, in comparisons too. The panel says "No Family Sharing", the lists and comparisons don't. Open: mark it or leave it out, and what to do before its store page loads (Family Sharing comes with appdetails, after the rows).
- **U251 · minor · D3** — Home says nothing about what changed since the last visit: wishlist games now at a record low, new bundles holding wishlist games, owned games not yet in a ranking. Each item links to its list; "last visit" lives in localStorage (and Sync), nothing server-side.

## Consistency and polish

- **U39 · polish · A4** — the search box shifts sideways as the account chip's label changes length ("Alice" vs. "Alice + Bob + Carol"); wishlisted/owned name colours have no legend (still true in Recently Looked Up).

## Review tooling

States `npm run dev:mock` can't show yet — each needs a fixture or state in `e2e/mockApi.ts`:

- a static wishlist, so R2's "buying a game drops it from the ranking" can't be shown;
- prices in any currency but EUR, so B2's repricing can't be judged;
- a library of thousands of games: `big-library` adds 1200 (A1's edge, how high the table starts at scale);
- a friends list over 5 (A4's "sixth friend" edge, and whether **Compare with** stays in view below a long list): Alice has 3.

## Not yet reviewed

- Y1–Y3 on the real server (needs a Steam sign-in; mocks have `signed-in`).
- On a real phone: trailer playback (headless Chromium showed black frames), pinch and double-tap zoom, swipe-to-close.
- Firefox and Safari: only Chromium was walked.
- O1's `GET /api/metrics` (no mock).
