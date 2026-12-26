// One history entry per open overlay (the side panel, the lightbox over it, the shortcuts dialog), so Back closes
// the innermost one instead of leaving the page. Stepping games or shots inside an overlay still
// only rewrites the URL (urlState.ts), so Back never walks through every game looked at.
// Entries are told apart by the `_depth` @solidjs/router stamps on each one (its index in the
// session history, until Chromium's 50-entry cap; ours stamp one above the entry below), which
// survives the router's own replace navigations — the `overlay` marker
// of ours beside it does not, so it only serves to reuse an entry.
// The entry an overlay closes back onto holds the address from when it opened, so a close rewrites
// it to the current one with the overlay stripped: a game stepped to in the lightbox stays open.
import { noteAddressWrite } from './urlState.ts';

type Overlay = 'panel' | 'lightbox' | 'shortcuts';

// `toBase`: the given address with this overlay closed.
type ToBase = (url: Location | URL) => string;

// `ownPage`: the panel opened on the entry a lookup pushed (AppShell's openGameGlobally), so closing leaves for the page below.
type Opened = { name: Overlay; depth: number; close: () => void; toBase: ToBase; ownPage: boolean };
const opened: Opened[] = [];
// A self-close's landing entry and the address to give it, applied once Back lands there.
let landing: { depth: number; url: string | null } | null = null;
// A reopen (a held `?` repeats) before the self-close stepped back keeps the topmost entry; any
// other open then, or while it steps back, pushes its entry once Back has landed, in order.
let pendingPop: { entry: Opened; timer: ReturnType<typeof setTimeout>; stepBack: () => void } | null = null;
let pendingPushes: { name: Overlay; close: () => void; toBase: ToBase }[] = [];
// The address of the entry Back just left. The Navigation API is the only way to read it, as
// popstate fires once the address has already changed; without it, a Back keeps the stale one.
let leftUrl: URL | null = null;
if ('navigation' in window) {
  navigation.addEventListener('currententrychange', (e) => {
    leftUrl = e.from.url ? new URL(e.from.url) : null;
  });
}

function currentDepth(): number {
  return (history.state as { _depth?: number } | null)?._depth ?? 0;
}

// A deep link arrives with the overlay already in the address, hence `toBase` for the entry below.
export function pushOverlayEntry(name: Overlay, close: () => void, toBase: ToBase): void {
  if (opened.some((o) => o.name === name)) return;
  // At another depth, the close came from a navigation: its entry is the page left's.
  if (pendingPop?.entry.depth === currentDepth()) {
    const { entry, timer, stepBack } = pendingPop;
    clearTimeout(timer);
    if (entry.name === name) {
      pendingPop = null;
      opened.push({ ...entry, close, toBase });
      return;
    }
    stepBack();
  }
  if (landing) {
    if (!pendingPushes.some((p) => p.name === name)) pendingPushes.push({ name, close, toBase });
    return;
  }
  const ownPage = name === 'panel' && !opened.length && !!(history.state as { lookup?: boolean } | null)?.lookup;
  // Back onto an entry pushed earlier (from a page a link led to, or across a reload) reopens the
  // overlay there: reuse that entry, or the page would need a second Back to leave.
  if (!ownPage && (history.state as { overlay?: Overlay } | null)?.overlay !== name) {
    const url = location.href;
    history.replaceState(history.state, '', toBase(location));
    history.pushState(history.state, '', url);
    // The router's `history.length - 1` stops growing at the 50-entry cap (solidjs/solid-router#694),
    // and the entry below alone may have lost its stamp (tableViewPrefs.ts replaces its state).
    const depth = Math.max(history.length - 1, currentDepth() + 1);
    history.replaceState({ ...history.state, _depth: depth, overlay: name }, '');
    noteAddressWrite();
  }
  opened.push({ name, depth: currentDepth(), close, toBase, ownPage });
}
// Whether closing this overlay leaves its page (see `ownPage`): the host then leaves the address alone.
export function overlayClosesPage(name: Overlay): boolean {
  return opened.some((o) => o.name === name && o.ownPage);
}

// The overlay closed itself (×, Esc, the backdrop): drop its entry, and any opened above it, so
// the next Back leaves the page rather than doing nothing visible. Not when the close comes from
// a navigation (a link out of the panel unmounts the route): stepping back would undo it. The
// router pushes the new page only after unmounting, hence checking on the next task.
export function popOverlayEntry(name: Overlay): void {
  pendingPushes = pendingPushes.filter((p) => p.name !== name);
  const i = opened.findIndex((o) => o.name === name);
  if (i < 0) return;
  const entry = opened[i];
  const below = entry.depth - 1;
  const top = opened[opened.length - 1].depth;
  const url = entry.ownPage ? null : entry.toBase(location);
  opened.length = i;
  const stepBack = () => {
    pendingPop = null;
    if (currentDepth() !== top) return;
    landing = { depth: below, url };
    history.go(below - top);
  };
  const timer = setTimeout(stepBack);
  pendingPop = entry.depth === top ? { entry, timer, stepBack } : null;
}

// Registered at import, before the router's own listener, so the router reads the rewritten address.
window.addEventListener('popstate', () => {
  const depth = currentDepth();
  let url = landing?.depth === depth ? landing.url : null;
  // Overlays opened while stepping back wrote their address (the panel's `?game=`) on the entry left:
  // keep it, if that's the only difference.
  const abs = (u: string) => new URL(u, location.href);
  if (url && pendingPushes.length && leftUrl) {
    const base = pendingPushes.reduceRight((left, p) => abs(p.toBase(left)), leftUrl);
    if (base.href === abs(url).href) url = leftUrl.href;
  }
  landing = null;
  while (opened.length && opened[opened.length - 1].depth > depth) {
    const o = opened.pop()!;
    url = leftUrl && o.depth - 1 === depth && !o.ownPage ? o.toBase(leftUrl) : null;
    // The page below is another route: unmounting closes it, and a close now would run the host's on the new entry.
    if (!o.ownPage) o.close();
  }
  if (url) {
    history.replaceState(history.state, '', url);
    noteAddressWrite();
  }
  const pushes = pendingPushes;
  pendingPushes = [];
  for (const { name, close, toBase } of pushes) pushOverlayEntry(name, close, toBase);
});
