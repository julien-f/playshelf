// The stored shape of a note, and what signing in does with those written while nobody had signed in on this browser.
// Apart from gameNotes.ts, which imports authStore.ts, whose merge calls this.
import { batch } from 'solid-js';
import { getAllPrefEntries, movePrefEntry, type PrefEntry } from './prefs.ts';

export interface StoredNote {
  text: string; // empty = deleted
  name: string;
}

export const NOTE_PREFIX = 'note:';
const UNOWNED_KEY_RE = /^note:(\d+)$/;

export const noteKey = (appid: number | string, owner: string | null): string =>
  owner ? `${NOTE_PREFIX}${owner}:${appid}` : `${NOTE_PREFIX}${appid}`;

// Moves each unowned note to `steamid`; one the account already has another text for keeps both, the account's first.
export function claimUnownedNotes(steamid: string, serverEntries: Record<string, PrefEntry>): void {
  const local = getAllPrefEntries();
  batch(() => {
    for (const [from, unowned] of Object.entries(local)) {
      const appid = UNOWNED_KEY_RE.exec(from)?.[1];
      if (!appid) continue;
      const to = noteKey(appid, steamid);
      const [existing] = [local[to], serverEntries[to]].filter(Boolean).sort((a, b) => b.updatedAt - a.updatedAt);
      if (!movePrefEntry(from, to, existing ? joinNotes(existing, unowned) : unowned)) {
        console.warn(`[auth] couldn't move "${from}" to the account; the next sign-in check tries again`);
      }
    }
  });
}

function joinNotes(existing: PrefEntry, unowned: PrefEntry): PrefEntry {
  const [theirs, ours] = [existing.value as StoredNote, unowned.value as StoredNote];
  if (theirs.text === ours.text) return existing;
  return {
    value: { text: [theirs.text, ours.text].filter(Boolean).join('\n\n'), name: ours.name },
    // Newer than the account's whatever this clock says, or the merge would adopt that one over it.
    updatedAt: Math.max(Date.now(), existing.updatedAt + 1),
  };
}
