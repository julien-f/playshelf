# Past bundles in the Price card

Branch `past-bundles`. Goal: a user who bought many bundles (Humble notably) sees, on a game's panel, which bundles it was in, so they know where they may already hold an unredeemed key. The app can't see keys; this is the hint.

## Decisions

- **Shown as** an always-visible line under the current bundles, a native `<details>`: folded `Was in 8 bundles · latest <title> (<shop>, Nov 2018)`; open, one line per past bundle `Title · Shop · Nov 2018`, newest first. Above 10: the 10 newest, then a **Show all N** button (outside `<summary>`). None: nothing (the "Not in any current bundle." line stays). Chosen by the user over a fully folded "Past bundles (N)" block, which hides the signal.
- **Humble link**: when a past bundle's shop is `Humble Bundle`, a `Search your Humble keys ↗` link to `https://www.humblebundle.com/home/keys` (chosen by the user). Logged out it redirects to `/home/library` (seen with curl); logged in it is assumed to open Keys & Entitlements — the user's test confirms.
- **No per-bundle link, no past tier price**: Humble's old pages are dead, `/lists/bundle/:id` 404s past ~6 months of expired pages (`BUNDLE_SEARCH_MAX_PAGES`) and costs up to 12 ITAD calls first; a past price doesn't answer "do I have a key".
- **Same upstream volume**: `GET /games/bundles/v2` with `expired=true` replaces today's current-only call. Verified live on 6 games: it returns every current bundle too, newest `publish` first.
- **Current vs past split server-side**: after `withChoiceEnd` and the Fanatical override, `expiry` null or > now is current. The route keeps `bundles` = current (so `priceSummary`, "Not in any current bundle.", `UrgentDate` stay right) and adds `pastBundles: [{ id, title, shop, expiry }]`.
- **Fanatical feed trap**: old pick-and-mix slugs are never in Fanatical's live feed, and a missing slug re-fetches the ~800 KB feed hourly. Only bundles whose ITAD expiry is null, future or within the last 31 days go through `withPickAndMix`; older ones are past as-is.
- **Early-expired merge kept**: `revived` bundles from cached list pages still merge, deduped by id against the new list; unverified whether `expired=true` already lists them, and the dedupe makes it moot.
- **Cache key** `itad-gamebundles:v2:<country>:<gid>` (integrations.md: a value whose meaning changes gets a new key); still in the `itad-gamebundles:` group.
- **Rejected**: a table column of past-bundle counts (one ITAD call per row, against the trust tiers); links to ITAD's bundle page (low value).

## Steps (one commit each)

1. **Backend**: `getGameBundles` asks `expired=true` under the v2 key; the route splits current/past as above. Tests in `test/server.test.js`: an expired bundle lands in `pastBundles` not `bundles`; a past Humble Choice month gets its computed end and stays past; a Fanatical bundle ITAD ended >31 days ago doesn't trigger a feed fetch; the early-expired test still passes. Docs: bundles-and-prices.md (`/games/bundles/v2` lines, the "current only" note at the early-expired section), data.md key.
2. **Frontend**: `PanelOffers.pastBundles` type; `PanelPastBundles` in `panel.tsx`; e2e mock data with past bundles (one Humble, one other; one game with >10). e2e edge tests under the panel's scenario: folded line text, opening lists newest first, Show all, the Humble link only when a Humble bundle is listed, nothing when none. Docs: features.md's panel/Price part, panel-and-lightbox.md's Price line, glossary if "Was in" needs a term. Look at 1440×900 and 390×844 on dev:mock.

CHANGELOG entry at the merge (Added): "A game's panel lists the bundles it was in before, to find a key you may already own."

## Out of scope

- Knowing which bundles the user bought (Humble has no public API; a key import was discussed and not chosen).
- Past subscriptions.
