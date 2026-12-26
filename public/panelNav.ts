// Shared prev/next/random nav-bar rendering for the game detail side panel (`#panel-nav`, see
// docs/dev/panel-and-lightbox.md), over the `getGameList()` passed in: the table's current search/filter/sort order.

import { createComponent, createEffect, createRoot, createSignal } from 'solid-js';
import ChevronDown from 'lucide-solid/icons/chevron-down';
import ChevronUp from 'lucide-solid/icons/chevron-up';
import Dices from 'lucide-solid/icons/dices';
import type { Game, ReadonlyGame } from './types.ts';
import { pointGameLink } from './gameLink.ts';
import { isPlainClick, pressOnSpace } from './utils.ts';

let disposeNav: (() => void) | null = null;

// The games ↑/↓ lead to from the open one, for the lightbox's own ↑/↓ links; null with nothing to step to.
const [stepTargets, setStepTargets] = createSignal<{ prev: number; next: number } | null>(null);
export { stepTargets };

// Empties the bar and stops its position tracking.
export function clearPanelNav(): void {
  disposeNav?.();
  disposeNav = null;
  setStepTargets(null);
  document.getElementById('panel-nav')?.replaceChildren();
}

// A plain click steps in place; any other opens the link's game the browser's way.
function onStepClick(a: HTMLElement, step: () => void): void {
  pressOnSpace(a);
  a.addEventListener('click', (e) => {
    if (!isPlainClick(e)) return;
    e.preventDefault();
    step();
  });
}

// Nothing to page through for a standalone lookup, or before ListRoute's table exists (`hasList`).
// "i / N" tracks `getGameList` reactively; ↑/↓ resolve the list at click time, like the keys.
export function renderPanelNav({
  hasList,
  game,
  getGameList,
  onStep,
  onReroll,
}: {
  hasList: boolean;
  game: ReadonlyGame;
  getGameList: () => Game[];
  onStep: (dir: 1 | -1) => void;
  onReroll: () => void;
}): void {
  clearPanelNav();
  if (!hasList || game.standalone) return;
  const nav = document.getElementById('panel-nav')!;
  nav.innerHTML = `
    <a class="icon-btn--outline icon-btn--outline-nav" id="panel-prev" aria-label="Previous game" title="Previous game (↑)"></a>
    <output class="panel-nav-pos" aria-live="polite"></output>
    <a class="icon-btn--outline icon-btn--outline-nav" id="panel-next" aria-label="Next game" title="Next game (↓)"></a>
    <button class="icon-btn--outline icon-btn--outline-nav panel-nav-reroll" id="panel-reroll" aria-label="Pick a random game" title="Pick a random game (R)"><span class="panel-nav-kbd">R</span></button>
  `;
  const prev = document.getElementById('panel-prev') as HTMLAnchorElement;
  const next = document.getElementById('panel-next') as HTMLAnchorElement;
  const reroll = document.getElementById('panel-reroll')!;
  const pos = nav.querySelector<HTMLElement>('.panel-nav-pos')!;
  onStepClick(prev, () => onStep(-1));
  onStepClick(next, () => onStep(1));
  reroll.addEventListener('click', onReroll);
  createRoot((dispose) => {
    disposeNav = dispose;
    // `<ChevronUp />` and co. without JSX: this module stays .ts for its Node tests.
    prev.append(createComponent(ChevronUp, {}) as Node);
    next.append(createComponent(ChevronDown, {}) as Node);
    reroll.prepend(createComponent(Dices, {}) as Node);
    createEffect(() => {
      const list = getGameList();
      const at = listPosition(list, game.appid);
      // A game the table no longer shows has no place to step from; `visibility` keeps the dice in place.
      prev.style.visibility = next.style.visibility = at ? '' : 'hidden';
      pos.textContent = at ? `${at.index + 1} / ${at.total}` : '';
      const to = at && { prev: stepGameList(list, game, -1)!.appid, next: stepGameList(list, game, 1)!.appid };
      setStepTargets(to);
      if (!to) return;
      pointGameLink(prev, to.prev);
      pointGameLink(next, to.next);
    });
  });
}

// Where `appid` sits in the list the panel steps through, for its "n of N"; null when it isn't there.
export function listPosition(list: readonly Game[], appid: number): { index: number; total: number } | null {
  const index = list.findIndex((g) => g.appid === appid);
  return index === -1 ? null : { index, total: list.length };
}

// The step through `getGameList()` ("current index, wrap around"), shared by the lightbox and the nav-bar buttons above.
// Returns null when there's nothing to step to (a standalone lookup, or the current game
// somehow isn't in the list).
export function stepGameList(list: Game[], currentGame: ReadonlyGame | null, dir: 1 | -1): Game | null {
  if (!currentGame || currentGame.standalone) return null;
  const idx = list.findIndex((g) => g.appid === currentGame.appid);
  if (idx === -1) return null;
  return list[(idx + dir + list.length) % list.length];
}
