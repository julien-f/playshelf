# Faster phone list loads: C281, C226, C318

Branch: `phone-list-load`

Problem: on a phone (390×844, CPU ×4, 1.6 Mbps / 150 ms) Owned's first rows wait for a chain (main.js → the list's chunks → `/api/common-games`), coming back to a list downloads every game's details again (613 KB, 3.7 s), and the wait on `/api/common-games` can't be split into server and network.

`node scripts/perf-measure.js`, medians, each from this branch's prototype:

|                       | start | rows | done | revisit done | revisit /api |
| --------------------- | ----- | ---- | ---- | ------------ | ------------ |
| `main` (7 runs)       | 1774  | 2116 | 5740 | 3663         | 613 KB       |
| + 2 (7 runs)          | 1647  | 1988 | 5591 | 3643         | 613 KB       |
| + 2 and 3 (4 runs)    | 1675  | 1900 | 5525 |              |              |
| + 2, 3 and 4 (3 runs) | 1681  | 1889 | 5512 | 204          | 2 KB         |

With `/api/common-games` answering after 600 ms: rows 2539 without 3, 2403 with it (4 runs each, ranges apart).

## Items

1. **C281, `Server-Timing`** (`server.js`): `/api/common-games` sends `library;desc="hit|miss";dur=<ms>` (identifiers resolved, libraries and summaries read; `hit` when every owned-games and player row was answered from the cache, so a ↻ is a `miss`) and `total;dur=<ms>` (up to the reply). `/api/game-details/stream` sends `cache;desc="fast a/n, store b/n";dur=<ms>`: the cachedness pass, moved ahead of `flushHeaders()`. That pass is synchronous, so no body byte could leave during it anyway, and its `dur` measures C366's suspect. Documented in `observability.md`. Proven by: `test/server.test.js`, a miss, then a hit, then `?refresh=1`; a stream with one cached game and one not.
2. **C226, preload the list's chunks** (`scripts/list-route-preload.js`, `vite.config.js`): a build-only plugin puts an inline script in index.html's head that adds a `modulepreload` link for each chunk `ListRoute` loads statically and main doesn't, on ListRoute's paths only. It runs in the page rather than in `sendAppShell`, so `vite preview` (perf-measure) serves it too. The build fails if either chunk isn't found. Proven by: a unit test on a fake bundle (transitive chunks in, main's out, a missing chunk throws) and on the paths (`/lists/owned`, `/lists/bundle/12`, `/lists/<id>`, `/game`, `/game/620` in; `/`, `/lists/compare`, `/lists/<id>/rank`, `/search` out); the table above.
3. **C226, start the library request early** (`public/AppRoot.tsx`): on `/lists/owned` and `/lists/wishlist`, the current account's fetch starts as main.js runs; `loadAccountList` joins it through `accountData.ts`'s shared entry. Not with `?u=`, which `accountOverride.ts` already resolves at that point. A failed early request is asked again by the list, which reports it. Proven by: an e2e test holding ListRoute's module and seeing `/api/common-games` asked once, before it is released, and once in all; the table above.
4. **C318, remember streamed details** (`public/detailsMemory.ts`, `ListRoute.tsx`): a module-level map from appid to the last whole details event, at most 2000 games and `CLIENT_CACHE_MAX_AGE_MS` (10 min, as the library's own reuse). A load fills its rows from it through `applyDetailsEvent`, so only details fields cross from one list to another (no playtime, price or ownership), and streams the rest. Not remembered: a game with a failed, refused or pending source, ProtonDB's `pending` included. The panel's ↻ forgets the game from any page (`AppShell.tsx`), and the list writes the new answer back. A nameless recent entry is always streamed, as its event is what names it in the stored list. Proven by: unit tests (round trip equals the streamed row; failed, refused, pending and expired are not recalled; the cap drops the oldest; own fields such as playtime kept) and e2e (Owned → Home → Owned streams nothing and shows the same rows; after a ↻ the new value shows on the revisit; a game whose source failed is streamed again); the table above.
5. **Close**: C281 and C318 leave the backlog, C226 too (see Dropped); the baseline paragraph's figures updated; `frontend.md` (streaming, module map), `data.md` (Refresh paths) and `architecture.md` (the preload) updated. Proven by: `npm run check`.

## Dropped

- **C226's lazy panel and lightbox**: measured with source maps, they are 95 KB raw, 32 KB gzip of `main`: about 160 ms of transfer at best, once per release (assets are cached for a year). `panelOpen` and `openLightbox` are called synchronously by five modules, which then focus the title or call `showModal`; every open and deep link would become asynchronous. Recorded in `decisions.md`.
- Preload links from `sendAppShell`: needs Vite's manifest at run time and can't be measured by `perf-measure.js`.
- Keeping whole rows, as `withKept` does: another list's playtime, prices and ownership would leak in.
- Remembering for the whole session: the library is asked again after 10 minutes, so details follow.

## Open questions

None for the user.
