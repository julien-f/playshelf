# Follow a table's layout saved elsewhere, and drop the reload after sign-in (U274)

Branch: `follow-table-layout`

## Problem

A table copies its stored layout when it is built, so one saved in another tab, or adopted by a sign-in's merge, waits for a reload. The merge therefore reloads the whole page (`authStore.ts`, `prefsOwner.ts`'s `takePrefs`), on every page load that finds something newer on the account.

## Items

1. **An open table follows its stored layout** (`tableViewPrefs.ts`, `layoutDraft`). `bind(follow = (apply) => apply())` also watches `stored.load()`; when its JSON differs from the one last applied or saved here, it calls `follow(apply)`. `apply`, in one `batch`: apply the stored layout (page and search kept), capture the baseline, then, if there were unsaved changes or a shared link's layout was showing, put the view that was on screen back over it. So an unedited table takes the new layout; an edited one keeps its own, whole, and the banner names what now differs. This tab's own Save is not a change from elsewhere (it sets the last-applied JSON itself). `/bundles` uses the default `follow`.
   Proven by: `test/tableViewPrefs.test.js`: unedited follows with page and search kept; edited keeps its layout, with `changes()` against the new one, and Discard goes to it; the same layout saved in both ends the unsaved state; a shared link's layout stays and going back lands on the new one, unchanged; own Save applies nothing; nothing after dispose. e2e `/bundles`.
2. **ListRoute's `follow`** (`ListRoute.tsx`, `bindLayout`). Goes through `switchLayout` (Tag Match stays beside Name) with what the page's own controls set turned off before and on again after: New, Free now, Show only these, a pressed tier, a Similarity sort. Declines (without marking the layout applied) when the table's rows are about to be replaced: a saved list whose `listDefinition` differs from `shownDefinition` (a formula edit remaps per-player keys along with the layout), or `storedLayout().id` no longer the bound one; the rebuild reads the stored layout itself.
   Proven by: e2e in `lists.spec.ts`: Owned follows another tab's Save, selection, scroll and a pressed New kept; an edited one keeps its sort under the banner; a saved list's own `tableView` followed (the existing "new name or layout… leaves its table alone" test changes to: rows not reloaded, layout applied); the existing "moves this tab's sort on one of them" test still passes.
3. **A saved view (`?view=`) follows too.** Its store reads `getListView(kind, id)` instead of an untracked memo, and the rebind effect runs on the view coming or going, not only on `?view=`: deleted elsewhere, the table shows the whole list's layout, as its note says; arriving with a sign-in's merge, the view applies.
   Proven by: e2e: a view saved in another tab applies; deleted there, the note and the whole-list layout show; a `?view=` link opened before the merge brings the view ends on it.
4. **A sign-in's merge no longer reloads** (`authStore.ts`, `prefsOwner.ts`). `takePrefs` returns `'reload'` only when it swaps one account's prefs for another's (the page still shows someone else's: unchanged). Otherwise the merge goes on in the same page: claims notes, pushes what is newer here, fills the account.
   Proven by: `test/authStore.test.js` (the `'reload'` expectations become `'synced'`, no reload, newer local keys pushed in the same load, account filled) and `test/prefsOwner.test.js` (a swap still reloads, nothing sent before).
5. **What a page copies at load follows the merge.** `replacePrefEntries` publishes the keys it changed (`prefs.ts`, `mergedKeys`, a signal). ListRoute reloads its rows (the existing follow path: kept rows, scroll, selection, panel) when they include what its kind is built from: `lists`, `recentGames` and `ranking:` for a saved or shared list, `recentGames` for Recently looked up, `note:` for Games with notes; a plain load when the list is new here or gone, so "List not found" comes and goes. RankRoute loads again on `lists`. A list's title reads the stored name, so a rename shows (in another tab too). Another tab's writes otherwise keep today's behaviour.
   Proven by: e2e with `/api/me` gated until the page shows its rows, and a marker on `window` proving no reload: a saved list gets the account's games, name and layout; a list unknown here appears; one deleted elsewhere says so; Recently looked up and Games with notes gain rows; a ranked list's ranks change; the rank screen opens a list the merge brings.
6. **Docs**: `lists-and-accounts.md` (Sync, Two open tabs), `game-table.md` (Layouts, Saved views), `frontend.md` where it mentions either, `journeys.md`'s ◇, U274 removed from `improvements.md`; CHANGELOG at the merge.
   Proven by: `npm run check`.

## Dropped

- Merging an edited table's parts one by one with the new layout (columns from there, sort from here): a reload restores the draft whole, and the banner's list of differences would stop meaning "what Save writes".
- Remounting the route after a merge: closes the panel, loses scroll and typing, reloads kinds that copied nothing.
- Making another tab's lookups, notes and rankings reload an open list too: outside the item, and each ranking answer would cost a library search.
- Keeping the reload for `lists` only: the commonest merge.

## Open questions

- Any other value copied at load that a reload refreshed and item 5 misses? Known and accepted: `ComparePlayersForm` seeds its first player from the ★ at mount (a first sign-in lands on Home, not there).
- An unedited comparison follows a comparison layout saved from another comparison's tab, since they share one: right, as a rebuild would?
