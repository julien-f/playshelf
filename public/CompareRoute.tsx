// /lists/compare — the way into a comparison: who to compare, then on to its list (listShare.ts's
// comparisonUrl). Its `?u=` players are resolved here, and those that can't be read are reported.
import { createEffect, createSignal, For, onCleanup, Show, untrack, type JSX } from 'solid-js';
import { useLocation, useNavigate, A } from '@solidjs/router';
import TriangleAlert from 'lucide-solid/icons/triangle-exclamation-point';
import { ComparePlayersForm } from './ComparePlayersForm.tsx';
import { ListHero } from './ListHero.tsx';
import { declareCopiedPrefs } from './prefs.ts';
import { SteamPrivacyLink } from './SteamPrivacyLink.tsx';
import { resolveAccountSlot } from './accountData.ts';
import { accountDisplayLabel, getMyAccount } from './accountsStore.ts';
import { isCombineOp } from './combine.ts';
import { slotKey } from './compareSlots.ts';
import { comparisonUrl } from './listShare.ts';
import { useBaseTitle } from './pageTitle.ts';
import { searchesPerMinute } from './searchLimit.ts';
import { createStaleGuard } from './staleGuard.ts';
import { compareUrl, DEFAULT_COMPARE_OP, parseUrlState } from './urlState.ts';
import { ApiError } from './utils.ts';
import type { CombineOp } from './types.ts';

// How a comparison's list (ListRoute.tsx) sends its players back here.
export interface CompareState {
  edit?: boolean; // Edit players: show the form rather than go on to the list
  inOrder?: boolean; // its players couldn't all be read: keep its order, which a Subtract's meaning hangs on
}

interface Failure {
  identifiers: string[];
  label: string; // the player's name once known (a private profile), else as typed
  message: string;
  isPrivate: boolean;
}

export default function CompareRoute(): JSX.Element {
  const navigate = useNavigate();
  const location = useLocation<CompareState>();
  const slots = () => parseUrlState(location.search).slots;
  const op = (): CombineOp => {
    const raw = new URLSearchParams(location.search).get('op') ?? '';
    return isCombineOp(raw) ? raw : DEFAULT_COMPARE_OP;
  };
  const [title, setTitle] = createSignal('');
  const [resolving, setResolving] = createSignal(false);
  const [twice, setTwice] = createSignal('');
  const [tooMany, setTooMany] = createSignal(0); // players, past what the server resolves in a minute
  const [failures, setFailures] = createSignal<Failure[]>([]);
  const [editing, setEditing] = createSignal(false);
  useBaseTitle(title);

  const guard = createStaleGuard();
  onCleanup(() => guard.next());
  createEffect(() => {
    void location.search;
    void location.state;
    untrack(() => void goToList());
  });

  async function goToList(): Promise<void> {
    const gen = guard.next();
    const wanted = slots();
    const { edit = false, inOrder = false } = location.state ?? {};
    const distinct = new Map(wanted.map((identifiers) => [slotKey(identifiers), identifiers]));
    const refused = distinct.size > searchesPerMinute() && !edit;
    const resolves = wanted.length >= 2 && !edit && !refused;
    setFailures([]);
    setTwice('');
    setTooMany(refused ? distinct.size : 0);
    setEditing(edit);
    setResolving(resolves);
    setTitle(resolves ? wanted.map((slot) => slot.join(' + ')).join(' vs. ') : 'Compare libraries');
    if (!resolves) return;

    const searches = new Map([...distinct].map(([key, identifiers]) => [key, resolveAccountSlot(identifiers)]));
    const settled = await Promise.allSettled(wanted.map((identifiers) => searches.get(slotKey(identifiers))!));
    if (guard.isStale(gen)) return; // other players, or another page
    setResolving(false);

    const failed: Failure[] = [];
    const names = settled.map((r, i) => {
      if (r.status === 'fulfilled') return accountDisplayLabel(r.value);
      const accounts = r.reason instanceof ApiError ? r.reason.accounts : undefined;
      // A Family slot keeps its typed label: the message names the member.
      const named = wanted[i].length === 1 && accounts?.length === 1 ? accounts[0].name : undefined;
      const label = named ?? wanted[i].join(' + ');
      failed.push({ identifiers: wanted[i], label, message: (r.reason as Error).message, isPrivate: !!accounts });
      return label;
    });
    if (failed.length) {
      setTitle(names.join(' vs. '));
      setFailures(failed);
      return;
    }

    const accounts = settled.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    // The same player twice compares nothing; said rather than shown as a one-player "comparison".
    const repeated = accounts.find((a, i) => accounts.findIndex((b) => b.id === a.id) !== i);
    if (repeated) {
      setTitle('Compare libraries');
      setTwice(accountDisplayLabel(repeated));
      setEditing(true);
      return;
    }
    // My ★ account first, the others by id: the same players typed in another order are the same comparison.
    const myId = getMyAccount()?.id;
    const ids = accounts.map((a) => a.id);
    if (!inOrder) ids.sort((a, b) => Number(b === myId) - Number(a === myId) || (a < b ? -1 : 1));
    navigate(comparisonUrl(op(), ids, location.search), { replace: true });
  }

  const canEdit = () => slots().length >= 2 && !resolving() && !tooMany();
  const others = () => {
    const failed = new Set(failures().map((f) => f.identifiers.join(',')));
    return slots().filter((slot) => !failed.has(slot.join(',')));
  };
  // Opened from a comparison's Edit players: back to it.
  onCleanup(declareCopiedPrefs((key) => key === 'myAccount')); // the form's first player
  const cancel = () => (location.state?.edit ? navigate(-1) : setEditing(false));

  return (
    <div class="list-route">
      <ListHero
        title={title()}
        secondaryActions={canEdit()}
        actions={
          <Show when={canEdit()}>
            <button type="button" class="btn hero-secondary" onClick={() => (editing() ? cancel() : setEditing(true))}>
              {editing() ? 'Cancel' : 'Edit players'}
            </button>
          </Show>
        }
      />
      <Show when={failures().length > 0 && !editing()}>
        <div class="compare-failures" role="alert">
          <For each={failures()}>
            {(f) => (
              <p>
                <TriangleAlert /> <strong>{f.label}</strong> — {f.message}
                <Show when={f.isPrivate}>
                  {' '}
                  <SteamPrivacyLink />
                </Show>
              </p>
            )}
          </For>
          <div class="compare-failures-actions">
            <Show when={others().length >= 2}>
              <A class="btn btn-primary" href={compareUrl(others(), op())} state={location.state ?? undefined}>
                Compare the other {others().length}
              </A>
            </Show>
            <button type="button" class="btn" onClick={() => setEditing(true)}>
              Edit players
            </button>
          </div>
        </div>
      </Show>
      <Show when={tooMany()}>
        <div class="compare-failures" role="alert">
          <p>
            <TriangleAlert /> This comparison has {tooMany()} players, but only {searchesPerMinute()} can be loaded per
            minute. Remove at least {tooMany() - searchesPerMinute()} below, then press Compare.
          </p>
        </div>
      </Show>
      {/* Keyed: `initialSlots` only seeds the form's own draft, so other players need another form. */}
      <Show keyed when={(slots().length < 2 || editing() || tooMany()) && `?${location.search}`}>
        <ComparePlayersForm
          initialSlots={slots()}
          invalid={failures().flatMap((f) => f.identifiers)}
          submitLabel={slots().length < 2 ? 'Compare libraries' : 'Compare'}
          onCancel={editing() ? cancel : undefined}
          onSubmit={(players) => {
            setEditing(false);
            // From a comparison's Edit players, in place: Back then returns to that comparison.
            navigate(compareUrl(players, op()), {
              replace: !!location.state?.edit,
              state: { inOrder: location.state?.inOrder } satisfies CompareState,
            });
          }}
        />
      </Show>
      <div class="list-status">
        <Show when={resolving()}>
          <span>Resolving accounts…</span>
        </Show>
        <Show when={twice()}>
          <span>{twice()} is in two player boxes — compare two different players.</span>
        </Show>
      </div>
    </div>
  );
}
