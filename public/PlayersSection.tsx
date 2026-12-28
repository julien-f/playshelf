// A list's players: what each plays, what they have in common and what to suggest to one of them (docs/dev/taste.md).
import { createMemo, createSignal, For, on, Show, type JSX } from 'solid-js';
import { A } from '@solidjs/router';
import Gift from 'lucide-solid/icons/gift';
import Heart from 'lucide-solid/icons/heart';
import Users from 'lucide-solid/icons/users';
import { getCurrentAccount, getMyAccount } from './accountsStore.ts';
import Chip from './Chip.tsx';
import { OP_LABELS } from './combine.ts';
import type { ListPlayer } from './listLoad.ts';
import { comparisonUrl } from './listShare.ts';
import { playedMinutes, recentMinutes } from './listTable.ts';
import { listPlayers } from './playerKeys.ts';
import { archetypeOf, playStyle, storyGames, STYLE_SENTENCES } from './playerProfile.ts';
import { GameArt, PlayerAvatar, ProfileBadge, rowArt } from './PlayerProfile.tsx';
import { commonGround, suggestionsFor, topPlayedTags, TOP_TAGS, type ComparedPlayer } from './tagTaste.ts';
import type { Game, GameList } from './types.ts';
import { DEFAULT_COMPARE_OP } from './urlState.ts';
import { fmtHours, hoursFromMinutes, smoothScroll } from './utils.ts';

const PLAYER_TAGS_SHOWN = 3;
const LATELY_SHOWN = 3; // a card's Playing lately games

// A player's hours on a game, summed over a Family's members.
export const playerHours = (player: ListPlayer) => (appid: number) => {
  const minutes = playedMinutes(player.owners.get(appid));
  return minutes ? minutes / 60 : 0;
};

export function PlayersSection(props: {
  players: ListPlayer[];
  rows: Game[] | null; // once every one's details are in
  wholeLibraries: boolean; // the rows hold every player's games: profiles need them
  anyProfile: boolean; // whether a player has one, once the rows are in
  comparison: GameList | null; // its mode can be switched from here; a saved list's is changed from Edit sources
  open: boolean;
  onToggle: (open: boolean) => void;
  onChoose: (open: boolean) => void; // the viewer's own click: a toggle also fires for a default or a find in page
  game: (appid: number) => Readonly<Game> | undefined; // the list's row
  onGame: (appid: number) => void;
  isTagActive: (tag: string) => boolean;
  onTag: (tag: string) => void;
}): JSX.Element {
  const profiles = createMemo(
    on(
      () => props.wholeLibraries && props.rows,
      (rows) => {
        if (!rows) return null;
        const { players } = props;
        const cards = players.map((player) => {
          const hours = playerHours(player);
          const ofRow = (g: { appid: number }) => hours(g.appid);
          const style = playStyle(rows, ofRow);
          return {
            get label() {
              return player.label;
            },
            get avatarUrl() {
              return player.avatarUrl;
            },
            tags: topPlayedTags(rows, PLAYER_TAGS_SHOWN, ofRow).tags.map((t) => t.tag),
            style,
            archetype: archetypeOf(style, storyGames(rows, ofRow), { family: player.family }),
            lately: [...player.owners]
              .map(([appid, owners]) => ({ appid, minutes: recentMinutes(owners)! }))
              .filter((g) => g.minutes > 0 && props.game(g.appid))
              .sort((a, b) => b.minutes - a.minutes)
              .slice(0, LATELY_SHOWN),
          };
        });
        const compared = players.map((player): ComparedPlayer => ({
          owns: (appid) => player.owners.has(appid),
          hours: playerHours(player),
        }));
        return { players: cards, ground: commonGround(rows, compared), compared, rows };
      },
    ),
  );
  type Profiles = NonNullable<ReturnType<typeof profiles>>;
  // Defaults to the first player with a profile who isn't me (my ★ or current account): suggesting
  // to myself is what Taste Fit does.
  const [suggestTarget, setSuggestTarget] = createSignal<string | null>(null); // by id: another tab can change the players
  const suggestTo = () => {
    const chosen = props.players.findIndex((p) => p.id === suggestTarget());
    if (chosen >= 0) return chosen;
    const me = [getMyAccount()?.id, getCurrentAccount()?.id];
    const profiled = (i: number) => !!profiles()?.players[i].tags.length;
    const first = (ok: (i: number) => boolean) => props.players.findIndex((p, i) => ok(i) && !me.includes(p.id));
    return [first(profiled), first(() => true)].find((i) => i >= 0) ?? 0;
  };
  const suggestions = createMemo(() => {
    const shown = profiles();
    return shown && suggestionsFor(shown.rows, shown.compared, suggestTo());
  });
  // At least two players with a profile: each line then says what sets that player apart.
  const compared = ({ players }: Profiles) => players.filter((p) => p.tags.length).length >= 2;
  const sharedNote = (shared: number) => `share ${shared} of their top ${TOP_TAGS} tags`;
  function playersSummary({ players, ground }: Profiles): string {
    const shared = players.length === 2 && ground.pairs[0].shared;
    return shared === false || shared == null
      ? `Players (${players.length})`
      : `Players · ${players[0].label} & ${players[1].label} ${sharedNote(shared)}`;
  }
  function similarityNote({ players, ground }: Profiles): string | null {
    const parts = [
      ground.closest &&
        `Closest: ${players[ground.closest.a].label} & ${players[ground.closest.b].label} ${sharedNote(ground.closest.shared)}`,
      ground.oddOneOut != null && `Odd one out: ${players[ground.oddOneOut].label}`,
    ].filter((part) => !!part);
    return parts.length ? parts.join(' · ') : null;
  }
  // A game as its store art, name and caption, opening its panel.
  const gameArt = (appid: number, caption: string) => (
    <button type="button" class="players-game" onClick={() => props.onGame(appid)}>
      <GameArt art={rowArt(props.game(appid))} name={props.game(appid)?.name ?? ''} large />
      <span class="players-game-name">{props.game(appid)?.name}</span>
      <span class="players-game-caption">{caption}</span>
    </button>
  );
  const tagButton = (tag: string) => (
    <Chip
      kind="filter"
      class="chip--filter-plays"
      pressed={props.isTagActive(tag)}
      title={`Filter by ${tag}`}
      onClick={() => {
        props.onTag(tag);
        // An open Players can push the table off a phone's screen: show what the tag did.
        const toolbar = document.querySelector('.dt-toolbar');
        if (toolbar && toolbar.getBoundingClientRect().top > innerHeight / 2)
          toolbar.scrollIntoView({ block: 'start', behavior: smoothScroll() });
      }}
    >
      {tag}
    </Chip>
  );

  return (
    <Show
      when={props.wholeLibraries}
      fallback={
        <p class="list-players-switch">
          Comparing the players' tastes needs their whole libraries.
          <Show when={props.comparison}>
            {(list) => (
              <>
                {' '}
                <A class="btn" href={comparisonUrl(DEFAULT_COMPARE_OP, listPlayers(list()))}>
                  Switch to {OP_LABELS[DEFAULT_COMPARE_OP]}
                </A>
              </>
            )}
          </Show>
        </p>
      }
    >
      <Show when={!props.anyProfile && profiles()}>
        <p class="list-players-switch">Players ({props.players.length}): too few games played here for a profile</p>
      </Show>
      <Show when={props.anyProfile && profiles()}>
        {(shown) => (
          <details class="list-players" open={props.open} onToggle={(e) => props.onToggle(e.currentTarget.open)}>
            <summary onClick={() => props.onChoose(!props.open)}>{playersSummary(shown())}</summary>
            <ul class="players-cards">
              <For each={shown().players}>
                {(p, i) => (
                  <li class="players-card">
                    <div class="players-card-head">
                      <PlayerAvatar url={p.avatarUrl} label={p.label} index={i()} />
                      <div>
                        <span class="list-players-name">{p.label}</span>
                        <Show
                          when={p.archetype}
                          fallback={
                            <span class="players-card-style">
                              {p.style
                                ? STYLE_SENTENCES[p.style]
                                : p.tags.length
                                  ? ''
                                  : 'too few games played here for a profile'}
                            </span>
                          }
                        >
                          {(archetype) => (
                            <span class="players-card-style">
                              <ProfileBadge archetype={archetype()} small />
                              {archetype().name}
                            </span>
                          )}
                        </Show>
                      </div>
                    </div>
                    <Show when={p.lately.length}>
                      <div class="players-card-lately">
                        <span class="profile-label">Playing lately</span>
                        <For each={p.lately}>
                          {(g) => (
                            <button type="button" onClick={() => props.onGame(g.appid)}>
                              {props.game(g.appid)?.name} <span>{fmtHours(hoursFromMinutes(g.minutes))}</span>
                            </button>
                          )}
                        </For>
                      </div>
                    </Show>
                    <Show when={p.tags.length}>
                      <div class="players-card-tags">
                        {/* Once compared, what sets them apart: what they share is under In common. */}
                        <Show when={compared(shown())} fallback={<For each={p.tags}>{tagButton}</For>}>
                          <For
                            each={shown().ground.ownTags[i()]}
                            fallback={<span class="list-players-none">no tags of their own</span>}
                          >
                            {tagButton}
                          </For>
                        </Show>
                      </div>
                    </Show>
                  </li>
                )}
              </For>
            </ul>
            <div class="players-ground">
              <span class="profile-label">
                <Users /> In common
              </span>
              <div class="players-ground-body">
                <Show
                  when={compared(shown())}
                  fallback={<span class="list-players-none">needs two players with a profile</span>}
                >
                  <span class="players-meter">
                    <span class="players-dots" aria-hidden="true">
                      <For each={Array.from({ length: TOP_TAGS }, (_, k) => k < shown().ground.sharedCount)}>
                        {(on) => <i classList={{ on }} />}
                      </For>
                    </span>
                    {shown().players.length === 2
                      ? `${shown().ground.sharedCount} of their top ${TOP_TAGS} tags`
                      : `${shown().ground.sharedCount} ${shown().ground.sharedCount === 1 ? 'tag' : 'tags'} in everyone's top ${TOP_TAGS}`}
                  </span>
                  <span class="players-card-tags">
                    <For each={shown().ground.sharedTags}>{tagButton}</For>
                  </span>
                </Show>
                <Show when={similarityNote(shown())}>{(note) => <p class="players-note">{note()}</p>}</Show>
              </div>
              <span class="profile-label">
                <Heart /> {shown().players.length === 2 ? 'Both loved' : 'All loved'}
              </span>
              <div class="players-games">
                <For each={shown().ground.favourites} fallback={<span class="list-players-none">none yet</span>}>
                  {(appid) =>
                    gameArt(
                      appid,
                      shown()
                        .players.map((p, k) => `${p.label} ${fmtHours(shown().compared[k].hours(appid))}`)
                        .join(' · '),
                    )
                  }
                </For>
              </div>
              <span class="profile-label">
                <Gift /> Suggest
              </span>
              <div class="players-ground-body">
                <label class="players-suggest-to">
                  Suggest to{' '}
                  <select
                    value={suggestTo()}
                    onChange={(e) => setSuggestTarget(props.players[Number(e.currentTarget.value)].id)}
                  >
                    <For each={shown().players}>{(p, k) => <option value={k()}>{p.label}</option>}</For>
                  </select>
                </label>
                <div class="players-games list-players-suggestions">
                  <For
                    each={suggestions() ?? []}
                    fallback={
                      <span class="list-players-none">
                        {suggestions()
                          ? 'nothing the others played a lot fits yet'
                          : 'too few games played here for a profile'}
                      </span>
                    }
                  >
                    {(s) =>
                      gameArt(
                        s.appid,
                        `${shown().players[s.from].label} ${fmtHours(s.hours)} · ${s.owns ? 'owns it' : "doesn't own it"}`,
                      )
                    }
                  </For>
                </div>
              </div>
            </div>
          </details>
        )}
      </Show>
    </Show>
  );
}
