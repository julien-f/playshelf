# One source for the current address

Branch: `address-source` (worktree `.claude/worktrees/address-source`). This file is deleted before the merge; its decisions move to the merge commit.

## Problem

The app has two addresses, each stale at a different time:

- the router's location (`useLocation()`) lags the raw `history.replaceState` rewrites of `?game=`, `&shot=`, `?q=` (`public/urlState.ts` `replaceAddress`, `public/overlayHistory.ts`, `public/tableViewPrefs.ts:34`);
- `window.location` lags every router navigation: @solidjs/router 1.0.3 sets its location inside `startTransition` and only calls `pushState` in `navigateEnd`, once the transition settles (`node_modules/@solidjs/router/dist/routing.js` `transition` ~l.379, `navigateFromRoute` ~l.496; `dist/routers/Router.js:27`).

Code picks one or the other case by case, and `urlWithParams`, `withAccountParam`, `gameUrl`, `urlWithoutPanel`, `urlWithoutShot` default to `window.location`. Each wrong pick is a stale link or navigation. Fixed so far: view tabs after an in-app navigation (3938e66b), patched with `trackRouterAddress` (`public/AppShell.tsx` `useIsRouting`).

Every read of the global address or history in `public/` (found with a probe `no-restricted-globals`/`no-restricted-properties` lint run): ListRoute.tsx:1541, 1886, 2903, 2905; PresentationView.tsx:24; RankRoute.tsx:72, 198; ShortcutsModal.tsx:74; authStore.ts:194; overlayHistory.ts (whole file); panel.tsx:404; tableViewPrefs.ts:30, 34, 63, 72; urlState.ts:41, 66, 87, 96, 109, 115, 124, 134, 144, 243.

## Items

1. `urlState.ts` owns the current address. `bindRouter(location, isRouting)`, called once by `AppShell`, registers a `popstate` listener (not at module top level: node tests import the module, T1) and returns a dispose function (`onCleanup`, tests). `currentAddress(): { pathname; search }`:
   - while `isRouting()`: the router's location (its target; on a Back the browser already shows it);
   - else, if the browser's address was written since the router's location last changed: `window.location`;
   - else the router's location; with no router bound (unit tests, `present.html`): `window.location`.
   - "Since the router last changed" is a generation counter bumped by a `createComputed` on the router's `pathname + search`, not a compared key, so A→B→A voids a write (F1). `noteAddressWrite()` records the generation and bumps a signal `currentAddress` reads, so the window branch is reactive (F2). Called by `replaceAddress`, overlayHistory's writes (`pushOverlayEntry`'s replace/push, its popstate handler's replace) and the `popstate` listener (Back onto an overlay's base entry leaves the router's key unchanged, so the router doesn't move: F2).
   - `liveLocation` and `trackRouterAddress` go; their callers use `currentAddress()`.
     Proven by: unit tests in `test/urlState.test.js`, binding and disposing per test, a fake router location whose getters read signals, a fake `isRouting`, `globalThis.location`/`window` set and deleted as `tableViewPrefs.test.js:45-63` does (T2): router moved → router; a write since → window; a write then a move → router; A→B→A after a write → router; routing → router; no router → window; and an effect reading `currentAddress()` (in `createRoot`, as `authStore.test.js:614`) re-runs after `noteAddressWrite()`. E2E: `L5 edge: view tabs reached through the nav…` and `A2 edge: a switch link and a switch follow the panel…` still pass; new: open a list's panel, Back, then a link built from the address (a view tab) has no `game=` with no other re-render (F2, F7).
2. ~~Defer writes made while a navigation is pending~~ — dropped: measured on `main`'s behaviour with a probe in `replaceAddress`, `pushOverlayEntry` and `takeSharedView` over the full desktop e2e run, the only writes while routing (3, in `F1 edge: Back from a page the game panel linked to…`, `F1 edge: the nav search dropdown's options…`, `F4.1-2,5: a game's publisher…`) all happened when the browser already showed the target (a Back, or after the push), so none lands on the wrong entry (T3, F7). F3–F5 fall with it.
3. Defaults and reads of the address move to `currentAddress()`: `urlWithParams`, `withAccountParam`, `gameUrl`, `urlWithoutPanel`, `urlWithoutShot`, `setPanelParam`, `setLightboxParam`, `setSearchQueryParam` (urlState.ts:41–243), whose `url` params type as `{ pathname; search }`; ListRoute.tsx:2903–2905 (compare canonicalization); RankRoute.tsx:72, 198; tableViewPrefs.ts:30, 63, and its `replaceState` at :34 goes through urlState's writer, which keeps `history.state` where it passed `null` (overlayHistory.ts's `Math.max` depth guard stays: F6). ListRoute.tsx:1886 keeps reading the browser's address (targeted disable): it reads the lightbox's own write from a microtask that may run while routing (F5).
   Proven by: each e2e test below seen failing on `main` first; one that can't be made to fail there is dropped, the item then resting on the lint rule and the existing suite (a behaviour-preserving move): a combined list (the L2-edge `both` list) opened through a `?u=bob` link, then its source link carries `u=bob` (T6); Rank's "back to list" is not tested (it keeps the list's `u=`, can't fail: T5).
4. Lint in `eslint.config.mjs`: `no-restricted-globals` for `location` and `history`, `no-restricted-properties` for `window.location`/`window.history`/`document.location`/`globalThis.location` (T7), the message pointing to `currentAddress()`/urlState's writers. Exempt files: `urlState.ts`, `overlayHistory.ts` (the history layer: real entries, `_depth`, `history.go`), `PresentationView.tsx` (its own window, no router). `location.origin` reads (ListRoute.tsx:1541, panel.tsx:404, tableViewPrefs.ts:72) go through `absoluteUrl(path)` in urlState.ts; `authStore.ts:194`'s `location.reload()` and `ShortcutsModal.tsx:74`'s `history.state` get a targeted disable with the reason.
   Proven by: `npm run lint` at 0 problems; a scratch file reading `location.search` is flagged, and the same read in `overlayHistory.ts` isn't (checked once, not committed).
5. Docs: `docs/dev/frontend.md`'s address bullet (replace the `liveLocation` sentences with `currentAddress` and the lint rule).
   Proven by: `npm run check` (doc-refs, doc-lint).

End of branch: `npm run check`, full `npm run test:e2e` (shared code), `/code-review` over `main..address-source`, merge with `scripts/merge.js`.

## Dropped

- Every rewrite through the router (`navigate(url, { replace: true, scroll: false })`), leaving one address: each panel step or search keystroke becomes a full route transition, which the code avoided on purpose; cost unmeasured.
- Relying on the router writing the address before moving: the upstream fix, out of our hands; an `upstream-report` may be drafted separately, not blocking.
- Migrating `routerLocation.search` links that only carry `u=`: no rewrite touches `u=`, so they're never stale.
- overlayHistory's own timing (it reads `location.href` when an overlay opens): it works on the real entries by design; only its writes get recorded.

## Open questions

- None.
