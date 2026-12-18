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

1. Client route filters in `AppRoot.tsx`, frontend.md's routes table. Proven by: e2e "S3 edge: an unknown path says so" extended to `/game/abc`, `/lists/bundle/abc`, `/lists/owned/rank`, `/lists/bundle` showing Page not found, and `/game` bare still Recently Looked Up.
2. Server 404 in `server.js`, architecture.md's SPA fallback line, CHANGELOG `Fixed` entry. Proven by: `test/server.test.js` — every `path=` in `AppRoot.tsx` except `*`, its params filled with valid samples (`1`, `abc`, optional param both ways), answers 200 (a client route added without the server mirror fails it); `/nope`, `/game/abc`, `/lists/bundle/abc`, `/lists/owned/rank`, `/Lists/Bundle`, `/game/1/x` answer 404 with the HTML shell; `/game/620/` and `/Lists/OWNED/` still 200.

## Dropped

- UUID-only `:listId`; a shared route module (see Decisions).

## Open questions

- None.
