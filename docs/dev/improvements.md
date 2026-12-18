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

- **U298 · major · S2, F1, M2, L5** — a game in any table opens only by a row click that sets `?game=` by script: no link, so it can't be middle-clicked, opened in a new tab or window, or have its address copied from the table (S2 needs the panel, then Copy link). Make the name cell an `<a href>` to the current URL with `game=<appid>`; a plain click keeps opening the panel in place (thumbnail morph), a modified or middle click goes to the browser.
- **U299 · minor · B1, B3** — `/bundles` rows open their bundle (`/lists/bundle/<id>`) by row click only, as U298. Make the bundle's title a link to it.
- **U300 · minor · F1, M1, B1** — stepping controls are buttons that change the URL: the panel's and lightbox's previous/next game (`game=`), the hero's Open in lightbox (`shot=`), the bundle hero's ‹/› (`/lists/bundle/<id>`). Make each a link to its target, like a pager's.
- **U301 · polish · C1, F3** — buttons that lead to another URL without creating anything: Compare's "Switch to Common" and "Compare the others" (a compare URL), and Play next once its view exists (`?view=`). Make them links.
- **U302 · minor · F1, S2** — the search box's dropdown navigates by script: each game result (`/game/<appid>`, through AppShell's `navigate`) and the "See all" rows (`/search?q=`, `/game`) are `<button role="option">`, so they can't be middle-clicked, opened in a new tab or have their address copied. Render them as `<a role="option" href tabindex="-1">`: focus stays in the input (`aria-activedescendant`), so arrow-key selection is unchanged; a plain click handled as now.
- **U303 · minor · A2, A4** — switching account is a button that changes the stored account with no URL: the chip's Switch account items, Home's Accounts tiles and a friend's **Explore** (which adds no history entry either, so Back doesn't return to one's own account). A friend can't be opened in a new tab without changing one's own setup. Make each an `<a href>` to the current route with `?u=<id>`; a plain click keeps the switch, a modified or middle click opens the friend as a `?u=` override, A2's goal without touching the ★ account.
- **U304 · minor · R1** — a ranked list's **Continue ranking** and the Rank this list menu's Continue items are buttons leading to an existing `/lists/<id>/rank`. Make them links (New ranking, which creates one, stays a button).
- **U305 · polish · R1, F1** — the rank screen's **Details** opens the side panel without `?game=`, unlike every list: its address can't be copied or reopened, and a reload loses it. Put `game=` in the rank screen's URL as on lists.
- **U172 · minor · S3, B1, I3** — a dead link to a list (`/lists/<unknown id>`) or a bundle (`/lists/bundle/<unknown id>`) shows one bare status line: no h1, no way back, and the bundle's reads "Error: Bundle not found". Page not found has a heading and Go to Home; give these the same, with All bundles for a bundle.
- **U229 · minor · R3, L1, S1** — manual and ranked lists can't be shared by link ("my top 10 co-op games"); the share grammar has no token for a list of appids or an order ([lists-and-accounts.md](lists-and-accounts.md#ranked-lists)). A snapshot token (appids in order), read-only on arrival. From the Backloggd study (2026-10-30). With it, one Share action carrying formula and layout (`?f=…&tv=…`) instead of today's split (formula without layout on dynamic lists, `?tv=` only on Owned/Wishlist); closes C292 alongside. Folding compare into shared stays in C174.
- **U239 · polish · S3** — a reload with `?game=` reopens the game only on list routes and `/search`: Home, `/bundles` and `/about` register no route handler with the shell and the rank screen only `refreshGame`, so `/?game=440` doesn't reopen. Rarely reachable: a lookup from those routes goes to `/game/:appid`.
- **U240 · polish · S1, S2** — link previews have no `og:url` or `<link rel="canonical">` (without `game`/`shot`/`tv`), no card for `/lists/shared?f=` ("A combined Steam list") or `/search?q=`, a `?game=` card only on `/lists/*`, and `/index.html` and `/present.html` are served as static files without tags.
- **U241 · polish · S3** — a copied `/lists/owned?view=<id>` link tells the recipient "This view no longer exists", as if deleted, though it was never in their browser. Say it isn't saved in this browser, like the user-list message.
- **U242 · polish · Y1, S3** — a missing list says lists "live in the browser that created them", wrong for a signed-in user whose lists sync: a second device opening the link before the first sync lands is told it doesn't exist. Wait for the first sync, or reword.
- **U266 · polish · S3** — a link recipient with no account of their own is told "Exploring Alice from this link — your own current account is unchanged" on Home, and offered **Use my own** beside **Keep as my layout** on the shared table, though they have neither. Say "you have no account yet" and drop **Use my own** when there's no layout of their own.
- **U243 · polish · Y1** — on an instance without `PUBLIC_ORIGIN`, the account chip still offers Sign in with Steam, which opens a bare "isn't available" text page. Hide it and say why, as the ITAD surfaces do (`/api/health`'s `itadConfigured`).

## Loading and feedback

- **U275 · minor · D2, F1** — past the client share, the list's status line, Look up and Rank say the server's refusal, but the sources it refused still carry the "didn't answer" ⚠ in the table's tooltips (`gameColumns.ts`) and the panel's chips (`panel.tsx`), inviting a retry that will be refused; on a phone the panel covers the status line, so they're all that shows. Mark refused sources apart from failed ones in row and panel state; extend the "D2 edge: past its share…" e2e test to the chips.
- **U188 · minor · D2** — after a failed price batch the panel's Price card says "IsThereAnyDeal didn't answer." with no retry there, and its Refresh details retries bundles but not the price; the only retry is the hero's Prices tile, out of sight behind the panel on a phone. Offer the retry in the card (the Prices tile's refresh), or have Refresh details refetch the game's price.
- **U225 · minor · F1, L1** — a list whose games aren't cached yet shows "No rows" under "0 / 15 games loaded…", with no progress bar (`loadFraction` 0 is falsy, `ListRoute.tsx:4259`), until the first game's details land (1.9 s desktop, 5.1 s phone, measured): rows wait for details although their names are known (`isListed`, `ListRoute.tsx:1463`). Show the bar from 0 and "Loading…" instead of "No rows"; possibly named rows with placeholder cells (the sort then reshuffles as details land).
- **U250 · minor · D1** — the **Updated** age reads the same at an hour or three weeks, so a missing recent purchase gives no hint that a refresh would fix it. Highlight an age older than a few days.

## Lists and selection

- **U274 · major · Y3, R1** — ranking the same list in two tabs loses answers: `RankRoute.tsx`'s `load()` copies the ranking once and each answer writes that whole copy back (`setRanking`), so tab B's next answer overwrites tab A's earlier ones ([lists-and-accounts.md](lists-and-accounts.md#storage-schema)). Re-read the stored ranking before applying an answer, or follow it through the `storage` event. Minor besides: an open list's rows don't follow an edit made to it in another tab (`ListRoute` reads the list's games at `load()`, so the other tab shows the old rows until it reloads, no edit lost); Home's list tree (`HomeRoute.tsx`'s `refreshTree` signals) and a table's layout (applied at mount) likewise copy their pref at load. Reload the open list when its stored definition changes and derive Home's tree from `getLists`/`getFolders`, then drop the reload after sign-in adoption (`authStore.ts`), which stands in for them.
- **U161 · minor · C1, F3** — excluding a Steam tag drops every game carrying it, even as its 18th tag on a few votes (a "Horror" exclusion loses games with a passing horror level). The table filters raw column values, so: a **Main tags** column (tags ≥ ~30% of the top tag, threshold to measure first), filterable and groupable — excluding there is the soft exclusion, grouping there groups by dominant genre. Alternative: a per-column `filterValues(row)` in `@vates/data-table-core`.
- **U168 · minor · F3, F4** — no way to explore the store by Steam tag ("the best roguelikes I don't own"). `IStoreQueryService/Query` lists appids by `tagids_must_match`, key-less ([integrations.md](integrations.md#a-developers-or-publishers-games--store-search-results)); needs its own volume review like F4's.
- **U198 · minor · F3, D3** — no sign that a game got better or worse since release (Steam's "Recent Reviews"). A **Recent rating** from `GetAppReviews`' date range (last 30 days) — one more review call per uncached game, and a shorter TTL than the rating's ([integrations.md](integrations.md)).
- **U199 · minor · F3, R2** — the rating mixes first impressions with long-term verdicts. A **Rating (10 h+)** from `GetAppReviews`' `playtime_min_hours`; one more review call per uncached game, threshold to measure first.
- **U260 · minor · L5, F3** — filter chips don't say what they filter: Play next's status filter reads "Status:" with nothing after it (it keeps rows not marked Finished or Abandoned), a tier filter reads "Tier Price: ≤ 12.00" without its currency, and every chip's × is named "Clear filter" (a sort's says "Remove sort: Weighted Rating"). "Status: not Finished, Abandoned", values formatted as their column, "Clear filter: Status".
- **U290 · minor · F3, L1** — the search box matches names, not what a game is about. A hidden-by-default **Description** column from Steam's short store blurb, always searched, shared by the bundle tables. Earlier attempt, now conflicting: `refs/archive/library-description-search` (3d309814).
- **U291 · minor · F3, R2** — Weighted Rating ignores how many people reviewed a game, so a widely loved game and a little-known gem look alike. **Popularity Score** (rating × audience reach) and **Hidden Gem Score** (rating, trusted less past a review-count fade) columns, hidden by default, with their formulas in decisions.md. Earlier attempt: `refs/archive/feat/popularity-hidden-gem-scores` (8ce44964).
- **U292 · minor · L1** — adding or removing games from a manual list through row selection saves at once, so changes can't be tried before keeping them, unlike a view's Save/Revert. Stage them in an in-memory draft per list with Save/Revert. Earlier attempt: `refs/archive/staged-list-edits` (952efe22).
- **U293 · minor · F3** — no release-year range filter (first check what the Release date column's filter already allows). Earlier attempt, written before the TypeScript rewrite: `refs/archive/feat/release-year-filter` (ca08bfdd).
- **U236 · polish · L1** — Home's folder/list tree deletes through a plain `window.confirm`, moves only through each row's "Move to…" select (no drag-and-drop), and soft-deleted lists have no trash or restore.

## Taste profile

- **U204 · minor · F3, B1** — idled games (card farming, left running) skew Plays mostly, Taste Fit and Group Fit, and nothing tells them apart from real play. An "exclude from my profile" toggle per game.
- **U230 · minor · R1, C7, F3** — a ranking stays inside its own list: Owned and Compare can't show or use it, and Taste Fit learns from hours, not from what the player said they prefer. A **My rank** column on Owned, and the ranking as a taste signal where one exists. From the Backloggd study (2026-10-30).
- **U231 · polish · A5** — no look back over a year of play (Backloggd's stats pages). Steam gives only the last launch date per game, no history: at best "played this year" with total hours, not per-year hours or first launches. From the Backloggd study (2026-10-30).
- **U294 · polish · A5** — the profile shows tag bars but no overview of the library's genre mix. A genre-breakdown heatmap once details load. Earlier attempt, written before the TypeScript rewrite: `refs/archive/feat/tag-heatmap` (d410a590).

## Comparing

- **U306 · minor · C1, C7** — a comparison whose players have too few games played for a profile still shows the whole Players section open: three "too few games played here for a profile" cards, then "needs two players with a profile", "none yet" and a Suggest select over another "too few" line, so the first row starts at 677 px of 900 at 1440 (mocked Alice, Bob, Carol). A5 asks figures to stay silent below their threshold, with no empty box. Collapse the section to one line saying why when no player has a profile (U213 is its open/closed default; this is its empty content).
- **U259 · minor · A4** — Back from **Compare with Alice (2)** lands on Home with the friends list collapsed and the ticks cleared, so adding a third friend means reopening it and ticking everyone again. Keep the list open with the selection while the tab lives (or pre-tick from the comparison just left).
- **U261 · minor · C1** — filtering a comparison by tag adds **Tag Match** as the last column, past Genres, off-screen at 1440 px (the table scrolls sideways), so the host doesn't see why the rows reordered. Insert it next to Name, as the lead sort it becomes.
- **U213 · polish · C7, C1** — **Players** is open by default on desktop and costs ~210 px every visit (the table starts at 638 of 900 px). Remember the viewer's open/closed choice (a per-viewer convenience).
- **U207 · minor · C1, C5, C6** — a comparison's Players section says where tastes meet, not what everyone can run or play together. Add the group's hard constraints: worst ProtonDB tier, co-op modes, controller support.
- **U247 · polish · C3, L2** — an account a saved list uses only through a Wishlist source, and that isn't stored, is named by its steam64 id: the wishlist fetch carries no profile, so opening the list can't store its name as it does for an Owned source (`keepAccountForLists`). Fetch the profile, or have the wishlist route return it.
- **U196 · minor · C5, F1** — a Deck player has only ProtonDB's crowd tier to go on. A **Deck rating** from `GetAppReviews`' `primarily_steam_deck` (Steam reviews by mostly-Deck players), beside ProtonDB; one more review call per uncached game, and many games will have too few reviews — measure how many of a typical library get one first.
- **U197 · minor · C5, F1** — same for desktop Linux: a **Linux rating** from `GetAppReviews`' `hardware_os`, with U196's cost and sparsity caveats.
- **U139 · polish · C4** — panel Owned by reads "never played · not played". One phrase.
- **U237 · minor · C3** — a saved dynamic list grouped by membership shows only the current account's playtime: no Played column per player and no per-player hours in the panel's "Owned by", which the live comparison has (`createDefaultFetchers`' `onOwners`). C339's first step.
- **U271 · minor · C2** — a comparison's group missing one player has no price columns, so pricing what that player should buy means opening each panel. Price columns on comparisons, sortable (U244's totals then apply). Alone, or via C339.
- **U248 · minor · C4** — the panel's Owned by covers the account's own members or a comparison's players, never the friends who own the game. Needs one library fetch per friend: blocked on a volume review against [integrations.md](integrations.md#trust-tiers)'s trust tiers, before any design.

## Bundles and prices

- **U296 · minor · B2** — a game given away (an Epic weekly freebie) reads "€0.00" in Best Deal, likely marked as a record low (`dealRecordTier` unchecked), and nothing flags it: `extractPriceInfo` already picks the 0-priced deal. Show "Free" for 0, and add a "Free now" hero count with a filter on price lists, like `/bundles`' Ending soon; no new upstream call. Only covers games on a priced list that resolve to Steam. Stale after the giveaway ends while `itad-price:` is cached: expose the deal's `expiry` and cap the TTL to it.
- **U297 · polish · B2** — no view of IsThereAnyDeal's current giveaways (3–6 a week: mostly Epic, some Steam DLC, GOG, Microsoft Store). A "Free now" built-in list like PC Game Pass: `GET /deals/v2?sort=price` read until the first price above 0 (live 2026-12-08: free entries have `deal.cut` 100, `expiry`, `shop`, `drm`, `url`), gids resolved to Steam, non-Steam ones below the table, cache TTL capped at the earliest expiry; one ITAD call per region per TTL (sanctioned tier). A home card "N free, M on your wishlist" could follow. Weak fit for now: Owned can't see an Epic claim, the list is tiny, and ITAD's own page already shows it; do U296 first.

- **U255 · minor · B1** — the same €12.00 tier gets two "saves" figures: the hero's New to you reads "≈ €17.00 at best deals · saves €5.00 at €12.00" (the whole tier price against the new games), its group header "saves €10.00 · +€7.00 for 2 new worth €17.00" (the step's €7 against them). Name the baseline in both ("€5 less than buying the 2 new games", "this step: €10 less…"), or show one.
- **U244 · minor · B1, C2** — grouped price columns show no total, so "what would this tier (or the missing friend's games) cost at best deals / 1-year lows" is summed by hand. Give Steam Full Price, Best Deal and the three lows an `aggregate` (region currency, once per gid, an incomplete marker for an unpriced row; off for Pick & mix), shown through the release's aggregate formatter, not the cell render (Best Deal's record badge would read the first row's lows); hiding owned rows then sums only what's new. @vates/data-table 0.22.0 totals a group split across pages over all its rows.
- **U238 · minor · B1** — `/bundles`' clock doesn't tick: its countdowns ("⏳ in 6h"), the Age and Ends in buckets and the hero's New and Ending soon counts are computed when the table processes its rows. Re-run the whole sort/filter/render pass on a timer: ticking only the hero counts would make them disagree with the rows.

## Side panel

- **U295 · minor · F1** — a lightbox trailer always pauses once the page is hidden (`lightbox.tsx`'s `visibilitychange`; a visible but unfocused window keeps playing), so it can't be left playing in the background, as one sometimes wants. Proposed: a "Keep playing in background" toggle in the video controls, lasting until the lightbox closes, so a forgotten one can't play sound on a locked phone later (kept per device like mute only if re-enabling it gets tedious). Dropped: pause only on touch devices (no control on desktop), Picture-in-Picture (Firefox has no API for a page to start it), resume on return (sound restarting on unlock).
- **U289 · minor · F1** — an empty panel tile (`aria-disabled`, it doesn't open) lost the outbound link the old glance chip had: HLTB's search when it has no match, Steam's reviews (Linux/Deck's tile now links ProtonDB's page in every state). Let an empty tile open a body holding only its link, or put the link in the tile.
- **U287 · polish · F1** — the app has no DLC price or ownership data, so the panel's DLC rows (a capsule and a name, 20 to a page) can't show what decides a purchase: no price, owned mark or release date. Needs a DLC source first.

## Phone

- **U276 · polish · C1** — in Compare's player boxes the suggestion list stays open after a pick while suggestions remain, covering **Add player** and **Compare libraries** on a phone until Escape or a tap elsewhere; the current account's friends (U257) lengthen it. Close it on a pick.
- **U217 · minor · C8** — a host on a phone or tablet can't present on the TV: the presentation window is a computer's (no Present button there). Casting through the Remote Playback API doesn't work: Firefox for Android has no `video.remote`; Chrome for Android finds no cast target for a native HLS trailer (availability false, `prompt()` rejects `NotAllowedError`) even where YouTube casts. Instead, a TV page (`/tv`, in the TV's browser or a computer on HDMI) paired with the phone by QR code or short code, over a server relay; reviewed plan on the `tv-remote` branch (`PLAN.md`).
- **U189 · minor · L1, C3, I1** — on a phone, Home's five full-width Explore cards (~400 px, repeating the nav bar and the chip's Owned/Wishlist) push **Your lists** below the fold: its heading starts at 898 px on an 844 px screen, so a returning user sees none of their lists. With no account, the Owned and Wishlist cards still read "The current account's games" and lead to "No account selected — pick one on Home". Compact the cards on a phone (two columns, no description), or put Your lists first once it has any; drop or disable the two account cards until there's an account.
- **U202 · minor · B1** — on a phone, a bundle's table starts at 565 px of 844 (hero 190–204 px, two toolbar rows 89 px, the active bar on two lines 55–62 px, the first group header 41 px), so three or four rows fit above the fold; names wrap in the pinned Name column. The active bar wraps whatever its pills (its row count alone takes ~128 px; @vates/data-table declined folding a group's sort into its pill, measuring it would still wrap). Left: the hero, and the pinned Name width.
- **U222 · minor · F2** — on a phone, `/search?q=…` lands on the closest match's full-screen panel, hiding the results and the refine box until × (F2's "refines without reopening the panel" can't happen there). On a phone, open the results with the match highlighted, or open the panel only on a single match.

## Accounts and first visit

- **U277 · minor · A1, Y1** — a friend looked up first on Home keeps the ★ after a Steam sign-in (sign-in stars only while none is starred), so the Status column and Mutual friends treat the friend as "me". The user's rule: a sign-in sets the ★ to the signed-in account. A first attempt overloaded the `signed-in-as` key to spot a fresh sign-in and was reverted: the key then never got written for a private library (no "sign-in expired" notice ever again), and a new device re-starred the solo account over a Family ★ the account had synced. Direction: the server's sign-in callback marks the fresh sign-in once (its redirect from `/auth/steam/callback`); replace the ★ then, unless it was adopted from the account's own synced prefs.
- **U181 · minor · A3, I3** — with **Add Steam Family account**, both lookup fields are named "Steam name, profile URL, or 64-bit ID", so a screen reader can't tell them apart. Number them ("Family member 2").
- **U269 · polish · A1, S3** — `/lists/owned?u=frank` (a private profile) shows the named private-library message in the status line ("Couldn't resolve frank from this link: Frank's games aren't public…") without the **Steam privacy settings ↗** link Home, Compare and the friends list give it (`SteamPrivacyLink.tsx`); the status line is a string. Give it the link when the error carries `accounts`.
- **U273 · minor · Y2** — nothing says lists live only in this browser: Sign in with Steam sits in the account chip's popover, so a user who built lists learns they weren't kept only after clearing site data or switching browsers. Once there's something to lose (a saved list, a ranking), say once where it's stored and offer Sign in with Steam.
- **U251 · minor · D3** — Home says nothing about what changed since the last visit: wishlist games now at a record low, new bundles holding wishlist games, owned games not yet in a ranking. Each item links to its list; "last visit" lives in localStorage (and Sync), nothing server-side.

## Consistency and polish

- **U272 · polish · S1, L1** — on someone else's library (`?u=`), a Status filter pill reads just "Status:": statuses show only on the viewer's own account (`showingMyAccount()`), so the Play next view's exclusion has no value to name there. Hide the pill, or name the excluded values, where the column has none.
- **U39 · polish · A4** — the search box shifts sideways as the account chip's label changes length ("Alice" vs. "Alice + Bob + Carol"); wishlisted/owned name colours have no legend (still true in Recently Looked Up).
- **U263 · polish · A1, L5** — Owned's h1 and tab title read "Alice's Library", the word the [glossary](glossary.md) avoids for Owned, under a nav link and Home card named Owned. "Alice's Owned games", or "Owned · Alice".
- **U192 · polish · R1** — right after **Continue**, Undo is disabled with no reason given, so the last answer before Esc can't be undone (R1's edge "Undo right after resuming"); the stack is in memory only. Keep the undo stack with the ranking, or say "Undo covers this session's answers".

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
- Firefox and Safari: only Chromium was walked (View Transitions are Chromium/Safari-only).
- O1's `GET /api/metrics` (no mock).
