// Under Home's Your lists: where they are kept, once there is one to lose, and that a sign-in set someone else's aside.
import { Show, type JSX } from 'solid-js';
import X from 'lucide-solid/icons/x';
import { isSessionExpired, isSignedOut, isSignInOff } from './authStore.ts';
import { keepFocus, type FocusCandidate } from './focusHandoff.ts';
import { getLists } from './listsStore.ts';
import { getPref, setPref } from './prefs.ts';
import { dismissAsideNotice, getAsideNotice, isOwnerUnknown, prefsOwner } from './prefsOwner.ts';

const LOCAL_LISTS_DISMISSED_KEY = 'localListsNoteDismissed'; // device-only

function Note(props: { onDismiss: () => void; focusAfter: FocusCandidate; children: JSX.Element }): JSX.Element {
  return (
    <p class="list-storage-note">
      <span>{props.children}</span>
      <button
        type="button"
        class="icon-btn--ghost icon-btn--ghost-nav"
        aria-label="Dismiss"
        title="Dismiss"
        onClick={(e) => void keepFocus(e.currentTarget, props.onDismiss, props.focusAfter)}
      >
        <X />
      </button>
    </p>
  );
}

export function ListStorageNotes(props: { focusAfter: FocusCandidate }): JSX.Element {
  // Prefs of an unknown owner would be set aside, not synced, by a sign-in: nothing to promise.
  const local = () =>
    isSignedOut() &&
    !isSessionExpired() &&
    !isSignInOff() &&
    !isOwnerUnknown() &&
    !getPref(LOCAL_LISTS_DISMISSED_KEY, false) &&
    getLists().length > 0;
  const signIn = (label: string) => (
    <a href="/auth/steam/login" rel="external">
      {label}
    </a>
  );
  return (
    <>
      <Show when={getAsideNotice()}>
        {(notice) => (
          <Note onDismiss={dismissAsideNotice} focusAfter={props.focusAfter}>
            Lists from another Steam account were set aside.
            {notice() === 'returning' ? ' They come back when it signs in here.' : ''}
          </Note>
        )}
      </Show>
      <Show when={local()}>
        <Note onDismiss={() => setPref(LOCAL_LISTS_DISMISSED_KEY, true)} focusAfter={props.focusAfter}>
          <Show
            when={prefsOwner()}
            fallback={<>Your lists are kept in this browser only. {signIn('Sign in with Steam')} to sync them.</>}
          >
            Changes made since you signed out stay in this browser. {signIn('Sign in with the same Steam account')} to
            sync them.
          </Show>
        </Note>
      </Show>
    </>
  );
}
