# Accounts on a shared browser

Branch: `accounts-sync`. Items: C365, C342, C168, U277, U243, U273, whose **Decided** text in the two backlogs is the user's and settled.

## Problem

The prefs blob (`public/prefs.ts`) belongs to whoever uses the browser, but `syncPrefsWithServer` (`public/authStore.ts`) merges it with whichever account signs in: a second person's sign-in uploads the first one's lists, or overwrites them with the server's.

## Design

- **The owner lives in the blob**, as a device-only entry `prefsOwner` (`{ value: steamid, updatedAt }`; the server refuses it, `isSyncedPrefKey` is false, older code carries it along untouched). One `setItem` therefore changes contents and owner together: no state where they disagree. "Account prefs" below = keys that pass `isSyncedPrefKey` and aren't notes.
- **Set aside**: `steam.isonoe.net:prefs-aside:<steamid>` (`:unknown` when several accounts had synced) holds account prefs as `{ key: PrefEntry }`.
- **The swap**, when X signs in and the owner is another account (or unknown), synchronous, every write through `setItemMakingRoom`:
  1. write `aside:<owner>` = per key the newer of what it already holds and the blob's;
  2. write the blob once: without the old owner's account prefs, with X's own merge result (below), `prefsOwner` = X;
  3. remove `aside:<X>`.
  - Stopped after 1: the owner is unchanged, the copy a duplicate; replaying merges it with itself. Stopped after 2: X owns the blob and `aside:<X>` is stale; the next sign-in check merges it again, newer wins, then removes it. No account pref is ever deleted, only given a newer null or empty value, so newer-wins is safe.
  - 1 or 2 refused: blob untouched, nothing merged, sent or claimed; the page stays signed out, `[auth]` warning, the storage-full banner shown; the next load retries.
- **The merge**, computed first, then written in that one blob write (replaces per-key `adoptPrefEntry` and the partly-kept case):
  - _owner is X, or X's copy comes back_: newer wins per key, both ways.
  - _no owner_ (never signed in): the server wins a key both have, as a first sync does today; except `lists` and `folders`, which become the server's array plus the local entries whose id it lacks (`updatedAt` = max(now, server's + 1), so it is pushed). A `ranking:<id>` the server lacks is pushed, as today.
  - _owner was someone else and X has no copy_: X gets the server's prefs only.
- **`prefs-synced:<steamid>`** flags are no longer written, only read once to infer a legacy owner: `prefsOwner` replaces them.
- **Legacy browser** (blob without `prefsOwner`): at the start of `initAuth`, before the request, record `signed-in-as` if set, else the only `prefs-synced:` account. Several flags: record nothing; a sign-in then swaps with owner `unknown`. No flag: no owner.

## Items

1. **Owner, set-aside and swap in storage** (C365): `prefsOwner`, legacy inference, the swap and the merge as one pure-ish module beside `authStore.ts` (`prefsOwner.ts` or in `authStore.ts` if small), `claimUnownedNotes` only after a successful blob write. Proven by: `test/authStore.test.js`: A then B then A (B gets nothing of A's, nothing of A's is pushed; A's edits made after sign-out come back and beat an older server value, an older one loses to a newer server value); unowned lists, folders and rankings added to an account that has some; delete synced copy then B, then A; legacy with `signed-in-as`, with one flag, with several (aside `unknown`, warning, nothing sent), with none; a refused write at step 1 and at step 2 (blob byte-identical, no push, no note claimed, signed out); a throw after each step then a replay (nothing lost, richer copy kept); an empty blob; notes of both people untouched.
2. **A tab left open under another account** (C365): `prefs.ts` keeps the owner this page loaded with. Once the blob names another one (checked synchronously on each write and push, and on the `storage` event), an account-pref write or push is refused and the page reloads once; a note write still goes through, since its key names its owner, and an open note draft is saved before the reload. No owner → X isn't a mismatch: the page follows. Proven by: `test/prefs.test.js` (write refused, pending push dropped, note kept, null → X keeps writing, one reload); an e2e with two pages in one context in `e2e/share-sync.spec.ts`.
3. **The server refuses another account's push** (C365): `PUT /api/me/prefs/:key` takes `{ value, updatedAt, steamid }`; 403 when `steamid` isn't the session's, 400 when absent (a page on older code keeps its edit locally and pushes it after a reload). The client, on 403, drops its pending pushes and stops syncing until the next check, without the expired-session notice. Proven by: `test/server.test.js` (match, mismatch, absent, nothing stored); `test/prefs.test.js` (403 stops, no notice).
4. **The line on Home** (C365): a device-only localStorage flag written by a swap that set aside at least one list, folder or ranking, cleared by × or by a swap that set none aside; the unknown case shows the first sentence only. Proven by: e2e in `share-sync.spec.ts` (shown after the reload, both wordings, gone after × and a reload; not shown when the other account had no list).
5. **Edits made while a sign-in merges** (C342): after the merge's pushes, push every account pref or own note written meanwhile (newer than what was merged), then set the signed-in account; replaces the second `claimUnownedNotes` push loop if it covers it. Proven by: `test/authStore.test.js`: a reader writing `recentAccounts` during a held push reaches the server.
6. **Retry a 429** (C168): `pushPrefToServer` answered 429 reschedules the key's push in 60 s (from current storage, so the newest value; one timer per key); dropped when the account changes or the session ends; a 413 or other refusal isn't retried. Works for a push of the sign-in merge too. Proven by: `test/prefs.test.js` with a fake clock: retried once at 60 s with the newest value, 413 not, account change cancels, repeated 429 retries each minute.
7. **The ★ on a first sign-in** (U277): the backlog's direction has the server mark a fresh sign-in; the owner makes that needless, as the only sign-in that may change the ★ is the one claiming unowned prefs. In that merge, a local ★ without X among its members is dropped when the account has no synced ★; `autoPopulateAccountFromLogin` then stars X. Proven by: `test/authStore.test.js`: friend ★ replaced; a Family holding X kept; the account's own ★ adopted; same account signing in again keeps a friend ★; the resolve failing leaves it unset and the next load sets it.
8. **Sign-in not configured** (U243): the account chip shows why instead of the link only when `/api/health` answers `signInConfigured: false`; on failure or while unknown, the link stays. One helper for "answered no", reused by item 9; the note editor's own rule stays. Proven by: e2e in the chip's spec: false → text, 500 → link, true → link.
9. **Where lists live** (U273): under Your lists on Home, the two texts, shown while a live list or a non-empty ranking exists, `/api/me` answered "nobody", the session isn't expired and sign-in isn't known to be unconfigured; dismissal in its own device-only localStorage key. "After a sign-out" = the blob has an owner, or several legacy flags. Sign in with Steam is a link to the login. Proven by: e2e: each text, no list, deleted lists only, expired, unconfigured, `/api/me` failing, signed in, × then reload.
10. **Docs**: lists-and-accounts.md (Sync, Sign-in, Storage schema), architecture.md's route table, features.md, frontend.md's module map, journeys.md where a ◇ names an item; backlog lines removed with their items. Proven by: `npm run check`.

11. **Review amendments**, which win over the text above. Proven by: the tests each names, in the files of the item it amends.
    - After any blob write that changes what is on screen (a swap always, U1, F1), `signed-in-as` = X is written and the page reloads at once, before any push or note claim: the next load's merge (owner X) does both. Test: B with an empty account: one reload, no PUT before it.
    - Without a reload: claim notes, compute the pushes (claimed notes included), `setSignedInSteamid(X)`, then await them: a write made meanwhile pushes itself, so no catch-up loop (F5, item 5). Test: a reader's write and a note during a held push both reach the server.
    - The owner is read before `/api/me` is asked; another one when it answers: change nothing, reload (F2). Test: owner changed while the answer is held.
    - `DELETE /api/me` takes `{ steamid }` too: 403 mismatch, 400 absent (F3).
    - The no-owner merge also adds the local `bundleSnapshots`, `recentAccounts` and `gameStatuses` entries the account lacks: added lists read the first two (F4).
    - 429 retries use their own timers, tagged with the steamid: neither a tab hide nor a sign-in flushes them (F6).
    - The note editor captures its owner on opening and passes it to `setNote` (F7, `gameNotes.ts:68`); `pagehide` already commits the draft (U9). Tests: expired session of A, then B signs in elsewhere; e2e with a draft open.
    - `setPref` stamps max(now, the entry's previous time + 1); on a tie the blob beats the aside copy (F8).
    - `currentUser` starts `undefined` (unknown), also after a failed check: "answered nobody" is `null` (U2). Test: `/api/me` held: no line; Sign out on Home: the second text without a reload.
    - U243 covers **Sign in again** too, keeping Stay signed out (U3).
    - Several legacy flags, signed out: no U273 line, as the promise would be false (U4); a departure to report.
    - The notice and the dismissal are device-only blob entries (U5).
    - One small component for both Home lines: under the Your lists heading, set-aside first, plain `<p>`, a Dismiss button of 24 px or more, `keepFocus` to the heading (U6). The U273 line waits for `/api/health` to settle (U7).
    - "No synced ★" means no value: a server `null` counts as none (U8).

## Out of scope

- C175 (one account notion), merging `lists` list by list between two devices, a screen listing set-aside copies, recovering `:unknown` copies.

## Dropped

- Owner in its own localStorage key: two writes, so a crash between them attributes one person's prefs to another.
- One blob per account: every reader, the storage listener and older open tabs would need the current account to know which blob to read.
- `navigator.locks` around the swap: it is synchronous, idempotent and never replaces a copy by a poorer one.

## Open questions

None for the user; reviewers may raise some.
