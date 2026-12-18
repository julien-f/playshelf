// Links to a game (`data-game`) or its media (`data-shot`) on this page. The address is rewritten in
// place, so the href is refreshed as a pointer or focus reaches it, before a new tab or copy reads it.
import { gameUrl } from './urlState.ts';
import { isPlainClick } from './utils.ts';

let tracking = false;

function refresh(e: Event): void {
  const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>('a[data-game]');
  if (a) a.setAttribute('href', gameUrl(Number(a.dataset.game), a.dataset.shot));
}

export function pointGameLink(a: HTMLAnchorElement, appid: number, shot?: string): void {
  a.dataset.game = String(appid);
  if (shot) a.dataset.shot = shot;
  else delete a.dataset.shot;
  a.setAttribute('href', gameUrl(appid, shot));
  if (tracking) return;
  tracking = true;
  for (const type of ['pointerover', 'focusin']) document.addEventListener(type, refresh, true);
}

// A table row's game name: a plain click goes on to the row's own click (opening the panel in
// place); any other is the browser's alone. Out of the Tab order: the row is the table's stop.
export function gameNameLink(appid: number, name: string): HTMLAnchorElement {
  const a = document.createElement('a');
  a.className = 'game-name-link';
  a.tabIndex = -1;
  a.textContent = name;
  pointGameLink(a, appid);
  a.addEventListener('click', (e) => {
    if (isPlainClick(e)) e.preventDefault();
    else e.stopPropagation();
  });
  return a;
}
