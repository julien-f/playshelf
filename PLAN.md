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
- One pref key per game, `note:<appid>` = `{ text, name, by? }`; a deletion is stored as an empty text, not a missing key (sync would bring it back). prefs.ts needs a tracked read by prefix, notified by setPref, adoption and other tabs. Debounced push. The key pattern goes in `syncedPrefKeys.ts` and `lib/auth.js`; the server also refuses a note value over a sane size.
- **Owner**: `by` is the steamid signed in on this browser when written (absent when signed out); an unowned note takes the owner at its first push. A note, or deletion, of another steamid counts as absent in the merge and in reads while someone else is signed in: never shown, never pushed to their account, never winning over their own.
- **First sync of a device**: for `note:` keys the newer wins, instead of the server always.
- Proven by: unit tests in `test/` for each rule above, the shared browser first (A writes, signs out, B signs in: nothing of A's is pushed, B sees none, A finds theirs again), and the server's key check.

## Step C: note in the panel and the tables (on `game-notes`, after merging A)

- Panel, any game, whoever's library is on screen: a **My note** card. No note: one quiet **Add a note** button. A note: its full text, always shown, with Edit. Editing: a labelled textarea; saved on blur and on Ctrl+Enter, Esc cancels without closing the panel; the panel's and lightbox's keys don't fire while typing; a pending edit is saved when the panel moves to another game or closes.
- Signed out, under the editor: the note is kept in this browser only, with Sign in with Steam when the instance offers it; signed in: that it syncs and the instance's admin can read it.
- A hidden-by-default **My note** column on the same tables as My lists (text, searchable, not groupable, filterable if the table's text filter allows), and a small note icon after the name, titled with the note's text, that follows edits live.
- Text is rendered as text, never HTML. The presentation window never receives it.
- Proven by: e2e in `panel.spec.ts` (add, edit, delete, reload, Esc, keys while typing, friend's library, game in no list), a11y check.

## Step D: Games with notes list (lane `game-notes-list`, from B)

- System list **Games with notes** at `/lists/notes`: every game with a note, newest note first, names shown before details load; the note column shown by default there. An Explore card on Home, only once there is a note. Adding or deleting a note while it is open updates the rows at least on the next load; a deleted one drops without breaking the panel.
- Empty: says how to add one. Not a combine source, not shareable, not rankable (out of scope); its rows can still be selected and added to a list.
- Proven by: e2e in `lists.spec.ts`; unit tests where logic is pure.

## Docs, with the step that changes them

features.md, glossary.md (My lists, My note), lists-and-accounts.md (key, owner, first sync), journeys.md (a scenario; "the user's own lists" constraint reworded to cover notes), game-table.md, panel-and-lightbox.md, data.md if the size limit belongs there, frontend.md's module map. No CHANGELOG entry on the branch: the merge adds it.

## Out of scope

Ratings; Finished/Abandoned on unowned games (U313); the same cross-account upload for lists and other prefs (C365, filed here); notes as a combine source; bulk note editing.
