// Home's account card: what the account played over Steam's last two weeks, games it doesn't own first.
import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  Match,
  on,
  Show,
  Switch,
  type JSX,
} from 'solid-js';
import { A } from '@solidjs/router';
import { accountData, isSettled } from './accountData.ts';
import { focusLost, focusVisible, handOffFocus } from './focusHandoff.ts';
import { fmtHours, roundHours } from './utils.ts';

const SHOWN_ROWS = 5;

const hours = (minutes: number) => (roundHours(minutes / 60) ? fmtHours(minutes / 60) : 'under 0.1h');
function playedText(recentMinutes: number, totalMinutes: number): string {
  const [recent, total] = [hours(recentMinutes), hours(totalMinutes)];
  return recent === total ? recent : `${recent} · ${total} in total`;
}

export function PlayingLately(props: {
  members: string[];
  gameHref: (appid: number) => string;
  startFolded: boolean; // no row until asked
  onRetry: () => Promise<void>;
}): JSX.Element {
  const played = () => accountData('recent', props.members);
  const library = () => accountData('owned', props.members);
  const noteId = createUniqueId();
  let section: HTMLElement | undefined;
  let heading: HTMLHeadingElement | undefined;

  // Without the library, no marks: everything would read as not owned.
  const notOwned = (appid: number) => library().value?.gamesById.has(appid) === false;
  // What holds the focus as the games change, before the rows move or Retry goes: both drop it.
  let held: HTMLElement | null = null;
  const games = createMemo(() => {
    held = section?.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
    const owned = library().value?.gamesById;
    const first = (g: { appid: number }) => Number(owned?.has(g.appid) === false);
    return [...(played().value?.games ?? [])].sort((a, b) => first(b) - first(a) || b.recentMinutes - a.recentMinutes);
  });
  const restoreFocus = () => {
    if (held && focusLost()) handOffFocus(...[held, heading].map((el) => () => focusVisible(el)));
  };
  createEffect(on(games, restoreFocus, { defer: true }));
  const marked = createMemo(() => games().filter((g) => notOwned(g.appid)).length);
  const folded = createMemo(() =>
    props.startFolded ? games().length : Math.max(0, games().length - Math.max(SHOWN_ROWS, marked())),
  );
  const moreLabel = () =>
    props.startFolded
      ? `${games().length} game${games().length === 1 ? '' : 's'}${marked() ? `, ${marked()} not owned` : ''}`
      : `${folded()} more`;
  const [expanded, setExpanded] = createSignal(false);
  const shown = createMemo(() => (expanded() ? games() : games().slice(0, games().length - folded())));

  const [retrying, setRetrying] = createSignal(false);
  async function retry(): Promise<void> {
    if (retrying()) return;
    setRetrying(true);
    await props.onRetry();
    setRetrying(false);
  }

  return (
    <Switch>
      {/* The library too: marks landing later would reorder the rows. */}
      <Match when={!isSettled(played()) || (games().length > 0 && !isSettled(library()))}>
        <p class="playing-lately-note">Playing lately…</p>
      </Match>
      <Match when={played().failed || games().length > 0}>
        <section class="playing-lately" ref={section}>
          <div class="playing-lately-head">
            <h3 ref={heading} tabindex="-1">
              Playing lately
            </h3>
            <span class="playing-lately-note">last 2 weeks</span>
          </div>
          <Show
            when={!played().failed}
            fallback={
              <p class="playing-lately-failed">
                Steam didn't answer.
                <button
                  type="button"
                  class="btn"
                  aria-disabled={retrying() ? 'true' : undefined}
                  onClick={() => void retry()}
                >
                  {retrying() ? 'Retrying…' : 'Retry'}
                </button>
              </p>
            }
          >
            <Show when={shown().length > 0}>
              <ul class="playing-lately-list">
                <For each={shown()}>
                  {(g) => (
                    <li>
                      <A href={props.gameHref(g.appid)} aria-describedby={notOwned(g.appid) ? noteId : undefined}>
                        {g.name || `App ${g.appid}`}
                      </A>
                      <Show when={notOwned(g.appid)}>
                        <span class="account-not-owned">Not owned</span>
                      </Show>
                      <span class="account-count">{playedText(g.recentMinutes, g.totalMinutes)}</span>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
            <Show when={folded() > 0}>
              <button
                type="button"
                class="btn--text btn--text-note"
                aria-expanded={expanded()}
                onClick={() => setExpanded(!expanded())}
              >
                {expanded() ? 'Show fewer' : moreLabel()}
              </button>
            </Show>
            <Show when={marked() > 0 && shown().length > 0}>
              <p class="playing-lately-note" id={noteId}>
                Not owned: such as a game borrowed through Steam Family, or a demo. Steam doesn't say which.
              </p>
            </Show>
          </Show>
        </section>
      </Match>
    </Switch>
  );
}
