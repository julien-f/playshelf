# One source for the current address

Branch: `address-source` (worktree `.claude/worktrees/address-source`). This file is deleted before the merge; its decisions move to the merge commit.

## Problem

The app has two addresses, each stale at a different time:

- the router's location (`useLocation()`) lags the raw `history.replaceState` rewrites of `?game=`, `&shot=`, `?q=` (`public/urlState.ts` `replaceAddress`, `public/overlayHistory.ts`, `public/tableViewPrefs.ts:34`);
- `window.location` lags every router navigation: @solidjs/router 1.0.3 sets its location inside `startTransition` and only calls `pushState` in `navigateEnd`, once the transition settles (`node_modules/@solidjs/router/dist/routing.js` `transition` ~l.379, `navigateFromRoute` ~l.496; `dist/routers/Router.js:27`).

Code picks one or the other case by case, and `urlWithParams`, `withAccountParam`, `gameUrl`, `urlWithoutPanel`, `urlWithoutShot` default to `window.location`. Each wrong pick is a stale link or navigation. Fixed so far: view tabs after an in-app navigation (3938e66b), patched with `trackRouterAddress` (`public/AppShell.tsx` `useIsRouting`).

Every read of the global address or history in `public/` (found with a probe `no-restricted-globals`/`no-restricted-properties` lint run): ListRoute.tsx:1541, 1886, 2903, 2905; PresentationView.tsx:24; RankRoute.tsx:72, 198; ShortcutsModal.tsx:74; authStore.ts:194; overlayHistory.ts (whole file); panel.tsx:404; tableViewPrefs.ts:30, 34, 63, 72; urlState.ts:41, 66, 87, 96, 109, 115, 124, 134, 144, 243.

## Items

1. `urlState.ts` owns the current address. `bindRouter(location, isRouting)` is called once by `AppShell`. `currentAddress(): { pathname; search }` is reactive: the router's location, unless the browser's address was written since the router last moved, then `window.location` read live; without a bound router (unit tests, `present.html`), `window.location`. "Written": `noteAddressWrite()` records the router's current `pathname + search` as a key, and a router move (key change) voids it; called by `replaceAddress`, by overlayHistory's writes (`pushOverlayEntry`'s replace/push, the popstate handler's replace) and by a `popstate` listener (Back moves the browser before the router). `liveLocation` and `trackRouterAddress` go; their callers use `currentAddress()`.
   Proven by: unit tests in `test/urlState.test.js` for the pick, with a fake router location and a fake `window.location` (router moved → router; a write since → window; a write then a move → router; no router → window); the e2e tests `L5 edge: view tabs reached through the nav…` and `A2 edge: a switch link and a switch follow the panel…` still pass.
2. A write while a navigation is pending (`isRouting()` true) is deferred by `replaceAddress` until the navigation settles, and dropped if the router moved on to another target meanwhile: otherwise `replaceState` rewrites the history entry being left (Back then lands on the wrong address) and the router's push erases the write.
   Proven by: unit test with a fake `isRouting` (write while routing → not applied; applied once routing ends; dropped when the target changed); an e2e test where a page writes its address on mount after an in-app navigation (e.g. a list opened with `?game=` from another list via a link), then Back lands on the previous page's exact address — seen failing on `main` first, or kept as a regression test and reported as such.
3. Defaults and reads of the address move to `currentAddress()`: `urlWithParams`, `withAccountParam`, `gameUrl`, `urlWithoutPanel`, `urlWithoutShot`, `setPanelParam`, `setLightboxParam`, `setSearchQueryParam` (urlState.ts:41–243), whose `url` params type as `{ pathname; search }`; ListRoute.tsx:1886 (lightbox shot carry-over), 2903–2905 (compare canonicalization); RankRoute.tsx:72, 198; tableViewPrefs.ts:30, 63, and its `replaceState` at :34 goes through urlState's writer.
   Proven by: e2e tests, each seen failing on `main` first or kept as a regression test and reported as such: a combined list's source link after an account switch carries the new account; Rank's "back to list" after reaching Rank from another account's page; a panel opened on a list, closed with Back, then a nav to another list: its view tabs and Back land right.
4. Lint in `eslint.config.mjs`: `no-restricted-globals` for `location` and `history`, `no-restricted-properties` for `window.location`/`window.history`, the message pointing to `currentAddress()`/urlState's writers. Exempt files: `urlState.ts`, `overlayHistory.ts` (the history layer: real entries, `_depth`, `history.go`), `PresentationView.tsx` (its own window, no router). `location.origin` reads (ListRoute.tsx:1541, panel.tsx:404, tableViewPrefs.ts:72) go through `absoluteUrl(path)` in urlState.ts; `authStore.ts:194`'s `location.reload()` and `ShortcutsModal.tsx:74`'s `history.state` get a targeted disable with the reason.
   Proven by: `npm run lint` at 0 problems; a scratch file reading `location.search` is flagged (checked once, not committed).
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
