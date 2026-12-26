export type ListKind =
  'owned' | 'wishlist' | 'bundle' | 'recent' | 'user' | 'shared' | 'creator' | 'game-pass' | 'notes';

// Each kind's own layout when it has no saved view or list of its own: its pref key, and what Save calls it.
export const KIND_LAYOUTS: Record<ListKind, { prefKey: string; name: string }> = {
  owned: { prefKey: 'ownedListView', name: 'Owned' },
  wishlist: { prefKey: 'wishlistListView', name: 'Wishlist' },
  bundle: { prefKey: 'bundleListView', name: 'bundle' },
  recent: { prefKey: 'recentListView', name: 'Recently Looked Up' },
  // One for every shared link: it has no stored list to hang a view on, and its own view is what Share layout is for.
  shared: { prefKey: 'sharedListView', name: 'shared list' },
  creator: { prefKey: 'creatorListView', name: 'developer and publisher list' },
  'game-pass': { prefKey: 'gamePassListView', name: 'Game Pass' },
  notes: { prefKey: 'notesListView', name: 'Games with notes' },
  user: { prefKey: 'ownedListView', name: 'list' }, // unreached: a user list's layout lives on the list
};
// Every comparison's: a shared link over players' Owned alone. Its draft is per comparison (storedLayout).
export const COMPARISON_LAYOUT = { prefKey: 'compareListView', name: 'comparison' };
// Pick-and-mix bundles share their own layout: grouped and sorted for picking, not by tier.
export const PICK_BUNDLE_LAYOUT = { prefKey: 'pickBundleListView', name: 'pick & mix bundle' };

// The user's own columns, by key, with their labels: a Share layout link never carries them.
export const PERSONAL_COLUMNS: Readonly<Record<string, string>> = { myLists: 'My lists', note: 'My note' };

// Every list kind's layout key plus the /bundles picker's (BundlesBrowseRoute.tsx's VIEW_PREF_KEY); synced
// (syncedPrefKeys.ts), written only on Save (tableViewPrefs.ts's layoutDraft).
export const TABLE_VIEW_PREF_KEYS: readonly string[] = [
  ...new Set(Object.values(KIND_LAYOUTS).map((layout) => layout.prefKey)),
  COMPARISON_LAYOUT.prefKey,
  PICK_BUNDLE_LAYOUT.prefKey,
  'bundlesBrowseView',
];
