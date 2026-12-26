# Notes and lists-as-tags on any game (branch `game-notes`)

Goal: a player annotates any game (owned, wishlisted, neither) and sees which of their lists hold it, from any table.
Decided by the user: a free-text note, synced when signed in; manual lists serve as tags; no personal rating.

## Rejected

- A separate tag system: manual lists already take any game, several per game; a second one collides with Steam's Tags.
- A personal rating: overlaps ranked lists (U230 is the better lead).
- One pref key for all notes: the newest whole key wins a sync, so a stale tab would erase notes made elsewhere.
- Export: Sync is the backup (journeys.md Y2).

## Step A: My lists column (lane `game-notes-lists`)

- A hidden-by-default multi-value **My lists** column on every game table with columns of its own (all `ListRoute` kinds, bundles included): names of the visible manual lists holding the game; filterable, groupable, sortable like Tags. Follows list edits live (ticking a list in the panel).
- A memoized appid → names index, one pref read per change, never one per row.
- **Share layout** drops what is personal from the link: filters, sort, grouping and column visibility on `myLists` and `note` (one shared constant, the `note` key listed now for step C).
- Proven by: unit tests for the index (rename, delete, soft-deleted, dynamic lists excluded) and the share stripping; e2e: tick a list in the panel, show the column, filter by it, Share layout's link names no list.

## Step B: note store and sync (on `game-notes`)

- `public/gameNotes.ts`: `getNote(appid)`, `setNote(appid, text, name)`, `notedGames()` (appid, name, text, updatedAt; newest first), all reactive. Plain text, trimmed, `NOTE_MAX_LENGTH` 1000, empty deletes.
- **One pref key per game and owner**: `note:<steamid>:<appid>` = `{ text, name }`, synced; `note:<appid>` when nobody has signed in on this browser: device-only, never pushed. The owner is in the key, not the value, so two people on one browser never overwrite each other's.
- **Owner of a new note**: the signed-in steamid, else the stored `signed-in-as` one (it survives an expired session and the time before `/api/me` answers; Sign out clears it), else none. `authStore.ts` exposes it reactively.
- **Reads**: with an owner, only their notes. With none, every note on this browser, the newest per game; editing or deleting one keeps its owner.
- **Server**: refuses a note whose owner isn't the session's steamid (403): a tab still open as A can't write into B's account. It stays local and goes up at A's next sign-in. No size limit of its own: the account's cap covers it.
- **Merge**: only the signing-in steamid's note keys; the newer wins, first sync included.
- **Claim**: the sign-in merge moves each unowned note to the owner's key, in one storage write. The account already has another text: both are kept, the account's first, past `NOTE_MAX_LENGTH` if need be. A deletion on the account doesn't erase the claimed text.
- **Deletion**: an owned note becomes an empty text (a missing key would come back at the next sync); an unowned one is removed outright, so it can't erase an account's note.
- **Pushed at once**, not debounced: written once per finished edit. With `keepalive`, for an edit saved as the tab closes.
- `setNote` returns whether the note was stored. `NOTE_MAX_LENGTH` is enforced there and in the textarea; a longer claimed note may keep its length.
- `prefs.ts`: one tracked read by prefix (notified by setPref, adoption, removal and other tabs) feeds one memo that every reader shares; no per-game signal. `SCHEMA_VERSION` stays 3.
- Proven by: unit tests in `test/` for each rule above, the shared browser first (A writes, signs out, B signs in: nothing of A's is pushed, B sees none, A finds theirs again; the same after an expired session, after a signed-out edit of A's note, and before `/api/me` answers); a server test that B's session can't store A's note.

## Step C: note in the panel and the tables (on `game-notes`, after merging A)

- Panel, any game, whoever's library is on screen: a **My note** card. No note: one quiet **Add a note** button. A note: its full text, always shown, with Edit. Editing: a labelled textarea; saved on blur and on Ctrl+Enter, Esc cancels without closing the panel; a pending edit is saved when the panel moves to another game or closes.
- One commit function for every exit, run at most once per edit, with the appid and name captured at open: nothing when cancelled or when the draft is the text the editor opened with (else an untouched editor overwrites a newer synced note). Also called on `pagehide` and on `visibilitychange` to hidden, which leaves the editor open: a merge can reload the page mid-typing. When `setNote` returns false, the editor stays open with the draft.
- Keys while typing: `panelKeyboard.ts` handles `?` before its text-entry check, so move it behind one, still working over the lightbox; the textarea's Escape calls `preventDefault`. The lightbox's own keys need nothing (it is modal).
- Signed out, under the editor: the note is kept in this browser only, with Sign in with Steam when the instance offers it; signed in: that it syncs and the instance's admin can read it.
- A hidden-by-default **My note** column on the same tables as My lists (text, searchable, not groupable, filterable if the table's text filter allows), and a small note icon after the name, titled with the note's text, that follows edits live.
- Text is rendered as text, never HTML. The presentation window never receives it.
- Proven by: e2e in `panel.spec.ts` (add, edit, delete, reload, Esc saves nothing, `?` `/` `r` `p` and arrows while typing, reload with a draft keeps it, blur without typing keeps a newer stored note, friend's library, game in no list), a11y check.

## Step D: Games with notes list (lane `game-notes-list`, from B)

- System list **Games with notes** at `/lists/notes`: every game with a note, newest note first, names shown before details load; the note column shown by default there. An Explore card on Home, only once there is a note. Adding or deleting a note while it is open updates the rows at least on the next load; a deleted one drops without breaking the panel.
- Empty: says how to add one. Not a combine source, not shareable, not rankable (out of scope); its rows can still be selected and added to a list.
- Proven by: e2e in `lists.spec.ts`; unit tests where logic is pure.

## Docs, with the step that changes them

features.md, glossary.md (My lists, My note), lists-and-accounts.md (keys, owner, claim, first sync), architecture.md (the 403), journeys.md (a scenario; "the user's own lists" constraint reworded to cover notes), game-table.md, panel-and-lightbox.md, data.md if the size limit belongs there, frontend.md's module map. No CHANGELOG entry on the branch: the merge adds it.

## Out of scope

Ratings; Finished/Abandoned on unowned games (U313); the same cross-account upload for lists and other prefs (C365, filed here); notes as a combine source; bulk note editing.
