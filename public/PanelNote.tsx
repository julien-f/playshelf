// The player's own note on the open game (gameNotes.ts), whoever's library is on screen: its text, or its editor.
import { createResource, createSignal, onCleanup, onMount, Show, untrack, type JSX } from 'solid-js';
import StickyNote from 'lucide-solid/icons/sticky-note';
import { announce } from './announce.ts';
import { isSessionExpired, lastSignedInSteamid } from './authStore.ts';
import { getNote, NOTE_MAX_LENGTH, noteOwner, noteTextOf, setNote } from './gameNotes.ts';
import { joinTexts } from './noteClaim.ts';
import { isSignInConfigured } from './panelData.ts';
import type { ReadonlyGame } from './types.ts';

const TITLE_ID = 'panel-note-title';
const HINT_ID = 'panel-note-hint';
const COUNT_FROM = 100; // characters left under which the count shows

// Where the note is kept, and who can read it.
function NoteHint(): JSX.Element {
  const [signInOffered] = createResource(isSignInConfigured);
  const signIn = (label: string, then: string) => (
    <Show when={signInOffered()}>
      {' '}
      <a href="/auth/steam/login" rel="external">
        {label}
      </a>{' '}
      {then}
    </Show>
  );
  return (
    <p class="panel-note-hint" id={HINT_ID}>
      <Show
        when={lastSignedInSteamid()}
        fallback={<>Kept in this browser only. {signIn('Sign in with Steam', 'to sync it.')}</>}
      >
        <Show when={isSessionExpired()} fallback="Syncs with your Steam account; whoever runs this server can read it.">
          Kept in this browser: your Steam sign-in expired. {signIn('Sign in again', 'to sync it.')}
        </Show>
      </Show>
    </p>
  );
}

function NoteEditor(props: { game: ReadonlyGame; onClose: (refocus: boolean) => void }): JSX.Element {
  // The game it was opened on, whatever the panel shows by the time it saves.
  const game = untrack(() => props.game);
  // Whose note this is, whoever another tab signs in meanwhile; nobody's yet: the account that claims it.
  const openedBy = untrack(() => noteOwner(game.appid));
  const owner = () => openedBy ?? noteOwner(game.appid);
  const inStorage = () => untrack(() => noteTextOf(game.appid, owner()));
  const save = (text: string, limit: number) => untrack(() => setNote(game.appid, text, game.name, limit, owner()));
  let opened = inStorage(); // what Cancel puts back
  let stored = opened; // what this edit last left in storage
  const [draft, setDraft] = createSignal(opened);
  const [maxLength, setMaxLength] = createSignal(Math.max(NOTE_MAX_LENGTH, opened.length));
  const left = () => maxLength() - draft().length;
  let done = false;
  let pressed = false;
  let leaving = false;
  let form!: HTMLFormElement;
  let field!: HTMLTextAreaElement;

  // Every exit's save. Nothing typed writes nothing, or an untouched editor would overwrite a newer synced note.
  // False: not stored (prefs.ts's banner says so), so the draft must stay on screen.
  const commit = (): boolean => {
    const typed = untrack(draft).trim();
    if (done || typed === stored) return true;
    // Changed under the editor (a sign-in merge, another tab), so never seen here: kept, before the draft.
    const current = inStorage();
    const changed = current !== stored && current !== typed;
    const text = changed ? joinTexts(current, typed) : typed;
    const limit = Math.max(untrack(maxLength), text.length);
    if (!save(text, limit)) return false;
    stored = text;
    if (changed) {
      opened = current;
      setMaxLength(limit);
      setDraft(text);
    }
    return true;
  };
  const finish = (refocus: boolean) => {
    if (done || !commit()) return;
    done = true;
    if (stored !== opened) announce(stored ? 'Note saved.' : 'Note deleted.');
    props.onClose(refocus);
  };
  const cancel = () => {
    // A draft saved while the page was hidden is taken back, unless another device's note replaced it.
    if (stored !== opened && inStorage() === stored) save(opened, untrack(maxLength));
    done = true;
    props.onClose(true);
  };

  const onFocusOut = (e: FocusEvent) => {
    if (done || form.contains(e.relatedTarget as Node | null)) return;
    if (!document.hasFocus())
      commit(); // another window took the focus: still editing
    else if (pressed)
      leaving = commit(); // closing now would move what is being clicked from under the pointer
    else finish(false);
  };
  // The mouse events, which a tap sends too: its focus moves on mousedown, after pointerup.
  const onPress = () => (pressed = true);
  const onRelease = () => {
    pressed = false;
    if (leaving) setTimeout(() => finish(false)); // after the click
    leaving = false;
  };
  const onHidden = () => document.visibilityState === 'hidden' && commit();

  onMount(() => {
    field.focus();
    field.setSelectionRange(opened.length, opened.length);
    document.addEventListener('mousedown', onPress, true);
    document.addEventListener('mouseup', onRelease, true);
    document.addEventListener('pointercancel', onRelease, true); // a press turned into a drag
    // A sign-in merge can reload the page mid-typing.
    window.addEventListener('pagehide', commit);
    document.addEventListener('visibilitychange', onHidden);
  });
  onCleanup(() => {
    commit(); // the panel closed or moved to another game
    done = true;
    document.removeEventListener('mousedown', onPress, true);
    document.removeEventListener('mouseup', onRelease, true);
    document.removeEventListener('pointercancel', onRelease, true);
    window.removeEventListener('pagehide', commit);
    document.removeEventListener('visibilitychange', onHidden);
  });

  return (
    <form
      class="panel-note-form"
      ref={form}
      onSubmit={(e) => {
        e.preventDefault();
        finish(true);
      }}
      // Pressing a button or the hint keeps the focus in the field.
      onMouseDown={(e) => e.target !== field && e.preventDefault()}
      on:focusout={onFocusOut}
      on:keydown={(e) => {
        if (e.isComposing) return;
        if (e.key === 'Escape') {
          e.preventDefault(); // or panelKeyboard.ts closes the panel
          cancel();
        } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          finish(true);
        }
      }}
    >
      <textarea
        class="panel-note-field"
        ref={field}
        aria-labelledby={TITLE_ID}
        aria-describedby={HINT_ID}
        maxLength={maxLength()}
        rows={3}
        value={draft()}
        onInput={(e) => setDraft(e.currentTarget.value)}
      />
      <div class="panel-note-actions">
        <button type="submit" class="btn" title="Save (Ctrl+Enter)">
          {opened && !draft().trim() ? 'Delete note' : 'Save'}
        </button>
        <button type="button" class="btn--text btn--text-note" title="Cancel (Esc)" onClick={cancel}>
          Cancel
        </button>
        <Show when={left() < COUNT_FROM}>
          <span class="panel-note-count">
            {left()} character{left() === 1 ? '' : 's'} left
          </span>
        </Show>
      </div>
      <NoteHint />
    </form>
  );
}

export function NoteCard(props: { game: ReadonlyGame }): JSX.Element {
  const [editing, setEditing] = createSignal(false);
  const text = () => getNote(props.game.appid)?.text;
  let card!: HTMLDivElement;
  const close = (refocus: boolean) => {
    setEditing(false);
    if (refocus) card.querySelector('button')?.focus();
  };
  return (
    <div class="panel-note" ref={card}>
      <Show
        when={editing() || text()}
        fallback={
          <button type="button" class="btn--text btn--text-note" onClick={() => setEditing(true)}>
            <StickyNote /> Add a note
          </button>
        }
      >
        <section class="panel-card panel-note-card" aria-labelledby={TITLE_ID}>
          <div class="panel-note-top">
            <StickyNote class="panel-card-icon" />
            <h3 class="panel-card-title" id={TITLE_ID}>
              My note
            </h3>
            <Show when={!editing()}>
              <button
                type="button"
                class="btn--text btn--text-note"
                aria-label="Edit note"
                onClick={() => setEditing(true)}
              >
                Edit
              </button>
            </Show>
          </div>
          <Show when={editing()} fallback={<p class="panel-note-text">{text()}</p>}>
            <NoteEditor game={props.game} onClose={close} />
          </Show>
        </section>
      </Show>
    </div>
  );
}
