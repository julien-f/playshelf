// The wishlist's mark: Home's Wishlist card's heart (Lucide's), filled in its text colour by chip.css.
// ☆ is a deal's 3-month low (utils.ts), never the wishlist. As markup, for cells and the search dropdown.
const HEART_PATH =
  'M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5';

// `label`: read out in place of the mark; without one it is hidden, the text beside it saying it.
export function wishlistHeartHtml(label?: string): string {
  const a11y = label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"';
  return `<svg class="lucide wishlist-heart" viewBox="0 0 24 24" stroke-linejoin="round" ${a11y}><path d="${HEART_PATH}"/></svg>`;
}

export function wishlistHeart(label?: string): Node {
  const t = document.createElement('template');
  t.innerHTML = wishlistHeartHtml(label);
  return t.content.firstChild!;
}
