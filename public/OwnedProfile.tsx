import { createMemo, createSignal, For, Show, untrack, type JSX } from 'solid-js';
import BookOpen from 'lucide-solid/icons/book-open';
import Building from 'lucide-solid/icons/building';
import Play from 'lucide-solid/icons/play';
import { getStatus, STATUS_LABELS, type GameStatus } from './gameStatuses.ts';
import { creatorListPath, creatorTitle, type CreatorRole } from './creatorData.ts';
import { fmtHours, roundHours } from './utils.ts';
import Chip from './Chip.tsx';
import { focusFirst, keepFocus } from './focusHandoff.ts';
import { getEffectiveCurrentAccount, showingMyAccount } from './accountsStore.ts';
import {
  createFromTemplate,
  isPlayNextCandidate,
  PLAY_NEXT,
  PLAY_NEXT_MAX_HOURS,
  templateView,
  VIEW_TEMPLATES,
} from './listViews.ts';
import { GameArt, ProfileBadge, rowArt } from './PlayerProfile.tsx';
import {
  favouriteCreators,
  playStyle,
  storyGames,
  archetypeOf,
  STYLE_SENTENCES,
  type Creator,
  type ProfileGame,
  type StoryGames,
} from './playerProfile.ts';
import { topPlayedTags, type PlayedTag } from './tagTaste.ts';
import type { Game, SavedView } from './types.ts';
import { currentAddress, withAccountParam } from './urlState.ts';
import { viewHref } from './ViewTabs.tsx';

const pct = (weight: number) => `${Math.round(weight * 100)}%`;

// Each tag a filter button carrying its weight as a bar; the % is said, not only drawn.
function TagBars(props: {
  tags: PlayedTag[];
  isActive: (tag: string) => boolean;
  onTag: (tag: string) => void;
  detail?: (tag: PlayedTag) => JSX.Element; // under its bar, e.g. Why these?'s games
}): JSX.Element {
  return (
    <ul class="profile-bars">
      <For each={props.tags}>
        {(played, i) => (
          <li>
            <button
              type="button"
              class="profile-bar"
              classList={{ active: props.isActive(played.tag) }}
              aria-pressed={props.isActive(played.tag)}
              title={`Filter by ${played.tag}, ranked by Tag Match · ${i() === 0 ? 'the top tag' : `${pct(played.weight)} as strong as ${props.tags[0].tag}`}`}
              onClick={() => props.onTag(played.tag)}
            >
              <span class="profile-bar-name">{played.tag}</span>
              <span class="profile-bar-track">
                <span style={{ width: pct(played.weight) }} />
              </span>
              <span class="visually-hidden">{pct(played.weight)}</span>
            </button>
            {props.detail?.(played)}
          </li>
        )}
      </For>
    </ul>
  );
}

function StoryRing(props: { story: StoryGames }): JSX.Element {
  const reached = () => props.story.reached.length;
  const total = () => reached() + props.story.fellShort.length;
  const circumference = 2 * Math.PI * 19;
  return (
    <svg
      class="profile-ring"
      viewBox="0 0 48 48"
      role="img"
      aria-label={`${reached()} of ${total()} story games played for their main story's length`}
    >
      <circle class="profile-ring-track" cx="24" cy="24" r="19" />
      <circle
        class="profile-ring-arc"
        cx="24"
        cy="24"
        r="19"
        stroke-dasharray={`${(circumference * reached()) / total()} ${circumference}`}
        transform="rotate(-90 24 24)"
      />
      <text x="24" y="28" text-anchor="middle" aria-hidden="true">
        {reached()}/{total()}
      </text>
    </svg>
  );
}

interface ProfileGameInfo {
  name: string;
  art: string | null;
  hours: number;
  main: number | null; // How Long To Beat's main story, hours
  status?: GameStatus | null; // set by the player, deciding over hours
}

const STORY_GAMES_SHOWN = 5;

// A played game in Why these?'s evidence, opening its panel.
function GameChip(props: {
  appid: number;
  name: string;
  hours: number;
  art: string | null;
  onGame: (appid: number) => void;
}) {
  return (
    <Chip kind="action" class="chip--action-game" onClick={() => props.onGame(props.appid)}>
      <GameArt art={props.art} name={props.name} />
      {props.name} <span class="profile-chip-hours">{fmtHours(props.hours)}</span>
    </Chip>
  );
}

const CREATOR_GAMES_SHOWN = 3;
const CREATOR_ROLES = [
  { role: 'developer', key: 'developers', label: 'Developers' },
  { role: 'publisher', key: 'publishers', label: 'Publishers' },
] as const;

type FavouriteCreators = Record<'developers' | 'publishers', Creator[]>;

// Each studio filters the table, as the panel's pills do, beside a link to its list of games (More from's);
// Why these? adds the played games behind it.
function CreatorsTile(props: {
  creators: FavouriteCreators;
  whyOpen: boolean;
  href: (role: CreatorRole, name: string) => string;
  isActive: (role: CreatorRole, name: string) => boolean;
  onFilter: (role: CreatorRole, name: string) => void;
  game: (appid: number) => ProfileGameInfo | undefined;
  onGame: (appid: number) => void;
}): JSX.Element {
  return (
    <div class="profile-tile profile-creators">
      <span class="profile-label">
        <Building /> Favourite studios
      </span>
      <For each={CREATOR_ROLES.filter((r) => props.creators[r.key].length)}>
        {(r) => (
          <div class="profile-creators-role">
            <span class="profile-creators-label" id={`profile-creators-${r.role}`}>
              {r.label}
            </span>
            <ul aria-labelledby={`profile-creators-${r.role}`}>
              <For each={props.creators[r.key]}>
                {(creator) => (
                  <li>
                    <Chip
                      kind="filter"
                      class="chip--filter-creator"
                      pressed={props.isActive(r.role, creator.name)}
                      title={`Filter Owned by ${creator.name}`}
                      onClick={() => props.onFilter(r.role, creator.name)}
                    >
                      {creator.name}
                    </Chip>{' '}
                    <span class="profile-creator-count">{creator.appids.length} games</span>{' '}
                    <a href={props.href(r.role, creator.name)} class="profile-creator-link">
                      {creatorTitle(r.role, creator.name)} →
                    </a>
                    <Show when={props.whyOpen}>
                      <div class="profile-bar-games">
                        <For each={creator.appids.slice(0, CREATOR_GAMES_SHOWN)}>
                          {(appid) => (
                            <Show when={props.game(appid)}>
                              {(g) => <GameChip appid={appid} {...g()} onGame={props.onGame} />}
                            </Show>
                          )}
                        </For>
                        <Show when={creator.appids.length > CREATOR_GAMES_SHOWN}>
                          <span class="profile-more">+{creator.appids.length - CREATOR_GAMES_SHOWN} more</span>
                        </Show>
                      </div>
                    </Show>
                  </li>
                )}
              </For>
            </ul>
          </div>
        )}
      </For>
    </div>
  );
}

// Story games with their hours against their main story's length, reached ones then those short of it.
function StoryList(props: {
  story: StoryGames;
  game: (appid: number) => ProfileGameInfo | undefined;
  onGame: (appid: number) => void;
}): JSX.Element {
  const groups = () => [
    { label: "Reached the main story's length", appids: props.story.reached, reached: true },
    { label: 'Fell short', appids: props.story.fellShort, reached: false },
  ];
  return (
    <div class="profile-story">
      <For each={groups().filter((g) => g.appids.length)}>
        {(group) => (
          <>
            <span class="profile-label">{group.label}</span>
            <For each={group.appids.slice(0, STORY_GAMES_SHOWN)}>
              {(appid) => (
                <Show when={props.game(appid)}>
                  {(g) => (
                    <button type="button" class="profile-story-game" onClick={() => props.onGame(appid)}>
                      <span class="profile-story-name">
                        <GameArt art={g().art} name={g().name} />
                        {g().name}
                      </span>
                      <span class="profile-story-track" classList={{ reached: group.reached }}>
                        {/* No main story left (details refreshed since): an empty bar, not NaN%. */}
                        <span style={{ width: `${g().main ? Math.min(100, (100 * g().hours) / g().main!) : 0}%` }} />
                      </span>
                      <span class="profile-story-hours">
                        {g().status && `${STATUS_LABELS[g().status!]} · `}
                        {g().main ? `${roundHours(g().hours)} / ${roundHours(g().main!)} h` : fmtHours(g().hours)}
                      </span>
                    </button>
                  )}
                </Show>
              )}
            </For>
            <Show when={group.appids.length > STORY_GAMES_SHOWN}>
              <span class="profile-more">+{group.appids.length - STORY_GAMES_SHOWN} more</span>
            </Show>
          </>
        )}
      </For>
    </div>
  );
}

// Owned's profile: the archetype and the tags it plays most, beside its story and no-playtime tiles.
// Why these? opens each figure's evidence in place: games under each tag, the story games in their tile.
const PLAYS_MOSTLY_SHOWN = 6;
const BACKLOG_TITLE = 'Open Play next: these games, best Taste Fit first';

// Steam's "keep my playtime private" lists every game at 0 h, which reads like an unplayed library.
export const playtimeHidden = (rows: readonly Game[]): boolean => !!rows.length && !rows.some((g) => g.playtime);

export function OwnedProfile(props: {
  rows: Game[] | null; // once every one's details are in, so it doesn't reshuffle as they stream
  backlogShown: boolean; // the Play next view is open
  game: (appid: number) => Readonly<Game> | undefined; // the list's row
  onGame: (appid: number) => void;
  isActive: (column: string, value: string) => boolean; // in the table's filter
  onFilter: (column: string, value: string) => void;
  onViewCreated: (view: SavedView) => void;
}): JSX.Element {
  const played = createMemo(() =>
    props.rows ? topPlayedTags(props.rows, PLAYS_MOSTLY_SHOWN) : { tags: [], played: 0 },
  );
  const ownStatus = (g: { appid: number }) => (showingMyAccount() ? getStatus(g.appid) : null);
  const hours = (g: ProfileGame) => (g as Game).playtime ?? 0;
  const style = createMemo(() => props.rows && playStyle(props.rows, hours));
  const story = createMemo(() => props.rows && storyGames(props.rows, hours, ownStatus));
  // A Family's profile mixes its members: no archetype titles it.
  const archetype = createMemo(() =>
    archetypeOf(style(), story(), { family: (untrack(getEffectiveCurrentAccount)?.members.length ?? 0) > 1 }),
  );
  const creators = createMemo(() =>
    props.rows ? favouriteCreators(props.rows, hours) : { developers: [], publishers: [] },
  );
  // The games Play next lists, by its own predicate so the two agree.
  const unplayed = createMemo(() =>
    props.rows && !playtimeHidden(props.rows)
      ? props.rows.filter((g) => isPlayNextCandidate(g, ownStatus(g))).length
      : 0,
  );
  // The Play next view, or back to All games when it's open; null until the view exists.
  function backlogHref(): string | null {
    if (props.backlogShown) return viewHref(currentAddress(), null);
    const view = templateView('owned', PLAY_NEXT);
    return view ? viewHref(currentAddress(), view.id) : null;
  }
  const createBacklog = () =>
    props.onViewCreated(createFromTemplate(VIEW_TEMPLATES.find((t) => t.kind === 'owned' && t.id === PLAY_NEXT)!));
  const isTagActive = (tag: string) => props.isActive('tags', tag);
  const onTag = (tag: string) => props.onFilter('tags', tag);
  const game = (appid: number): ProfileGameInfo | undefined => {
    const row = props.game(appid);
    return (
      row && {
        name: row.name,
        art: rowArt(row),
        hours: row.playtime ?? 0,
        main: row.hltbMain ?? null,
        status: ownStatus(row),
      }
    );
  };
  const [whyOpen, setWhyOpen] = createSignal(false);
  const hasCreators = () => creators().developers.length + creators().publishers.length > 0;
  const backlogLabel = () =>
    `Play next: ${unplayed()} ${unplayed() === 1 ? 'game' : 'games'} played ${PLAY_NEXT_MAX_HOURS} h or less`;
  const tiles = () => !!story() || hasCreators() || unplayed() > 0;
  return (
    <Show when={played().tags.length || tiles()}>
      <div
        id="player-profile"
        class="profile"
        classList={{ 'profile--tiles': tiles() && played().tags.length > 0, 'profile--open': whyOpen() }}
      >
        <Show when={played().tags.length}>
          <div class="profile-main">
            <div class="profile-head">
              <Show when={archetype()}>{(archetype) => <ProfileBadge archetype={archetype()} />}</Show>
              <div>
                <h2 class="profile-title">{archetype()?.name ?? 'Plays mostly'}</h2>
                <p class="profile-sub">
                  <Show when={style()}>
                    <span class="profile-style">{STYLE_SENTENCES[style()!]} · </span>
                  </Show>
                  from {played().played} played games ·{' '}
                  <button
                    type="button"
                    class="btn--text btn--text-why"
                    aria-expanded={whyOpen()}
                    aria-controls="player-profile"
                    onClick={() => setWhyOpen((open) => !open)}
                  >
                    Why these? <span aria-hidden="true">{whyOpen() ? '▴' : '▾'}</span>
                  </button>
                </p>
              </div>
            </div>
            <Show when={archetype()}>
              <span class="profile-label profile-label--bars">Plays mostly</span>
            </Show>
            <TagBars
              tags={played().tags}
              isActive={isTagActive}
              onTag={onTag}
              detail={(played) => (
                <Show when={whyOpen()}>
                  <div class="profile-bar-games">
                    <For each={played.games}>
                      {(g) => <GameChip {...g} art={game(g.appid)?.art ?? null} onGame={props.onGame} />}
                    </For>
                  </div>
                </Show>
              )}
            />
            <Show when={whyOpen()}>
              <details class="profile-how">
                <summary>How it's counted</summary>
                <ul>
                  <li>
                    Tags: hours played × how strongly players tagged each game; tags most of the library carries count
                    less. Bars compare each tag with the top one.
                  </li>
                  <Show when={style()}>
                    <li>
                      Play style: single-player, co-op or PvP, whichever holds over half the played games' weight (log
                      hours); a game with several modes goes by the one players tag it most for.
                    </li>
                  </Show>
                  <Show when={hasCreators()}>
                    <li>
                      Studios: developers and publishers of 2 or more played games, most played first (log hours, so one
                      long game doesn't decide); a studio publishing its own games shows as a developer.
                    </li>
                  </Show>
                  <Show when={story()}>
                    <li>
                      Story games: single-player, with a How Long To Beat main story and no endless tag (roguelike,
                      sandbox…), counted when played for at least 80% of it, or marked Finished or Abandoned in its
                      panel.
                    </li>
                  </Show>
                </ul>
              </details>
            </Show>
          </div>
        </Show>
        <Show when={tiles()}>
          <div class="profile-tiles">
            <Show when={story()}>
              {(story) => (
                <div class="profile-tile">
                  <span class="profile-label">
                    <BookOpen /> Story games
                  </span>
                  <div class="profile-tile-body">
                    <StoryRing story={story()} />
                    <span>of story games played for their main story's length</span>
                  </div>
                  <Show when={whyOpen()}>
                    <StoryList story={story()} game={game} onGame={props.onGame} />
                  </Show>
                </div>
              )}
            </Show>
            <Show when={hasCreators()}>
              <CreatorsTile
                creators={creators()}
                whyOpen={whyOpen()}
                href={(role, name) => withAccountParam(creatorListPath(role, name))}
                isActive={(role, name) => props.isActive(`${role}s`, name)}
                onFilter={(role, name) => props.onFilter(`${role}s`, name)}
                game={game}
                onGame={props.onGame}
              />
            </Show>
            <Show when={unplayed()}>
              <div class="profile-tile">
                <span class="profile-label">
                  <Play /> Barely played
                </span>
                <div class="profile-tile-body">
                  <span class="profile-figure">{unplayed()}</span>
                  <span>
                    {unplayed() === 1 ? 'game' : 'games'} played {PLAY_NEXT_MAX_HOURS} h or less
                  </span>
                  {/* A link once the view exists; the first time, a button that creates it. */}
                  <Show
                    when={backlogHref()}
                    fallback={
                      <button
                        type="button"
                        class="btn"
                        aria-label={backlogLabel()}
                        title={BACKLOG_TITLE}
                        onClick={(e) => keepFocus(e.currentTarget, createBacklog, focusFirst('.profile-backlog'))}
                      >
                        Play next
                      </button>
                    }
                  >
                    {(href) => (
                      <a
                        class="btn profile-backlog"
                        href={href()}
                        aria-label={props.backlogShown ? `${backlogLabel()}, open: back to All games` : backlogLabel()}
                        title={props.backlogShown ? 'Back to All games' : BACKLOG_TITLE}
                      >
                        Play next
                      </a>
                    )}
                  </Show>
                </div>
              </div>
            </Show>
          </div>
        </Show>
      </div>
    </Show>
  );
}
