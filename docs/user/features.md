# What the app does

Everything the app shows is a **list of games** — an account's owned games, its wishlist, a bundle, games you looked up, or a list you made yourself — and every list opens in the same viewer: a sortable, filterable, groupable table with a detail panel beside it.

![A bundle's games in the table — tier price, best deal, weighted rating, completion time — with one game's detail panel open beside it](../images/list-table-and-panel.png)

There is no account to create. The accounts you look at, the lists you build and your preferences live in your own browser — unless you sign in with Steam to [sync them](#sync) across devices.

- [Accounts](#accounts)
- [Lists](#lists)
  - [Combining lists](#combining-lists)
  - [Ranking a list](#ranking-a-list)
  - [Comparing libraries](#comparing-libraries)
- [Bundles](#bundles)
- [Prices](#prices)
- [The game panel](#the-game-panel)
  - [Notes](#notes)
  - [Statuses](#statuses)
  - [Presenting on a second screen](#presenting-on-a-second-screen)
- [Search by URL](#search-by-url)
- [Table layouts](#table-layouts)
- [Sharing](#sharing)
- [Sync](#sync)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [How fresh is this?](#how-fresh-is-this)
- [When a source doesn't answer](#when-a-source-doesnt-answer)

## Accounts

Enter a Steam profile URL, vanity name or 64-bit ID on the home page to explore that account. Several identifiers at once resolve into one **Family** — their libraries are merged, so a game anyone in the family owns counts as owned.

- **Current account** — whoever you're exploring right now. The nav bar always says who that is, with one-click links to their **Owned** and **Wishlist** lists.
- **My account** — the account you look up on Home while none is starred or showing yet, or the one you sign in with while none is starred, is starred as yours; star another on Home's account card to change it. The first sign-in on a browser takes the star over from someone else looked up there first. An account opened from a link is never starred.
- **Accounts** you look up are kept, with no limit, as one tile each (avatar and name) on the home page's account card: yours first, then by name, the same order in the nav-bar chip, which switches account without going back home. Hover or focus a tile, or press **Edit**, to remove one; past 8 accounts a filter finds one by name.
- **The copy button copies an account's Steam identifier** — its custom URL name when it has one (`gaben`), its 64-bit ID otherwise — from the home page's account card (one per member for a Family) and from every account in the nav-bar chip. Any remembered account's identifier is one click away, current or not. That's the identifier to hand to someone else, or to paste back into the account field here.
- **Playing lately**, on Home's account card, lists everything the current account played over Steam's last two weeks, with the hours then and in total, each game opening its panel. It includes games missing from Owned, listed first and marked **Not owned**: such as one borrowed through Steam Family, or a demo (Steam doesn't say which). It is hidden when there is nothing to show: nothing played, or a private profile, which Steam answers alike. In a Family, the members' hours are added up. On a phone, once you have a list of your own, it starts folded to its counts, so Your lists stays in view.
- **Friends**, folded on Home's account card, lists the current account's Steam friends: a name opens their Steam profile, **Explore** opens their account here (Back returns to the one you left), and ticking some [compares](#comparing-libraries) them. On someone else's account, those who are also friends of your ★ account come first, marked **Mutual**.

A private library is named, with the Steam setting that makes it public and a link to Steam's privacy settings; so is a private friends list. A private wishlist looks identical to an empty one from the outside; the app shows what it can see.

## Lists

- **Owned** and **Wishlist** for the current account, and one list per **bundle** you browse, follow their source — nothing to maintain. Home's cards for them show once there is an account. Their **Updated** tile says how old they are (see [How fresh is this?](#how-fresh-is-this)).
- **Views** of Owned and Wishlist keep several named layouts of one list (columns, sort, grouping, filters), opened as tabs under its header: **All games**, then each view.
  - **New view** (beside Rank this list) saves the table as it is now, or offers ready-made ones, each showing only the columns that matter to it:
    - **Recently played** (Owned): last played first.
    - **Play next** (Owned): played 2 h or less, not marked Finished or Abandoned (see [Statuses](#statuses)) and out now (the **Availability** column, hidden by default on every list, says Released or Coming soon), best Taste Fit first, then best rated: with too few games played for Taste Fit, best rated first, as the line under the list header says.
    - **Short games** (Owned): the same, with a main story of 5 h or less on How Long To Beat, best rated first.
    - **Runs on Linux (ProtonDB)** (Owned and Wishlist): rated Native, Platinum or Gold on ProtonDB (a pending rating counts), best rated first. Not Steam Deck Verified; a game with a native Linux port but no ProtonDB report, or whose ProtonDB rating didn't load, is left out.
    - **Bargains** (Wishlist): at a 1-year or all-time low, or given away, biggest discount first.
  - Its **⋯** renames or deletes it.
  - A view follows the account you're exploring, like Owned and Wishlist themselves; Home's Owned and Wishlist cards link each one.
- **Arrived** (a column on Owned and PC Game Pass, any account's, a shared link's included): when the app's server first saw each game in that library or catalog. Everyone sees the same dates.
  - A day, or a range ("2026-12-01 – 2026-12-14") when the server read the library twice days apart: it re-reads a library about once a month unless someone presses ↻ (Updated), so a purchase is dated by the read that sees it.
  - "before ⟨date⟩" for the games already there at the server's first read of that library; "—" for a game it hasn't seen yet, or can't date (e.g. one Steam leaves out of a library by default, so the server's first reads missed it).
  - Dates of a public account are visible to anyone who opens it here; making the profile's game details private on Steam hides them at the server's next read of that library (about monthly, or on ↻), and erases them at the next load after it if it's still private. Each PC Game Pass region has its own, and a link opens in the recipient's region.
- **New** (on Owned, PC Game Pass and a friend's Wishlist): how many games arrived since you last pressed **Mark as seen**, on every device you're signed in on. Click it to see only those, with their **Arrived** date; **Mark as seen** clears it.
  - Your first visit to a list starts the count, silently.
  - Your own Wishlist has none (you added those games yourself); a friend's counts what they added after your last look, by Steam's own Added date, whether they're your current account or opened from a `?u=` link.
  - This browser keeps your last look at the [few lists seen last](../dev/lists-and-accounts.md#arrivals), always yours and the current account's: an older one starts over.
- **Recently Looked Up** collects the last 500 games you searched for (the search box's dropdown shows the latest 10), latest first, browsable like any other list. Its **Looked up** column says when you last looked each one up (— for lookups made before it was recorded, listed last).
- **Games with notes** lists every game you wrote a note on, latest note first, whether or not you own it. Its card shows on Home once you have a note; the **Noted** column says when you last changed each one. See [Notes](#notes).
- **PC Game Pass** lists the Steam games currently in PC Game Pass, from the catalog of the region set in Preferences (catalogs differ slightly by country). Game Pass plays them through the Xbox app, not Steam. Its games not on Steam are listed below the table, each linking to its Xbox store page. Combine it with your Wishlist to see what you could play without buying (see [Combining lists](#combining-lists)). Like Bundles, it needs the app's IsThereAnyDeal key.
- **Your own lists** come in three kinds: a **manual** list you add and remove games from, a **dynamic** list defined as a formula over other lists, recomputed every time you open it, and a **ranked** list that orders another list by your preferences (see [Ranking a list](#ranking-a-list)).
- **Manual lists work as tags**: the **My lists** column (hidden until turned on from Columns, on every table of games) names those holding each game, whoever's list you're looking at. Filter, sort or group by it; ticking a list in a game's panel updates it at once. Yours alone: it's never part of a shared layout.
- Lists live in a **folder tree** you can rename, nest and organize. Each row shows its kind's icon and what it holds ("List · 12 games", "Ranking · 30 ranked"); its **⋯** menu moves it elsewhere in the tree (**Move to…**), renames or deletes it. Deleting a folder keeps its lists: they move up one level.
- **Taste Fit** (shown on Wishlist, bundles, developer/publisher lists and PC Game Pass, available on every list): how close each game is to the current account's taste, learned from its Owned list. It shows once that account's Owned list has been opened on this device; until then it's hidden, and turned on from Columns the line under the list header says what to open (it also says how old the taste is, or that the account has too few games played; on a link to someone else's list it doesn't ask you to open theirs). It's refreshed on every visit there. This device keeps only the [most recent few accounts' tastes](../dev/lists-and-accounts.md#storage-schema), keeping your ★ and current one's when it saves another, and drops them first when the browser's storage is full: a change to your lists or settings may then clear any of them.
- **Your player profile**, on Owned once every game's details are in, from 5 played games (software such as Wallpaper Engine or RPG Maker counts toward none of it). With no playtime on any game — Steam lets an account keep its playtime private — it says so instead.
  - **An archetype**: Story finisher, Solo explorer, Co-op crew, Competitor or Squad player, from whether the account mostly plays single-player, co-op or PvP games and how many story games it plays through. A Family gets none, its profile mixing its members.
  - **Plays mostly**: the Steam tags the account spends its time on (weighted by playtime, tags most of the library carries counting less), each a bar showing its weight next to the top one, and a button filtering the list by that tag (4 on a phone, 6 otherwise). It says how many played games it's built from.
  - **Story games**: a ring counting the story games played for at least 80% of their main story on How Long To Beat; one you marked Finished counts whatever its hours, one marked Abandoned falls short.
  - **Favourite studios**: the developers and publishers of 2 or more of the played games, most played first (3 each; 1 each on a phone until **Why these?** opens), each name filtering the list by that studio (click again to clear) beside a **Games by …** or **Published by …** link to all its games on Steam. A studio publishing its own games shows once, as a developer.
  - **Barely played**: how many games the **Play next** [view](#lists) lists, with a button opening it — creating it the first time — and a second click going back to All games. Zero hours also covers games played before Steam tracked playtime, or on another account.
  - The play style needs 8 played games (an hour or more), the story tile 8 played story games. **Why these?** opens the evidence in place: under each tag, the played games counting most toward it with their hours; in the story tile, each story game's hours against its main story (the 5 most played that reached it, then those that fell short); under each studio, its most played games; and a folded **How it's counted**. Every game opens its panel.
- **Filtering by Steam tag** (the Tags column, or a tag in a game's panel) ranks the matches by **Tag Match**, shown beside Name while the filter lasts: how strongly players tagged each game with them, from 100% (its top tag) down. With several tags it's their average, or on the filter's **All** mode the weakest one, so a game must carry them all. Filter Tag Match (e.g. 50% and up) to keep only the games where the tag really matters. Clearing the tag filter restores the previous sort and drops that Tag Match filter. In the game's panel, a gauge under each Steam tag shows that same strength.

![The home page: the current account's card, the Explore cards (Owned, Wishlist, Compare, Bundles, PC Game Pass, Recently Looked Up), and your own folder tree of lists](../images/home-lists.png)

### Combining lists

Pick two or more lists and an operation:

- **Union** — everything in any of them.
- **Intersect** — only what they all share.
- **Subtract** — what's in the first but not the others. Pick order sets which source is "first" — the combine form shows your picks as a numbered, reorderable list whenever Subtract is chosen.
- **Grouped by membership** — one table grouped by combination of sources, so you can see what all three accounts share, what only two do (and who's missing), and so on — with one sort, filter and column setup for all of it. Combining several accounts' Owned lists this way is how you compare libraries.

Naming the combined list is optional: leave the name empty and it's called by what it does — "Alice — Owned ∩ Bob — Owned" — in your list tree and on its own page, updating by itself if you later change its sources or rename an account. Type a name whenever you'd rather have one.

The result is saved as a dynamic list, re-resolved every time you open it. Its page states its formula, names every source, and says what each contributed; a game's panel says which of them hold it ("In: Alice — Wishlist, Bob — Wishlist"), on a shared combined list too. A list of accounts' Owned lists alone leaves that to the panel's **Owned by**.

A bundle joins a combine from its own page: **What does this add?** shows that bundle minus your Owned games (those marked Finished or Abandoned stay) right away, unsaved and shareable, with the bundle's Tier Price ("Varies" for a Pick & mix one, whose rate depends on how many you pick) and Best Deal columns and a link back to the bundle. **Save as a list** keeps it, Tier Price included; **Edit sources** then changes it — a Family's Owned, or Grouped by membership with a friend's. Once IsThereAnyDeal stops listing an ended bundle, a list using it keeps the bundle's last-known games and says so.

![Two lists combined with Grouped by membership: one table grouped by combination — in both lists, then each list's exclusive games — under the formula that produced them](../images/group-by-membership.png)

### Ranking a list

**Rank this list** (on Owned, Wishlist, a bundle, PC Game Pass or any of your lists) creates a ranked list and asks you two games at a time: _which do you prefer?_ It starts from what the table shows: games come up in its current order, and if rows are selected — or, with none selected, a filter is on — only those are asked about (the button then reads **Rank N games**); the rest wait for a later Compare. Ranking needs at least 2 of those games.

- **← / →** pick one, **↓** Tie, **S** Skip (asked again later), **X** then **← / →** or "Haven't played" (on your own games; "Not interested" elsewhere) to exclude a game, **Z** Undo (answers given since you opened the ranking). All are buttons too.
- **Details** under a card (or **I** then **← / →**) opens that game in the side panel to help you decide. It stays open while the game is still being compared; meanwhile **← / →** browse its screenshots and videos and **↓** scrolls it (pick, tie, skip or undo with the buttons), and **Esc** closes it.
- Stop whenever you like (**Esc**): every answer is saved, and **Continue ranking** on the list's page picks up where you left off — on the games you chose, if you started from a selection or filter (it then reads **Continue: N chosen left**, and the **Ranked** tile says how many are left).
- Each new game is placed with as few questions as possible — about 7 for a list of 100 already-ranked games. The progress bar says roughly how many are left.
- The list's page sorts by **Rank**. Select rows to **Re-rank** a game or **Exclude** it. Re-rank asks about it right away, starting from its current place: 1–2 questions if it stays put, a few more the further it moves.
- Games are asked about in the table's current order: sort the list by Rank, then e.g. Played ↓, and your most-played games get ranked first — handy if you stop part-way. The order you rank in doesn't change the final result.
- To rank only some games — say, your RPGs, or those you played more than 5 hours (your lists have Played and Last Played columns for the current account, hidden by default) — filter the table, then **Rank N shown** (or select rows, then **Rank N selected**): only those games are asked about, each still placed against the whole ranking. The rest wait until you compare them.
- It follows its source: games added later are queued for comparison; a removed game drops out, and gets its rank back if it returns. **Change source** keeps every answer already given.
- A list can have several rankings, each by its own criterion. Once it has one, **Rank this list** opens a menu: continue a ranking (with its progress), or start a new one named by what you're ranking by, e.g. "best JRPG".
- A ranked list can't be shared via a link.
- A ranked or combined list built from a Wishlist, a bundle, a developer's or publisher's games or PC Game Pass keeps its price columns and Prices tile; a combined list of two or more players' Owned prices what a player doesn't own, as a [comparison](#comparing-libraries) does.

### Comparing libraries

**Compare** in the nav bar asks for two or more players and shows what they own, grouped by exactly who owns what: everything all of them share first, then each smaller combination, down to what only one of them has. Add several identifiers to one player to compare a whole Steam Family as one library.

Or start from **Friends** on the home page's [account card](#accounts): tick up to 5 friends, then **Compare with** that account. Back returns to the home page, the list still open and ticked, to add or drop a friend (until you close the tab).

Each player is a box you drop accounts into: it offers the accounts you've already looked at as you type, then the current account's friends once the home page has listed them, and takes a Steam name, profile URL or 64-bit ID for anyone it doesn't know yet. Put two accounts in the _same_ player to compare a Steam Family — or any pair of libraries — as one. Picking an account doesn't add it to your **Accounts** or change your current account. If a player can't be found, the page says which one, marks it in **Edit players**, and offers to compare the others. A comparison can have as many players as the server lets you load in a minute; past that, the page says how many to remove.

The result is a link. Copy the address and whoever opens it sees the same comparison — it names the players, so it doesn't depend on anything saved in your browser, and it doesn't change the recipient's own account. They see the players in your order, so an "Alice − Bob" stays one.

- Each player gets a **Played (h)** column; its "never played" filter preset (on every Played column) finds what a player owns but never launched.
- **Group Fit** scores each game for the player it suits least, by each player's taste (the Steam tags of what they play, weighted by playtime); the cell names that player, and hovering it shows everyone's score. A player with fewer than 5 played games here has no taste profile and is left out, as **Players** says while it's open (otherwise the line under the list header). Profiles come from the games in the comparison, so on **Intersect** only from the shared ones.
- **Players**, under the header (folded on a phone, until you open or fold it: this device then remembers your choice). When nobody has played enough games here for a taste profile, it is one line saying so. It needs every player's whole library, so on **Intersect** or **Subtract** it offers to switch back to Grouped instead (a saved one just says why: change its mode from **Edit sources**).
  - A card per player: their Steam avatar (or initial), their archetype as on [Owned](#lists) (or their play style without one), and their top 3 Steam tags (each filters the list). Once two players have enough games played, a card shows the tags that player plays more than the others instead (or says they have none), the shared ones moving to **In common**.
  - **In common**: how many of their top 10 tags the two players share (with three or more, how many are in everyone's top 10, then the closest pair and the odd one out when one stands apart), as a row of dots beside the shared tags.
  - **Both loved** (**All loved** with three or more): games every player has at least their usual hours in (and 5 h), shown with their store art and each player's hours, each opening its panel.
  - **Playing lately**, on a player's card: their 3 most played games over Steam's last two weeks, each opening its panel, as of their Owned list's **Updated** date; left out once that's over 14 days old (refresh it to see now). A hidden **Last 2 weeks (h)** column per player sorts by the same hours.
  - **Suggest to** a player: up to 5 games, with their store art, another played a lot that this player never launched, owned or not, closest to their taste first. It starts on the first player with enough games played who isn't your ★ or current account.
- **Prices** for what a player doesn't own: sort the group missing one player by **Best Deal** to see what they'd buy. A game every player owns isn't priced: its price columns show "—" ("Everyone here owns it") and sort last. **Intersect**, all games everyone owns, has no price columns.
- The mode menu switches between the four [combine operations](#combining-lists) — e.g. **Intersect** for a single flat table of what everyone owns.
- **Save as a list** keeps it in your own list tree, where it re-resolves every time you open it, with each player's Played, Group Fit, Players and prices, as does any combined list of two or more players' Owned, and its shared link. **Edit sources** keeps a filter or column of one player's on that player when another is removed.
- A comparison or saved list whose columns you'd changed keeps them: turn Played, Group Fit and Best Deal on from **Columns**.

## Bundles

Browse current Steam game bundles (sourced from IsThereAnyDeal, and only available if the app is configured with an ITAD key).

- **Opening one** makes its games a list like any other, with the bundle's tier price alongside each game's rating, playtime estimates and current best price anywhere. Games with no Steam listing are listed separately below the table rather than quietly dropped.
  - Its price tile says how the bundle is priced: **Tiers** (pay one, getting its games and every cheaper tier's), a single **Price**, or **Pick & mix** (see below); an **add-on** is bought on its own, beside the tiers.
  - Its games are grouped by tier, each header giving the tier's price and what it costs over the one below; once your library is known, what that step adds for you — the games new to you and their best deals — and what it saves (or costs) over buying them apart.
  - Its **New to you** tile counts the games you neither own nor marked Finished or Abandoned ([Statuses](#statuses); it says how many are left out), what they'd cost at their best deals right now, and what the cheapest tier holding them all saves (or costs) over that; both amounts are left out while one of those games has no price. **What does this add?**: see [Combining lists](#combining-lists).
  - Its **Wishlist** tile takes the games on your wishlist you don't own and finds the best way to get them in the bundle — the tier (or number of picks) saving the most, plus any add-on worth it — then says how much that is under (or over) buying those games at their lowest price of the past year, across every shop IsThereAnyDeal tracks.
  - Clicking a tier in its header narrows the table to what paying that tier gets (its games and every cheaper tier's), and New to you then counts those only; click it again for the whole bundle.
- **Wishlist** and **New to you** columns (with an account picked) count each bundle's Steam games on its wishlist and new to it (not in its library, nor marked Finished or Abandoned on your own account), a Family's library counting as a whole; sort by either to find the bundles that matter. Hovering a count says how many of the bundle's Steam games it's out of, which can differ from **Games** (that one includes items not on Steam). A hidden **Owned** column counts those in the library. Expired bundles aren't counted, and a bundle whose games Steam couldn't look up reads "—" rather than a partial count.
- A **Wishlist vs Lows** column gives each bundle's Wishlist verdict (see the bundle's Wishlist tile above): how far under or over the 1-year lows of your wishlisted games its best way in is. Sort by it to find the bundles that beat waiting for a sale; one whose game has no 1-year low says so and sorts last. These prices can be up to a few hours old, like a bundle page's.
- **The header's counts are clickable**: "Wishlist" narrows the table to the bundles holding wishlisted games, "New" to those published in the last week, "Ending soon" to those ending within 48 hours; clicking one again brings the rest back. "Updated" re-fetches the list, and "Prices" opens the region setting.
- **Include expired** adds ended bundles, dimmed; past a few pages, **Load more** fetches the rest.

**Pick & mix** bundles (Fanatical calls them Build your own) price by how many games you pick (e.g. 5 for €5.99, 10 for €9.99), taken from Fanatical itself since IsThereAnyDeal doesn't carry those prices.

- Every game you pick costs the per-game rate of the largest tier you reach (6 games at 5 for €5.99 cost 6 × €1.198). The tiers show in the bundle's header.
- The table is grouped by what to pick first: your wishlisted games, those you don't own, then those you do. The hidden **Per pick** column gives the rate for the current selection.
- Selecting games shows what Fanatical charges for exactly those games at that rate (with a hint when picking more reaches a tier that costs less in all, e.g. "1 more: €9.99 in all"), and, in green or red, what that saves or costs over the same games at their best deals. A game you already own, or marked Finished or Abandoned, costs a pick but saves nothing: it's left out of that saving, and the selection says how many there are of each.
- A Steam package (a game plus its DLC sold as one) counts as one pick: its rows are marked **package · N games** under their names and ticking one ticks them all.

To buy them, drag **Add to Fanatical** from the selection toolbar to your bookmarks bar once. Then click **Buy N on Fanatical ↗**: it opens the bundle on Fanatical through IsThereAnyDeal's link, so the referral is kept. Click the bookmark there and it adds your picks to the bundle, then says what it added and anything you'll need to pick by hand (a game listed under a different name on Fanatical; the toolbar shows how many in advance).

![The bundle browser: current bundles with shop, game count, wishlisted and new games, cheapest tier, publication and end dates](../images/bundles-browse.png)

## Prices

Wishlist, bundles, developer/publisher lists, PC Game Pass and any list built from one of them, and comparisons for what a player doesn't own, carry price columns: the best deal across every shop IsThereAnyDeal tracks, the discount against Steam's full price, and historical lows. In a grouped table, each group's header totals its games' prices ("≥" when some have none), except in a Pick & mix bundle. A discounted price at or below a record low is badged — 🔥 all-time, ★ one-year, ☆ three-month. A price of 0 reads "Free", with 🎁 when a shop is giving a paid game away; **Free now**, in the list's header, counts those and shows only them when clicked. A ♥ after a game's name means it's on the wishlist.

Prices are region-specific; pick your region in the nav bar's Preferences (the gear icon; it defaults to auto-detecting from your system timezone). Some shops only ever price in USD regardless of region — that's their behaviour, passed through unchanged, with an approximate conversion beside it ("$6.00 (≈ €5.13)") that the bundle browser also sorts by.

## The game panel

Clicking any row opens a detail panel beside the table — not over it, so the list stays usable and clicking another row just swaps the panel's contents.

- **Header**: the game's name; under it a line with the release date, developer (opens its games), whether you own it, its **Status** and **Refresh details** (↻, showing the details' age; it refetches everything for that one game). Then **Steam Store**, **Add to list** and **⋯ More actions** (IsThereAnyDeal, Workshop, website, Present, Copy link).
- **Media** on top: screenshots and trailers, with the table's capsule when the picture fails to load.
- **Play modes**, under the header: who you can play it with and how (Single-player, Online or LAN co-op and PvP, MMO, split screen, cross-platform, Remote Play Together, full or partial controller support), from Steam's features. Multi-player, Co-op or PvP alone shows when Steam says no more. Click one to filter the list by it.
- **Missing features**, after the play modes with a crossed red icon: no single-player, no controller support, no Steam Cloud, no Family Sharing (not said of a free game, which anyone can install). From the game's Steam page, so a feature its developer didn't declare counts as missing.
- **Tiles**, two per row, each showing one figure folded: **Rating** | **Linux/Deck**, **To beat** | **Achievements**, **DLC** | **Owned by**. Click one to open its details in a drawer under the row (Steam's % and Metacritic's and OpenCritic's press averages, each linking its reviews, and why the weighted rating differs when it does; the three How Long To Beat times). Both tiles of a pair open share the drawer; a tile with nothing to show says why, and opens only where a link can still help (**Rating**: Steam's reviews; **To beat**: How Long To Beat, searched for the game's name when it has no match). One doesn't open either when its figure already says it all (**Owned by** with one owner, its hours and last played day). **Linux/Deck** opens ProtonDB's page instead. **Owned by** shows only where the list knows owners (a comparison, an account).
- **Price** card: best price, discount and shop, the record-low badges, the subscriptions it's in (Game Pass, EA Play, Ubisoft+, with when it leaves; IsThereAnyDeal's Game Pass also counts EA Play games, so it can name games the PC Game Pass list doesn't have) and the current bundles it's in (each opens that bundle's list), then a line counting the bundles it was in before: a key bought then may be waiting in your store account. It opens to list them by shop, newest first, with a link to search your Humble keys when one was a Humble bundle. Open until you fold it.
- **About**, **Tags & details** (grouped under Genres, Tags and Features), **Similar games** and **News** (the developer's own posts) are rows: folded, each says its gist on its title's line; click to open.
- Which cards are open is remembered on this device, the same for every game.

Its **Add to list** button lists your manual lists, ticked where the game already is: tick or untick one to add or remove the game, or name a new list to make one with it. Once some of your lists hold the game, the button says how many ("In 2 lists").

**Similar games** shows the 5 games the current account owns closest to this one by Steam tags (tags nearly every game in the library carries count less), each opening its own panel; the back button above its name returns. It needs that account's Owned list opened once on this device (the section links it), and isn't shown on Owned's own rows. **Sort list by similarity** ranks the whole open list against that game (a **Similarity** column, first sort) until you stop it or reload. **More like this on Steam ↗** searches the whole store instead.

**More from** names the game's developers and publishers; each opens a list of their games on Steam — **Games by …** or **Published by …** — with ownership, prices and Taste Fit, the panel staying on the game you came from. **What don't I own?** opens the ones you don't own as a list you can save.

- Steam matches the exact name the store gives, so a publisher spelled differently on some of its games only lists the ones spelled this way.
- Past Steam's first page of results, the list holds only that page's games and says so, linking **All on Steam ↗**.
- Its **Updated** tile searches Steam again.

Clicking a screenshot or trailer (or **Enter** on it) opens it full-window:

- **← / →** step through the game's media, **↑ / ↓** move to the previous or next game in the list; on a zoomed screenshot, the arrows pan it instead.
- **R** jumps to a random game, **Home / End** to the first or last media, **Esc** zooms back out, else closes. **?** lists the shortcuts over it.
- On a video, **Shift + ← / →** seek 5 s and **J / L** 10 s. The shortcuts stay the same after a click on the progress bar, whose lighter part is what's already loaded.
- **F** toggles fullscreen (on an iPhone, which can't, a trailer opens in its own player); **Z**, a double-click, a pinch or the mouse wheel over it zooms a screenshot (toward the cursor); a trackpad's sideways swipe steps the media; **Space** plays or pauses a video and **M** mutes it; **P**, or the **Present** button, shows it on a second screen ([below](#presenting-on-a-second-screen)).
- On touch, swipe sideways for media and up or down for games (down closes where there's no list to page); a tap shows or hides the controls, whose centre button plays or pauses a video; a double-tap on a video's left or right third seeks 10 s, each further tap 10 s more.
- A trailer Steam gives a title (_Launch Trailer_, _Gameplay Trailer_…) shows it beside the counter, on the TV's lower third and as the panel thumbnail's tooltip. Beside the counter and in that tooltip, a trailer also shows the month Steam got it (`2026-10`), telling a pre-release trailer from a recent update's; a trailer whose thumbnail Steam later swapped shows that later month. Screenshots have no date.
- Trailers play with sound where the browser allows it; where it doesn't, muted, with an **Unmute** button. Muting is remembered for the next trailers, and one that ends offers a replay.
- Its controls show when the mouse moves or on a tap, and stay out of the way otherwise; used from the keyboard, nothing but the media shows, plus a brief counter after each step. The first time, a hint says what the arrows do.
- The media fills the screen, its controls over it: the game's name and its place in the list top-left, then which media of the game (`3 / 12`); the Zoom button only when a screenshot is shown smaller than its real size.

### Notes

**Add a note** at the top of any game's panel, owned or not, in your list or a friend's: free text, up to 1,000 characters, saved when you click elsewhere, or with **Save** or **Ctrl + Enter**; **Esc** or **Cancel** drops the change. Empty it to delete it.

- A small note icon follows the game's name in every table, showing the text when hovered. The **My note** column (hidden until turned on from Columns) shows it too, and the table's search finds games by it.
- Notes are yours alone: they're never part of a shared layout, nor shown on the second screen.
- Signed in with Steam, they [sync](#sync), and whoever runs the server can read them; otherwise they stay in this browser, and join your account when you sign in.

### Statuses

**Status**, beside the release date of any game, owned or not: mark it **Finished** or **Abandoned**, which Steam can't tell (a game finished on a console or another store, or dropped after 20 minutes). [Play next and Short games](#lists) and a bundle's [New to you](#bundles) leave those games out, and the story games tile takes your word over the hours. A **Status** column (hidden by default, except in those two views) shows them on every list of games.

- Statuses are yours: they show on your ★ account (or a Family you're in), or with no ★ account on the one you picked — not on someone else's library, even from a link. Signed in, they sync like your lists.

### Presenting on a second screen

A lightbox on another screen, for showing trailers and screenshots to the people in the room while you keep browsing on yours.

- **P** (or the **Present** button over the panel's picture, shown on hover, or the one under ⋯) presents the media the panel shows, opening the presentation window first. With a second screen in Chrome or Edge, its **Place on the other screen** button (asking the browser's permission once) puts it there in fullscreen, and it opens there from then on; elsewhere, drag it to the other screen and click there, as it says until then: that first click (or key) turns it fullscreen and gives sound; no later click leaves fullscreen — **F** or a double-click does. A trailer plays with sound if the browser allows it; one that wants that first click plays muted meanwhile, a **Click for sound** label saying so. Each new media fades in over the last, its thumbnail standing in while a screenshot loads.
- **Preview**: while presenting, the lightbox opened from the panel is yours alone. Step through media and games to pick what comes next; **P** or **Present** puts the one on screen on the TV and leaves you in the preview, your own trailer paused. The nav bar's remote (below) sits along its bottom, driving the TV without moving what you're looking at. Browsing the panel's media changes nothing on the TV either, and **P** or **Present** there means the same.
- A preview's trailer plays muted, whatever you chose before, as the TV has the room's sound; its **Unmute** button lasts until you close the lightbox.
- **Live on TV**: a click on the remote's picture, in the nav bar or in a preview, opens what's on the TV in a lightbox that steers it, a bright frame around it: **←**/**→**, **↑**/**↓**, swipes and **R** step the room through media and games (each step at once; of a key held or quick steps, the first and where they stop). A trailer plays on the TV only, the lightbox showing its poster and how it's going, its controls driving the TV. **Back to preview** or closing it leaves the TV as it is; the next one you open is a preview.
- Once you've clicked the TV, keys pressed there step it too: **←**/**→** through its game's media during a preview, else the arrows, **Home**/**End** and **R** in the live lightbox, which they open if need be.
- The TV names what it shows in a lower third, the game and which media, for a few seconds after each change and at a trailer's end; nothing else covers the media. Once clicked, **Space** and **M** there play and mute a trailer too. Stopping fades it to black before it closes.
- A screenshot stays up and a trailer plays once, until you present something else; **P** on what's already up shows its name again without restarting it, except a trailer that has ended or one that failed. **P** on a trailer in the lightbox starts it on the TV from where you put it (sought, paused, played or unmuted), else from its start. One that fails to load says so there, on the remote and in the live lightbox.
- The nav bar's chip shows what's on the TV (a thumbnail, the game, which media) and is its remote: play, pause, replay and mute a trailer, move along its seek bar (where the nav bar is wider than 1250 px), **‹** **›** to step through the game's media without opening the lightbox or moving the panel, retry what failed to load, × to stop presenting (**Space**, **M** and **←**/**→** too, once it has focus, and **Shift+←**/**→** to seek 5 s). The keyboard's play/pause key pauses and resumes the TV's trailer from anywhere. A mute holds for the next trailers until you unmute. The panel marks its media that's on the TV. Closing the tab that presents closes the TV too. A trailer muted for want of a click on the TV stays so until that click: the chip says so.
- Only the tab that started presenting drives the window. A computer's thing: no Present button on a phone or tablet, but on a computer at any window size.

![A game's detail panel: media strip, a header with its actions, Rating and Linux/Deck tiles, To beat and Achievements tiles, the Price card, and folded About, Tags, Similar games and News rows](../images/game-panel.png)

## Search by URL

`/search?q=<term>` searches by name, leaving out demos (a game's panel links its own), and opens the closest match in the panel — useful as a browser keyword search.

- **On a phone**, where the panel would cover the results, several matches show as a list instead, the first marked **Closest match**; a single one still opens.
- **Adding it to the browser**: the site publishes an OpenSearch descriptor, so Chrome offers to add it as a search engine on its own (right-click the address bar → manage search engines) — pick it, then type its keyword followed by a game name to jump straight there. Firefox needs a manual bookmark instead: bookmark `https://<your-instance>/search?q=%s`, give it a keyword (e.g. `steam`), then type `steam half-life` in the address bar.
- **Refining**: the page has its own search box too, for refining or starting a new search without leaving it (both search boxes select their text on focus, and their clear button (x) empties them) — typing there updates the list without reopening the panel until you click a result.
- **From the nav bar**: its "Look up any game" box also offers a "See all results for…" link into this page once you've typed a query.

## Table layouts

- A table's layout — columns, sort, grouping, filters, page size — changes only when you **Save** it: after any change, a line names what differs ("Unsaved changes to your Owned layout (Sort)") with **Save** and **Discard**.
- Until then the change stays in this tab: opening a game and going back, or reloading, keeps it; closing the tab drops it. Page and search are never part of a layout.
- Owned, Wishlist, bundles, comparisons and the other built-in lists each have one layout; each of your lists and each saved view has its own.
- **Reset layout** puts the defaults back, to Save or Discard like any change.
- On someone else's Owned or Wishlist, your changes stay with them: **Save** there makes it your own layout, and the line says so.

## Sharing

- A game's own link (`/game/<appid>`) opens that game for anyone, whether or not they own it.
- A developer's or publisher's list link opens the same list for anyone.
- Links pasted in a chat (WhatsApp, Slack, Discord, iMessage…) show a preview card; a `/game/…` link's card names the game and shows its header image once the app has looked that game up, a bundle link's names the bundle, its game count, shop and end date, with its first game's banner, once the app has listed it; a list or a search opened on a game shows that game's card. A shared Owned list, Wishlist or comparison names its players (with the avatar for one player) once the app has looked them up; developer, publisher, search, PC Game Pass and bundle browse links are titled, and a shared combined list reads "A combined Steam list". Other links get the site's card.
- Add `?u=` to any list link to share the account you're exploring. It never changes the recipient's own default account, and a game link deliberately doesn't carry it.
- A comparison can be opened by naming its players the same way, `/lists/compare` with one `?u=` each; so does a Home link with several `?u=`.
- **Share layout** copies a link with your current table layout — columns, sort, grouping, filters — baked in. On Owned and Wishlist it also carries the account (`?u=`), so the recipient sees your games, not their own. The recipient sees it for that visit only, with **Keep as my layout** to make it theirs or, if they have a layout of their own, **Use my own** to go back to it (**Reset layout** gives the default one); once they change that layout, the banner warns it's lost on reload unless kept. Nothing of their own setup changes otherwise. Shared from a view, the link carries its layout, not the view. The **New**, **Free now** and **Show only these** filters aren't part of it, nor are **My lists** and **My note**, which are yours alone, or a search that matches one of your notes; the button says what it left out. Folded groups open in the link.
  - A filter on **Arrived** is part of it, and shows the recipient the same games; one picking dates no game has (a link from before the server dated arrivals) says so, with a button to clear it. Your own saved lists' link only opens in your browser, so a combined list has **Share list** instead of Share layout, and on manual lists, ranked lists and Games with notes Share layout is dimmed: they can't be shared.

## Sync

**Sign in with Steam** (in the nav-bar account chip) to keep your accounts, lists, views, rankings, statuses, notes, recently looked-up games and region the same on every device. Signing in is optional; it also sets your account if you hadn't picked one. Changes sync as you make them, and the newest edit of each setting wins. A device signing in for the first time takes the account's settings rather than overwriting them, and adds its own lists, folders and rankings to the account's.

Once you have a list and aren't signed in, a dismissible line under **Your lists** says it is kept in this browser only.

If the browser refuses to store a change (its storage is full, say), a banner reads "This browser didn't save your last change on this device": that change is undone, and not synced.

**Several people on one browser** each find their own: when another Steam account signs in, the previous one's lists and settings are set aside on the device, and come back when it signs in there again. What is changed after signing out stays with the last account signed in.

A sign-in lasts as long as you keep visiting ([Session lifetime](configuration.md)). If it expires anyway, an amber dot on the account chip says so, and its menu offers **Sign in again**, which syncs the changes made in the meantime, or **Stay signed out**.

**Delete synced copy…** in the account menu, after a confirmation, deletes what the server keeps for your Steam account and signs every device out. This browser keeps its own copy, and so does every other device: signing in again on one uploads its copy again.

Table layouts sync too, once saved (see [Table layouts](#table-layouts)). Unsaved layout changes last only while their tab is open.

## Keyboard shortcuts

Press `?` for the full list. The essentials: `/` focuses search, `Esc` closes what's open, `↑`/`↓` move through the list, `←`/`→` through a game's media, and `R` picks a random game, even with no panel open, as does the dice button in the table's toolbar. The first Tab on a page is a **Skip to table** link (**Skip to content** where no table rows show).

## How fresh is this?

Everything is cached, and every screen that shows cached data says how old it is — and the age itself is the button that fetches fresh. That's the account card and the friends list on the home page, the **Updated** tile in a list's header (Owned, Wishlist, a comparison, a developer's or publisher's games, PC Game Pass, any list built from them, the bundle browser), and **Refresh details** under a game's name in the panel. From 7 days old, the age of an Owned list or a Wishlist turns amber and says to refresh to see recent changes: a game bought since would be missing. Prices come from a different source, so they carry their own age and their own refresh on the second line of the **Prices** tile — the first line names the region and opens the setting. One exception: a single bundle's page states its age but can't force a re-fetch — finding one bundle means searching several pages of IsThereAnyDeal's list — so refresh its prices, or an individual game, instead.

## When a source doesn't answer

- A value a source didn't answer for shows ⚠ (its tooltip names the source), not "—"; the line under the list's header counts them per source ("HowLongToBeat didn't answer for 3 games"), and the price line counts the prices IsThereAnyDeal didn't answer for.
- **Retry** on that line asks again for just those games. HowLongToBeat waits a few minutes before asking again about a game it failed on, so a Retry right away can fail again: the line then says to try in a few minutes.
- **Show only these** keeps only those games in the table, showing the source's column if it was hidden. It ends once they've all answered, and is never part of a saved or shared layout.
- One game: **Refresh details** in its panel; the **Price** card has its own **Retry**.
- Past your network's share of lookups, what wasn't looked up shows ⊘ ("Not looked up") and the line says so once: nothing to retry until later.
