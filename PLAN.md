# Past bundles in the Price card

Branch: `past-bundles`

## Problem

A user who bought many bundles (Humble notably) opens a game and can't tell whether they may already hold an unredeemed key for it. The app can't see keys (Humble has no public API); the hint it can give is which bundles the game was in before, so the user knows where to look.

## Decisions

- **Shown as** an always-visible native `<details>` under the current bundles; open, one line per past bundle `Title · Shop · ended 2018-11-20`, newest first, all of them (no Show all, P5: 17 at most on 17 games checked live). Chosen by the user over a fully folded "Past bundles (N)" block, which hides the signal. Dates ISO (P1, `ui-guidelines.md:55`) via `fmtDatePart` (`public/dateTime.ts:13`) in `<time datetime>` (T7).
- **Folded line** (user's choice after P2/P4): `In 8 past bundles, latest ended 2023-05-31 — you may hold a key`; one: `In 1 past bundle, ended 2023-05-31 — you may hold a key`. Two lines at the panel's width (~330–365 px, Look), says what it's for; titles in the open list. Rejected: `Was in 8 bundles · latest <title> (<shop>, …)`, 2–3 lines on a phone and no mention of a key.
- **Humble link** chosen by the user: `Search your Humble keys ↗` to `https://www.humblebundle.com/home/keys`, inside the open list (a link in `<summary>` toggles it, P7), when a past bundle's shop is `Humble Bundle` (Choice months included, `lib/humbleChoice.js:36`, T open question). Logged out it redirects to `/home/library` (seen with curl); logged in it is assumed to open Keys & Entitlements — the user's test confirms.
- **Same upstream volume**: `GET /games/bundles/v2` with `expired=true` replaces today's current-only call. Verified live on 17 games (F2): it returns every current bundle too, newest `publish` first, and splitting it by `expiry` null or > now gives exactly the `expired=false` answer's ids (0 mismatches; no null or unparsable expiry seen; up to 17 past bundles, Borderlands 2).
- **Split server-side**: the route keeps `bundles` = current, so `priceSummary` (`public/panelSummaries.ts:154`, which stays as is: past bundles don't change the price, T), "Not in any current bundle." (`public/panel.tsx:1171`) and `UrgentDate` stay right, and adds `pastBundles: [{ id, title, shop, expiry }]`.

## Items

1. Backend fetch: `getGameBundles` (`lib/itad.js:481`, comment at `:474` updated, F5) asks `expired=true`, cached under `itad-gamebundles:v2:<country>:<gid>` (`docs/dev/integrations.md:93`; still in the `itad-gamebundles:` group, `lib/cache.js:82`). The route (`server.js:1210`): `findEarlyExpired` runs without the `current.some` filter (`server.js:1227`) and its found bundles **replace** ITAD's same-id copy, which carries ITAD's early date (F1); then `withChoiceEnd`, the Fanatical override (item 2), and the split: `expiry` > now → `bundles`; null or unparsable → `bundles` (safer for the summary, F3); else `pastBundles`, sorted by expiry descending, ties by `publish` descending. The no-gid early return (`server.js:1213`) adds `pastBundles: []` (F3). Docs: bundles-and-prices.md's `/games/bundles/v2` lines with F2's live check, the early-expired "current bundles only" note (`:92`), data.md's key (`:25`). Proven by: `test/server.test.js` — the 200 test asserts `expired=true` in the URL (F5, `:3242`); an expired bundle lands in `pastBundles` only; expiry exactly now is past; a past Humble Choice month gets its computed end, stays past, and leaves `itadDateAgreement()` unchanged (F6); two past bundles with the same expiry keep publish order; the no-gid test (`:3230`) expects `pastBundles: []`; the early-expired test (`:3475`) plus a variant where `expired=true` also returns the revived bundle (same id, ITAD expiry 2 years ago, feed `validUntil` future): it is in `bundles` with Fanatical's date, not in `pastBundles` (F1).
2. Fanatical feed guard: only bundles whose ITAD expiry is null, future, within `PICK_AND_MIX_RECENT_MS` (31 days; its comment cites the 12-day Killer gap, bundles-and-prices.md:88) or found by `findEarlyExpired` go through `withPickAndMix` (`lib/fanatical.js:157-185`), since an old pick-and-mix slug is never in Fanatical's live feed and a missing slug re-fetches the ~800 KB feed hourly. Proven by: `test/server.test.js` — a Fanatical bundle ITAD ended 2 years ago, feed cached over an hour ago, makes no feed request; ended exactly 31 days ago is enriched, 31 days + 1 ms isn't (F4); ended 10 days ago with a future feed `validUntil` moves to `bundles` (F4).
3. Frontend line: `PanelOffers.pastBundles` with its type comment (`public/panelData.ts:72`, read as `?? []` for an old cached reply, T6); a pure `pastBundlesSummary(list)` in `public/panelSummaries.ts` for the folded text (singular for one, no shop part when `shop` is null, T3/T4); `PanelPastBundles` `<details>` after "Not in any current bundle." inside `.panel-bundles` (`public/panel.tsx:1168`), so loading and an ITAD failure show nothing (T6); keyed on the appid so it folds again on another game (T2); styled like `.account-friends summary` (`home.css:161`), ≥ 24 px target (T7); the summary not repeated in the folded Price card. Mock data in `e2e/mockApi.ts:552`: a game with 12 past bundles mixed Humble/Fanatical, one with 1 past bundle and no shop, one Fanatical-only, one with none (T8). Docs: features.md's panel Price part, panel-and-lightbox.md (`:22`, `:44`), glossary.md row "past bundle" (T9), journeys.md F1 edge "a game I may hold an unredeemed key for: its past bundles, newest first" (T1, P3). Proven by: `test/panelSummaries.test.js` for 0, 1, 12 bundles and a null shop; e2e `F1 edge:` tests in `e2e/scenarios.spec.ts` — folded text, opening lists all 12 newest first with ISO dates, nothing on a game with none, open on game A then ↓ to game B shows it folded (T2), no past line on the ITAD-failure test (`:6002`, T6); Look on dev:mock at 1440×900 and 390×844 with `scripts/ux-measure.js` (no overflow, targets ≥ 24 px).
4. Humble link, `target="_blank" rel="noopener"` like `.panel-bundle-meta a` (T7). Proven by: e2e `F1 edge:` test — present with a Humble past bundle, absent with only a Fanatical one; its target ≥ 24 px at 390×844 in Look (P7).

## Dropped

- A table column of past-bundle counts: one ITAD call per row, against the trust tiers.
- Per-bundle links: Humble's old pages are dead; `/lists/bundle/:id` 404s past ~6 months of expired pages (`BUNDLE_SEARCH_MAX_PAGES`, `lib/itad.js:167`) after up to 12 ITAD calls; ITAD's own page adds little.
- A past bundle's tier price: doesn't answer "do I have a key".
- Show all above 10 (P5): a reveal nested in a disclosure, its focus handling (T5) and state (T2) for at most ~17 short lines.
- "Nov 2018" dates: against the ISO rule, and don't say start or end (P1).
- A Fanatical keys link: not asked; Humble is the stated need (P).
- Importing the user's Humble keys: no public API; a manual import was mentioned and not chosen.

## Open questions

None.

CHANGELOG at the merge (Added): "A game's panel lists the bundles it was in before, to find a key you may already own."
