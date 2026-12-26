// The stored shape of a note, and what signing in does with those written while nobody had signed in on this browser.
// Apart from gameNotes.ts, which imports authStore.ts, whose merge calls this.
import { getAllPrefEntries, movePrefEntries, type PrefEntry } from './prefs.ts';

export interface StoredNote {
  text: string; // empty = deleted
  name: string;
}

export const NOTE_PREFIX = 'note:';
const UNOWNED_KEY_RE = /^note:(\d+)$/;

export const noteKey = (appid: number | string, owner: string | null): string =>
  owner ? `${NOTE_PREFIX}${owner}:${appid}` : `${NOTE_PREFIX}${appid}`;

// Moves each unowned note to `steamid`; one the account already has another text for keeps both, the account's first.
// Returns the notes moved, by their new key.
export function claimUnownedNotes(
  steamid: string,
  serverEntries: Record<string, PrefEntry>,
): Record<string, PrefEntry> {
  const local = getAllPrefEntries();
  const moves = Object.entries(local).flatMap(([from, unowned]) => {
    const appid = UNOWNED_KEY_RE.exec(from)?.[1];
    if (!appid) return [];
    const to = noteKey(appid, steamid);
    const [existing] = [local[to], serverEntries[to]].filter(Boolean).sort((a, b) => b.updatedAt - a.updatedAt);
    return [{ from, to, entry: existing ? joinNotes(existing, unowned) : unowned }];
  });
  if (!moves.length) return {};
  if (!movePrefEntries(moves)) {
    console.warn("[auth] couldn't move this browser's notes to the account; the next sign-in check tries again");
    return {};
  }
  return Object.fromEntries(moves.map(({ to, entry }) => [to, entry]));
}

// Two texts for one game, neither to be lost.
export const joinTexts = (theirs: string, ours: string): string => [theirs, ours].filter(Boolean).join('\n\n');

function joinNotes(existing: PrefEntry, unowned: PrefEntry): PrefEntry {
  const [theirs, ours] = [existing.value as StoredNote, unowned.value as StoredNote];
  if (theirs.text === ours.text) return existing;
  return {
    value: { text: joinTexts(theirs.text, ours.text), name: ours.name },
    // Newer than the account's whatever this clock says, or the merge would adopt that one over it.
    updatedAt: Math.max(Date.now(), existing.updatedAt + 1),
  };
}
