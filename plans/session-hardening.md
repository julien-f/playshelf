# Session hardening: cross-site sign-out, a lighter /api/me, deleting one's synced data

Branch: `session-hardening` (worktree `.claude/worktrees/session-hardening`). This file is deleted before the merge; its decisions move to the merge commit.

## Problem

- C293: another site can sign a visitor out with a cross-site form `POST /auth/logout` (`server.js:1713`): no `sid` is sent (SameSite=Lax), but the response's `Set-Cookie` still clears it.
- C182: `GET /api/me` (`server.js:1724`) has no rate limit, and `getSessionUser` (`lib/auth.js:211`) parses the whole prefs (up to 2 MB) on every call, including for `requireAuth` (`server.js:1655`), whose only user (`PUT /api/me/prefs/:key`) needs the steamid alone.
- C360: a signed-in user can't delete their synced copy; About's Privacy section (`public/AboutRoute.tsx:75`) sends them to a public GitHub issue. Valve's API terms ask for a privacy policy on end-user data.

## Items

1. C293: a `rejectCrossSite` middleware in `server.js`: `Sec-Fetch-Site: cross-site` → 403 `{ error }`; without that header, an `Origin` whose host isn't the request's host (or `PUBLIC_ORIGIN`'s) → 403; neither header (curl, old browsers) → allowed. On `POST /auth/logout`; reused by item 3.
   Proven by: `test/server.test.js`: cross-site `Sec-Fetch-Site` and a foreign `Origin` each get 403, keep the session and send no `Set-Cookie`; `same-origin`, a matching `Origin`, and no header still sign out.
2. C182: `getSessionSteamid(sessionId)` in `lib/auth.js` (session row only, same expiry eviction); `requireAuth` uses it; `/api/me` reads prefs through `getUserPrefs` only when signed in; `getSessionUser` goes. A named `me` limiter on `/api/me`, hardcoded max like `auth`'s (120/min: one call per page load). Client: `initAuth` (`public/authStore.ts:171`) treats a non-ok `/api/me` as unknown — keeps the current state, `[auth]` warn — instead of reading its `{ error }` body as signed out (which today raises the "sign-in expired" notice).
   Proven by: server tests: a `requireAuth` route works without `user_prefs` being read (spy on `getUserPrefs`), `/api/me` past the max answers 429; `test/authStore.test.js`: a 429 from `/api/me` leaves `signed-in-as` and no expired notice.
3. C360: `DELETE /api/me` (`requireAuth`, `rejectCrossSite`, `authLimit`): in one transaction deletes the user's `user_prefs`, all their `sessions` and their `users` row; clears the cookie; `{ ok: true }`. Arrival dates stay: they're recorded per looked-up account for everyone, not per signed-in user, and About already describes them. Client: `deleteSyncedData()` in `authStore.ts` stops pushes (`setSignedInSteamid(null)`, dropping pending ones rather than flushing them), calls the route, clears `signed-in-as`, sets the user to null; on failure it says so and stays signed in. Account popover (`AccountChip.tsx`, beside Sign out): **Delete my synced data…** opening a confirm that says this browser keeps its own copy and that signing in again syncs it back. About's Privacy line names the button instead of the GitHub issue.
   Proven by: server tests: rows gone for that user, another user's untouched, 401 signed out, 403 cross-site; e2e on the mock (Y-scenario): confirm → signed out with no expired notice and the DELETE sent; cancel → nothing sent; a 500 → error shown, still signed in.
4. Docs: `docs/dev/architecture.md` (routes, the `me` limiter, cross-site rule), `docs/dev/lists-and-accounts.md` (deleting the synced copy), `docs/user/features.md`; mock server's `/api/me` DELETE.
   Proven by: `npm run check` (doc-refs, doc-lint).

End of branch: `npm run check`, e2e scenarios touching sign-in, `/code-review` over `main..session-hardening`, merge with `scripts/merge.js` and one CHANGELOG entry.

## Dropped

- A CSRF token: SameSite=Lax already keeps `sid` off cross-site POSTs; only the cookie-clearing response needed guarding.
- Deleting the account's arrival dates with it: they're keyed by looked-up account, recorded for anyone who views it, and would come back on the next lookup.

## Open questions

- None.
