# Follow a table's layout saved elsewhere, and drop the reload after sign-in (U274)

Branch: `follow-table-layout`

## Problem

A table copies its stored layout when it is built, so one saved in another tab, or adopted by a sign-in's merge, waits for a reload. The merge therefore reloads the whole page (`authStore.ts`, `prefsOwner.ts`'s `takePrefs`), on every page load that finds something newer on the account.

## Items

1. **An open table follows its stored layout** (`tableViewPrefs.ts`, `layoutDraft`). `bind(follow = (apply) => apply())` also watches `stored.load()`; when its JSON differs from the one last applied or saved here, it calls `follow(apply)`, untracked. `apply`, in one `batch`: apply the stored layout (page and search kept), capture the baseline, then, if there were unsaved changes or a shared link's layout was showing, put the view that was on screen back over it. So an unedited table takes the new layout, said to screen readers (U5); an edited one keeps its own, whole, and `savedElsewhere()` turns the banner's note, on both routes, into "This layout was also saved elsewhere: Save replaces that version, Discard shows it." until Save, Discard or no difference left (U2). Own Save isn't a change from elsewhere: the watcher ignores it, a refused one too (F4). `/bundles` uses the default `follow`.
   Proven by: `test/tableViewPrefs.test.js`: unedited follows with page and search kept; edited keeps its layout, `changes()` against the new one, `savedElsewhere()`, and Discard goes to it; the same layout saved in both ends the unsaved state; a shared link's layout stays and going back lands on the new one, unchanged; own Save and a refused Save apply nothing; a declined follow is offered again at the next change; nothing after dispose. e2e `/bundles`.
2. **ListRoute's `follow`** (`ListRoute.tsx`, `bindLayout`). Goes through `switchLayout` (Tag Match stays beside Name) with New, Free now, Show only these and a pressed tier turned off before and on again after, a Similarity sort re-applied with `syncLeadColumn`; then "Selected only", the page (last: filters reset it), scroll and focus are given back (F2, U4: `scrollPositions`, `tableFocus`). A followed tag filter doesn't make Tag Match the first sort over the saved one (F3: `leadSortArmed` off until the deferred effect has run). Declines when the table's rows are about to be replaced: a saved list whose `listDefinition` differs from `shownDefinition` (a formula edit remaps per-player keys along with the layout), or `storedLayout().id` no longer the bound one; the rebuild reads the stored layout itself.
   Proven by: e2e in `lists.spec.ts`: Owned follows another tab's Save, selection and a pressed New kept, focus on a row kept; an edited one keeps its sort under the banner's note; a followed tag filter with a Name sort keeps Name first; a saved list's own `tableView` followed (the existing "new name or layout… leaves its table alone" test changes to: rows not reloaded, layout applied); the existing "moves this tab's sort on one of them" test still passes.
3. **A saved view (`?view=`) follows too.** Its store reads `getListView(kind, id)` instead of an untracked memo, and the rebind effect runs on the view coming or going, not only on `?view=`. Deleted elsewhere: an unedited table shows the whole list's layout, as its note says; an edited one stays, without Save or Discard, under "This view was deleted elsewhere. Your unsaved changes are still on the table: New view keeps them." (U1, F5).
   Proven by: e2e: a view saved in another tab applies; deleted there, unedited then edited; a `?view=` link opened before the merge brings the view ends on it, without a reload.
4. **A sign-in's merge reloads only a page that copied what it changed** (`prefsOwner.ts`'s `takePrefs`, `prefs.ts`'s `copiesPrefs` registry). Reload kept: another account's prefs swapped in; the first sign-in on a browser (once; the owner, notes and lists change hands: S1, S3); a changed key the open route declared it copies. Otherwise the merge goes on in the same page: notes claimed, newer local keys pushed, the account filled.
   Proven by: `test/authStore.test.js`: an ongoing merge changing a layout or the region doesn't reload, pushes a newer local key in the same load, fills nothing twice; the first sign-in and a declared key still reload with nothing sent before; an edit made while the pushes are held goes up; a push answering 401 keeps the adopted values and signs out. `test/prefsOwner.test.js`: a swap still reloads.
5. **Routes declare what they copy at load**: a saved or shared list `lists`, `recentGames`, `ranking:`; Recently looked up `recentGames`; Games with notes `note:`; every list kind but Owned and Wishlist `myAccount` and `currentAccount` (Taste Fit's account); the rank screen `lists`, `recentGames`, `ranking:`. Withdrawn on leaving. Home, Owned, Wishlist, `/bundles`, `/search` read theirs live.
   Proven by: e2e with `/api/me` gated until the rows show and a marker on `window`: Owned takes the account's layout and lists with no reload; an open saved list renamed on the account reloads and shows it, after leaving it for Owned it no longer does.
6. **Docs**: `lists-and-accounts.md` (Sync, Two open tabs), `game-table.md` (Layouts, Saved views), `frontend.md` where it mentions either, `journeys.md`'s ◇, U274 removed from `improvements.md`; comments and e2e saying an adoption reloads (S7); CHANGELOG at the merge.
   Proven by: `npm run check`.

## Dropped

- Merging an edited table's parts one by one with the new layout (columns from there, sort from here): a reload restores the draft whole, and the banner's list of differences would stop meaning "what Save writes".
- Making every page follow the merge in place (this plan's first version of 5): saved lists, notes, Recently looked up and the rank screen each need their own follow path, with ways to overwrite the account's ranking or show another person's notes (S2, S3, S4, F1, F6), for a reload that happens at most once per page load.
- Remounting the route after a merge: closes the panel, loses scroll and typing, reloads kinds that copied nothing.
- Making another tab's lookups, notes and rankings reload an open list too: outside the item, and each ranking answer would cost a library search.

## Open questions

None. An unedited comparison follows a layout saved from another one: they share it, and reopening shows the same.
