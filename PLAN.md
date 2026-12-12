# Past bundles in the Price card

Branch: `past-bundles`

## Problem

A user who bought many bundles (Humble notably) opens a game and can't tell whether they may already hold an unredeemed key for it. The app can't see keys (Humble has no public API); the hint it can give is which bundles the game was in before, so the user knows where to look.

## Decisions

- **Shown as** an always-visible line under the current bundles, a native `<details>`: folded `Was in 8 bundles · latest <title> (<shop>, Nov 2018)`; open, one line per past bundle `Title · Shop · Nov 2018`, newest first. Chosen by the user over a fully folded "Past bundles (N)" block, which hides the signal.
- **Humble link** chosen by the user: `Search your Humble keys ↗` to `https://www.humblebundle.com/home/keys` when a past bundle's shop is `Humble Bundle`. Logged out it redirects to `/home/library` (seen with curl); logged in it is assumed to open Keys & Entitlements — the user's test confirms.
- **Same upstream volume**: `GET /games/bundles/v2` with `expired=true` replaces today's current-only call. Verified live on 6 games: it returns every current bundle too, newest `publish` first.
- **Split server-side**: the route keeps `bundles` = current, so `priceSummary` (`public/panelSummaries.ts:154`), "Not in any current bundle." (`public/panel.tsx:1171`) and `UrgentDate` stay right, and adds `pastBundles: [{ id, title, shop, expiry }]`.

## Items

1. Backend fetch: `getGameBundles` (`lib/itad.js:481`) asks `expired=true`, cached under `itad-gamebundles:v2:<country>:<gid>` (a value whose meaning changes gets a new key, `docs/dev/integrations.md:93`; still in the `itad-gamebundles:` group, `lib/cache.js:82`). The route (`server.js:1210`) merges `revived` early-expired bundles deduped by id as today, applies `withChoiceEnd` and the Fanatical override, then splits: `expiry` null or > now → `bundles`, else `pastBundles` sorted by expiry descending. Docs: bundles-and-prices.md's `/games/bundles/v2` lines and the early-expired "current bundles only" note, data.md's key. Proven by: `test/server.test.js` cases — an expired bundle lands in `pastBundles` only; a past Humble Choice month gets its computed end and stays past; no past bundle gives `pastBundles: []`; the existing early-expired test (`test/server.test.js:3475`) still passes.
2. Fanatical feed guard: only bundles whose ITAD expiry is null, future or within the last 31 days go through `withPickAndMix` (`lib/fanatical.js:157-185`); older ones are past as-is, since an old pick-and-mix slug is never in Fanatical's live feed and a missing slug re-fetches the ~800 KB feed hourly. Proven by: a `test/server.test.js` case — a Fanatical bundle ITAD ended 2 years ago, with a feed cached over an hour ago, makes no feed request.
3. Frontend line: `PanelOffers.pastBundles` (`public/panelData.ts:73`), a `PanelPastBundles` `<details>` under `PanelOfferLines`' list (`public/panel.tsx:1100-1175`), reusing `AccountFriends.tsx:82`'s pattern; above 10, the 10 newest then a **Show all N** button outside `<summary>`; nothing when none. Docs: features.md's panel Price part, panel-and-lightbox.md's Price line. Proven by: e2e edge tests in `e2e/scenarios.spec.ts` with mock data in `e2e/mockApi.ts:552` — folded text, opening lists newest first, Show all on a game with 12, nothing on a game with none; Look on dev:mock at 1440×900 and 390×844.
4. Humble link: shown inside the open list only when a past bundle's shop is `Humble Bundle`. Proven by: e2e edge test — present with a Humble past bundle, absent with only a Fanatical one.

## Dropped

- A table column of past-bundle counts: one ITAD call per row, against the trust tiers.
- Per-bundle links: Humble's old pages are dead; `/lists/bundle/:id` 404s past ~6 months of expired pages (`BUNDLE_SEARCH_MAX_PAGES`, `lib/itad.js:167`) after up to 12 ITAD calls; ITAD's own page adds little.
- A past bundle's tier price: doesn't answer "do I have a key".
- Importing the user's Humble keys: no public API; a manual import was mentioned and not chosen.

## Open questions

- Does `expired=true` already list the bundles ITAD ended early? Moot thanks to the dedupe in item 1.

CHANGELOG at the merge (Added): "A game's panel lists the bundles it was in before, to find a key you may already own."
