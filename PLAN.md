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

1. **C281, `Server-Timing`** (`server.js`): `/api/common-games` sends `resolve;dur` (identifiers to steamids), `library;desc="hit|miss";dur` (libraries and summaries; `hit` when every row was in the cache, read after the resolve and before the fetches; a ↻ is a `miss`) and `total;dur` (up to the reply, its serialization left out) (B2). The first two are set before any throw, so a failure carries them (B5). `/api/game-details/stream` sends `cache;desc="fast a/n, store b/n";dur`: the cachedness pass, moved before the first `setHeader`, so a throw there still answers plain JSON (B4). The headers now wait for that pass, which is synchronous and precedes every body byte anyway; its `dur` reaches that visitor's browser only, so it doesn't settle C366. Documented in `observability.md`. Proven by: `test/server.test.js`: miss, hit, `?refresh=1`, a vanity name, a Family with one member cached, an expired row, a 502 and a private library; a stream whose games are cached throughout, in their fast part only, and not at all.
2. **C226, preload the list's chunks** (`scripts/list-route-preload.js`, `vite.config.js`): a build-only plugin puts an inline script in index.html's head, before the stylesheet, which would block it (B3), adding a `modulepreload` link for each chunk `ListRoute` loads statically and main doesn't, on ListRoute's paths only. It runs in the page rather than in `sendAppShell`, so `vite preview` (perf-measure) serves it too. The build fails if either chunk isn't found. The file joins the e2e build hash and the UI-file check (B1). C181 gains a note: a CSP needs this script's hash (B7). Proven by: a unit test on a fake bundle (transitive chunks in, main's out, a missing chunk throws), the paths checked against `AppRoot.tsx`'s own routes (B7), the build-hash test; `perf-measure.js`.
3. **C226, start the library request early** (`public/earlyList.ts`, `AppRoot.tsx`, `listLoad.ts`): on `/lists/owned` and `/lists/wishlist`, the current account's fetch starts as main.js runs. The list's first load takes that very promise, its failure included, so a private library or a 429 isn't asked twice (B6). Not with `?u=`, which `accountOverride.ts` already resolves then. Proven by: e2e holding ListRoute's module: Owned and Wishlist asked once, before it is released; an early failure shown after one request; no account, no request; `?u=` asks for its own account only (F4). `perf-measure.js`.
4. **C318, remember streamed details** (`public/detailsMemory.ts`, `ListRoute.tsx`): a module-level map from appid to the last whole details, at most 5000 games (`STREAM_MAX_GAMES`, so one list never evicts itself (F2)) and `CLIENT_CACHE_MAX_AGE_MS` (10 min, as the library's own reuse). A load fills its rows from it through `applyDetailsEvent`, so only details fields cross from one list to another (no playtime, price or ownership), and streams the rest. Not remembered: a game with a failed, refused or pending source, ProtonDB's `pending` included. The panel's ↻ forgets the game once its answer is in, from any page (`AppShell.tsx`), so an old value streamed meanwhile goes too (F1); the next list streams that one game. A nameless recent entry is always streamed, as its event names it in the stored list. Heap on Home after Owned (1206 games, after GC): 5.0 → 10.2 MB, so about 22 MB at the cap (F3). Proven by: unit tests (round trip equals the streamed row; failed, refused, pending and expired not recalled; the cap; playtime kept) and e2e (Owned → Home → Owned streams nothing, same rows; Owned → Wishlist streams only the others; leaving mid-stream then returning streams the rest; a ↻ held while the list streams the old value; a failed source streamed again; a revisit with `&shot=` opens it; a nameless recent entry still named) (F5). `perf-measure.js`.
5. **Close**: C281, C318 and C226 (see Dropped) leave the backlog; the baseline paragraph's figures updated; `frontend.md` (streaming, module map, never mutate inside `details`), `data.md` (Refresh paths, the 10 minutes) and `architecture.md` (the preload) updated. Proven by: `npm run check`.

## Dropped

- **C226's lazy panel and lightbox**: measured with source maps, they are 95 KB raw, 32 KB gzip of `main`: about 160 ms of transfer at best, once per release (assets are cached for a year). `panelOpen` and `openLightbox` are called synchronously by five modules, which then focus the title or call `showModal`; every open and deep link would become asynchronous. Recorded in `decisions.md`.
- Preload links from `sendAppShell`: needs Vite's manifest at run time and can't be measured by `perf-measure.js`.
- Keeping whole rows, as `withKept` does: another list's playtime, prices and ownership would leak in.
- Remembering for the whole session: the library is asked again after 10 minutes, so details follow.

## Open questions

None for the user.
