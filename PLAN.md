# C290 — unknown page paths answer 404 and show Page not found

Branch `c290-not-found`. Item: [code-backlog.md](docs/dev/code-backlog.md) C290.

## Problem

Every non-asset, non-API GET gets the app shell with 200. `/nope` shows Page not found but crawlers and chat apps see a real page; `/game/abc` (NaN appid) opens Recently Looked Up, `/lists/bundle/abc` a bundle page, `/lists/owned/rank` a rank screen for a "list" named `owned`.

## Decisions

- **Client** (`public/AppRoot.tsx`): `matchFilters` on `/game/:appid?` and `/lists/bundle/:bundleId` (`/^\d+$/`), and on `/lists/:listId` and `/lists/:listId/rank` rejecting the reserved names of the fixed list routes (`owned`, `wishlist`, `compare`, `shared`, `developer`, `publisher`, `game-pass`, `bundle`; case-insensitive, as the router matches). They fall to `*` → Page not found.
  - Rejected: restricting `:listId` to UUIDs — list ids are UUIDs today, but tests and mocks use short ids (`picks`, `l1`) and nothing guarantees every stored list was made by `randomUUID`.
- **Server** (`server.js`): `KNOWN_PAGES`, regexes over the already-normalised pathname (lowercase, no trailing slash, as `linkPreview` does) mirroring the client routes and filters; the SPA fallback sends the same shell with status 404 when none match, keeping the site card (no preview lookup).
  - Rejected: one shared route module imported by both sides — `AppRoot.tsx` needs components per route and the server is plain JS; a test guards the mirror instead (below).
  - A deleted or never-existing user list (`/lists/<uuid>`) stays 200: only the browser knows its lists.
- Out of scope: `robots.txt` (C271), a `noindex` meta, a page title in the 404 card.

## Items

1. Client route filters in `AppRoot.tsx` (`AppRoot.tsx:43-48`): digits as `/^\d+$/`, the same text as the server; reserved names as a function lowercasing the param (F1: the router passes dynamic segments in their original case, `utils.js:76`), a `RESERVED` list in the fixed routes' order, the header comment saying a new fixed `/lists/<name>` route adds its name on both sides (F3); frontend.md's routes table and that note. Proven by: e2e "S3 edge: an unknown path says so" (`e2e/scenarios.spec.ts:587`) extended to `/game/abc`, `/lists/bundle/abc`, `/lists/owned/rank`, `/lists/Owned/rank`, `/lists/BUNDLE` showing Page not found (B4, F1), and `/game` bare and a seeded list's `/lists/<id>/rank` still rendering (F2).
2. Server 404 in `server.js`: `sendAppShell` takes a `status`; the fallback checks `KNOWN_PAGES` first and skips `linkPreview` for an unknown path, so `?game=` can't put a game card on a 404 (B2); architecture.md's SPA fallback line says Vite, dev:mock and the e2e server answer 200 for any path (B6); CHANGELOG `Fixed` entry. Proven by: `test/server.test.js` —
   - every `path="…"` in `AppRoot.tsx` except `*`, each `:param` filled with `1`, an optional param both ways, answers 200; the test asserts the `<Route` count equals the matched `path="…"` count and is ≥ 15, so it can't pass empty (B1);
   - every static `/lists/<name>` path in `AppRoot.tsx`: `/lists/<name>/rank` answers 404 (B5);
   - `/nope`, `/game/abc`, `/lists/bundle/abc`, `/lists/owned/rank`, `/Lists/Bundle`, `/game/1/x`, `/lists//owned`, `/game/620//` answer 404 with the HTML shell and site card, `/lists/owned/rank?game=620` included (B2, B3); HEAD `/nope` 404;
   - `/`, `/game/`, `/game/620/`, `/Lists/OWNED/` still 200; the existing "…not a 404" test at `test/server.test.js:239` renamed to what it now means (B6).

## Dropped

- UUID-only `:listId`; a shared route module (see Decisions).
- `/^[1-9]\d*$/` for ids: `/game/0` stays as it is on both sides, which agree.
- Percent-encoded reserved names (`/lists/own%65d/rank`, F4): Express's `req.path` stays encoded like the client's, so both sides agree; not worth handling.

## Open questions

- None.
