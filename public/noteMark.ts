// The mark after a noted game's name in a table: the panel's note icon (Lucide's), as markup for a cell.
const ICON =
  '<svg class="lucide" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 9a2.4 2.4 0 0 0-.706-1.706l-3.588-3.588A2.4 2.4 0 0 0 15 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2z"/><path d="M15 3v5a1 1 0 0 0 1 1h5"/></svg>';

export function noteMark(text: string): HTMLElement {
  const mark = document.createElement('span');
  mark.className = 'status-mark noted';
  mark.role = 'img';
  mark.ariaLabel = 'My note';
  mark.title = text;
  mark.innerHTML = ICON;
  return mark;
}
