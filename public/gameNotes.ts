// The player's own free-text note on any game: one pref per game and owner, so people sharing a browser keep theirs
// apart (docs/dev/lists-and-accounts.md#notes).
import { createMemo, createRoot } from 'solid-js';
import { lastSignedInSteamid } from './authStore.ts';
import { NOTE_PREFIX, noteKey, type StoredNote } from './noteClaim.ts';
import { getPrefEntriesByPrefix, removePref, setPref } from './prefs.ts';

export const NOTE_MAX_LENGTH = 1000;

export interface GameNote {
  appid: number;
  name: string;
  text: string;
  updatedAt: number;
}

const KEY_RE = /^note:(?:(\d{17}):)?(\d+)$/;

// The notes shown, by appid, newest first: one copy per change, not per row. With an owner, theirs only;
// with none, everyone's on this browser, the newest per game.
const shownNotes = createRoot(() =>
  createMemo(() => {
    const owner = lastSignedInSteamid();
    const shown = new Map<number, { note: GameNote; owner: string | null }>();
    const entries = Object.entries(getPrefEntriesByPrefix(NOTE_PREFIX)).sort(
      ([, a], [, b]) => b.updatedAt - a.updatedAt,
    );
    for (const [key, { value, updatedAt }] of entries) {
      const [, keyOwner = null, id] = KEY_RE.exec(key) ?? [];
      const { text, name } = value as StoredNote;
      const appid = Number(id);
      if (!id || !text || (owner && keyOwner !== owner) || shown.has(appid)) continue;
      shown.set(appid, { note: { appid, name, text, updatedAt }, owner: keyOwner });
    }
    return shown;
  }),
);

export function getNote(appid: number): GameNote | null {
  return shownNotes().get(appid)?.note ?? null;
}

export function notedGames(): GameNote[] {
  return [...shownNotes().values()].map(({ note }) => note);
}

// As the table's search compares (data-table-core's normalizeForSearch, which it doesn't export publicly).
const searchable = (text: string): string =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

// Whether a table search matches a note: it may quote one, so Share layout leaves it out.
export function searchFindsNote(query: string | undefined): boolean {
  const wanted = searchable(query?.trim() ?? '');
  return !!wanted && notedGames().some(({ text }) => searchable(text).includes(wanted));
}

// An empty text deletes the note. Returns whether the change is stored on this device.
export function setNote(appid: number, text: string, name: string): boolean {
  const shown = shownNotes().get(appid);
  const current = shown?.note.text ?? '';
  // A claimed note that joined two texts may be longer: editing it doesn't cut it.
  const next = text.trim().slice(0, Math.max(NOTE_MAX_LENGTH, current.length)).trimEnd();
  if (next === current) return true;
  // Editing a note shown while nobody is signed in leaves it its owner's.
  const owner = shown ? shown.owner : lastSignedInSteamid();
  const key = noteKey(appid, owner);
  // Unowned, nothing on a server can bring it back, and an empty text could erase an account's note.
  if (!next && !owner) return removePref(key);
  return setPref(key, { text: next, name } satisfies StoredNote);
}
