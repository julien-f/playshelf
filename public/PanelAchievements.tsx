// The panel's Achievements tile. Owns what the viewer revealed and filtered, per game, for the session.
import { createMemo, createSignal, For, Show, type JSX } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import Trophy from 'lucide-solid/icons/trophy';
import { accountDisplayLabel, getEffectiveCurrentAccount } from './accountsStore.ts';
import Chip from './Chip.tsx';
import { focusVisible, keepFocus } from './focusHandoff.ts';
import type { PanelCardDef } from './panelCards.tsx';
import { achievementsRefusal } from './panelData.ts';
import { currentMembers, panelResources, shownValue } from './panelResources.ts';
import { achievementsSummary } from './panelSummaries.ts';
import type { ReadonlyGame } from './types.ts';
import { fmtLastPlayed } from './utils.ts';

// Which hidden achievements have been click-revealed (keyed `${appid}:${apiname}`), for the session.
const [revealedAchievements, setRevealedAchievements] = createSignal<Set<string>>(new Set());
// Each game's list filter ('all' | 'unlocked' | 'locked'), by appid, 'all' until set.
const [achievementsFilter, setAchievementsFilter] = createSignal<Map<number, string>>(new Map());

// Steam's own percent strings already carry a decimal (e.g. "80.9"), but round numbers
// parse to a plain integer (100 from "100.0") — toFixed(1) on those would print "100.0%",
// so only force the decimal when the value isn't already a whole number.
function fmtRarity(pct: number) {
  return `${Number.isInteger(pct) ? pct : pct.toFixed(1)}%`;
}

function revealAchievement(appid: number, apiname: string) {
  const next = new Set(revealedAchievements());
  next.add(`${appid}:${apiname}`);
  setRevealedAchievements(next);
}

function setAchievementsFilterFor(appid: number, filter: string) {
  const next = new Map(achievementsFilter());
  next.set(appid, filter);
  setAchievementsFilter(next);
}

// The list only depends on the game, progress on the account: with none it still shows, without progress (`hasProgress`).
function AchievementsBody(props: { game: ReadonlyGame }): JSX.Element {
  const data = () => panelResources.achievements.latest;
  // With no player loaded (`playerCount === 0` — a standalone "look up any game" lookup),
  // `unlocked` is always 0 by construction, not a real "nobody's unlocked anything" result — the
  // list itself (names/descriptions/icons/rarity) is still real store metadata worth showing,
  // just without any progress claim on top of it. `hasProgress` gates every place that would
  // otherwise imply real unlock data.
  const hasProgress = () => (data()?.playerCount ?? 0) > 0;

  // Sorted once per fetch and cached on the payload itself (a fresh object every fetch/refresh,
  // so this never goes stale) rather than re-sorting the full list on every render.
  const sorted = createMemo(() => {
    const d = data();
    if (!d) return [];
    return (d._sortedAchievements ??= d.achievements.slice().sort((a, b) => Number(b.achieved) - Number(a.achieved)));
  });
  // 'unlocked'/'locked' only make sense with real progress loaded — filtering by achieved status
  // when nobody's loaded would just be "everything" vs. "nothing" either way. `createMemo` rather
  // than a bare thunk since `visible()` is read from two separate JSX spots below (the `<Show>`
  // and the `<For>`) in the same render — a memo shares one `filter()` pass across both instead
  // of each read re-running it.
  const filter = createMemo(() => (hasProgress() ? achievementsFilter().get(props.game.appid) || 'all' : 'all'));
  const visible = createMemo(() =>
    filter() === 'all' ? sorted() : sorted().filter((a) => (filter() === 'unlocked') === !!a.achieved),
  );

  const body = (
    <>
      <Show when={hasProgress()}>
        <div class="panel-achievements-filter">
          <For each={['all', 'unlocked', 'locked']}>
            {(opt) => (
              <Chip
                kind="filter"
                class="chip--filter-achievements"
                pressed={filter() === opt}
                onClick={() => setAchievementsFilterFor(props.game.appid, opt)}
              >
                {opt === 'all' ? 'All' : opt === 'unlocked' ? 'Unlocked' : 'Locked'}
              </Chip>
            )}
          </For>
        </div>
      </Show>
      <Show when={!hasProgress()}>
        <div class="panel-no-data">Load a player above to see who's unlocked what.</div>
      </Show>
      <Show when={hasProgress() && data()?.private}>
        <div class="panel-no-data">Progress unavailable — profile may be private.</div>
      </Show>
      <Show when={data()?.rarityFailed}>
        <div class="panel-no-data">Rarity: Steam didn't answer.</div>
      </Show>
      <Show when={!visible().length}>
        <div class="panel-no-data">No achievements match this filter.</div>
      </Show>
      <ul class="panel-achievement-list" role="list">
        <For each={visible()}>
          {(a) => {
            // A hidden achievement not yet unlocked keeps its name/description a surprise by
            // default, same as Steam's own profile pages — the schema still carries the real text
            // either way (whether it's still a spoiler depends on which account is loaded, not on
            // the shared/cached schema), this just withholds it client-side until clicked, rather
            // than never sending it at all.
            const revealed = () => revealedAchievements().has(`${props.game.appid}:${a.apiname}`);
            const spoiler = () => a.hidden && !a.achieved && !revealed();
            const name = () => (spoiler() ? 'Hidden achievement' : a.name || a.apiname);
            const desc = () => (spoiler() ? 'Click to reveal' : a.description || '');
            const icon = a.achieved ? a.icon : a.icongray || a.icon;
            // Unlock date is real data the server already returns (`unlocktime`, seconds since
            // epoch) but otherwise has nowhere to show — surfaced as a plain hover tooltip rather
            // than a fifth line of on-card text.
            const title = a.achieved && a.unlocktime ? `Unlocked ${fmtLastPlayed(a.unlocktime)}` : '';
            // Rarity isn't a spoiler — it's shown even for a still-hidden achievement, same as
            // Steam's own profile pages. Fixed to 1 decimal only when it's not a whole number.
            const rarityLabel = a.globalPct == null ? null : fmtRarity(a.globalPct);
            return (
              <li>
                <Dynamic
                  component={spoiler() ? 'button' : 'div'}
                  type={spoiler() ? 'button' : undefined}
                  class={`panel-achievement-row${a.achieved ? ' unlocked' : ''}${spoiler() ? ' panel-achievement--spoiler' : ''}`}
                  title={title || undefined}
                  // Focusable once revealed, so the reveal keeps focus on it rather than on <body>.
                  tabindex={a.hidden && !a.achieved && !spoiler() ? -1 : undefined}
                  onClick={(e: MouseEvent & { currentTarget: HTMLElement }) => {
                    if (!spoiler()) return;
                    const item = e.currentTarget.parentElement;
                    const reveal = revealAchievement.bind(null, props.game.appid, a.apiname);
                    void keepFocus(item, reveal, () => focusVisible(item?.firstElementChild as HTMLElement | null));
                  }}
                >
                  <img class="panel-achievement-icon" src={icon} alt="" loading="lazy" />
                  <span class="panel-achievement-text">
                    <span class="panel-achievement-name">{name()}</span>
                    <Show when={desc()}>{(d) => <span class="panel-achievement-desc">{d()}</span>}</Show>
                  </span>
                  <Show when={rarityLabel != null}>
                    <span class="panel-achievement-rarity" title={`${rarityLabel} of players have unlocked this`}>
                      {rarityLabel}
                    </span>
                  </Show>
                </Dynamic>
              </li>
            );
          }}
        </For>
      </ul>
    </>
  );

  return (
    <>
      {body}
      <Show when={data()?.steamUrl}>
        {(href) => (
          <a class="panel-card-link" href={href()} target="_blank" rel="noopener">
            Achievements on Steam ↗
          </a>
        )}
      </Show>
    </>
  );
}

export function achievementsTile(props: { game: ReadonlyGame }): PanelCardDef {
  return {
    card: 'achievements',
    title: 'Achievements',
    icon: Trophy,
    summary: () => {
      const account = getEffectiveCurrentAccount();
      return achievementsSummary(
        shownValue(panelResources.achievements),
        account ? accountDisplayLabel(account) : null,
      );
    },
    body: <AchievementsBody game={props.game} />,
    failed: () => {
      const refusal = achievementsRefusal(props.game.appid, currentMembers());
      return refusal
        ? { message: refusal }
        : { message: "Steam didn't answer.", retry: () => void panelResources.refetchAchievements() };
    },
    sectionId: 'panel-section-achievements',
  };
}
