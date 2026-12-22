# Session hardening: cross-site sign-out, a lighter /api/me, deleting one's synced copy

Branch: `session-hardening` (worktree `.claude/worktrees/session-hardening`). This file is deleted before the merge; its decisions move to the merge commit.

## Problem

- C293: another site can sign a visitor out with a cross-site form `POST /auth/logout` (`server.js:1713`): no `sid` is sent (SameSite=Lax), but the response's `Set-Cookie` still clears it.
- C182: `GET /api/me` (`server.js:1724`) has no rate limit, and `getSessionUser` (`lib/auth.js:211`) parses the whole prefs (up to 2 MB) on every call, including for `requireAuth` (`server.js:1655`), whose only user (`PUT /api/me/prefs/:key`) needs the steamid alone.
- C360: a signed-in user can't delete their synced copy; About's Privacy section (`public/AboutRoute.tsx:78`) sends them to a public GitHub issue. Valve's API terms ask for a privacy policy on end-user data.

## Items

1. C293: a `rejectCrossSite` middleware in `server.js`: when `Sec-Fetch-Site` is present, decide on it alone, allowing only `same-origin` and `none` (S4: `same-site` is a sibling subdomain; Vite's dev proxy may rewrite Host, so no fall-through to `Origin`); without it, an `Origin` that is `null`, unparseable or whose host isn't the request's host (or `PUBLIC_ORIGIN`'s) → 403 `{ error }`; neither header (curl, old browsers) → allowed. On `POST /auth/logout`; reused by item 3.
   Proven by: `test/server.test.js`: `cross-site`, `same-site`, a foreign `Origin` and `Origin: null` each get 403, keep the session and send no `Set-Cookie`; `same-origin`, `none`, a matching `Origin`, and no header still sign out.
2. C182: `getSessionSteamid(sessionId)` in `lib/auth.js` (session row only, same expiry eviction); `requireAuth` uses it; `/api/me` reads prefs through `getUserPrefs` only when signed in; `getSessionUser` goes. A named `me` limiter on `/api/me`, hardcoded max like `auth`'s (120/min: one call per page load). Client: `initAuth` (`public/authStore.ts:171`) treats a non-ok answer, a non-JSON body and a thrown fetch alike as unknown (F6, S6): user null for this page load, `signed-in-as` kept, no expired notice, `[auth]` warn, `whenPrefsSynced()` still resolves — today a 429's `{ error }` body reads as signed out and raises "sign-in expired".
   Proven by: server tests: an unparseable `user_prefs` row for the test user makes `PUT /api/me/prefs/:key` 500 today and 200 after (S1: a spy can't see the module-local call); `/api/me` with `RATE_LIMIT_ENABLED='true'` set and restored in the test, own client key: request 120 → 200, 121 → 429 (S5). `test/authStore.test.js`: a 429, a 500, a non-JSON body and a thrown fetch each keep `signed-in-as`, show no expired notice, send no PUT and resolve `whenPrefsSynced()`; the existing network-failure case (`test/authStore.test.js:464`) changes to match.
3. C360, server: `DELETE /api/me` (`rejectCrossSite`, `authLimit`, `requireAuth`): in one transaction deletes the user's `user_prefs`, all their `sessions` (signing out every device) and their `users` row; clears the cookie; `{ ok: true }`. A failed transaction reaches the final handler as a 500 `{ error }`, per CLAUDE.md's convention: no route-level catch (S8). `PUT /api/me/prefs/:key` runs `prefsBody` before `requireAuth` (S3: a PUT authenticated before a slow body could otherwise recreate rows after the delete). Arrival dates stay (Dropped).
   Proven by: server tests: rows gone for that user, another user's untouched, `Set-Cookie` clears `sid`; a user with no prefs rows → `{ ok: true }` (S7); a second session of the same user then gets 401 on `PUT /api/me/prefs/:key` and no row comes back (U1); 401 signed out; 403 cross-site and foreign `Origin` without `Sec-Fetch-Site`.
4. C360, client: `dropPendingPushes()` in `public/prefs.ts` (the clear-timers loop `sessionLost` uses, `prefs.ts:213`, without its expired callback; F1, S2). `deleteSyncedData()` in `authStore.ts`: drop pending pushes and set the steamid to null, clear `signed-in-as` and bump `sessionEpoch` before the DELETE (F2: a push in flight answering 401 then raises no expired notice, in this tab or others); call the route; on success set the user to null and `announce()` "Synced copy deleted. This browser keeps its lists." (U5); on failure restore the steamid and `signed-in-as` and say so — on a 401 "Sign in again to delete your synced copy" (U3). Dropped edits keep their newer local `updatedAt`, so the next sign-in's merge re-pushes them. Account popover (`AccountChip.tsx:256`): **Delete synced copy…** as a quiet text button on its own line after Sign out (U4, U7), through `window.confirm` (`HomeRoute.tsx:408`'s convention; F5) whose text lists what goes (accounts, lists, rankings, statuses, layouts stored on this server), says this browser keeps its copy, that every device is signed out, and that signing in again anywhere uploads that device's copy again (U1, F4). After success focus moves to Sign in with Steam (F5). About: the Privacy line (`AboutRoute.tsx:78`) names the button ("sign in, then use Delete synced copy in the account menu"); Contact (`AboutRoute.tsx:98`) keeps the GitHub route for cached profile data only (F3, U6).
   Proven by: `test/authStore.test.js`: a pending debounced push → no PUT after the delete; a push answering 401 during the DELETE → no expired notice; a 500 → steamid restored and the next `setPref` pushes (U2); a 401 → the sign-in-again message, `signed-in-as` restored. E2E (Y1 edge, mock): confirm → DELETE sent, signed out, announcement, no expired notice, focus on Sign in with Steam; dismiss → nothing sent.
5. Docs and mock: `e2e/mockApi.ts:436` answers DELETE on `/api/me` (F7); `docs/dev/architecture.md:82` (`/api/me` leaves "No limiter"; the cross-site rule; the new route), `docs/dev/observability.md` (the `me` limiter), `docs/dev/lists-and-accounts.md` and journeys.md's Y1 edges (deleting the synced copy, other devices; F4), `docs/user/features.md`.
   Proven by: `npm run check` (doc-refs, doc-lint, journeys).

End of branch: `npm run check`, e2e scenarios touching sign-in, `/code-review` over `main..session-hardening`, merge with `scripts/merge.js` and one CHANGELOG entry.

## Dropped

- A CSRF token: SameSite=Lax already keeps `sid` off cross-site POSTs; only the cookie-clearing response needed guarding.
- Deleting the account's arrival dates with it: they're keyed by looked-up account, recorded for anyone who views it, and would come back on the next lookup.
- Telling "deleted" apart from "expired" on the other devices (U1): needs a server-side tombstone, i.e. keeping data about a user who asked for deletion; the confirm text warns instead.
- Re-pushing dropped edits right after a failed DELETE: the next sign-in's merge covers them (S2).

## Open questions

- None.
