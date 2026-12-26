// How many Owned and Wishlist loads a minute the server allows one visitor, as it wrote in the page (sendAppShell).
// NaN when it didn't (Vite's dev server): nothing exceeds it.
export function searchesPerMinute(): number {
  return Number(document.querySelector<HTMLMetaElement>('meta[name="searches-per-minute"]')?.content);
}
