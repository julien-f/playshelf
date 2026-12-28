# Game table

The game table every list renders through, and how each list kind uses it: columns, sorting, grouping, saved views, the hero. The machinery around it (routes, modules, reactivity rules) is [frontend.md](frontend.md).

## The game table

### Column set

Every list of games renders through the same `@vates/data-table-solid` table over the shared column set (`public/gameColumns.ts`), with `listTable.ts` layering each list's columns on via `insertColumnsAfter`. The shared set's hidden **Availability** (Released / Coming soon, Steam's `comingSoon`) is what Play next and Short games exclude: a stamped template can't hold "released by today".

`ListRoute.tsx` renders the table, its `toolbarEnd` included, with its own `render()` call, outside the router: `useNavigate`, `useLocation` or `<A>` there throws `<A> and 'use' router primitives can be only used inside a Route.` Pass a callback from the route instead, or render the control in the route's own JSX (the hero).

`gameColumns.ts`:

- `CORE_COLUMNS` (identity, scores, HLTB, dates, classification, compatibility, extras — every kind shows them) and `PRICE_COLUMNS` (Steam Full Price, Best Deal, Discount, Price Status, Best Deal Shop, the three historical lows — priced lists only, [above](#a-lists-traits-and-columns)), plus `insertColumnsAfter` and helpers (`fmt`, `renderScoreNum`, `renderBestDeal`, `renderPrice`, `renderCut`, `computePriceStatus`, `PRICE_STATUS_TIERS`, `PRICE_TIERS`/`priceTierBucket`/`formatPriceTier`, `TYPE_LABELS`, `protonDbValue`, `renderProtonBadge`, date/log-bucket helpers).
- Its compare/bucket primitives (`compareMissingLast`, `bucketNumericRange`, …) come from `@vates/data-table-core`, imported through `@vates/data-table-solid`'s re-exports — no direct `@vates/data-table-core` dependency.
- Per-list column objects (Tier Price/Add-on's render code, the wishlist, owned and per-player columns) live in `listTable.ts`.
- Every column is sortable, filterable and groupable unless there's a reason it can't be: an image has nothing to compare, a value unique per row (Name, a rank, a bundle's title) makes one group per row, `/search`'s results keep Steam's relevance order under its own search box, and Didn't answer is the load in progress, filtered from its status line only. Sorting and filtering are on by default, grouping isn't (`groupable: true`, with a `groupValue` bucket for a near-unique number). A filter a page control also sets (New's Arrival) stays out of saved and shared layouts (`TemporaryKeys`), and Share layout's Copied label names it. An Arrived filter is shared like any other: arrival dates are the server's, the same for everyone.
- Most columns carry a `category` (`@vates/data-table-core`) — `Scores & Reviews`, `How Long To Beat`, `Play Time & Dates`, `Classification` (also Add-on), `Compatibility`, `Extras`, `Pricing` (`PRICE_COLUMNS` plus Tier Price) — so the Columns/Sort/Group/Filter menus collapse into per-category submenus. Identity (`capsule`/`name`) and Wishlist Rank stay uncategorized.
- On a phone ([width](ui-guidelines.md#touch-and-phone)) the Name column stays in place while the table scrolls sideways: its `pinned: true` makes it sticky, which `styles/vendor-data-table.css` turns off above phone width.
- The Image column shows `row.thumb` (the 231×87 capsule), falling back to `row.capsule` if it fails, then hiding; a row that starts from a search's tiny image keeps it until details stream in. A game with no store page (delisted) gets both guessed at Steam's conventional CDN paths (`steamAppAsset`), which outlive the page.
  - Images load browser-direct from Steam's CDN ([integrations.md](integrations.md#store-metadata--appdetails)), one per row: `capsule_image` (231×87, ~12 KB), falling back to `capsule_imagev5` (184×69, ~8 KB): the larger one costs bytes (×1.5), not requests.
- HLTB's default column is `hltbAll` ("HLTB (h)"), HLTB's All PlayStyles ([integrations.md](integrations.md#hltb--no-npm-package)): being one representative number, it's also the ranking card's "10.5 h to beat".
- Prev/next ordering (`getGameList`) reads the table's `processedData()` accessor; nothing imports the unsupported `@vates/data-table-core/internal`.

### A list's traits and columns

`listTable.ts` decides a table from what the list is, never from the page that opened it: `listTraits(kind, list, get)` reads the kind's own source or the formula on screen (a saved list's or a shared link's, a comparison included), and `listTable(traits, inputs)` returns the columns, default-visible keys, sort and grouping. A comparison, the list it's saved as and its shared link render alike; the route kind keeps only loading, the URL, the layout key and the hero.

- **source** — the one source a page is: Owned, Wishlist, Recently Looked Up, a bundle, a developer or publisher (`creator`), PC Game Pass, Games with notes (`notes`); null for a formula.
- **stored** — a saved list (`/lists/<id>`): the current account's own columns, below. The same formula shared doesn't get them.
- **players** — one per top-level `account-owned` source, deduplicated (a Family once), only with 2+ (`playerKeys.ts`'s `listPlayers`, any op); a nested list's Owned and a Wishlist never count. Their labels and avatars come from the resolved sources (`onOwners`, `onPlayers`), named as a comparison's ("Alice + Bob").
- **priced** — a priced source (Wishlist, developer/publisher, PC Game Pass, or a formula holding one: `listHasPriceSource`), or players under any op but Intersect (`pricedByPlayers`: only what a player lacks is priced, see [Prices](#prices)). Needs IsThereAnyDeal configured.
- **tiered**, **pickBundle** — as loaded: a bundle source's Tier Price, a Pick & mix bundle. **gamePass**, **ranked** — from the formula.

Columns, by the first trait that holds:

- **ranked** — a saved formula's columns (below, no Tier Price) plus Rank, its default sort; its source's players don't carry over.
- **owned** — Played (h), Last Played, after the HLTB cluster.
- **wishlist** — Wishlist Rank, then `PRICE_COLUMNS`, plus Added.
- **bundle** — ownership status, Tier Price, Add-on, then `PRICE_COLUMNS`.
- **recent** — ownership status, plus Looked up (each entry's `lookedUpAt` as a date-time, an entry without one last), its default sort, newest first; grouped by day.
- **notes** — ownership status, plus Noted (when the note was last changed, as loaded: an edit doesn't move the row being read), its default sort, newest first; My note (`note`) shown by default, right after the name so a phone shows it.
- **players** — ownership status, one Played (h) per player and Group Fit shown by default, one hidden Last 2 weeks (h) per player (`recentPlaytime:<i>`), and `PRICE_COLUMNS` when priced, Best Deal the only one shown by default (the per-player columns fill the width). The current account's own Played and Last Played are left out, whether or not it's a player.
  - Per-player keys are by position (`playtime:<i>`, `playerKeys.ts`), so the comparisons' shared layout, and a 🔗 Share layout link's, fit the next comparison. Edit sources on a saved list instead moves its stored layout's and this tab's draft's per-player keys with their player, a removed player's dropped (`remapPlayerKeys`).
- **creator** and **game-pass** — ownership status, `PRICE_COLUMNS`, and Taste Fit shown by default.
- **a formula without players** — ownership status; a saved one adds Played (h)/Last Played for the **current account** (hidden by default), stamped alongside the ✓/♥ markers from `myOwnership.ts`'s `peekMyOwnership` — the same library fetch, no extra request. A priced source adds `PRICE_COLUMNS`, and a bundle source its Tier Price too (`bundleTierFields`, fed by `createDefaultFetchers`' `onBundleGames`; the first bundle wins a game in two), shown once a remaining row has one; a Pick & mix rate reads "Varies", having no selection to count, and a region change re-fetches the bundle.

Any formula grouped by membership adds the membership column.

Every kind has a hidden **Status**: the viewer's own Finished/Abandoned mark (`gameStatuses.ts`'s `ownStatus`), "—" on every row while someone else's account is on screen. A game without one has the value "Not marked", so the filter chip and checklist can name it; its cell and the search read "—".

Every kind has a hidden **My lists** (`myLists`): the manual lists holding the game, from one memoized index of the `lists` pref (`manualListNames`), so a list edited anywhere shows at once. It's left out of the table's search, whose text a shared layout carries.

Every kind also has **My note**, hidden except on Games with notes (`note`, `gameNotes.ts`'s `getNote`): two lines of it (four narrow ones on a phone), the rest in its tooltip and the panel. Searched; not filterable, its checklist being one entry per note. `renderNameCell` marks a noted game's name with an icon (`noteMark.ts`); both read the note in the cell's own render, so an edit shows at once. Share layout drops the column, and a search that matches a note (`searchFindsNote`, accents ignored like the table's), since it may quote one.

### Default sort and grouping

Default sort is Weighted Rating descending, except a bundle (grouped by tier, cheapest first, then rating: `bundleTierColumn` is a Tier Price keyed on the exact tier, `tierGroupKey` — add-ons after the base tiers, unpriced games last; its sort and filter value too, so a pressed tier's range leaves add-ons out — headed by `tierGroupLabel` with the step over the tier below, a range "which tier isn't listed", or "every game" for one price, its cells hidden while grouped — see Tier value below; a Pick & mix one grouped by `PICK_OWNERSHIP_COLUMN` — wishlisted, not owned, owned — then rating, its Per pick column hidden since every row has the same rate), recent (Looked up), notes (Noted) and a ranked list (Rank). `/bundles` is a table of bundle rows with its own small column set, reusing `gameColumns.ts`'s bucket/compare helpers so its price/date/count columns group and sort like their game-table counterparts.

A grouped list is always grouped and sorted by membership first (`withMembershipGrouping`, applied over the restored view — a comparison shares its view key with its flat operations), then by its default sort inside each group; the flat operations drop it (`withoutMembershipGrouping`). Groups start expanded (`defaultGroupsCollapsed: false`).

### Prices

**Record-low badges** — `dealRecordTier(price, row)` (`utils.ts`) is the one source for them, over `DEAL_RECORD_TIERS`: green + bold + 🔥 all-time low, plain + ★ 1-year, amber + ☆ 3-month, rarest first. `<=`, since the current deal can be the low itself. A deal with no discount gets no tier, since ITAD's lows include full prices ([bundles-and-prices.md](bundles-and-prices.md#prices)).

- `renderBestDeal` badges the price instead of putting the shop name in the cell; the shop is in the `title` tooltip (plus the tier's `tooltipLabel`, e.g. " — all-time low") and in the hidden `bestDealShop` column.
- The panel's Price card (`PriceBody`; its folded line is `panelSummaries.ts`'s `priceSummary`) keeps its own render code on `dealRecordTier`: importing `renderBestDeal` would pull `@vates/data-table-solid` into the panel. Unlike the cell, it spells each badge out ("★ 1-year low", "all-time low €2.49 🔥"), having the room.

**Prices load apart from details** (`loadPrices`, `ListRoute.tsx`; the upstream side: [bundles-and-prices.md](bundles-and-prices.md#prices)):

- **Chunks**: `loadPrices` chunks to the server's `MAX_PRICE_LOOKUP_GAMES` cap, sequentially — a wishlist can exceed it, a bundle never does.
- **A bundle's prices load concurrently with its details stream**: pricing has nothing to do with ratings/HLTB/tags.
- **A list with players prices only what a player lacks** (`rowsToPrice`, through `priceTargets()` for the load, Refresh prices, both Retries and a region change), every row when it also has a priced source; a player whose library isn't loaded yet is left out of the test rather than lacking everything. A row not asked gets `null` price fields and `pricesNotAsked` (`setPricesNotAsked`): every price column, Price Status included, shows "—" titled "Everyone here owns it", sorted after the priced rows both ways, and the panel's Price card fetches its own (`listPriced`).
- **A refused chunk stops the loop** (429): the rows it didn't ask are marked refused (⊘) like the refused chunk's, since a refusal hides every price Retry; Refresh prices asks them all.
- **A failed call** (rate limit, upstream error) sets every row's price fields to `null` ("—", not the loading "…") and says so in the list's price status line (`loadPrices`).
- **Group totals** (`priceTotal`, `listTable.ts`): Steam Full Price, Best Deal and the three lows total each group in the region currency, each ITAD game once (a Steam package's rows carry the whole package's price), so hiding owned rows totals only what's new. "≈" when a price was converted, "≥" when a game has no price (or no rate), "…" while one loads; a game every player owns (`pricesNotAsked`) is left out. Through `aggregateFormat`, not the cell render, whose badge would read the first row's lows. None on a Pick & mix bundle, whose picks are a choice.
- **Default columns**: Best Deal and Discount visible; Steam Full Price (named so it reads as the list price), All-Time Low, Best Deal Shop, 1yr Low and 3mo Low hidden — Best Deal + Discount already answer "is this a good deal".
- **Two currency fields**, since a tier's currency and a game's can differ ([bundles-and-prices.md](bundles-and-prices.md#currency-is-passed-through-not-converted)): `tierCurrency` (from the bundle's tier data, Tier Price only) and `priceCurrency` (always set from the price response, the other five price columns). One shared field would label USD tier prices with the region's symbol, or the reverse, depending on which request answered first. `formatMoney(v, currency)` (`public/utils.ts`) is called by `renderPrice` (`gameColumns.ts`) and `renderTierPrice` (`listTable.ts`) with their own field.

**Price columns group by bucket, not exact value** (a raw price is near-unique per row):

- Every price column (Tier Price, Steam Full Price, Best Deal, the three lows) buckets against `PRICE_TIERS` (`[0, 5, 15, 30, 50, 75, 100]`), matching Steam's common price points ($4.99/$14.99/$29.99/$49.99/$74.99), which neither a linear step nor `bucketLogRange` reproduces. A real `$0` is its own "Free" bucket.
- Discount uses a fixed 25-point step (`bucketNumericRange(25)`/`formatNumericRange(25, '%')`).
- Bucket labels have no currency symbol (`formatPriceTier`: `"5–15"`) for an amount bucketed as is, since the region's currency varies (`tierCurrency`/`priceCurrency`, above).
- A currency more than 2× off USD in `currency.ts`'s rates (yen, won, rupee…) is converted to USD before bucketing, or everything lands in "100+", and its labels say so ("$5–$15"); a near one (euro, pound…) is bucketed as is, since converting would push its .99 prices across the bounds.
- Tier Price's missing bucket reads "Varies" (`formatMissingGroup(formatPriceTier, 'Varies')`), matching `renderTierPrice`'s "Varies ≠ no data". `listTable.ts`'s `TIER_PRICE_COLUMN` reuses the bucket helpers.

**Price Status** (`priceStatus`, hidden by default; `PRICE_STATUS_COLUMN`, `computePriceStatus`) makes "which games are at a record low" a filter or group: `All-Time Low` / `1-Year Low` / `3-Month Low` (`DEAL_RECORD_TIERS`' `statusLabel`, via `dealRecordTier`) / `On Sale` (a real discount, not a record) / `Not Discounted` (`bestDealCut === 0`) / `Free` (a giveaway) / `—` (no data). A `value()` function, so no extra fetch or stored field.

- **Free**: Best Deal reads "Free" for any 0 (`formatDeal`, the panel's Price card too). A giveaway (`isGiveaway`: 0 with a regular price above 0, Steam's, or without one the deal's own `bestDealRegular`) also gets `FREE_NOW`'s 🎁 and the Free status, ranked best and in Bargains; a free-to-play game gets no tier, or its 0 low would make it an all-time low.
- **Free now tile** (`freeTiles`, every priced list's hero): counts the whole list's giveaways, absent at 0. Pressed, it filters on the hidden `freeNow` column, temporary like Show only these below: Price Status's own filter would replace Bargains'. Cleared once the count is 0.
- `PRICE_STATUS_TIERS` is the single worst-to-best list behind its sort (`PRICE_STATUS_ORDER` → `comparePriceStatus`) and its look (`renderPriceStatus`); its record entries spread `color`/`icon`/`bold` from `DEAL_RECORD_TIERS`, so the column can't drift from the Best Deal badge. On Sale and Not Discounted stay plain text.
- `defaultSortDir: 'desc'` puts Free, then All-Time Low first; `render` also drives group headers, so they show the badge.

### Failed and refused sources

**Failed sources are marked apart from no data.** `GET /api/game-details` lists rejected sources in `failed` (absent when none did), kept as `row.failedSources` by `applyDetailsEvent`. The rating, HLTB, ProtonDB, store-page (`meta`) and tag columns (`markFailedSources`) show ⚠ with a tooltip instead of "—", the status line counts them per source (`failedSummary`), and the panel's tiles say "didn't answer" — its Refresh details retries, since failed sources aren't cached. A failed price batch sets `row.pricesFailed` (`nullMissingPriceFields`): the price columns show the same ⚠ and the Price card says IsThereAnyDeal didn't answer.

- **Refused is not failed**: a source refused for this client's spent share is in `refused` (`row.refusedSources`; a refused price batch sets `row.pricesRefused`): ⊘ titled "Not looked up", no retry, and the status line gives the limit message once beside the counts of real failures.
- **Retry and Show only these** on the details and price lines: Retry re-streams the failed rows unforced (`retryDetails`, leaving the load's progress and status alone) or re-prices them (`retryFailedPrices`); the Price card's Retry goes through the route's `retryPrice`. Show only these is a temporary filter on the hidden `failedLookup` column, as New's: kept out of saved and shared layouts with the columns it showed (`TemporaryKeys.shown`), cleared once its line's count is 0.

**A refusal is said once, in the server's words.** Past this client's share of the outbound budgets ([observability.md](observability.md#outbound-budgets)), the details stream sends one `{ limited }` event: the status line shows its message ahead of `failedSummary`'s per-source counts. One game's details (`fetchGameDetails`: a lookup, Rank's cards, the panel's Refresh details) carry it as `limited`, and that page's status line shows it the same way. A 429 on the list's prices, or on the panel's achievements, price or bundles (`refusalMessage`, kept per key by `panelData.ts`), shows the server's message instead of "didn't answer" (the list's rows then read as refused, not failed).

### Scores

**Tag Match** (`tagMatch`, `tagMatchColumn`) scores each row against the Tags column's include filter: the mean of the filtered tags' `tagWeights` (absent: 0), or their minimum when the Tags filter is on All (`filter.modes().tags === 'and'`), in %.

- Its `value()` reads the filter through the `filterTable` signal, so the table's own data memo re-sorts when the filter changes.
- A transition of that filter between empty and not (`syncLeadColumn`) shows the column beside Name and makes it the first sort, or removes both, the column going back to its place (`columnBefore`), along with any Tag Match range (all its values turn `null`, so a leftover range would hide every row). It's armed only after the stored view is restored, so a saved view keeps its own sort.
- No layout, draft, link or new view holds the move, nor a sorted Tag Match over the default columns (`withoutTemporary`): written out, one comparison mode's defaults would read as the user's own in another. `placeLeadColumns` redoes both whenever a layout is applied.
- `switchLayout` keeps a Tag Match on screen through a view switch, Discard or Use my own while tags are filtered.

**Owned's profile, Taste Fit, a comparison's Players and Group Fit**: [taste.md](taste.md).

**Similarity** (`similarity`, `similarityColumn`) scores rows against `ListRoute.tsx`'s `similarTo` game (set from the panel through the `similarTo`/`setSimilarTo` route handlers) with `tagTaste.ts`; the target scores 100, a tagged non-match 0. `syncLeadColumn` shows, places and sorts it the same way; it's reset on every table build, so a stored view never keeps it.

### Layouts and saved views

**View persistence.** A table's layout (visible columns, sort, grouping, filters) changes only on **Save**; until then a change is a draft (`tableViewPrefs.ts`'s `layoutDraft`):

- One `prefs.ts` key per system kind, plus one for `/bundles`, listed in `tableViewKeys.ts`'s `TABLE_VIEW_PREF_KEYS`: a bundle's, a comparison's, a shared formula's and a developer or publisher list's are shared across instances, and bundles have two (`bundleListView` for tiered and fixed-price ones, `pickBundleListView` for Pick & mix). A user list stores its own `tableView` on the list; `tableViewPrefs.ts`'s helpers take either as a `ViewStore` (a load/save pair; `prefViewStore(key)` for a pref key).
- The default sort is the table's initial view state: a stored view overrides it, a first visit gets it.
- It's **not** written to the URL as it changes — a URL left in the address bar would go stale on the next table change. "Share layout" snapshots it into `?tv=` on a copied link only (one param name; one table per route), never calling `history.replaceState`.
  - On Owned/Wishlist it also adds `u=` for the effective account unless the URL has one; other kinds don't, since `u=` there would only swap the recipient's ownership markers.
  - It never carries the user's own columns (`PERSONAL_COLUMNS`, `tableViewKeys.ts`): `withoutPersonalColumns` drops their filters, sort, grouping and visibility. Folded groups go too, whatever the grouping: their keys are bare values that outlive a regrouping, so one may be a list's name.
  - Disabled on a manual or ranked list (`shareViewFailure`, shown under the buttons): `/lists/<id>` only resolves in the browser holding it. A dynamic list hides it (`hideShare`): its Share list carries the formula instead.
- **Drafts**: every table change goes to a draft in `sessionStorage`, per stored layout (and, on Owned/Wishlist, per account shown; on a comparison, per set of players): it survives a table rebuild, a game page and Back, and a reload in the tab; closing the tab drops it. `UnsavedChangesBanner` names what differs (signed in or not); **Save** stores the layout (page, search and the route's temporary Similarity/Tag Match columns, their move beside Name included, left out), **Discard** goes back to it.
- **The baseline** is the stored layout as this build applies it (`applyView`'s membership grouping, columns this build lacks resolved away, defaults dropped), captured right after applying it: compared raw, an untouched comparison or a Wishlist without prices would read as changed.
- **A stored layout written elsewhere** (another tab's Save, a sign-in's merge) is followed (`bind`): an unedited table takes it, page and search kept; an edited one, or one on a shared link's layout, keeps what is on screen, and the banner says Save replaces the other version (`savedElsewhere`). ListRoute's `followLayout` also keeps New, Free now, Show only these, a pressed tier, Similarity, the scroll and the focus; it leaves a saved list whose games or formula changed too to the reload of its rows.
- An incoming `tv` wins for that visit only: `layoutDraft`'s `restore` applies it without storing it and strips it from the URL, and the draft pauses view persistence (its `viewingShared`) behind `SharedViewBanner` (the unsaved banner hidden) until the viewer keeps it (saved at once) or goes back to their own (offered only when there is one, `hasOwn`) or presses Reset layout; it says the layout changed (`sharedEdited`) only for what Keep would save, as the unsaved banner does. Consuming it matters because a table is rebuilt far more often than on page load.
- Someone else's Owned/Wishlist (`?u=`): its draft stays with that account; Save there stores _my_ layout for the kind, and the banner says so.
- A table-view key syncs like any pref, pushed when saved (see [lists-and-accounts.md](lists-and-accounts.md#sync)).

#### Saved views

Owned and Wishlist (`ViewKind`) have named views of the list (`listViews.ts`), stored in the `listViews` pref for whichever account is current ([lists-and-accounts.md](lists-and-accounts.md#storage-schema)). Only explicit actions write one: create, Save, rename, delete — never a table edit.

- A **saved view** (`?view=<id>` on Owned/Wishlist, `listViews.ts`) is the table's stored layout instead of the kind's pref key. A `?view=` change re-applies the new view in place, without a reload; each view keeps its own draft. One deleted elsewhere gives way to the whole list's layout, unless the table has unsaved changes: they stay, with a note to keep them through New view. Reset layout is hidden there (Discard does it); Share layout drops `view=`. A view created from a template that still equals one of its past stamps (`PAST_STAMPS`, `listViews.ts`: literals, key order included, compared as JSON) reads as today's stamp, so a template change reaches unedited views; changing a template adds its current stamp there first.
- **Tabs** (`ViewTabs`): shown once the kind has a view — All games, then each view, as links setting `?view=<id>` (`viewHref`, which drops a shared `?tv=`). The active tab carries a ⋯ to rename or delete it (deleting confirms and keeps the list). On a phone the row scrolls sideways, keeping the active tab in sight.
- **New view** (`NewViewMenu`, in the hero beside Rank this list): the suggested views not created yet, then "Save the table as it is now" under a name.
- **Suggested views** (`suggestedTemplates`): the kind's `VIEW_TEMPLATES` with no view created from them (by `template`, so a renamed one still counts), the `needsPrices` ones only while prices show. Creating one stamps its view and columns into a new saved view (`createFromTemplate`).
  - Owned: Recently played (by Last Played), Play next (`PLAY_NEXT_MAX_HOURS` played or less, not finished, abandoned or coming soon; by Taste Fit, then rating), Short games (Play next's bounds plus HLTB Main ≤ 5 h; best rated first), Runs on Linux (ProtonDB) (native, platinum or gold).
  - Wishlist: Bargains (Price Status at a 1-year low or better, by Discount), Runs on Linux (ProtonDB) (as Owned's, with or without prices).
  - A template holds no price column without `needsPrices`, nor a sort or column set equal to the list's default: either reads back as unsaved.
  - Owned's profile opens Play next too ([taste.md](taste.md#owneds-profile)).

## Each list kind, in practice

### The hero

Every route opens with a **hero** (`ListHero.tsx`, a `<header>`, a flat section rather than a card): the list's name as the page `<h1>`, an optional lead, kind/shop/account chips, the route's own actions, and the list's facts as a `<dl>` of labelled tiles — all off fetches the route already makes.

- **The hero is dumb**: no data, no per-kind branching; callers pass formatted values, so "what does a wishlist show" is answered in `ListRoute.tsx` alone. Its dates are ISO, like the tables' (see [ui-guidelines.md](ui-guidelines.md)).
- **A tile can be a control**: given `onClick`, a `<button>` in its `<dd>`, named by the `<dt>` and its own text (`aria-labelledby`), `aria-disabled` while its action is in flight (not `disabled`, which would drop the focus of the click). A toggle also passes `active`, rendered as `aria-pressed` and read back from what the click applied.
- **A tile that refreshes replaces the route's Refresh button** (`refreshTileValue` adds a refresh icon beside the value), so it's rendered unconditionally — during a load and after one that failed before fetching, when a retry is wanted.
  - `/bundles`: Updated re-fetches, Prices opens the Preferences popover (`openPrefsPopover`), New/Ending soon toggle filters.
  - Owned/wishlist: Updated does the same. Prices shows only where the list is priced (`hasPrices()`, traits' `priced`: the wishlist, developer/publisher and PC Game Pass lists, a formula with a priced source or with players under any op but Intersect), never on owned; with players its refresh says it re-fetches the games a player doesn't own. Any list built from an account fetch, at any depth (a comparison; a dynamic, ranked or shared list), gets Updated too: its age is the _oldest_ of the account fetches behind it, and clicking re-resolves them all past the server's cache (`createDefaultFetchers`'s `refresh`/`onFetchedAt`, `listResolve.ts`).
  - The tile is gated on there being an age, not on the kind: a manual list (stored appids) has none. Owned, wishlist and comparisons keep it without an age ("—") so a failed first load can be retried.
  - Exception: a bundle's own hero tile is a plain `<div>` — finding one bundle walks several cached list pages, so `GET /api/bundles/:id` has no force path. It still states the age of the page the bundle was found on (`findBundleById`'s `cacheKey`).
- **Prices carries two actions**: its value (the region) opens the Preferences popover, its sub-line (the price age) re-fetches prices. With a `subOnClick` each half renders as its own button (HTML has no nested buttons); otherwise value and sub-line are one button.
- **A refresh** (`load({ refresh: true })`) keeps the list on screen until the new one lands, then rebuilds with the kept details (`withKept`) and selection, and streams only new games and those whose details were still coming (a failed one streams the latter, as Retry does). What a load knows of its list up front (`identity`: title, account, formula, bundle) and what it produced (`loaded`: ages, players, sources, counts) are two values, each replaced whole: a failed refresh leaves the list as it was, and clicking Updated never tears down its own tile.
- Tiles render through `<Index>`, not `<For>`: recomputes build fresh tile objects, and by-reference keying would replace the activated button and drop its focus.
- On a phone tiles become one swipeable row, and `hero-secondary` actions (a bundle's IsThereAnyDeal link and Rank; a comparison's Edit players and Save) fold behind a More actions toggle (`secondaryActions`), so the table starts higher. A bundle's tiles lead with Tiers, New to you and Wishlist, Ends after, so the price shows without a swipe.

### Bundle page

The bundle page's hero: Ends (with a countdown), Games, the price tile, Published, Prices, plus ITAD's editorial note; previous/next step through whatever `/bundles` last showed, in its order (`bundleBrowseStore.ts`), with All bundles beside them; Get this bundle is the one primary action. Games with **no Steam listing** (courses, asset packs, shop-exclusive keys) render below the table as a collapsed "N more in this bundle, not on Steam" section, and the status line reads "3 of 13 games matched to a Steam listing", so the table never passes for the whole bundle.

- `flattenBundleGames` (`public/bundleData.ts`) dedupes the bundle's games by ITAD game id, keeping the cheapest tier: a game can appear in several ([bundles-and-prices.md](bundles-and-prices.md#bundles)).
- **Pricing model** (`bundlePricingModel`, over base tiers — an add-on tier is bought apart): `tiered` (two or more priced tiers, labelled Tiers, "each includes the cheaper ones"), `fixed` (one, labelled Price) or `pick` (Fanatical's, labelled Pick & mix; its rates may be unknown). Add-on tiers show as plain "… add-on" chips; `bundleTierSummary` drops an empty unpriced tier.
- **Tier filter**: with two or more priced base tiers (`filterTiers`), each chip is a toggle (`HeroTile.chips`, rendered by `ListHero` through `<Index>` so a press keeps focus) setting Tier Price's range to `max` = its price — cumulative, since a pricier tier includes the cheaper ones'.
  - **New to you** is one rule, `isNewToYou` (`bundleRows.ts`: not owned, nor marked Finished or Abandoned on one's own account), for the tile, the tier headers, their savings, a Pick & mix selection's and the `/bundles` column. The tile and the column's hover say how many marked games it leaves out (`leftOutText`); What does this add? is a plain subtract and keeps them.
  - The pressed chip is read back from the range (`activeTierPrice`); New to you then counts only those rows, add-ons left out (`atTier`, through the `activeTier` memo); the chips stay plain until the bundle's table is ready and reads "New at $X".
  - New to you's saving is reckoned against the pressed tier, else the cheapest holding every new base game (`savingTier`; none when a range leaves it unknown).
  - The Tier Price range is no part of the layout (`layoutDraft`'s temporary `ranges`): pressing a tier raises no unsaved-changes banner, isn't saved, and a range saved before is dropped on restore. A tier-shaped range (a max alone) matching none of the bundle's tiers is cleared when its table builds, so a 🔗 Share layout link's doesn't carry over to another bundle.
  - A game of ambiguous tier (`tierPriceMax`) filters by its lower bound, as the column sorts it.
- **Wishlist tile** (`wishlistLows` memo, `wishlistVsLows` in `bundleRows.ts`): the account's wanted games (`wantedGids`: a gid with an appid wishlisted and not all owned) against their 1-year lows (`lowY1`, ITAD's lowest across every shop it tracks).
  - The best way in: the base tier saving the most over its wanted games' lows (a range game from its max, a tie to the cheaper), plus each add-on whose wanted games' lows beat its price; Pick & mix, the number of best-low picks saving the most (none without Fanatical's rates).
  - "1 of 2" (wanted games it holds), "€5.00 tier vs €9.00 at 1-year lows", then "€4.00 under" on its own line, in the region currency ("≈" when converted).
  - "…" while lows load, ⚠ with a retry when IsThereAnyDeal didn't answer, "1 without a 1-year low" instead of a verdict (the count stays: what the best way in holds of the games that have one); "…" while ownership loads; "—" with why when a gid failed to resolve or Steam didn't answer for the library or wishlist; no tile without an account or with nothing wanted.
  - It ignores a pressed tier ("whole bundle"): a press below the wanted games would leave nothing to compare.
- **Tier value** (`tierValues`, through the `tierValueMap` memo): once ownership is known, each tier header says what its step buys the account — its own new games (not the cheaper tiers'), their best deals summed in the tier's currency once per gid, against the step (the first tier: its price): "€12.00 tier · this step saves €10.00 · +€7.00 for 2 new worth €17.00".
  - The verdict comes before its detail: on a phone the header wraps to the table's visible width, three lines at 390 px, four with converted prices, and stays in place when the table scrolls sideways.
  - It counts every row of the tier, not the filtered ones, like New to you; a filtered group can show fewer rows than its "N new".
  - Per step, unlike New to you's saving, which is over the whole tier price: each names its baseline ("this step saves €10.00", "saves €5.00 on the whole €12.00 tier"), except on a one-price bundle, where they're the same.
  - No verdict for an add-on or a range group (which tier holds them is unknown), none while a new game is unpriced ("2 new · 1 unpriced").
- **Fanatical Pick & mix** (`bundle.pickAndMix`, see [bundles-and-prices.md](bundles-and-prices.md#fanatical--pick--mix-tier-prices)): one chip per quantity tier ("5 for €5.99").
  - `selectionPicks` (`bundleRows.ts`) prices one pick per ITAD gid by the [pricing rule](bundles-and-prices.md#fanatical--pick--mix-tier-prices): the selection exactly, what Fanatical's basket shows. The plan's chip gets `chip--status-tier`; the selection toolbar shows the cost (`pickPlanDetail` under it, with `cheapestPicks`' larger tier as "N more: €X in all" when it costs less; shown as the total, it read as a wrong price), then the saving or overpay against the same games' best deals (`savingsText`, green/red, with its estimate in the region currency like every bundle price in another currency), picks that aren't new left out (`selectedNotNew`: a package only when none of its rows is) and counted beside it, owned apart from finished or abandoned.
  - Each row's Tier Price (`tierPerGame`, "/game") is the plan's rate (`pickRate`), rewritten on every row by an effect on selection change — the same on every row, so a sort on it doesn't reorder.
  - With `bundle.pickAndMixNames`, the toolbar adds **Buy N on Fanatical ↗** (`fanaticalBuyUrl`), the draggable **Add to Fanatical** bookmarklet (`FANATICAL_BOOKMARKLET`; clicking it here only says to drag it) and "N to pick by hand" for unmatched picks.
- **Steam packages**: a gid resolving to several appids is one purchase. `bundlePackages` sets each row's `bundlePackage` ("package · N games" under the name, `renderNameCell`; in a Pick & mix bundle only the lead row shows the rate, the rest "included"), the selection effect widens every tick to the whole package (`wholePackages`), and the pick count and the selection's best deals count one row per gid (`onePerGid`), while New to you counts rows (one per appid) — each package row carries the whole package's price.

### Comparison

A comparison is a formula over players' Owned lists alone, two or more different ones (`playerKeys.ts`'s `isComparison`), at `/lists/shared?f=<op>:(o:…;o:…)`: loaded, labeled and saved as any shared list. What it has of its own:

- **`/lists/compare`** (`CompareRoute.tsx`) is the way in: its form, a friends list's Compare and old links name players by `?u=`, which it resolves (`resolveAccountSlot`), never touching `recentAccounts` ([why](lists-and-accounts.md#combine)). It then replaces itself with the list's address, keeping `tv`, `game` and `shot`, so Back never lands on the redirect. It writes the ★ account first, the others by id.
- `/lists/shared` never reorders, so a Subtract's link means the same to everyone.
- **A player who can't be read** sends the first load back to `/lists/compare`, which names them and offers to compare the others; its router state (`CompareState`) keeps the order. A failed ↻ keeps the rows instead.
- Edit players opens that form, Cancel and a new comparison taking its place in the history.
- Its hero has the mode select, which rewrites `f`; its title is "Alice vs. Bob", or "Alice − Bob" for a Subtract, which Save keeps as the list's name.
- Its layout is `compareListView`, whoever made the link.
- Sources are labeled by the player alone, not "⟨player⟩ — Owned", which would repeat in every group heading.
- Its columns, Players, Group Fit and prices come from its formula's [traits](#a-lists-traits-and-columns), so the list it's saved as and its shared link keep them.

### Other kinds

- **owned / wishlist** — name the account they show (avatar, profile link, Family merge count) with Games/Updated tiles, plus Prices on the wishlist; a `?u=` link's account is [authoritative](lists-and-accounts.md#u-url-semantics).
- **recent** — says it's local browser history; `params.appid` focuses one game without making it a different kind of view, and the open game is the path, not `?game=` (see [frontend.md](frontend.md#routes)).
- **notes** — `notedGames()` (`gameNotes.ts`), its rows listed under the notes' own names before any details land. A note deleted while the list is open drops its row but not its data, which the open panel reads; one added shows at the next load.
- **user** — its manual-or-op chip with Games/Folder/Sources/Edited, plus Prices with a priced source. A dynamic list states its formula in the hero: each source named (`listLabels.ts`'s `describeListRef`), linked, with what it contributed (`Alice — Owned 343 ∪ Alice — Wishlist 115 = 457`, from `resolveListWithSources`); a dangling source is flagged in place. `group-by-membership` is one table grouped by an "Owned by"/"In" column (`membershipColumn.ts`: each row's `membership` key, in `combine.ts`'s most-sources-first order via the column's `compare`, headers saying who's in and who's missing); every other op flattens to one table.

### `/bundles`

**`/bundles`** is one of these tables over bundle rows: cover, title, shop, game count, cheapest tier price, published/ends dates, plus hidden tier-count, age and urgency columns, newest first.

- **Ends in** (Within 48h / This week / Later / Open-ended / Ended) and **Age** (Last 24h / This week / Older / Unknown) are `value()` accessors ordered by their own `compare`, since the buckets are clock-relative and must be recomputed.
- **The clock** (`minuteClock.ts`): every minute while the page is visible, and at once when it becomes visible, the buckets, countdowns, hero counts and the ended rows' dimming are recomputed together from the loaded rows, with no request. A tick that changes no row's age or countdown redraws nothing in the table; one that regroups or reorders them keeps the page's scroll position and gives the focused row or group header its focus back (the group's header, for a row gone into a collapsed group).
- The hero's "Ending soon" and "New" tiles toggle those buckets in the column's include filter ("New" adds both sub-week buckets — bundles publish in waves, so 24h is empty most days).
- `Ended` also tells Active from Expired rows under "Include expired"; `BundleRow.status`, set when the row loads, only says which bundles' games to look up.
- ITAD has no bundle image, so the cover is a 2×2 grid of four of its games' `banner145` assets (already in the list response), beside a neutral shop chip and a colored countdown on anything ending within the week.
- **Wishlist / New to you / Owned** (Owned hidden): each row's `gids` resolved through `POST /api/bundles/resolve` (deduped, ≤ 500 per request, active bundles only — the expired archive is unbounded), then counted per appid against `peekMyOwnership` (`bundleOwnership`, `bundleRows.ts`), as the bundle page's New to you tile counts. A cell is a bare count, its hover naming the base ("2 of 4 Steam games not owned"): the Games column is ITAD's count, with non-Steam items and a package as one. "…" while loading; "—" without an account, for an expired bundle, or when any of its gids failed. The "Wishlist" tile is a `min: 1` range filter, so an unknown count never matches.
- **Wishlist vs Lows** (after New to you): the bundle page's Wishlist tile verdict per row (`wishlistVsLows` over `BundleRow`'s `tierGames`/`tiers`/`picks`), as text toned good/bad, the "€5.00 tier vs …" sentence on hover. Sorts by the difference in the region currency, best first, any other state last; groups by verdict (under, same, over).
  - Prices only the wanted gids (`wantedGids`): an effect on the joined wanted gids and the region requests the ones not yet requested (`priceChunks`, 500 per call) behind a stale guard; the answers (`lowByGid`) and the requested set are dropped on a region or account change. Nothing is asked without an account, before ownership is known, or with nothing wanted.
  - "…" while ownership or lows load; ⚠ when IsThereAnyDeal didn't answer, with a Retry on a note line under the table's status; "1 without a 1-year low"; "—" without an account, for an expired bundle or a gid that failed; empty with nothing wanted.
- Sort/filter/group run over the whole loaded set; only "include expired" round-trips, since it reaches ITAD's much larger archive rather than the ~30–40 active bundles.
