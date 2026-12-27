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
- **U240 · polish · S1, S2** — link previews have no `og:url` or `<link rel="canonical">` (without `game`/`shot`/`tv`), no card for a `/lists/shared?f=` that isn't a comparison ("A combined Steam list") or `/search?q=`, a `?game=` card only on `/lists/*`, and `/index.html` and `/present.html` are served as static files without tags. Decided 2026-12-27: after U263; previews read the cache only.
- **U241 · polish · S3** — a copied `/lists/owned?view=<id>` link tells the recipient "This view no longer exists", as if deleted, though it was never in their browser. Say it isn't saved in this browser, like the user-list message.
- **U242 · polish · Y1, S3** — a missing list says lists "live in the browser that created them", wrong for a signed-in user whose lists sync: a second device opening the link before the first sync lands is told it doesn't exist. Wait for the first sync, or reword. Decided 2026-12-27: reword, don't wait for the sync.
- **U266 · polish · S3** — a link recipient with no account of their own is told "Exploring Alice — your own current account is unchanged" on Home, and offered **Use my own** beside **Keep as my layout** on the shared table, though they have neither. Say "you have no account yet" and drop **Use my own** when there's no layout of their own.

## Loading and feedback

- **U250 · minor · D1** — the **Updated** age reads the same at an hour or three weeks, so a missing recent purchase gives no hint that a refresh would fix it. Highlight an age older than a few days. Decided 2026-12-27: highlight from 7 days, only the library and wishlist ages (Home, Owned, Wishlist and lists built from them; other data is cached for up to a year). Text as well as colour.

## Lists and selection

- **U274 · minor · Y3** — an open list's rows don't follow an edit made to it in another tab (`ListRoute` reads the list's games at `load()`, so the other tab shows the old rows until it reloads, no edit lost); a table's layout (applied at mount) likewise copies its pref at load. Reload the open list when its stored definition changes, then drop the reload after sign-in adoption (`authStore.ts`), which stands in for them. Decided 2026-12-27: reload only the open list's rows, when its games or formula change in another tab, fetching only what games new to the list need. Scroll, selection, open panel and unsaved layout stay. Table layouts and the reload after sign-in stay as they are: narrow this item to them.
- **U161 · minor · C1, F3** — excluding a Steam tag drops every game carrying it, even as its 18th tag on a few votes (a "Horror" exclusion loses games with a passing horror level). The table filters raw column values, so: a **Main tags** column (tags ≥ ~30% of the top tag, threshold to measure first), filterable and groupable — excluding there is the soft exclusion, grouping there groups by dominant genre. Alternative: a per-column `filterValues(row)` in `@vates/data-table-core`.
- **U168 · minor · F3, F4** — no way to explore the store by Steam tag ("the best roguelikes I don't own"). `IStoreQueryService/Query` lists appids by `tagids_must_match`, key-less ([integrations.md](integrations.md#a-developers-or-publishers-games--store-search-results)); needs its own volume review like F4's.
- **U198 · minor · F3, D3** — no sign that a game got better or worse since release (Steam's "Recent Reviews"). A **Recent rating** from `GetAppReviews`' date range (last 30 days) — one more review call per uncached game, and a shorter TTL than the rating's ([integrations.md](integrations.md)).
- **U199 · minor · F3, R2** — the rating mixes first impressions with long-term verdicts. A **Rating (10 h+)** from `GetAppReviews`' `playtime_min_hours`; one more review call per uncached game, threshold to measure first.
- **U260 · minor · L5, F3** — filter chips don't say what they filter: Play next's status filter reads "Status:" with nothing after it (it keeps rows not marked Finished or Abandoned), and every chip's × is named "Clear filter" (a sort's says "Remove sort: Weighted Rating"). Both come from @vates/data-table 0.23.0 (an exclusion chip whose kept value is the empty value prints it as ""; the × label is a constant), reported to the library's session 2026-12-22: upgrade once fixed. U272 is the same chip on someone else's library.
- **U290 · minor · F3, L1** — the search box matches names, not what a game is about. A hidden-by-default **Description** column from Steam's short store blurb, always searched, shared by the bundle tables. Earlier attempt, now conflicting: `refs/archive/library-description-search` (3d309814).
- **U291 · minor · F3, R2** — Weighted Rating ignores how many people reviewed a game, so a widely loved game and a little-known gem look alike. **Popularity Score** (rating × audience reach) and **Hidden Gem Score** (rating, trusted less past a review-count fade) columns, hidden by default, with their formulas in decisions.md. Earlier attempt: `refs/archive/feat/popularity-hidden-gem-scores` (8ce44964).
- **U312 · minor · F3, R2** — no way to rank by two numbers at once ("good games on a big discount", "cheapest per hour"). User-made **combined score** columns, created, named, edited and deleted by the user. Asked for 2026-12-21.
  - Shape: `A^p × B^q ÷ C^r` over numeric columns (free-form expressions declined: error-prone for little gain), each term optionally its rank (0–1): Weighted Rating only spans 50–100 (use `WR − 50` or its rank), a 0 % discount zeroes a product, ÷ HLTB 0 is missing. Open: a separate two-term difference (Steam % − Metacritic) — `+`/`−` mix badly with ranks and `×`.
  - Presets, best first: `(WR − 50) ÷ Best Deal`, `Best Deal ÷ HLTB`, `Taste Fit × (WR − 50)`, `(WR − 50) ÷ Main`; then `(WR − 50) × HLTB ÷ Best Deal`, `Best Deal ÷ All-Time Low`, `rank(WR)² × rank(Discount)`, `Group Fit × (WR − 50)`, `Taste Fit × WR ÷ Main` (Played = 0), `100% ÷ Main`.
  - U291's scores fit as presets (`WR × log₁₀(Review Count)`, `WR ÷ log₁₀(Review Count)`), closing it; Weighted Rating stays, a `Steam % × log(count)` product rewarding popularity without bound ([decisions.md](decisions.md#ratings--wilson-score-vs-weighted-rating)).
  - Build (agreed with the library's session): app-side `ColumnDef`s (`custom:<hash of formula>`, type number, missing → `undefined` so it sorts last), stable until a definition changes; ranks memoized over all rows, not filtered ones (a range filter would move its own ranks); definitions in an app registry, shared beside `?tv=`.
  - Traps: a range filter on a key the list lacks empties the table, unless `@vates/data-table-core` ships its fix skipping filters on absent columns (on its local main 2026-12-21, unreleased) — until then strip them before applying a view. A sort, group or chip on a missing key still shows: hide a column whose terms this list kind lacks. Editor behind a `toolbarEnd` button: the library's menus have no consumer slot.
- **U292 · minor · L1** — adding or removing games from a manual list through row selection saves at once, so changes can't be tried before keeping them, unlike a view's Save/Revert. Stage them in an in-memory draft per list with Save/Revert. Earlier attempt: `refs/archive/staged-list-edits` (952efe22).
- **U293 · minor · F3** — no release-year range filter (first check what the Release date column's filter already allows). Earlier attempt, written before the TypeScript rewrite: `refs/archive/feat/release-year-filter` (ca08bfdd). Decided 2026-12-27: probably already covered by the Released column's date filter. Check in the browser; close it if so, else leave it with what is missing.
- **U236 · polish · L1** — Home's folder/list tree deletes lists through a plain `window.confirm`, moves only through each row's "Move to…" select (no drag-and-drop), and soft-deleted lists have no trash or restore.
- **U313 · minor · L5, B1** — Finished and Abandoned are offered only on a game in one's own library, so one finished on a console or another store, then met in a bundle or the wishlist, can't be marked. Offer Status on any game (`panel.tsx`'s `statusShown`), show its column on every list of games, and decide whether bundles' New to you leaves such games out. Asked for by the user, 2026-12-26. Decided 2026-12-27: Status is offered on any game and its column available, hidden by default, on every list of games, only when viewing one's own account. New to you leaves out Finished and Abandoned games, with one same set for the hero, the tier headers, their savings and the `/bundles` column; the hero says how many are left out. "What does this add?" doesn't change. The glossary's New to you and Status entries change with it.

## Taste profile

- **U204 · minor · F3, B1** — idled games (card farming, left running) skew Plays mostly, Taste Fit and Group Fit, and nothing tells them apart from real play. An "exclude from my profile" toggle per game.
- **U230 · minor · R1, C7, F3** — a ranking stays inside its own list: Owned and Compare can't show or use it, and Taste Fit learns from hours, not from what the player said they prefer. A **My rank** column on Owned, and the ranking as a taste signal where one exists. From the Backloggd study (2026-10-30).
- **U231 · polish · A5** — no look back over a year of play (Backloggd's stats pages). Steam gives only the last launch date per game, no history: at best "played this year" with total hours, not per-year hours or first launches. From the Backloggd study (2026-10-30).
- **U294 · polish · A5** — the profile shows tag bars but no overview of the library's genre mix. A genre-breakdown heatmap once details load. Earlier attempt, written before the TypeScript rewrite: `refs/archive/feat/tag-heatmap` (d410a590).

## Comparing

- **U306 · minor · C1, C7** — a comparison whose players have too few games played for a profile still shows the whole Players section open: three "too few games played here for a profile" cards, then "needs two players with a profile", "none yet" and a Suggest select over another "too few" line, so the first row starts at 677 px of 900 at 1440 (mocked Alice, Bob, Carol). A5 asks figures to stay silent below their threshold, with no empty box. Collapse the section to one line saying why when no player has a profile (U213 is its open/closed default; this is its empty content). Decided 2026-12-27: only the user's click on the section is remembered (U213), on this device, never synced (as `panelOpenCards`); this item's collapse never writes it.
- **U259 · minor · A4** — Back from **Compare with Alice (2)** lands on Home with the friends list collapsed and the ticks cleared, so adding a third friend means reopening it and ticking everyone again. Keep the list open with the selection while the tab lives (or pre-tick from the comparison just left). Decided 2026-12-27: the selection is kept while the tab lives.
- **U261 · minor · C1** — filtering a comparison by tag adds **Tag Match** as the last column, past Genres, off-screen at 1440 px (the table scrolls sideways), so the host doesn't see why the rows reordered. Insert it next to Name, as the lead sort it becomes. Decided 2026-12-27: the move beside Name is temporary, the saved column order untouched.
- **U213 · polish · C7, C1** — **Players** is open by default on desktop and costs ~210 px every visit (the table starts at 638 of 900 px). Remember the viewer's open/closed choice (a per-viewer convenience). Decided 2026-12-27: only the user's click is remembered, on this device, never synced (as `panelOpenCards`); U306's collapse never writes it. With no stored choice, today's defaults stay.
- **U207 · minor · C1, C5, C6** — a comparison's Players section says where tastes meet, not what everyone can run or play together. Add the group's hard constraints: worst ProtonDB tier, co-op modes, controller support.
- **U247 · polish · C3, L2** — an account a saved list uses only through a Wishlist source, and that isn't stored, is named by its steam64 id: the wishlist fetch carries no profile, so opening the list can't store its name as it does for an Owned source (`keepAccountForLists`). Fetch the profile, or have the wishlist route return it.
- **U196 · minor · C5, F1** — a Deck player has only ProtonDB's crowd tier to go on. A **Deck rating** from `GetAppReviews`' `primarily_steam_deck` (Steam reviews by mostly-Deck players), beside ProtonDB; one more review call per uncached game, and many games will have too few reviews — measure how many of a typical library get one first.
- **U197 · minor · C5, F1** — same for desktop Linux: a **Linux rating** from `GetAppReviews`' `hardware_os`, with U196's cost and sparsity caveats.
- **U139 · polish · C4** — panel Owned by reads "never played · not played". One phrase.
- **U248 · minor · C4** — the panel's Owned by covers the account's own members or a comparison's players, never the friends who own the game. Needs one library fetch per friend: blocked on a volume review against [integrations.md](integrations.md#trust-tiers)'s trust tiers, before any design.

## Bundles and prices

- **U296 · minor · B2** — a game given away (an Epic weekly freebie) reads "€0.00" in Best Deal, likely marked as a record low (`dealRecordTier` unchecked), and nothing flags it: `extractPriceInfo` already picks the 0-priced deal. Show "Free" for 0, and add a "Free now" hero count with a filter on price lists, like `/bundles`' Ending soon; no new upstream call. Only covers games on a priced list that resolve to Steam. Stale after the giveaway ends while `itad-price:` is cached: expose the deal's `expiry` and cap the TTL to it.
  - Decided 2026-12-27: Best Deal reads "Free" for any 0. Price Status gets its own value, Free, for a giveaway only, ranked best and in the Bargains view (`public/listViews.ts:92,152`, which otherwise loses these games), stored unedited ones included (`PAST_STAMPS`). A giveaway is a price of 0 with a regular price above 0, else free-to-play games would enter Bargains; regular is Steam's, or without one that deal's own `regular`, which `extractPriceInfo` must pass on. "Free now" counts giveaways and shows only above a count of 0. The cached price expires no later than the giveaway, only when that date is in the future: a past one would refetch on every load.
- **U297 · polish · B2** — no view of IsThereAnyDeal's current giveaways (3–6 a week: mostly Epic, some Steam DLC, GOG, Microsoft Store). A "Free now" built-in list like PC Game Pass: `GET /deals/v2?sort=price` read until the first price above 0 (live 2026-12-08: free entries have `deal.cut` 100, `expiry`, `shop`, `drm`, `url`), gids resolved to Steam, non-Steam ones below the table, cache TTL capped at the earliest expiry; one ITAD call per region per TTL (sanctioned tier). A home card "N free, M on your wishlist" could follow. Weak fit for now: Owned can't see an Epic claim, the list is tiny, and ITAD's own page already shows it; do U296 first.

- **U255 · minor · B1** — the same €12.00 tier gets two "saves" figures: the hero's New to you reads "≈ €17.00 at best deals · saves €5.00 at €12.00" (the whole tier price against the new games), its group header "saves €10.00 · +€7.00 for 2 new worth €17.00" (the step's €7 against them). Name the baseline in both ("€5 less than buying the 2 new games", "this step: €10 less…"), or show one. Decided 2026-12-27: keep both figures, each naming its baseline. Hero: "saves €5.00 on the whole €12.00 tier"; group header: "this step saves €10.00 · +€7.00 for 2 new worth €17.00". Same for their "more", "cheaper apart" and "same" variants.
- **U238 · minor · B1** — `/bundles`' clock doesn't tick: its countdowns ("⏳ in 6h"), the Age and Ends in buckets and the hero's New and Ending soon counts are computed when the table processes its rows. Re-run the whole sort/filter/render pass on a timer: ticking only the hero counts would make them disagree with the rows. Decided 2026-12-27: re-run the pass every minute while the page is visible, and at once when it becomes visible. Scroll, focus and selection stay; no row animates when nothing changed. It recomputes from loaded data: no request.

## Side panel

- **U311 · minor · B2, F1** — on a combined list (e.g. several friends' Wishlists), the panel never says which sources hold the game: only the table's membership group or **In** column does, and a flat Union has neither. A "In: Alice — Wishlist, Bob — Wishlist" line in the panel, from the per-source sets the list already resolves (`resolveListWithSources`); no new fetch. Asked for 2026-12-18.
- **U295 · minor · F1** — a lightbox trailer always pauses once the page is hidden (`lightboxTrailer.ts`'s `visibilitychange`; a visible but unfocused window keeps playing), so it can't be left playing in the background, as one sometimes wants. Proposed: a "Keep playing in background" toggle in the video controls, lasting until the lightbox closes, so a forgotten one can't play sound on a locked phone later (kept per device like mute only if re-enabling it gets tedious). Dropped: pause only on touch devices (no control on desktop), Picture-in-Picture (Firefox has no API for a page to start it), resume on return (sound restarting on unlock).
- **U289 · minor · F1** — an empty panel tile (`aria-disabled`, it doesn't open) lost the outbound link the old glance chip had: HLTB's search when it has no match, Steam's reviews (Linux/Deck's tile now links ProtonDB's page in every state). Let an empty tile open a body holding only its link, or put the link in the tile. Decided 2026-12-27: an empty tile opens a body holding only its link.
- **U287 · polish · F1** — the app has no DLC price or ownership data, so the panel's DLC rows (a capsule and a name, 20 to a page) can't show what decides a purchase: no price, owned mark or release date. Needs a DLC source first.

## Phone

- **U217 · minor · C8** — a host on a phone or tablet can't present on the TV: the presentation window is a computer's (no Present button there). Casting through the Remote Playback API doesn't work: Firefox for Android has no `video.remote`; Chrome for Android finds no cast target for a native HLS trailer (availability false, `prompt()` rejects `NotAllowedError`) even where YouTube casts. Instead, a TV page (`/tv`, in the TV's browser or a computer on HDMI) paired with the phone by QR code or short code, over a server relay; reviewed plan on the `tv-remote` branch (`PLAN.md`).
- **U189 · polish · L1, I1** — on a phone, from 7 accounts on, Home's Accounts tiles (three to a row, 122 px each) still push **Your lists** below the fold, though it comes before Explore once there is a list: its heading starts at 837 px with 7 accounts on an 844 px screen (593 with 1 to 3, 715 with 4 to 6). Fold the tiles past two rows, or make them one scrolling row.
- **U202 · minor · B1** — on a phone, a bundle's table starts at 565 px of 844 (hero 190–204 px, two toolbar rows 89 px, the active bar on two lines 55–62 px, the first group header 41 px), so three or four rows fit above the fold; names wrap in the pinned Name column. The active bar wraps whatever its pills (its row count alone takes ~128 px; @vates/data-table declined folding a group's sort into its pill, measuring it would still wrap). Left: the hero, and the pinned Name width.

## Accounts and first visit

- **U269 · polish · A1, S3** — `/lists/owned?u=frank` (a private profile) shows the named private-library message in the status line ("Couldn't resolve frank from this link: Frank's games aren't public…") without the **Steam privacy settings ↗** link Home, Compare and the friends list give it (`SteamPrivacyLink.tsx`); the status line is a string. Give it the link when the error carries `accounts`.
- **U251 · minor · D3** — Home says nothing about what changed since the last visit: wishlist games now at a record low, new bundles holding wishlist games, owned games not yet in a ranking. Each item links to its list; "last visit" lives in localStorage (and Sync), nothing server-side.

## Consistency and polish

- **U272 · polish · S1, L1** — on someone else's library (`?u=`), a Status filter pill reads just "Status:": statuses show only on the viewer's own account (`showingMyAccount()`), so the Play next view's exclusion has no value to name there. Hide the pill, or name the excluded values, where the column has none.
- **U39 · polish · A4** — the search box shifts sideways as the account chip's label changes length ("Alice" vs. "Alice + Bob + Carol"); wishlisted/owned name colours have no legend (still true in Recently Looked Up).
- **U263 · polish · A1, L5** — Owned's h1 and tab title read "Alice's Library", the word the [glossary](glossary.md) avoids for Owned, under a nav link and Home card named Owned. "Alice's Owned games", or "Owned · Alice". Decided 2026-12-27: "Alice's Owned games", a Family "Alice + Bob's Owned games"; also in `public/listLoad.ts:428` and the link preview (`server.js:1966`).
- **U192 · polish · R1** — right after **Continue**, Undo is disabled with no reason given, so the last answer before Esc can't be undone (R1's edge "Undo right after resuming"); the stack is in memory only. Keep the undo stack with the ranking, or say "Undo covers this session's answers". Decided 2026-12-27: say Undo covers this session's answers.

## Review tooling

States `npm run dev:mock` can't show yet — each needs a fixture or state in `e2e/mockApi.ts`:

- a static wishlist, so R2's "buying a game drops it from the ranking" can't be shown;
- prices in any currency but EUR, so B2's repricing can't be judged;
- a library of thousands of games: `big-library` adds 1200 (A1's edge, how high the table starts at scale);
- a friends list over 5 (A4's "sixth friend" edge, and whether **Compare with** stays in view below a long list): Alice has 3.

- **U307 · polish · A1** — on `dev:mock`, fixture game 3999990's thumbnail loads from Steam's CDN (`cdn.akamai.steamstatic.com/…/capsule_231x87.jpg`), blocked by CORS: two console errors on any list holding it (Bob's Owned, Alice's Wishlist) and a broken image. Serve it from `/api/mock-media/` like the other fixtures.

## Not yet reviewed

- Y1–Y3 on the real server (needs a Steam sign-in; mocks have `signed-in`).
- On a real phone: trailer playback (headless Chromium showed black frames), pinch and double-tap zoom, swipe-to-close.
- Firefox and Safari: only Chromium was walked.
- O1's `GET /api/metrics` (no mock).
