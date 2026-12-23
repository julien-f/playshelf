import { pushOverlayEntry, popOverlayEntry } from './overlayHistory.ts';
import { loadHlsModule, trailerStill } from './hlsPlayer.ts';
import {
  control,
  flashCaption,
  onAirMedia,
  onRelayedKey,
  present,
  presented,
  playback,
  stepOnAir,
  stopPresenting,
} from './presentation.ts';
import {
  attachLbVideo,
  detachLbVideo,
  dom,
  LB_DOCK,
  lbShowingImage,
  lbShowingVideo,
  mountParts,
  onRemote,
} from './lightboxDom.ts';
import {
  announceLb,
  flashLbCounter,
  hideLbChrome,
  hideLbError,
  lbHintShown,
  noteLb,
  openLbChrome,
  osdLb,
  resetLbChrome,
  schedHideLbChrome,
  setLbLoading,
  showLbChrome,
  showLbError,
  showLbHint,
  wireChrome,
} from './lightboxChrome.ts';
import {
  flipLbPlay,
  hideLbTrailer,
  holdLbTrailerForFullscreen,
  holdSentTrailer,
  keepLbSilence,
  LB_SETTLE_MEDIA_MS,
  lbChosenStart,
  lbMutedNow,
  lbPausedNow,
  lbTrailerRetriable,
  lbTrailerShown,
  lbTrailerTime,
  lbTvTrailer,
  leaveLbTrailer,
  playLbTrailer,
  resetLbTrailer,
  seekLb,
  showLbTrailer,
  showLbTvTrailer,
  startLbMuted,
  syncLbTvTrailer,
  toggleLbMute,
  toggleLbPlay,
  wireTrailer,
} from './lightboxTrailer.ts';
import {
  isZoomed,
  LB_LONG_SEEK_SECONDS,
  panBy,
  resetZoom,
  syncZoomBtn,
  takeSwipe,
  toggleZoom,
  wireGestures,
} from './lightboxGestures.ts';
import IconButton from './IconButton.tsx';
import { PresentationChip } from './PresentationChip.tsx';
import { announceThrough } from './announce.ts';
import { urlWithoutShot } from './urlState.ts';
import { focusFirst, focusLost, focusVisible, handOffFocus } from './focusHandoff.ts';
import { gameMediaItems, resolveShotIndex, preferredShotIndex, mediaLabel } from './mediaItems.ts';
import type { MediaItem, ShotKind } from './mediaItems.ts';
import type { ReadonlyGame } from './types.ts';
import { detailsPending, isPlainClick, MEDIA_FAILED, pressOnSpace } from './utils.ts';
import { pointGameLink } from './gameLink.ts';
import { stepTargets } from './panelNav.ts';
import type { SwipeAxis } from './lightboxSwipe.ts';

import { createSignal, createEffect, createMemo, createRoot, batch, untrack, Show } from 'solid-js';
import { render } from 'solid-js/web';
import Cast from 'lucide-solid/icons/cast';
import ChevronDown from 'lucide-solid/icons/chevron-down';
import ChevronLeft from 'lucide-solid/icons/chevron-left';
import ChevronRight from 'lucide-solid/icons/chevron-right';
import ChevronUp from 'lucide-solid/icons/chevron-up';
import FastForward from 'lucide-solid/icons/fast-forward';
import Maximize from 'lucide-solid/icons/maximize';
import Minimize from 'lucide-solid/icons/minimize';
import Pause from 'lucide-solid/icons/pause';
import Play from 'lucide-solid/icons/play';
import Rewind from 'lucide-solid/icons/rewind';
import TriangleAlert from 'lucide-solid/icons/triangle-exclamation-point';
import RotateCcw from 'lucide-solid/icons/rotate-ccw';
import Volume2 from 'lucide-solid/icons/volume-2';
import VolumeX from 'lucide-solid/icons/volume-x';
import X from 'lucide-solid/icons/x';
import ZoomIn from 'lucide-solid/icons/zoom-in';

// ── State ──────────────────────────────────────────────────────────────────
// Converted from plain module-level variables to Solid signals for
// the state that actually needs to trigger the (still deliberately imperative — see the
// header comment above `drawLbItem` further down) per-step draw: the open game and
// `idx`. The step being drawn (`lbStep`) and what `lightboxGestures.ts` and `lightboxTrailer.ts` own
// stay plain variables — nothing in JSX ever reads them (they only ever drive direct DOM writes),
// so making them signals would add Solid overhead for zero reactive benefit, the same
// reasoning `panel.tsx`'s own hero zoom-equivalent state would have gotten if this file had
// any (it doesn't).
const [lbGame, setLbGame] = createSignal<ReadonlyGame | null>(null);
const [lbIdx, setIdx] = createSignal(0);
// Derived from the open game on each read, not snapshotted at open time — the same shape, for
// the same reason, as `PanelHero`'s own `items()` (panel.tsx): a row opened before its media
// have loaded has nothing but a banner to offer, and gains its screenshots and videos
// asynchronously *without the row object ever being replaced*, so only a read through the store
// proxy sees them arrive. Snapshotting meant such a game showed that lone banner for as long as
// it stayed open. Plain accessors rather than `createMemo`s: a memo at module level would need
// its own `createRoot` (see the effect at the foot of this file) to cache two array spreads.
const shots = () => {
  const g = lbGame();
  return g ? gameMediaItems(g) : [];
};
// Clamped on read: a refresh can shrink the list under a valid index (fewer screenshots), and
// every read of `shots()[idx()]` (the render, the caption, the leave-memory) must stay in bounds.
const idx = () => Math.max(0, Math.min(lbIdx(), shots().length - 1));
const shownItem = (): MediaItem | undefined => shots()[idx()];
const gameName = () => lbGame()?.name ?? '';
// Live, the lightbox steers the TV (the effect at the foot of this file); else, while presenting, it's a preview. Per open,
// or until presenting ends; a closing one keeps it, for its strip to fade out with it.
const [live, setLive] = createSignal(false);
const linked = createRoot(() => createMemo(() => lbGame() !== null && !!presented() && live()));
// Whether the item shown is what's on the TV.
const isOnTv = createRoot(() =>
  createMemo(() => {
    const on = presented();
    return !!on && on.appid === lbGame()?.appid && on.item.shotId === shownItem()?.shotId;
  }),
);
// The item last drawn: its key (`lbItemKey`), and what tells a game step from a media step.
let lbDrawn: { key: string; appid: number; shotId: string } | null = null;
// The present waiting out the settle (`LB_SETTLE_*`), whether the next one goes at once (just live), and
// until when steps are a burst: its first goes at once, the rest wait for where it stops.
let lbTvTimer: ReturnType<typeof setTimeout> | undefined;
let lbTvSend: (() => void) | null = null;
let lbTvLinked = false;
let lbTvBurstUntil = 0;
// Stop presenting came from the lightbox: said as a stop, not as a lost window.
let lbStopped = false;
// Until when steps are a burst (a held key, quick taps): a trailer one lands on waits to start where it stops.
let lbStepBurstUntil = 0;
// A held key's pace (~30 steps a second): even thumbnails wait, since one that's started can't always be cancelled.
const LB_RAPID_MS = 100;
// How long a draw that isn't a step (the media latch, a new picture URL) keeps the picture for the next one's.
const LB_KEEP_MAX_MS = 150;
let lbLastStepAt = 0;
let lbStepGap = Infinity;
const LB_SETTLE_GAME_MS = 400; // the TV's cross-fade: a held ↓ shouldn't flash half-loaded games at the room
// Bumped on every drawLbItem() call and loadLbImage(); a detached Image()'s decode checks it's still current
// before touching the shared img element, so a slow load from a shot the viewer already
// navigated away from can't clobber the one currently displayed — img is reused across shots
// same as videoEl's _hlsToken guard above.
let lbImgToken = 0;
// The step about to be drawn, taken by the draw: the item comes in from the side stepped toward (`dir`, 0 for none),
// along 'x' for media within a game, 'y' for a game step. A swipe always slides: it follows the finger.
type LbStep = { dir: number; axis: SwipeAxis; swipe: boolean };
const NO_STEP: LbStep = { dir: 0, axis: 'x', swipe: false };
let lbStep = NO_STEP;

// The box Steam's full image takes, its `.WxH.` from the URL: its frame and thumbnail fill it, so nothing jumps.
function lbUrlSize(src: string) {
  const m = /\.(\d+)x(\d+)\.\w+(?:\?|$)/.exec(src);
  return m && { w: Number(m[1]), h: Number(m[2]) };
}
function lbBoxWidth(w: number, h: number, cap = true) {
  return `min(100dvw, ${w / h} * (100dvh - var(--lb-dock))${cap ? `, ${w}px` : ''})`;
}

const LB_SEEK_SECONDS = 5;
const LB_PAN_STEP = 80; // px an arrow pans a zoomed picture
const LB_HINT_KEY = 'steam.isonoe.net:lightbox-hint-seen';
const LB_PREVIEW_HINT_KEY = 'steam.isonoe.net:lightbox-preview-hint-seen';

// No-ops until initLightbox sets them; nothing can open the lightbox before that.
let _onLightboxParamChange: (shotId: string | null) => void = () => {};
let _onGameNav: (dir: number) => void = () => {};
let _onGameRandom: () => void = () => {};
let _getGamePosition: () => { index: number; total: number } | null = () => null;
// How a rejoin ended: live, its game not loading, or no longer wanted.
export type Rejoined = 'live' | 'failed' | 'dropped';
let _onRejoin: () => Promise<Rejoined> = async () => 'dropped';
// Set when a re-point landed on a banner for want of anything else — see `repointLightboxGame`.
// Holds the *kind* of shot being left, so the screenshot/trailer that eventually arrives is
// picked by the same rule the re-point itself would have used.
const [awaitingMedia, setAwaitingMedia] = createSignal<ShotKind | null>(null);
let _lbPrevFocus: Element | null = null;
// One mount at a time: a second initLightbox (Vite hot-reloading AppShell) tears the first down —
// its DOM and every listener it put on `document` — instead of mounting a duplicate beside it.
let _lbTeardown: (() => void) | null = null;
let _lbSignal: AbortSignal | undefined;
const _lbPrefetchedHls = new Set();

// ── Init ───────────────────────────────────────────────────────────────────

// `onGameNav(dir)`/`onGameRandom()`: the host's own prev/next-game step and random pick (the
// same ones the panel itself offers) — they let ↑/↓ and R page games while the lightbox stays
// open, jumping straight to the new game's own media (see `renderLbCaption` for how
// the switch is made visible), rather than either doing nothing or silently switching games
// behind a fullscreen image that never changed. Both re-point through `repointLightboxGame`.
// `getGamePosition()`: where the open game sits in that list, for the caption — null when there
// is no list to page through at all (a standalone lookup), which is also what hides the caption's
// own ↑/↓ buttons. `onRejoin()`: opens this lightbox, live, on what the TV shows (AppShell's).
export function initLightbox({
  onParamChange,
  onGameNav,
  onGameRandom,
  getGamePosition,
  onRejoin,
}: {
  onParamChange: (shotId: string | null) => void;
  onGameNav: (dir: number) => void;
  onGameRandom: () => void;
  getGamePosition: () => { index: number; total: number } | null;
  onRejoin: () => Promise<Rejoined>;
}) {
  _onLightboxParamChange = onParamChange;
  _onGameNav = onGameNav;
  _onGameRandom = onGameRandom;
  _getGamePosition = getGamePosition;
  _onRejoin = onRejoin;
  _lbTeardown?.();
  const abort = new AbortController();
  _lbSignal = abort.signal;
  document.addEventListener('fullscreenchange', syncLightboxFullscreenBtn, { signal: _lbSignal });
  document.addEventListener('webkitfullscreenchange', syncLightboxFullscreenBtn, { signal: _lbSignal });
  document.addEventListener('fullscreenchange', lockLbLandscape, { signal: _lbSignal });
  document.addEventListener('webkitfullscreenchange', lockLbLandscape, { signal: _lbSignal });
  screen.orientation?.addEventListener('change', lockLbLandscape, { signal: _lbSignal });
  const dispose = mountLightboxDom();
  const stopRelay = onRelayedKey(onTvKey);
  _lbTeardown = () => {
    abort.abort();
    stopRelay();
    cancelLbTv();
    dispose();
    _lbTeardown = null;
  };
  return _lbTeardown;
}

export function isLightboxOpen() {
  return lbGame() !== null;
}

// The same, changing only on open and close (not on each game step): for effects that pause behind it.
export const lightboxOpen = createRoot(() => createMemo(() => lbGame() !== null));

// The open game and the shot on screen — reactive, so the panel's hero can follow it.
export function lightboxShot(): { appid: number; shotId: string } | null {
  const game = lbGame();
  const shot = shownItem();
  return game && shot ? { appid: game.appid, shotId: shot.shotId } : null;
}

function flushLbTv() {
  clearTimeout(lbTvTimer);
  const send = lbTvSend;
  lbTvSend = null;
  send?.();
}

function cancelLbTv() {
  clearTimeout(lbTvTimer);
  lbTvSend = null;
}

// P and Present: the item shown goes on the TV, the lightbox staying as it is. On what's already up, the TV only says
// it again (a replay if ended, another try if failed): never a seek.
function presentFromLb() {
  const game = lbGame();
  const shot = shownItem();
  if (!game || !shot) return;
  flushLbTv(); // live, a step still settling: it's what's on screen
  if (linked() && !isOnTv()) return; // its media still loading: it goes once landed
  const from = isOnTv() ? undefined : lbChosenStart();
  if (!present(game, shot.shotId, from, { silent: true })) return;
  if (!linked()) holdSentTrailer();
  const on = presented()!;
  noteLb(`${on.name}, ${on.spoken} sent to the TV`);
}

function backToPreview() {
  flushLbTv(); // a step still settling reaches the TV, as on close
  setLive(false);
}

// The docked remote's picture: live on what's on the TV, once its game is in.
function goLive() {
  void rejoin().then((how) => {
    if (how === 'failed' && isLightboxOpen()) noteLb("Couldn't open what's on the TV");
  });
}

function stopPresentingFromLb() {
  lbStopped = true;
  stopPresenting();
}

// Every game step from inside the lightbox (↑/↓, R, the caption's own buttons) goes through
// here. The host's step opens the panel *behind* the overlay, and `panelOpen` focuses that
// panel's title — which drops focus straight out of the lightbox's own trap onto an element
// the lightbox is covering. Whatever had focus in here keeps it, so holding ↓ on the caption
// button doesn't walk focus away mid-click; the surface is the fallback, as on a real open.
// `step` only drives the enter animation — `NO_STEP` (R, which has no direction) skips it.
// A wrap past either end of the list enters from the other side, the cue that it went back round —
// except after a swipe, where the new game follows the finger.
function stepGameNav(dir: number, swipe = false, relayed = false) {
  const pos = _getGamePosition();
  const wraps = !swipe && pos !== null && pos.index === (dir > 0 ? pos.total - 1 : 0);
  stepGameFromLightbox(() => _onGameNav(dir), { dir: wraps ? -dir : dir, axis: 'y', swipe }, relayed);
}

// `relayed`: pressed on the TV, where the keyboard focus is; nothing to keep here.
function stepGameFromLightbox(go: () => void, step: LbStep, relayed = false) {
  const { lb, surface } = dom!;
  const before = document.activeElement;
  lbStep = step;
  const game = lbGame();
  go();
  if (lbGame() === game) {
    // No game to step to: no draw took the step, which would animate the next one.
    lbStep = NO_STEP;
    takeSwipe();
  }
  if (relayed || lb.contains(document.activeElement)) return;
  ((before && lb.contains(before) ? before : surface) as HTMLElement).focus();
}

// The stepping keys, pressed here or on the TV (`onTvKey`); false for any other.
function lightboxCommand(key: string, relayed = false): boolean {
  if (key === 'ArrowLeft' || key === 'ArrowRight') stepLightbox(key === 'ArrowRight' ? 1 : -1);
  else if (key === 'Home' || key === 'End') gotoLightbox(key === 'Home' ? 0 : shots().length - 1);
  else if (key === 'ArrowUp' || key === 'ArrowDown') stepGameNav(key === 'ArrowDown' ? 1 : -1, false, relayed);
  else if (key === 'r' || key === 'R') stepGameFromLightbox(_onGameRandom, NO_STEP, relayed);
  else return false;
  return true;
}

let lbRejoining = false;
async function rejoin(): Promise<Rejoined> {
  if (lbRejoining) return 'dropped';
  lbRejoining = true;
  const how = await _onRejoin();
  lbRejoining = false;
  return how;
}

// A key pressed on the TV: steps the live lightbox, opening it on what's on the TV first; over a preview, which stays
// put, the TV (`previewTvKey`). Hidden (under a fullscreen TV), timers are throttled: a step goes on release.
function onTvKey(key: string, up: boolean, repeat = false) {
  if (!presented() || lbRejoining) return;
  if ([...document.querySelectorAll('dialog[open]')].some((d) => d !== dom!.lb)) return;
  if (isLightboxOpen() && !linked()) return void (up || repeat || previewTvKey(key));
  if (up) return void (document.visibilityState === 'hidden' && flushLbTv());
  if (isLightboxOpen()) return void lightboxCommand(key, true);
  void rejoin().then((how) => how === 'live' && lightboxCommand(key, true));
}

// ←/→ step the TV through its game's media, as the remote does; the others have it say what it shows.
function previewTvKey(key: string) {
  const dir = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0;
  if (dir && onAirMedia().length > 1) stepOnAir(dir);
  else flashCaption();
}

// ── Fullscreen button sync ─────────────────────────────────────────────────

type WebkitDoc = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => void;
  webkitFullscreenEnabled?: boolean;
};
function webkitDoc(): WebkitDoc {
  return document as WebkitDoc;
}

// An iPhone has no element fullscreen: only a <video>'s own, in the native player.
type WebkitVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };
function canElementFullscreen() {
  return !!(document.fullscreenEnabled || webkitDoc().webkitFullscreenEnabled);
}

// Shown only where it does something: element fullscreen, else a trailer the native player can take.
function syncLbFullscreenShown() {
  const { video, fullscreen } = dom!;
  const native = lbShowingVideo() && !!(video as WebkitVideo).webkitEnterFullscreen;
  fullscreen.style.display = canElementFullscreen() || native ? '' : 'none';
}

function isFullscreen() {
  return !!(document.fullscreenElement || webkitDoc().webkitFullscreenElement);
}

function exitFullscreen() {
  (document.exitFullscreen?.() ?? webkitDoc().webkitExitFullscreen?.())?.catch?.(() => {});
}

function syncLightboxFullscreenBtn() {
  const { fullscreen } = dom!;
  const isFs = isFullscreen();
  fullscreen.classList.toggle('lb-on', isFs);
  fullscreen.setAttribute('aria-label', isFs ? 'Exit fullscreen' : 'Enter fullscreen');
}

function toggleLbFullscreen() {
  const { surface, video } = dom!;
  if (!canElementFullscreen()) {
    if (lbShowingVideo()) (video as WebkitVideo).webkitEnterFullscreen?.();
    return;
  }
  if (isFullscreen()) {
    exitFullscreen();
  } else {
    const wasPlaying = FIREFOX_ANDROID && holdLbTrailerForFullscreen();
    (
      surface.requestFullscreen?.() ??
      (surface as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> }).webkitRequestFullscreen?.()
    )?.then?.(
      () => wasPlaying && flipLbPlay(),
      () => {},
    );
  }
}

// Firefox for Android puts the system orientation back over our landscape lock when a trailer loaded
// before fullscreen ends or is stepped off: enter with none, held where it was. Remove once https://bugzilla.mozilla.org/show_bug.cgi?id=2087592 is fixed.
const FIREFOX_ANDROID = /Android.*Firefox\//.test(navigator.userAgent);

// Fullscreen media is landscape, so a phone turns to show it, pictures included. Re-asserted on
// any orientation change while fullscreen: Firefox for Android resets the orientation when a
// trailer's media session ends (stepping to the next item), overriding the lock. Rejected where
// unsupported (desktop, iOS) — nothing to do then.
function lockLbLandscape() {
  const o = screen.orientation as ScreenOrientation & { lock?: (type: string) => Promise<void> };
  if (!isFullscreen()) return o?.unlock?.(); // back to the phone's own rotation
  o?.lock?.('landscape').catch(() => {});
}

// ── Load errors (image/video) ──────────────────────────────────────────────

// Re-attempts loading whatever shot is currently shown, from the Retry button.
function retryCurrentShot() {
  hideLbError();
  if (dom!.lb.classList.contains('lb--tv-failed')) return control('retry');
  const shot = shownItem();
  if (!shot) return;
  if (shot.type === 'video') {
    playLbTrailer(shot);
  } else {
    // Cache-bust: a browser that already recorded this exact URL as failed
    // won't necessarily re-attempt the network request otherwise.
    loadLbImage(shot.main! + (shot.main!.includes('?') ? '&' : '?') + '_retry=' + Date.now());
  }
}

// Images seen in this session: a burst needn't hold back what the cache already has.
const lbLoadedSrcs = new Set<string>();
// The shown item's pending loads, dropped when it's left: a detached Image() otherwise downloads on, ahead of the next.
let lbLoads: HTMLImageElement[] = [];
let lbFullTimer: ReturnType<typeof setTimeout> | undefined;
let lbPreloadTimer: ReturnType<typeof setTimeout> | undefined;
let lbStandInTimer: ReturnType<typeof setTimeout> | undefined;
let lbKeepTimer: ReturnType<typeof setTimeout> | undefined;
let lbThumbsTimer: ReturnType<typeof setTimeout> | undefined;
function cancelLbLoads() {
  clearTimeout(lbThumbsTimer);
  clearTimeout(lbFullTimer);
  clearTimeout(lbStandInTimer);
  clearTimeout(lbKeepTimer);
  clearTimeout(lbPreloadTimer);
  for (const load of lbLoads) if (!load.complete) load.removeAttribute('src');
  lbLoads = [];
}

// The neighbours' thumbnails, once the shown image is in or failed (not competing with it) and past a held key's pace (its
// repeats cancel them): a slower step lands on its picture.
function queueLbThumbPreloads() {
  clearTimeout(lbThumbsTimer);
  lbThumbsTimer = setTimeout(() => preloadLbNeighbours('thumbs'), Math.max(0, lbLastStepAt + LB_RAPID_MS - Date.now()));
}

// Then their full images; mid-burst, once it stops: neighbours passed over at once would only be fetched and dropped.
function queueLbPreloads() {
  queueLbThumbPreloads();
  clearTimeout(lbPreloadTimer);
  const burstLeft = lbStepBurstUntil - Date.now();
  if (burstLeft > 0) lbPreloadTimer = setTimeout(() => preloadLbNeighbours('fulls'), burstLeft);
  else preloadLbNeighbours('fulls');
}

// `standIn` once decoded, in the full image's box so it sharpens in place, then `src`, each after its `…DeferMs` unless
// seen before; until one is in, its frame (with `keep`, the picture on screen for a moment); `enter` runs as it goes in.
function loadLbImage(
  src: string,
  standIn?: string,
  {
    enter,
    keep = false,
    deferMs = 0,
    standInDeferMs = 0,
  }: { enter?: () => void; keep?: boolean; deferMs?: number; standInDeferMs?: number } = {},
) {
  const { img, frame } = dom!;
  cancelLbLoads();
  const token = ++lbImgToken;
  let entered = false;
  let sharp = false;
  let framed = false;
  const swap = (to: string, width: string, aspectRatio = '') => {
    img.src = to; // before `enter`: the slide starts on the picture
    img.style.width = width;
    img.style.aspectRatio = aspectRatio;
    if (framed) {
      img.style.opacity = '1';
      // Gone once the picture has faded in over it: one of another shape would leave it as bars beside it.
      const fade = img.getAnimations().find((a) => a instanceof CSSTransition && a.transitionProperty === 'opacity');
      if (fade)
        fade.finished.then(
          () => token === lbImgToken && (frame.style.display = 'none'),
          () => {},
        );
      else frame.style.display = 'none';
    } else {
      // In at the step: shown at once, cutting short a fade still running; the fade is for a picture landing on its frame.
      frame.style.display = 'none';
      img.style.transition = 'none';
      img.style.opacity = '1';
      void getComputedStyle(img).opacity;
      img.style.transition = '';
    }
    if (!entered) enter?.();
    entered = true;
    syncZoomBtn();
  };
  const showFull = () => {
    if (token !== lbImgToken) return;
    sharp = true;
    lbLoadedSrcs.add(src);
    swap(src, '');
    setLbLoading(false);
    queueLbPreloads();
  };
  const loadFull = () => {
    const full = new Image();
    lbLoads.push(full);
    full.src = src;
    if (full.complete && full.naturalWidth) return showFull();
    full.decode().then(showFull, () => {
      if (token !== lbImgToken) return;
      if (full.complete && full.naturalWidth) return showFull(); // loaded, only the early decode failed
      if (!entered) enter?.(); // the error replaces the picture kept
      entered = true;
      img.style.opacity = '0';
      frame.style.display = 'none';
      setLbLoading(false);
      syncZoomBtn();
      showLbError("Couldn't load this image.");
      queueLbPreloads();
    });
  };
  if (deferMs && !lbLoadedSrcs.has(src)) lbFullTimer = setTimeout(loadFull, deferMs);
  else loadFull();
  if (sharp) return;
  setLbLoading(true);
  const loadStandIn = (standIn: string) => {
    const thumb = new Image();
    lbLoads.push(thumb);
    thumb.src = standIn;
    const showStandIn = () => {
      if (token !== lbImgToken || sharp) return;
      lbLoadedSrcs.add(standIn);
      const size = lbUrlSize(src);
      if (size) swap(standIn, lbBoxWidth(size.w, size.h), `${size.w} / ${size.h}`);
      else swap(standIn, lbBoxWidth(thumb.naturalWidth, thumb.naturalHeight, false));
    };
    if (thumb.complete && thumb.naturalWidth) showStandIn();
    else thumb.decode().then(showStandIn, () => {});
  };
  if (standIn && standInDeferMs && !lbLoadedSrcs.has(standIn))
    lbStandInTimer = setTimeout(() => loadStandIn(standIn), standInDeferMs);
  else if (standIn) loadStandIn(standIn);
  // Nothing to show yet: its frame rather than another item's picture.
  const blank = () => {
    framed = true;
    // Else the banner, Steam's `header_image`, drawn at its own size: 920×430 for recent games, 460×215 before.
    const { w, h } = lbUrlSize(src) ?? { w: 920, h: 430 };
    Object.assign(frame.style, { display: '', width: lbBoxWidth(w, h), aspectRatio: `${w} / ${h}` });
    img.removeAttribute('src');
    img.style.opacity = '0';
    img.style.width = '';
    img.style.aspectRatio = '';
    enter?.();
    entered = true;
    syncZoomBtn();
  };
  if (entered) return;
  if (keep) lbKeepTimer = setTimeout(() => token === lbImgToken && !entered && blank(), LB_KEEP_MAX_MS);
  else blank();
}

// What the hidden controls do.
function controlsHint() {
  const touch = matchMedia('(pointer: coarse)').matches;
  const games = untrack(() => _getGamePosition()) ? (touch ? 'swipe ↕ games · ' : '↑↓ games · ') : '';
  return games + (touch ? 'swipe ↔ media' : '←→ media');
}

// ── Focus helpers ──────────────────────────────────────────────────────────

// Rendered ones only: the trap's wrap landing on a CSS-hidden button (‹ › with one item) loses focus.
function getFocusable(lb: HTMLElement): HTMLElement[] {
  return [
    ...lb.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], .present-chip, .present-chip-seek'),
  ].filter((el) => el.checkVisibility({ visibilityProperty: true }));
}

// ── DOM creation ───────────────────────────────────────────────────────────
// A real Solid component now (was a hand-built innerHTML template assigned once to a
// lazily-created singleton element). Mounted exactly once via `mountLightboxDom` below
// (called from `initLightbox`, same "once per page" lifetime the old lazy-singleton getter
// amounted to in practice — nothing about creating this ~20-node tree eagerly instead of on
// first open is expensive enough to matter). Every class/id is preserved verbatim, so
// `style.css` and every `document.getElementById('screenshot-lightbox')`/`.lb-*` selector
// used throughout the rest of this file (the wiring functions below, all of which are
// unchanged) keeps working exactly as before — this conversion only touches how the markup
// itself is produced and mounted, not how the rest of the file finds or manipulates it.
function LightboxDom() {
  return (
    // A modal <dialog>: the page behind is inert. Fullscreen goes on `.lb-surface`, as a dialog can't be fullscreen.
    <dialog
      id="screenshot-lightbox"
      classList={{ 'lb--ff-android': FIREFOX_ANDROID }}
      aria-labelledby="lb-caption-text lb-title"
    >
      <div class="lb-surface" tabindex="-1" autofocus>
        <span id="lb-title" hidden>
          media viewer
        </span>
        {/* The media and the lightbox's own controls: all but the TV's remote, docked under them. */}
        <div class="lb-stage">
          <div class="lb-backdrop" />
          <button class="lb-btn lb-glass lb-prev" aria-label="Previous screenshot">
            <ChevronLeft />
          </button>
          {/* The picture's box while it loads: an <img> without a src would draw its alt. */}
          <div class="lb-frame" style={{ display: 'none' }} aria-hidden="true" />
          <img class="lb-img" src="" alt="Screenshot" />
          {/* The neighbour a horizontal swipe drags in beside the item. */}
          <img class="lb-peek" alt="" aria-hidden="true" />
          <video class="lb-video" playsinline />
          <button class="lb-btn lb-glass lb-next" aria-label="Next screenshot">
            <ChevronRight />
          </button>
          <div class="lb-error lb-glass" style={{ display: 'none' }} role="alert">
            <TriangleAlert class="lb-error-icon" />
            <p class="lb-error-msg" />
            <button class="btn--on-media btn--on-media-retry">Retry</button>
          </div>
          <div class="lb-seek-flash lb-glass lb-seek-flash-left" aria-hidden="true">
            <Rewind /> <span class="lb-seek-flash-n" />
          </div>
          <div class="lb-seek-flash lb-glass lb-seek-flash-right" aria-hidden="true">
            <span class="lb-seek-flash-n" /> <FastForward />
          </div>
          {/* Shown while a trailer isn't playing; under a finger, also with the controls, as their play/pause. */}
          <button class="lb-bigplay lb-glass" aria-label="Play trailer">
            <Play class="lb-icon-off" />
            <Pause class="lb-icon-on" />
            <RotateCcw class="lb-bigplay-replay" />
            <span class="lb-bigplay-replay">Replay</span>
          </button>
          <button class="btn--glass btn--glass-unmute lb-unmute lb-glass">
            <VolumeX />{' '}
            {lbTvTrailer() ? 'Click the TV for sound' : presented() ? 'Muted while presenting · Unmute' : 'Unmute'}
          </button>
          {/* A live trailer plays on the TV only: said over its poster, so it never looks stuck. */}
          <p class="chip--status chip--status-tv lb-tvplaying lb-glass" aria-hidden="true">
            <Cast /> Playing on TV
          </p>
          {/* The seek line across the top, the buttons and time below it (YouTube's). */}
          <div class="lb-vctrls" style={{ display: 'none' }}>
            <input
              class="lb-vc-scrub"
              type="range"
              min="0"
              max="1"
              step="0.001"
              value="0"
              aria-label="Seek"
              tabindex="-1"
            />
            <div class="lb-vc-row">
              {/* Two-state controls draw both icons; `lb-on` picks which shows. */}
              <button class="lb-vc-btn lb-glass lb-vc-play" aria-label="Play">
                <Play class="lb-icon-off" />
                <Pause class="lb-icon-on" />
              </button>
              <button class="lb-vc-btn lb-glass lb-vc-mute" aria-label="Mute">
                <Volume2 class="lb-icon-off" />
                <VolumeX class="lb-icon-on" />
              </button>
              <span class="lb-vc-time lb-glass">0:00 / 0:00</span>
            </div>
          </div>
          <div class="lb-toolbar">
            {/* The list stepper, on the thing it changes; ↑/↓ first, so they stay put whatever the name's length. */}
            <div class="lb-caption lb-glass">
              <a class="lb-game-prev" aria-label="Previous game">
                <ChevronUp />
              </a>
              <a class="lb-game-next" aria-label="Next game">
                <ChevronDown />
              </a>
              <span class="lb-caption-text" id="lb-caption-text" />
              <span class="lb-caption-pos" />
            </div>
            {/* Its full wording ("Screenshot 3 of 12") is the status line's, below. */}
            <div class="lb-counter lb-glass" aria-hidden="true">
              <span class="lb-counter-n" />
              <span class="lb-counter-name" />
              <span class="lb-counter-date" />
            </div>
            <div class="lb-toolbar-right">
              {/* P for the mouse, one button whatever it says: a press keeps its focus. */}
              <Show when={!live()}>
                <button
                  class="lb-present lb-glass"
                  classList={{ 'lb-present--named': !!presented() }}
                  aria-label={isOnTv() ? 'On TV: present again' : 'Present this media'}
                  aria-keyshortcuts="P"
                  title={isOnTv() ? 'On the second screen: present again (P)' : 'Present on second screen (P)'}
                  onClick={presentFromLb}
                >
                  <Show when={isOnTv()} fallback={<Cast />}>
                    <span class="lb-present-dot" />
                  </Show>
                  <Show when={presented()}>{isOnTv() ? 'On TV' : 'Present'}</Show>
                </button>
              </Show>
              <button class="lb-fullscreen lb-glass" aria-label="Enter fullscreen">
                <Maximize class="lb-icon-off" />
                <Minimize class="lb-icon-on" />
              </button>
              <button class="lb-zoom lb-glass" aria-label="Zoom" aria-pressed="false">
                <ZoomIn />
              </button>
              <button class="lb-close lb-glass" aria-label="Close lightbox">
                <X />
              </button>
            </div>
          </div>
          <p class="lb-status visually-hidden" role="status" />
          <div class="lb-osd lb-glass" aria-hidden="true">
            <Play class="lb-osd-play" />
            <Pause class="lb-osd-pause" />
            <VolumeX class="lb-osd-mute" />
            <Volume2 class="lb-osd-unmute" />
            <span class="lb-osd-time" />
            <span class="lb-osd-bar" />
          </div>
          <p class="lb-hint lb-glass" aria-hidden="true" />
        </div>
        {/* Not only while open: gone on close, the media would jump as the lightbox fades out. */}
        <Show when={presented()}>
          <Show when={live()} fallback={<PresentationChip docked onOpen={goLive} onStop={stopPresentingFromLb} />}>
            <div class="lb-live" role="group" aria-label="Live on TV">
              <strong class="lb-live-label">
                <Cast />
                Live on TV
              </strong>
              <span class="lb-live-note">The room sees every step</span>
              <button class="btn lb-live-back" onClick={backToPreview}>
                Back to preview
              </button>
              <IconButton
                kind="ghost"
                class="icon-btn--ghost-present"
                label="Stop presenting"
                title="Stop presenting"
                onClick={stopPresentingFromLb}
              >
                <X />
              </IconButton>
            </div>
          </Show>
        </Show>
      </div>
    </dialog>
  );
}

// ── Event wiring ───────────────────────────────────────────────────────────
// Unchanged from the original file (still plain imperative addEventListener wiring against
// `lb.querySelector(...)`, not JSX event props) — these bind once, to a singleton element
// that (like the original) never gets torn down/rebuilt, so there's no fine-grained-vs-coarse
// reactivity question to answer here the way panel.tsx had for its own repeatedly-rebuilt
// body: the actual per-shot update logic lives in `drawLbItem` and `syncLbList` below (run by a
// `createEffect` over the signals above), not in these handlers.

function wireButtons() {
  const { lb, prev, next, fullscreen, zoom } = dom!;
  // Esc, or Android's Back: closed the same way as from ×. `close` covers a dialog the browser
  // closed itself, when it won't let `cancel` be cancelled (no user activation since the last one).
  lb.addEventListener('cancel', (e) => {
    e.preventDefault();
    closeLightbox();
  });
  lb.addEventListener('close', closeLightbox);
  // A click, not a drag that ended there (panning a zoomed picture past its edge).
  const backdrop = lb.querySelector<HTMLElement>('.lb-backdrop')!;
  let downX = 0,
    downY = 0;
  backdrop.addEventListener('pointerdown', (e) => ((downX = e.clientX), (downY = e.clientY)));
  backdrop.addEventListener('click', (e) => {
    if (Math.hypot(e.clientX - downX, e.clientY - downY) < 5) closeLightbox();
  });
  lb.querySelector('.lb-close')!.addEventListener('click', closeLightbox);
  lb.querySelector('.btn--on-media-retry')!.addEventListener('click', retryCurrentShot);
  prev.addEventListener('click', () => stepLightbox(-1));
  next.addEventListener('click', () => stepLightbox(1));
  // Links to the game they step to: a plain click steps here, any other is the browser's.
  for (const [sel, dir] of [
    ['.lb-game-prev', -1],
    ['.lb-game-next', 1],
  ] as const) {
    const link = lb.querySelector<HTMLElement>(sel)!;
    pressOnSpace(link);
    link.addEventListener('click', (e) => {
      if (!isPlainClick(e as MouseEvent)) return;
      e.preventDefault();
      stepGameNav(dir);
    });
  }
  fullscreen.addEventListener('click', toggleLbFullscreen);
  zoom.addEventListener('click', toggleZoom);
}

function wireKeyboard() {
  const { lb } = dom!;
  document.addEventListener(
    'keydown',
    (e) => {
      if (!isLightboxOpen()) return;
      // A dialog over this one (the shortcuts) has the keyboard.
      if ([...document.querySelectorAll('dialog[open]')].some((d) => d !== lb)) return;
      // Ctrl/⌘/Alt+key is the browser's (reload, find, print); Shift is part of some bindings.
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // The scrubber, focused by a click, takes no key of its own: the shortcuts stay the same wherever focus is.
      if ((e.target as Element).classList.contains('lb-vc-scrub') && /^(Arrow|Home|End|Page)/.test(e.key))
        e.preventDefault();
      // The keyboard gets no chrome; Tab, moving focus onto it, does — and keeps it while focus is on a control.
      if (e.key !== 'Tab' && e.key !== 'Shift' && !(e.target as Element).closest('button, a, input')) hideLbChrome();

      // Focus trap
      if (e.key === 'Tab') {
        showLbChrome();
        schedHideLbChrome();
        const focusable = getFocusable(lb);
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
        return;
      }

      const trailer = lbTrailerShown();

      // A zoomed picture: the arrows pan it, and Esc zooms back out before it closes anything.
      if (isZoomed() && e.key.startsWith('Arrow')) {
        e.preventDefault();
        const [dx, dy] = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]!;
        panBy(dx * LB_PAN_STEP, dy * LB_PAN_STEP);
        return;
      }
      if (isZoomed() && e.key === 'Escape') {
        e.preventDefault(); // or the dialog's `cancel` would close it too
        resetZoom();
        return;
      }
      // ←/→ always step, a trailer playing or not; seeking is Shift+←/→ and J/L (YouTube's).
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const dir = e.key === 'ArrowRight' ? 1 : -1;
        if (!e.shiftKey) lightboxCommand(e.key);
        else if (trailer) {
          seekLb(dir * LB_SEEK_SECONDS);
          osdLb('seek', lbTrailerTime());
        }
      }
      if (trailer && ['j', 'J', 'l', 'L'].includes(e.key)) {
        seekLb((e.key.toLowerCase() === 'l' ? 1 : -1) * LB_LONG_SEEK_SECONDS);
        osdLb('seek', lbTrailerTime());
      }
      // Home/End, ↑/↓ and R — the same random pick the panel offers: page-level shortcuts are all
      // blocked while the lightbox is open (panelKeyboard.ts hands it the keyboard wholesale).
      if (['Home', 'End', 'ArrowUp', 'ArrowDown', 'r', 'R'].includes(e.key)) {
        e.preventDefault();
        lightboxCommand(e.key);
      }
      if (e.key === 'p' || e.key === 'P') {
        e.preventDefault();
        e.stopImmediatePropagation(); // panelKeyboard.ts's P would present the panel's item too
        if (!e.repeat) presentFromLb();
        return;
      }
      if (e.key === 'f' || e.key === 'F') toggleLbFullscreen();
      if ((e.key === 'z' || e.key === 'Z') && !trailer) toggleZoom();
      if (trailer) {
        // A focused button or link takes Space as its own press.
        if (e.key === ' ' && !(e.target as HTMLElement).closest('button, a')) {
          e.preventDefault();
          osdLb(lbPausedNow() ? 'play' : 'pause');
          toggleLbPlay();
        }
        if (e.key === 'm' || e.key === 'M') {
          const muted = lbMutedNow();
          toggleLbMute();
          osdLb(muted ? 'unmute' : 'mute');
        }
      }
    },
    { signal: _lbSignal },
  );
}

// A press on the docked strip leaves the focus in the lightbox, whose keys go on stepping the preview: a button never
// takes it, its seek bar (which has to, to be dragged) gives it back once let go.
function wireRemotePress() {
  const { lb, surface } = dom!;
  let back: HTMLElement | null = null;
  lb.addEventListener('pointerdown', (e) => {
    if (!onRemote(e)) return;
    const on = document.activeElement;
    back = on && lb.contains(on) && !on.closest(LB_DOCK) ? (on as HTMLElement) : surface;
  });
  lb.addEventListener('mousedown', (e) => {
    // Without a press going on: a touch's, sent once it's over.
    if (onRemote(e) && !(back && (e.target as Element).matches('input'))) e.preventDefault();
  });
  const letGo = () => {
    const to = back;
    back = null;
    if (to) setTimeout(() => document.activeElement?.closest('.present-chip--docked') && to.focus());
  };
  for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, letGo, { signal: _lbSignal });
}

// ── Mount ────────────────────────────────────────────────────────────────
// Replaces the original lazy-singleton `getLightbox()` — mounted eagerly, once, from
// `initLightbox` (called once for the whole app, from AppShell.tsx's own `onMount` — see
// docs/dev/panel-and-lightbox.md), same "exists exactly once for the app's whole lifetime" shape
// the lazy getter amounted to in practice (nothing else ever unmounts it), just created up front
// instead of on first open — negligible cost for a
// ~20-node static tree, and `dom` then holds its parts for good.
function mountLightboxDom(): () => void {
  const dispose = render(() => <LightboxDom />, document.body);
  mountParts(document.getElementById('screenshot-lightbox') as HTMLDialogElement);
  detachLbVideo(); // a closed lightbox shows nothing, so it holds no media element
  const signal = _lbSignal!;
  wireButtons();
  wireKeyboard();
  wireRemotePress();
  wireChrome(signal);
  wireTrailer(shownItem, signal);
  wireGestures(
    {
      step: (dir) => stepLightbox(dir, true),
      stepGame: (dir) => stepGameNav(dir, true),
      close: closeLightbox,
      mediaCount: () => shots().length,
      hasGameList: () => _getGamePosition() !== null,
      neighbourThumb(dir) {
        const list = shots();
        const next = list[(idx() + dir + list.length) % list.length];
        return next.type === 'video' ? next.thumb : next.thumb || next.main!;
      },
    },
    signal,
  );
  return dispose;
}

// ── Public API ─────────────────────────────────────────────────────────────

// `live`: on what's already on the TV, which then follows it; any other open is a preview while presenting.
export function openLightbox(game: ReadonlyGame, idxOrShotId: number | string, { live = false } = {}) {
  // Only on a real open: this is also how an already-open lightbox is re-pointed at another game
  // (↑/↓ — see AppShell's onGameNav), and capturing focus again there would remember an element
  // inside the lightbox itself, so closing would restore focus to something already hidden.
  if (!isLightboxOpen()) _lbPrevFocus = document.activeElement;
  pushOverlayEntry('lightbox', closeLightbox, urlWithoutShot);
  const newShots = gameMediaItems(game);
  // Batched: setLbGame alone would otherwise let the render effect below run once with the new
  // game's (possibly shorter) media list but the previous game's stale idx, indexing past the
  // end of the new list.
  batch(() => {
    setLive(live);
    setLbGame(game);
    setIdx(resolveShotIndex(newShots, idxOrShotId));
  });
  // A deliberate open supersedes any pending "take the media when it lands" latch.
  setAwaitingMedia(null);
  lbShotChosen = true;
  const { lb } = dom!;
  // Focuses the surface (`autofocus`): the shortcuts work from there, and nothing shows a ring.
  if (!lb.open) {
    lb.showModal();
    openLbChrome();
    if (!lbHintShown()) showLbHint(LB_HINT_KEY, controlsHint); // the preview's first
  }
  document.body.classList.add('lb-open'); // a modal dialog doesn't stop the page scrolling
  _onLightboxParamChange(newShots[idx()].shotId);
}

// Re-points an already-open lightbox at another game — ↑/↓ and R, via AppShell's `onGameNav`/
// `onGameRandom`. Separate from `openLightbox` because the shot to land on depends on the one
// being left, which only this module knows: paging through a list is a browse, so it lands on
// real media rather than on the banner `openLightbox(game, 0)` used to pick (see
// `preferredShotIndex`).
// A game paged back to lands on the item the viewer picked there, for the session.
const lbLastShot = new Map<number, string>();
// Whether the item on screen is the viewer's pick (opened on or stepped to), not a game step's landing.
let lbShotChosen = false;

// Where `appid`'s remembered item sits in `list`, else where a game step lands leaving `leaving`.
function landingIndex(appid: number, list: MediaItem[], leaving: ShotKind) {
  const remembered = list.findIndex((s) => s.shotId === lbLastShot.get(appid));
  return remembered >= 0 ? remembered : preferredShotIndex(list, leaving);
}

export function repointLightboxGame(game: ReadonlyGame) {
  const left = shownItem();
  const leavingGame = lbGame();
  // A lone banner is no pick: it stands in while the game's media load.
  if (left && leavingGame && lbShotChosen && shots().length > 1) lbLastShot.set(leavingGame.appid, left.shotId);
  lbShotChosen = false;
  // A pending latch's kind carries on through a game still loading: its lone banner is no Cover.
  const leaving: ShotKind =
    untrack(awaitingMedia) ?? (left?.shotId === 'banner' && shots().length > 1 ? 'cover' : (left?.type ?? 'image'));
  const next = gameMediaItems(game);
  const target = landingIndex(game.appid, next, leaving);
  // A lone banner means this row's media are still loading — there is nothing else to show
  // *yet*. Latch the intent so the first real media to arrive is taken (see the effect at the
  // foot of this file); without it the banner would simply stay up, which is the whole reason
  // paging through a list used to be unrewarding.
  batch(() => {
    setAwaitingMedia(next.length === 1 ? leaving : null);
    setLbGame(game);
    setIdx(target);
  });
  _onLightboxParamChange(next[target].shotId);
}

function closeLightbox() {
  if (!isLightboxOpen()) return; // the `close` event that follows our own close()
  flushLbTv(); // a step closed within its settle still reaches the TV
  cancelLbLoads(); // a burst's deferred loads would fire into the closed dialog
  lbImgToken++;
  setLbGame(null);
  setAwaitingMedia(null);
  lbDrawn = null;
  const { lb, frame } = dom!;
  resetLbTrailer();
  frame.style.display = 'none';
  lb.close();
  lb.classList.remove('lb--tv-failed');
  resetLbChrome();
  document.body.classList.remove('lb-open');
  if (isFullscreen()) exitFullscreen();
  _onLightboxParamChange(null);
  popOverlayEntry('lightbox');
  const prev = _lbPrevFocus as HTMLElement | null;
  handOffFocus(() => focusVisible(prev), focusFirst('#panel-hero .panel-hero-open'));
  _lbPrevFocus = null;
}

function stepLightbox(dir: number, swipe = false) {
  // A lone Cover (media still loading): no step, so no pick that would cancel the latch.
  if (shots().length <= 1) return;
  // The viewer has taken over: whatever is on screen from here on is their choice, so the latch
  // must never move it under them.
  setAwaitingMedia(null);
  lbShotChosen = true;
  const list = shots();
  const next = (idx() + dir + list.length) % list.length;
  // Entering from the side actually moved toward, so a wrap to the Cover slides in from the left —
  // except after a swipe, where it follows the finger.
  lbStep = { dir: swipe ? dir : Math.sign(next - idx()) || dir, axis: 'x', swipe };
  setIdx(next);
  _onLightboxParamChange(list[next].shotId);
}

// Absolute jump (Home/End) — still animates in the right direction rather
// than always sliding one way, same as a multi-step stepLightbox would.
function gotoLightbox(target: number) {
  if (target === idx()) return;
  setAwaitingMedia(null); // same reason as stepLightbox's
  lbShotChosen = true;

  lbStep = { dir: target > idx() ? 1 : -1, axis: 'x', swipe: false };
  setIdx(target);
  _onLightboxParamChange(shots()[target].shotId);
}

// The caption, rendered on its own rather than as part of `syncLbList` below. It carries
// the game/shot identity that used to exist only as invisible alt text (see `label` there), so
// switching games while the lightbox stays open (↑/↓, R) is visibly confirmed even when the new
// shot looks much like the old one — plus the position in the *list*, which the `Screenshot 1 of 12` media
// counter says nothing about. Split out because it's the one part reading the host's list
// position: that read must stay tracked for the position to follow a list still streaming in,
// and must not drag the rest along with it each time. Two text writes, no media.
function renderLbCaption() {
  if (!dom) return;
  const { caption } = dom;
  const name = gameName();
  const pos = _getGamePosition();
  // "game", or it couldn't be told from the media counter beside it.
  const posEl = caption.querySelector<HTMLElement>('.lb-caption-pos')!;
  posEl.textContent = pos ? `game ${pos.index + 1} / ${pos.total}` : '';
  posEl.style.display = pos ? '' : 'none';
  caption.querySelector<HTMLElement>('.lb-caption-text')!.textContent = name;
  caption.style.display = name || pos ? '' : 'none';
  // Hidden with nothing to step to (a standalone lookup), out of the focus trap too (getFocusable);
  // shown only with the panel bar's targets, so a shown link always has its href.
  const to = stepTargets();
  for (const [sel, appid] of [
    ['.lb-game-prev', to?.prev],
    ['.lb-game-next', to?.next],
  ] as const) {
    const a = caption.querySelector<HTMLAnchorElement>(sel)!;
    a.style.display = pos && appid != null ? '' : 'none';
    if (appid != null) pointGameLink(a, appid);
  }
}

function lbTranslate(axis: SwipeAxis, px: number) {
  return axis === 'y' ? `0 ${px}px` : `${px}px 0`;
}

// The item stepped from is pushed out from where it was (where a swipe left it) as the new one enters, the two a
// screen apart: overlapping, mismatched pictures read as a blur.
function pushOutLbItem(swipeLeft: DOMRect | null, axis: SwipeAxis, enterFrom: number) {
  const { img, frame } = dom!;
  const video = lbShowingVideo() ? dom!.video : null;
  const picture = lbShowingImage() && img.style.opacity !== '0' && !!img.getAttribute('src');
  const framed = !video && !picture && lbShowingImage() && frame.style.display !== 'none';
  const rect = swipeLeft ?? (video ?? (framed ? frame : img)).getBoundingClientRect();
  if (!rect.width) return;
  let ghost: HTMLElement | null;
  if (video) {
    // A still of it: the video is detached at once, which would leave a black frame.
    ghost = trailerStill(video);
    if (!ghost) return;
  } else if (picture || framed) {
    ghost = (picture ? img : frame).cloneNode() as HTMLElement;
    ghost.removeAttribute('style');
  } else return;
  ghost.className = framed ? 'lb-ghost lb-frame' : 'lb-ghost';
  ghost.ariaHidden = 'true';
  ghost.style.setProperty('--lb-exit-to', lbTranslate(axis, -enterFrom));
  // The box it had on screen, its picture contained as it was: a video letterboxed, a thumbnail in its full image's box.
  Object.assign(ghost.style, {
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
  });
  ghost.addEventListener('animationend', () => ghost.remove(), { once: true });
  img.before(ghost);
}

// Named for the side the new item comes in from, the one stepped toward: the next media from the
// right, the next game from the bottom.
function enterLbItem(el: HTMLElement, base: string, dir: number, axis: SwipeAxis, enterFrom: number) {
  el.style.removeProperty('--lb-enter-from');
  if (dir === 0) {
    el.className = base;
    return;
  }
  el.style.setProperty('--lb-enter-from', lbTranslate(axis, enterFrom));
  const from = axis === 'y' ? (dir > 0 ? 'bottom' : 'top') : dir > 0 ? 'right' : 'left';
  // A slide still running would carry on from where it is (same animation name): restart it.
  el.className = base;
  void el.offsetWidth;
  el.className = `${base} lb-anim-${from}`;
  el.addEventListener('animationend', () => (el.className = base), { once: true });
}

// Draws the item on screen, when it becomes another one (`lbItemKey`). Imperative on purpose: each line is a targeted DOM
// write (no image flicker, trailer and slide restarted right) or a side effect, with no template for JSX to give.
function drawLbItem(key: string) {
  const { lb, img, frame, video } = dom!;
  const shot = shownItem()!;
  const { appid } = lbGame()!;
  const { dir, axis, swipe } = lbStep;
  lbStep = NO_STEP;
  const swiped = takeSwipe();
  const onTv = linked();
  const gameChanged = appid !== lbDrawn?.appid;
  resetZoom();
  // A step mid-slide ends the last one: its outgoing picture would cross the next.
  if (dir !== 0) for (const ghost of lb.querySelectorAll('.lb-ghost')) ghost.remove();
  const settling = dir !== 0 && Date.now() < lbStepBurstUntil;
  if (dir !== 0) {
    lbStepBurstUntil = Date.now() + LB_SETTLE_MEDIA_MS;
    lbStepGap = Date.now() - lbLastStepAt;
    lbLastStepAt = Date.now();
  }
  // Also the draw a held key's game step triggers as its media land (`dir` 0, the latch).
  const rapid = lbStepGap < LB_RAPID_MS && Date.now() - lbLastStepAt < LB_RAPID_MS;
  // Within a burst of keys the item swaps in place: a slide and fade restarting at every step reads as flicker.
  const animate = dir !== 0 && (!settling || swipe);
  // A screen away, or where a swipe's peek was.
  const enterFrom = swiped?.enterFrom ?? dir * (axis === 'y' ? innerHeight : innerWidth);
  const enter = (el: HTMLElement, base: string) => enterLbItem(el, base, animate ? dir : 0, axis, enterFrom);
  // A draw that isn't a step keeps the picture on screen until the next one's own is in, briefly; not on an open
  // (it'd be the last session's). A step never waits: an input acknowledged only once the network answers reads as late.
  const keep =
    dir === 0 && lbDrawn !== null && lbShowingImage() && img.style.opacity !== '0' && !!img.getAttribute('src');
  if (lbDrawn) flashLbCounter(gameChanged); // a step, not the open
  const leftAt = leaveLbTrailer(!gameChanged && shot.shotId === lbDrawn?.shotId);
  lbDrawn = { key, appid, shotId: shot.shotId };
  hideLbError();
  // Invalidate any image load still in flight from the last item — see lbImgToken decl.
  cancelLbLoads();
  lbImgToken++;
  if (animate) pushOutLbItem(swiped?.left ?? null, axis, enterFrom);
  if (shot.type === 'video' && !onTv) {
    frame.style.display = 'none';
    queueLbThumbPreloads();
    img.style.display = 'none';
    setLbLoading(false);
    attachLbVideo(); // before its slide
    enter(video, 'lb-video');
    showLbTrailer(shot, leftAt, settling);
  } else {
    hideLbTrailer();
    img.style.display = 'block';
    img.onload = null;
    img.onerror = null;
    if (shot.type === 'video') {
      // On the TV: its poster here (the <video> stays detached — see `attachLbVideo`), its controls the TV's.
      enter(img, 'lb-img');
      frame.style.display = 'none';
      queueLbThumbPreloads();
      img.style.opacity = '1';
      img.style.width = '';
      img.style.aspectRatio = '';
      img.src = shot.thumb || '';
      setLbLoading(false);
      showLbTvTrailer();
      syncZoomBtn();
    } else {
      // Until the full image loads, its thumbnail (often cached by the panel's filmstrip); the banner has no separate
      // one (thumb === main).
      loadLbImage(shot.main!, shot.thumb !== shot.main ? shot.thumb : undefined, {
        keep,
        // Mid-burst, only where it stops: each full image passed over would hold up the next one's thumbnail.
        deferMs: settling ? LB_SETTLE_MEDIA_MS : 0,
        standInDeferMs: rapid ? LB_RAPID_MS : 0,
        enter: () => {
          enter(img, 'lb-img');
          if (frame.style.display !== 'none') enter(frame, 'lb-frame');
        },
      });
    }
  }
  schedHideLbChrome();
  // A picture syncs it as it goes in (`loadLbImage`): reading its size here forced a layout on every step.
  if (!lbShowingImage()) syncZoomBtn();
  syncLbFullscreenShown();
}

// What the media list says of the item shown, on every change of either: the picture and trailer aren't touched.
function syncLbList(gameChanged: boolean, drawn: boolean) {
  const { lb, img, video, prev, next, counter } = dom!;
  const list = shots();
  const i = idx();
  const shot = list[i];
  const name = gameName();
  const pos = _getGamePosition();
  const label =
    `${name ? name + ' — ' : ''}${pos ? `game ${pos.index + 1} of ${pos.total} — ` : ''}` + mediaLabel(list, i);
  img.alt = label;
  video.setAttribute('aria-label', label);
  counter.querySelector('.lb-counter-n')!.textContent = `${i + 1} / ${list.length}`;
  counter.querySelector('.lb-counter-name')!.textContent = shot.name ? `· ${shot.name}` : '';
  counter.querySelector('.lb-counter-date')!.textContent = shot.date ? `· ${shot.date}` : '';
  counter.style.display = list.length > 1 ? '' : 'none';
  if (list.length === 1 && lbGame()?.mediaFailed) noteLb(MEDIA_FAILED);
  announceLb(
    gameChanged && name ? `${name}, ${pos ? `game ${pos.index + 1} of ${pos.total}, ` : ''}` : '',
    mediaLabel(list, i),
    linked,
  );
  prev.disabled = next.disabled = list.length <= 1;
  // A picture still loading makes them as it lands (`loadLbImage`): until then only the stale ones go.
  if (drawn || lb.classList.contains('lb--loading')) preloadLbNeighbours(shot.type === 'video' && 'fulls');
  else queueLbPreloads();
}

// The shown item's neighbours, made once the shown image is in or failed (a trailer at once): thumbnails ('thumbs', past
// a held key's pace), full images, posters, a trailer's manifest and hls.js ('fulls', past a burst); stale ones go.
function preloadLbNeighbours(create: 'thumbs' | 'fulls' | false) {
  const { lb } = dom!;
  const list = shots();
  const i = idx();
  const shot = list[i];
  // The shown item's thumbnail too: the step onto it would drop its preload mid-flight.
  const keep = new Set<string | undefined>([shot.thumb]);
  const preload = (src: string | undefined) => {
    if (!src || src === shot.main || lb.querySelector(`.lb-preload[data-src="${CSS.escape(src)}"]`)) return;
    const pre = document.createElement('img');
    pre.className = 'lb-preload';
    pre.dataset.src = src;
    pre.addEventListener('load', () => lbLoadedSrcs.add(src), { once: true });
    pre.src = src;
    pre.style.cssText = 'position:absolute;width:0;height:0;opacity:0;pointer-events:none';
    lb.appendChild(pre);
  };
  for (const offset of [-1, 1]) {
    const adjacent = list[(i + offset + list.length) % list.length];
    if (!adjacent) continue;
    const preloadSrc = adjacent.type === 'video' ? adjacent.thumb : adjacent.main;
    const thumb = adjacent.type !== 'video' && adjacent.thumb !== adjacent.main ? adjacent.thumb : undefined;
    keep.add(preloadSrc).add(thumb);
    if (create === 'thumbs') preload(thumb);
    if (create !== 'fulls') continue;
    preload(preloadSrc);
    if (adjacent.type === 'video' && adjacent.hls && !_lbPrefetchedHls.has(adjacent.hls)) {
      _lbPrefetchedHls.add(adjacent.hls);
      fetch(adjacent.hls).catch(() => {});
      loadHlsModule().catch(() => {}); // warm it ahead of time — see its own comment above
    }
  }
  lb.querySelectorAll<HTMLImageElement>('.lb-preload').forEach((el) => {
    if (keep.has(el.dataset.src ?? '')) return;
    if (!el.complete) el.removeAttribute('src'); // a removed <img> downloads on
    el.remove();
  });
}

// What makes the item on screen another one: a picture's URL too (the guessed Cover and the real one share an id), but
// not a trailer's, which a refresh changes under one playing: only whether it has one, and whether it's on the TV.
function lbItemKey() {
  const game = lbGame();
  const shot = shownItem();
  if (!game || !shot) return null;
  const media = shot.type === 'video' ? `${!!shot.hls} ${linked()}` : shot.main;
  return `${game.appid} ${shot.shotId} ${media}`;
}

// The item shown failed to load here, not on the TV: a refresh tries it again.
function lbRetriable() {
  const { lb, error } = dom!;
  if (error.style.display === 'none' || lb.classList.contains('lb--tv-failed')) return false;
  return lbShowingImage() || lbTrailerRetriable();
}

// The module's effects: page-lifetime, so never disposed.
createRoot(() => {
  // Presenting over ends live, whoever ended it: presenting again, or its window back, starts from a preview.
  createEffect(() => {
    if (!presented()) setLive(false);
  });
  // Consumes the `awaitingMedia` latch (see `repointLightboxGame`): a game paged onto before
  // its media had loaded has only its banner to offer, so the moment the real media
  // lands, take it. Created *before* the draw effect below so it runs first within the same
  // flush — the draw then happens once, on the shot actually wanted, rather than painting the
  // banner and immediately replacing it. Deliberately one-shot and cancelled by any viewer
  // input that moves the media (a step `stepLightbox`/`gotoLightbox` takes — not one on a lone
  // Cover, with nothing to step to — or a fresh open/close), so it can never move an image
  // out from under someone who is looking at it.
  createEffect(() => {
    const list = shots();
    const leaving = untrack(awaitingMedia);
    if (!leaving || list.length <= 1) return;
    setAwaitingMedia(null);
    const target = landingIndex(lbGame()!.appid, list, leaving);
    if (target === 0) return; // the Cover wanted, or trailers but no screenshots (not worth autoplaying unasked)
    setIdx(target);
    _onLightboxParamChange(list[target].shotId);
  });
  // Draws the item when it becomes another one, what the list says of it on any media change.
  createEffect(() => {
    const key = lbItemKey();
    gameName();
    lbGame()?.mediaFailed; // a failed load on the lone Cover shown: say so
    if (key === null) return;
    // Untracked: the list position recomputes on every batch of streaming rows (`renderLbCaption` follows it).
    untrack(() => {
      const gameChanged = lbGame()!.appid !== lbDrawn?.appid;
      const draw = key !== lbDrawn?.key || lbRetriable();
      if (draw) drawLbItem(key);
      syncLbList(gameChanged, draw);
    });
  });
  // Steers the TV: a step is presented at once, then a burst's later steps only where it stops (after the
  // settle); not while a game's media are still loading (the latch above picks what it lands on).
  createEffect(() => {
    const now = linked();
    const fresh = now && !lbTvLinked;
    lbTvLinked = now;
    const game = lbGame();
    const shot = shownItem();
    if (!now || !game || !shot) return cancelLbTv();
    // Media just in with the latch still set: the latch's effect may run after this one, so wait for its pick.
    if (awaitingMedia() && (detailsPending(game) || shots().length > 1)) return cancelLbTv();
    if (isOnTv()) return cancelLbTv();
    clearTimeout(lbTvTimer);
    // What's on screen when it goes: any change since would have rescheduled it.
    // eslint-disable-next-line solid/reactivity -- read once when the settle ends, from a timer: nothing to track
    lbTvSend = () => {
      const g = lbGame();
      const item = shownItem();
      if (g && item) present(g, item.shotId, undefined, { silent: true });
    };
    const settle = presented()?.appid === game.appid ? LB_SETTLE_MEDIA_MS : LB_SETTLE_GAME_MS;
    const burst = Date.now() < lbTvBurstUntil;
    lbTvBurstUntil = Date.now() + settle;
    if (fresh || !burst) flushLbTv();
    else lbTvTimer = setTimeout(flushLbTv, settle);
  });
  // Mirrors the TV's report on a live item: its failure (stills too: the TV can fail where this didn't), a trailer's state.
  createEffect(() => {
    const pb = playback();
    const on = presented();
    const onTv = linked();
    lbTvTrailer();
    if (!dom) return;
    const { lb } = dom;
    // On the item here only: a step's present goes out after its settle.
    const here = on && on.appid === lbDrawn?.appid && on.item.shotId === lbDrawn.shotId ? pb : null;
    const failed = onTv && !!here?.failed;
    if (failed !== lb.classList.contains('lb--tv-failed')) {
      lb.classList.toggle('lb--tv-failed', failed);
      if (failed)
        showLbError("Couldn't load on the TV."); // an alert: said as it shows
      else hideLbError();
    }
    untrack(() => syncLbTvTrailer(here));
  });
  // Says what the lightbox is, on opening while presenting and at each change.
  const tvState = createMemo(() => (lbGame() === null ? 'closed' : !presented() ? 'off' : live() ? 'live' : 'preview'));
  let lastTvState = 'closed';
  createEffect(() => {
    const now = tvState();
    if (!dom) return;
    if (now === 'live') noteLb('Live on TV');
    if (now === 'preview') {
      noteLb('Preview');
      showLbHint(LB_PREVIEW_HINT_KEY, () => "The room doesn't see this preview · P presents it");
    }
    if (now === 'off' && lastTvState !== 'closed')
      noteLb(lbStopped ? 'Stopped presenting' : 'Presentation window closed');
    if (now === 'off' && lastTvState === 'preview') keepLbSilence();
    // Presenting again by itself (the window's late hello): the trailer may have been playing aloud.
    if (now === 'preview' && lastTvState === 'off' && lbShowingVideo()) startLbMuted();
    // The app's status line is inert under it: it says what the TV does. Live, it does in its own words.
    announceThrough(now === 'closed' || now === 'live' ? null : (message) => noteLb(message));
    // Gone with the focus in it (the remote, the live strip, Present), the lightbox has that back.
    if (now !== 'closed' && lastTvState !== 'closed' && focusLost()) dom.surface.focus();
    lbStopped = false;
    lastTvState = now;
  });
  createEffect(() => {
    if (shots().length) renderLbCaption();
  });
});
