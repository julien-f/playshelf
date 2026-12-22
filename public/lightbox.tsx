import { pushOverlayEntry, popOverlayEntry } from './overlayHistory.ts';
import { loadHlsModule, playHls, stopHls, trailerStill } from './hlsPlayer.ts';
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
import type { HlsVideo } from './hlsPlayer.ts';
import IconButton from './IconButton.tsx';
import { PresentationChip } from './PresentationChip.tsx';
import { announceThrough } from './announce.ts';
import { NO_CLOCK, tvClock, tvTime } from './tvClock.ts';
import { urlWithoutShot } from './urlState.ts';
import { focusFirst, focusLost, focusVisible, handOffFocus } from './focusHandoff.ts';
import { gameMediaItems, resolveShotIndex, preferredShotIndex, mediaLabel } from './mediaItems.ts';
import type { MediaItem, ShotKind } from './mediaItems.ts';
import type { Game, ReadonlyGame } from './types.ts';
import { detailsPending, fmtTime, isPlainClick, MEDIA_FAILED, pressOnSpace } from './utils.ts';
import { pointGameLink } from './gameLink.ts';
import { stepTargets } from './panelNav.ts';
import { loadedWhen, morph } from './viewTransition.ts';
import { decideSwipeAxis, resolveSwipe, LB_SWIPE_RESISTANCE } from './lightboxSwipe.ts';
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
import { storageGet, storageSet } from './safeStorage.ts';

// ── State ──────────────────────────────────────────────────────────────────
// Converted from plain module-level variables to Solid signals for
// the state that actually needs to trigger the (still deliberately imperative — see the
// header comment above `renderLightbox` further down) per-step render: the open game and
// `idx`. Zoom/pan (`lbZoom`/`lbPanX`/`lbPanY`) and the slide-direction flag (`lbLastDir`)
// stay plain variables, unchanged — nothing in JSX ever reads them (they only ever drive a
// direct `img.style.transform`/animation-class write inside already-imperative gesture code),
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
const gameName = () => lbGame()?.name ?? '';
// Live, the lightbox steers the TV (the effect at the foot of this file); else, while presenting, it's a preview. Per open,
// or until presenting ends; a closing one keeps it, for its strip to fade out with it.
const [live, setLive] = createSignal(false);
const linked = createRoot(() => createMemo(() => lbGame() !== null && !!presented() && live()));
// Whether the item shown is what's on the TV.
const isOnTv = createRoot(() =>
  createMemo(() => {
    const on = presented();
    return !!on && on.appid === lbGame()?.appid && on.item.shotId === shots()[idx()]?.shotId;
  }),
);
// The game and item `renderLightbox` last drew, so a render can tell a game step from a media step,
// and whether that one was the TV's (poster only), so leaving live on it doesn't start it here by itself.
let lbRenderedAppid: number | undefined;
let lbRenderedShotId: string | undefined;
let lbRenderedOnTv = false;
// A trailer held unloaded: the first play loads it, from `lbHeldAt`. `lbWaits`: until the viewer's press (it was on
// the TV, just sent there, or paused), not only a burst's end.
let lbHeld = false;
let lbHeldAt = 0;
let lbWaits = false;
// Whether the viewer chose the trailer's moment (sought, played, paused or unmuted it): P then starts the TV there.
let lbChosen = false;
// Sent to the TV, or presenting ended over it: it's muted here until unmuted.
let lbSilenced = false;
// Whether a preview has sound, the TV having the room's: unmuted, until the lightbox closes.
let lbPreviewSound = false;
// Its start, once the stream's metadata is in; dropped by the next render (a step before it loads).
let lbHeldStart: (() => void) | null = null;
// A live trailer on screen: its controls drive the TV and mirror its `playback`.
const [lbTvTrailer, setLbTvTrailer] = createSignal(false);
// The TV's playhead as last reported, run on locally between its 1 s reports.
let lbTvClock = NO_CLOCK;
let lbTvTick: ReturnType<typeof setInterval> | undefined;
// The scrubber's own value wins while it's dragged, and until the TV reports its seek (1 s at most).
let lbScrubDragged = false;
let lbScrubTarget: number | null = null;
let lbScrubUntil = 0;
let lbScrubTimer: ReturnType<typeof setTimeout> | undefined;
// The present waiting out the settle (`LB_SETTLE_*`), whether the next one goes at once (just live), and
// until when steps are a burst: its first goes at once, the rest wait for where it stops.
let lbTvTimer: ReturnType<typeof setTimeout> | undefined;
let lbTvSend: (() => void) | null = null;
let lbTvLinked = false;
let lbTvBurstUntil = 0;
// Stop presenting came from the lightbox: said as a stop, not as a lost window.
let lbStopped = false;
const LB_SETTLE_MEDIA_MS = 200;
// Until when steps are a burst (a held key, quick taps): a trailer one lands on waits to start where it stops.
let lbStepBurstUntil = 0;
// A held key's pace (~30 steps a second): even thumbnails wait, since one that's started can't always be cancelled.
const LB_RAPID_MS = 100;
// How long a render that isn't a step (the media latch, a list refresh) keeps the picture for the next one's.
const LB_KEEP_MAX_MS = 150;
let lbLastStepAt = 0;
let lbStepGap = Infinity;
let lbSettleTimer: ReturnType<typeof setTimeout> | undefined;
const LB_SETTLE_GAME_MS = 400; // the TV's cross-fade: a held ↓ shouldn't flash half-loaded games at the room
let lbZoom = 1,
  lbPanX = 0,
  lbPanY = 0,
  lbLastDir = 0,
  lbVcTimer: ReturnType<typeof setTimeout> | undefined,
  lbCounterTimer: ReturnType<typeof setTimeout> | undefined;
// Bumped on every renderLightbox() call and loadLbImage(); a detached Image()'s decode checks it's still current
// before touching the shared img element, so a slow load from a shot the viewer already
// navigated away from can't clobber the one currently displayed — img is reused across shots
// same as videoEl's _hlsToken guard above.
let lbImgToken = 0;
// Which axis `lbLastDir` was a step along, so the enter animation comes from the side the
// viewer swiped toward: 'x' for media within a game, 'y' for a game step (↑/↓, the caption
// buttons, a vertical swipe). Reset with `lbLastDir` on every render.
let lbLastAxis: SwipeAxis = 'x';
// Whether that step was a swipe, which always slides: it follows the finger. Reset with `lbLastDir`.
let lbLastSwipe = false;

// The <video> is kept *out* of the DOM unless a video is actually on screen, and held by
// reference instead. It used to sit there from page load, which made every page of this app
// look like a video page to the rest of the browser: media-key routing, Picture-in-Picture
// affordances, and any extension that arms itself on the mere presence of a media element.
// Video Speed Controller is the concrete case — it binds keydown in the *capture* phase on
// `document` and swallows its own shortcuts (`r` among them) as soon as one connected <video>
// exists anywhere on the page, which silently killed this app's own R/↑/↓ before they were ever
// dispatched. Detached, none of that sees it; attached, such an extension is armed exactly while
// a trailer is playing, which is when its owner wants it. Held by reference rather than
// re-queried because `wireVideoControls` binds to it once at mount, while it is detached.
let lbVideoEl!: HlsVideo;
let lbVideoAnchor!: Element;
function attachLbVideo() {
  if (!lbVideoEl.isConnected) lbVideoAnchor.before(lbVideoEl);
}
function detachLbVideo() {
  lbVideoEl.remove();
}
function lbShowingVideo() {
  return lbVideoEl.isConnected;
}
function lbShowingImage() {
  const img = document.querySelector<HTMLElement>('#screenshot-lightbox .lb-img');
  return !!img && img.style.display !== 'none';
}
function lbFrame() {
  return document.querySelector<HTMLElement>('#screenshot-lightbox .lb-frame:not(.lb-ghost)')!;
}
// The box Steam's full image takes, its `.WxH.` from the URL: its frame and thumbnail fill it, so nothing jumps.
function lbUrlSize(src: string) {
  const m = /\.(\d+)x(\d+)\.\w+(?:\?|$)/.exec(src);
  return m && { w: Number(m[1]), h: Number(m[2]) };
}
function lbBoxWidth(w: number, h: number, cap = true) {
  return `min(100dvw, ${w / h} * (100dvh - var(--lb-dock))${cap ? `, ${w}px` : ''})`;
}
type LbFlashEl = HTMLElement & { _flashTimer?: ReturnType<typeof setTimeout> };

const LB_SEEK_SECONDS = 5;
const LB_DOUBLE_TAP_MS = 300;
const LB_DOUBLE_TAP_DIST = 30;

// The viewer drives it by keyboard: no chrome then, only brief feedback (`osdLb`); a pointer or a touch ends it.
let lbByKey = false;
let lbChromeTapTimer: ReturnType<typeof setTimeout> | undefined;
const LB_HINT_KEY = 'steam.isonoe.net:lightbox-hint-seen';
const LB_PREVIEW_HINT_KEY = 'steam.isonoe.net:lightbox-preview-hint-seen';
let endLbHint: (() => void) | null = null;
// The viewer's own mute choice, kept across trailers and visits (a browser's refused sound isn't one).
const LB_MUTED_KEY = 'steam.isonoe.net:lightbox-muted';
let lbBufferTimer: ReturnType<typeof setTimeout> | undefined;
// Whether the picture was last seen zoomed, so the zoom button resyncs only when that changes.
let lbZoomShown = false;
// Where a committed swipe left the item and its incoming neighbour, so the step carries on from there.
let lbSwipeLeft: DOMRect | null = null;
let lbSwipeEnterFrom: number | null = null;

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
// open, jumping straight to the new game's own media (see `renderLightbox`'s caption for how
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
  document.addEventListener('keydown', (e) => e.key !== 'Tab' && (lbByKey = true), {
    capture: true,
    signal: _lbSignal,
  });
  document.addEventListener('pointerdown', () => (lbByKey = false), { capture: true, signal: _lbSignal });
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
    clearInterval(lbTvTick);
    clearTimeout(lbScrubTimer);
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
  const shot = shots()[idx()];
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
  const shot = shots()[idx()];
  if (!game || !shot) return;
  flushLbTv(); // live, a step still settling: it's what's on screen
  if (linked() && !isOnTv()) return; // its media still loading: it goes once landed
  const from = !isOnTv() && lbShowingVideo() && lbChosen ? { startAt: lbLocalTime() } : undefined;
  if (!present(game, shot.shotId, from, { silent: true })) return;
  if (!linked()) holdSentTrailer();
  const on = presented()!;
  noteLb(document.getElementById('screenshot-lightbox')!, `${on.name}, ${on.spoken} sent to the TV`);
}

// Where the trailer here is, or will start.
function lbLocalTime() {
  return lbHeld ? lbHeldAt : lbVideoEl.ended ? 0 : lbVideoEl.currentTime;
}

// Sent to the TV, the trailer here waits, silent, where it was.
function holdSentTrailer() {
  if (!lbShowingVideo()) return;
  clearTimeout(lbSettleTimer);
  const lb = document.getElementById('screenshot-lightbox')!;
  if (!lbHeld && lb.classList.contains('lb--unstarted')) {
    lbHeldAt = lbVideoEl.currentTime;
    stopHls(lbVideoEl); // still loading: it would start once in
    lbHeld = true;
  } else lbVideoEl.pause();
  lbWaits = lbHeld;
  lbSilenced = true;
  startLbMuted(lb);
  syncLbPaused();
}

function backToPreview() {
  flushLbTv(); // a step still settling reaches the TV, as on close
  setLive(false);
}

// The docked remote's picture: live on what's on the TV, once its game is in.
function goLive() {
  void rejoin().then((how) => {
    if (how === 'failed' && isLightboxOpen())
      noteLb(document.getElementById('screenshot-lightbox')!, "Couldn't open what's on the TV");
  });
}

function stopPresentingFromLb() {
  lbStopped = true;
  stopPresenting();
}

function lbTvTime() {
  return tvTime(lbTvClock);
}

// Seeking, here or on the TV: Shift+←/→, J/L, a double-tap's third.
function seekLb(delta: number) {
  if (!lbTvTrailer()) {
    lbChosen = true;
    if (lbHeld) lbHeldAt = Math.max(0, lbHeldAt + delta);
    return seekVideo(lbVideoEl, delta);
  }
  control({ seekBy: delta });
  // Shown at once (the OSD, the line), the TV's report confirming it.
  lbTvClock = { ...lbTvClock, t: Math.max(0, lbTvTime() + delta), at: performance.now() };
  drawLbTvTime();
}

function lbPausedNow() {
  if (!lbTvTrailer()) return lbVideoEl.paused;
  const pb = playback();
  return !pb || pb.paused || pb.ended;
}

function toggleLbMute() {
  const pb = playback();
  if (!lbTvTrailer()) setLbMuted(!lbVideoEl.muted);
  else if (pb?.needsClick) noteLb(document.getElementById('screenshot-lightbox')!, 'Click the TV for sound');
  else control(pb?.muted ? 'unmute' : 'mute');
}

function drawLbTvTime() {
  const vc = document.querySelector<HTMLElement>('#screenshot-lightbox .lb-vctrls');
  if (!vc || lbScrubDragged || Date.now() < lbScrubUntil) return;
  const { dur } = lbTvClock;
  const t = lbTvTime();
  const scrub = vc.querySelector<HTMLInputElement>('.lb-vc-scrub')!;
  scrub.value = String(dur ? t / dur : 0);
  scrub.style.backgroundImage = lbScrubGradient(dur ? (100 * t) / dur : 0);
  syncLbTime(vc, t, dur);
}

// Mirrors the TV's report on a live item: its failure (stills too: the TV can fail where this didn't),
// and for a trailer its state, one overlay at a time (CSS): failed, then buffering, paused or ended, playing.
function syncLbTv(lb: HTMLElement, onTv: boolean, trailer: boolean) {
  // The TV's report on the item here only: a step's present goes out after its settle.
  const on = untrack(presented);
  const pb = on && on.appid === lbRenderedAppid && on.item.shotId === lbRenderedShotId ? untrack(playback) : null;
  const failed = onTv && !!pb?.failed;
  if (failed !== lb.classList.contains('lb--tv-failed')) {
    lb.classList.toggle('lb--tv-failed', failed);
    if (failed)
      showLbError("Couldn't load on the TV."); // an alert: said as it shows
    else hideLbError();
  }
  clearInterval(lbTvTick);
  if (!trailer) return;
  const paused = !pb || pb.paused || pb.ended;
  lb.classList.toggle('lb--paused', !!pb && paused);
  lb.classList.toggle('lb--ended', !!pb?.ended);
  lb.classList.toggle('lb--buffering', !!pb?.buffering);
  lb.classList.toggle('lb--tv-playing', !!pb && !paused && !pb.buffering);
  if (!!pb?.needsClick !== lb.classList.contains('lb--automuted') && pb?.needsClick)
    noteLb(lb, 'Click the TV for sound');
  lb.classList.toggle('lb--automuted', !!pb?.needsClick);
  const playBtn = lb.querySelector('.lb-vc-play')!;
  playBtn.classList.toggle('lb-on', !paused);
  playBtn.setAttribute('aria-label', paused ? 'Play on the TV' : 'Pause the TV');
  const bigPlay = lb.querySelector('.lb-bigplay')!;
  bigPlay.classList.toggle('lb-on', !paused);
  bigPlay.setAttribute(
    'aria-label',
    pb?.ended ? 'Replay on the TV' : paused ? 'Play trailer on the TV' : 'Pause the trailer on the TV',
  );
  const muteBtn = lb.querySelector('.lb-vc-mute')!;
  muteBtn.classList.toggle('lb-on', !!pb?.muted);
  // Waiting for a click on the TV, unmuting here can do nothing (`toggleLbMute` says so).
  muteBtn.setAttribute('aria-label', pb?.muted || pb?.needsClick ? 'Unmute the TV' : 'Mute the TV');
  muteBtn.setAttribute('aria-disabled', String(!!pb?.needsClick));
  muteBtn.setAttribute('title', pb?.needsClick ? 'Click the TV for sound' : '');
  if (pb) lbTvClock = tvClock(pb);
  // The TV's report of the seek the scrubber asked for ends its hold.
  if (lbScrubTarget !== null && pb && Math.abs(pb.t - lbScrubTarget) < 1) lbScrubUntil = 0;
  drawLbTvTime();
  if (lbTvClock.playing) lbTvTick = setInterval(drawLbTvTime, 250);
}

// Every game step from inside the lightbox (↑/↓, R, the caption's own buttons) goes through
// here. The host's step opens the panel *behind* the overlay, and `panelOpen` focuses that
// panel's title — which drops focus straight out of the lightbox's own trap onto an element
// the lightbox is covering. Whatever had focus in here keeps it, so holding ↓ on the caption
// button doesn't walk focus away mid-click; the surface is the fallback, as on a real open.
// `dir` only drives the enter animation's direction — 0 (R, which has no direction) skips it.
// A wrap past either end of the list enters from the other side, the cue that it went back round —
// except after a swipe, where the new game follows the finger.
function stepGameNav(dir: number, swipe = false, relayed = false) {
  const pos = _getGamePosition();
  const wraps = !swipe && pos !== null && pos.index === (dir > 0 ? pos.total - 1 : 0);
  lbLastSwipe = swipe;
  stepGameFromLightbox(() => _onGameNav(dir), wraps ? -dir : dir, relayed);
}

// `relayed`: pressed on the TV, where the keyboard focus is; nothing to keep here.
function stepGameFromLightbox(step: () => void, dir = 0, relayed = false) {
  const lb = document.getElementById('screenshot-lightbox')!;
  const before = document.activeElement;
  if (dir !== 0) {
    lbLastDir = dir;
    lbLastAxis = 'y';
  }
  const game = lbGame();
  step();
  if (lbGame() === game) {
    // No game to step to: no render consumed the direction, which would animate the next one.
    lbLastDir = 0;
    lbLastAxis = 'x';
    lbSwipeLeft = lbSwipeEnterFrom = null;
  }
  if (relayed || lb.contains(document.activeElement)) return;
  ((before && lb.contains(before) ? before : lbSurface(lb)) as HTMLElement).focus();
}

// The stepping keys, pressed here or on the TV (`onTvKey`); false for any other.
function lightboxCommand(key: string, relayed = false): boolean {
  if (key === 'ArrowLeft' || key === 'ArrowRight') stepLightbox(key === 'ArrowRight' ? 1 : -1);
  else if (key === 'Home' || key === 'End') gotoLightbox(key === 'Home' ? 0 : shots().length - 1);
  else if (key === 'ArrowUp' || key === 'ArrowDown') stepGameNav(key === 'ArrowDown' ? 1 : -1, false, relayed);
  else if (key === 'r' || key === 'R') stepGameFromLightbox(_onGameRandom, 0, relayed);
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
  if ([...document.querySelectorAll('dialog[open]')].some((d) => d.id !== 'screenshot-lightbox')) return;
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
function syncLbFullscreenShown(lb: HTMLElement) {
  const native = lbShowingVideo() && !!(lbVideoEl as WebkitVideo).webkitEnterFullscreen;
  lb.querySelector<HTMLElement>('.lb-fullscreen')!.style.display = canElementFullscreen() || native ? '' : 'none';
}

function isFullscreen() {
  return !!(document.fullscreenElement || webkitDoc().webkitFullscreenElement);
}

function exitFullscreen() {
  (document.exitFullscreen?.() ?? webkitDoc().webkitExitFullscreen?.())?.catch?.(() => {});
}

function syncLightboxFullscreenBtn() {
  const btn = document.querySelector('#screenshot-lightbox .lb-fullscreen');
  if (!btn) return;
  const isFs = isFullscreen();
  btn.classList.toggle('lb-on', isFs);
  btn.setAttribute('aria-label', isFs ? 'Exit fullscreen' : 'Enter fullscreen');
}

function toggleLbFullscreen(lb: HTMLElement) {
  if (!canElementFullscreen()) {
    if (lbShowingVideo()) (lbVideoEl as WebkitVideo).webkitEnterFullscreen?.();
    return;
  }
  if (isFullscreen()) {
    exitFullscreen();
  } else {
    const wasPlaying = holdLbTrailerForFullscreen();
    const surface = lbSurface(lb);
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
function holdLbTrailerForFullscreen() {
  if (!FIREFOX_ANDROID || !lbShowingVideo() || lbHeld || lbTvTrailer() || !lbVideoEl.currentSrc) return false;
  const wasPlaying = !lbVideoEl.paused;
  const at = lbVideoEl.ended ? 0 : lbVideoEl.currentTime;
  stopHls(lbVideoEl);
  lbVideoEl.load(); // removing `src` alone keeps the media loaded, and its session with it
  lbHeld = true;
  lbHeldAt = at;
  lbVideoEl.currentTime = at;
  syncLbPaused();
  return wasPlaying;
}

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

function setLbLoading(lb: HTMLElement, on: boolean) {
  lb.classList.toggle('lb--loading', on);
  lbSurface(lb).ariaBusy = String(on);
}

function showLbError(msg: string) {
  const lb = document.getElementById('screenshot-lightbox');
  if (!lb) return;
  setLbLoading(lb, false);
  const err = lb.querySelector<HTMLElement>('.lb-error')!;
  err.querySelector<HTMLElement>('.lb-error-msg')!.textContent = msg;
  err.style.display = 'flex';
}

// Only while it's on screen: a load failing late, after a step or a handover to the TV, isn't the item shown.
function showLbVideoError() {
  if (lbShowingVideo()) showLbError("Couldn't load this video.");
}

function hideLbError() {
  const lb = document.getElementById('screenshot-lightbox');
  const err = lb?.querySelector<HTMLElement>('.lb-error');
  if (err) err.style.display = 'none';
}

// Re-attempts loading whatever shot is currently shown, from the Retry button.
function retryCurrentShot() {
  hideLbError();
  const lb = document.getElementById('screenshot-lightbox')!;
  if (lb.classList.contains('lb--tv-failed')) return control('retry');
  const shot = shots()[idx()];
  if (!shot) return;
  if (shot.type === 'video') {
    playLbTrailer(document.getElementById('screenshot-lightbox')!, shot);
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
  const lb = document.getElementById('screenshot-lightbox')!;
  const img = lb.querySelector<HTMLImageElement>('.lb-img')!;
  const frame = lbFrame();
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
    syncLbZoomBtn(lb);
  };
  const showFull = () => {
    if (token !== lbImgToken) return;
    sharp = true;
    lbLoadedSrcs.add(src);
    swap(src, '');
    setLbLoading(lb, false);
    queueLbThumbPreloads();
    preloadAfterBurst();
  };
  // Mid-burst, once it stops: neighbours passed over at once would only be fetched and dropped.
  const preloadAfterBurst = () => {
    const burstLeft = lbStepBurstUntil - Date.now();
    if (burstLeft > 0)
      lbPreloadTimer = setTimeout(() => token === lbImgToken && preloadLbNeighbours('fulls'), burstLeft);
    else preloadLbNeighbours('fulls');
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
      setLbLoading(lb, false);
      syncLbZoomBtn(lb);
      showLbError("Couldn't load this image.");
      queueLbThumbPreloads();
      preloadAfterBurst();
    });
  };
  if (deferMs && !lbLoadedSrcs.has(src)) lbFullTimer = setTimeout(loadFull, deferMs);
  else loadFull();
  if (sharp) return;
  setLbLoading(lb, true);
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
    syncLbZoomBtn(lb);
  };
  if (entered) return;
  if (keep) lbKeepTimer = setTimeout(() => token === lbImgToken && !entered && blank(), LB_KEEP_MAX_MS);
  else blank();
}

// ── Zoom / pan ─────────────────────────────────────────────────────────────

function applyLbTransform() {
  const img = document.querySelector<HTMLImageElement>('#screenshot-lightbox .lb-img');
  if (!img) return;
  document.querySelector('#screenshot-lightbox .lb-zoom')?.setAttribute('aria-pressed', String(lbZoom > 1));
  if (lbZoom === 1) {
    lbPanX = 0;
    lbPanY = 0;
    img.style.transform = '';
    img.style.cursor = '';
  } else {
    const maxX = (img.offsetWidth * (lbZoom - 1)) / 2;
    const maxY = (img.offsetHeight * (lbZoom - 1)) / 2;
    lbPanX = Math.max(-maxX, Math.min(maxX, lbPanX));
    lbPanY = Math.max(-maxY, Math.min(maxY, lbPanY));
    img.style.transform = `scale(${lbZoom}) translate(${lbPanX / lbZoom}px, ${lbPanY / lbZoom}px)`;
    img.style.cursor = 'grab';
  }
  // Only when zoom starts or ends: syncing reads layout, and this runs on every pan or pinch move.
  if (lbZoom > 1 !== lbZoomShown) {
    lbZoomShown = lbZoom > 1;
    syncLbZoomBtn(img.closest('#screenshot-lightbox')!);
  }
}

function resetLbZoom() {
  lbZoom = 1;
  applyLbTransform();
}

// Zooms 2x centered on a given viewport point — shared by desktop dblclick
// and touch double-tap.
function lbZoomTowardPoint(clientX: number, clientY: number) {
  const img = document.querySelector<HTMLImageElement>('#screenshot-lightbox .lb-img');
  if (!img) return;
  const rect = img.getBoundingClientRect();
  lbZoom = 2;
  lbPanX = -(clientX - rect.left - rect.width / 2);
  lbPanY = -(clientY - rect.top - rect.height / 2);
  applyLbTransform();
}

// Double-click, double-tap and the zoom button: 2x toward the point, or back.
function toggleLbZoomAt(clientX: number, clientY: number) {
  if (lbZoom > 1) resetLbZoom();
  else lbZoomTowardPoint(clientX, clientY);
}

// Shown only where zooming reveals more: a still drawn below its natural size.
function syncLbZoomBtn(lb: HTMLElement) {
  const img = lb.querySelector<HTMLImageElement>('.lb-img')!;
  const shrunk = lbShowingImage() && img.naturalWidth > img.offsetWidth + 1;
  lb.querySelector<HTMLElement>('.lb-zoom')!.style.display = shrunk || lbZoom > 1 ? '' : 'none';
}

// The visible way to what double-click, double-tap and pinch do: 2x on the image's centre, or back.
function toggleLbZoom() {
  if (!lbShowingImage()) return;
  const r = document.querySelector('#screenshot-lightbox .lb-img')!.getBoundingClientRect();
  toggleLbZoomAt(r.left + r.width / 2, r.top + r.height / 2);
}

// ── Video seeking (keyboard arrows + touch double-tap) ─────────────────────

const LB_LONG_SEEK_SECONDS = 10; // a double-tap's and J/L's, as YouTube's
const LB_PAN_STEP = 80; // px an arrow pans a zoomed picture

function seekVideo(vid: HTMLVideoElement | null, deltaSeconds: number) {
  if (!vid) return;
  vid.currentTime = Math.max(0, Math.min(vid.duration || Infinity, vid.currentTime + deltaSeconds));
}

// Transient "⏪10s" / "10s⏩" flash shown on a touch double-tap seek. Each
// side tracks its own hide timer (rather than one shared timer) so a
// double-tap on one side can't be cut short by one on the other.
function flashSeek(side: 'left' | 'right', seconds: number) {
  const lb = document.getElementById('screenshot-lightbox');
  const el = lb?.querySelector<HTMLElement>(`.lb-seek-flash-${side}`);
  if (!el) return;
  el.querySelector('.lb-seek-flash-n')!.textContent = `${seconds}s`;
  const flash = el as LbFlashEl;
  clearTimeout(flash._flashTimer);
  el.classList.add('lb-seek-flash--show');
  flash._flashTimer = setTimeout(() => el.classList.remove('lb-seek-flash--show'), 500);
}

function lbScrubGradient(pct: number) {
  return `linear-gradient(to right, var(--accent) ${pct}%, var(--veil-30) ${pct}%)`;
}

// Zeroes out the scrubber/time labels immediately so a newly-loaded video
// doesn't briefly show the previous video's playhead position — the video
// element's own 'timeupdate'/'durationchange' events lag behind the src swap.
function resetLbVc(vc: HTMLElement) {
  const scrub = vc.querySelector<HTMLInputElement>('.lb-vc-scrub')!;
  scrub.value = String(0);
  scrub.style.backgroundImage = lbScrubGradient(0);
  syncLbTime(vc, 0, 0);
}

// A local trailer's control names (a live one's say "on TV": `syncLbTv`); its events keep them after.
function resetLbVcLabels(lb: HTMLElement) {
  lb.querySelector('.lb-vc-play')!.setAttribute('aria-label', 'Play');
  lb.querySelector('.lb-bigplay')!.setAttribute('aria-label', 'Play trailer');
  lb.querySelector('.lb-vc-scrub')!.setAttribute('aria-label', 'Seek');
  const mute = lb.querySelector('.lb-vc-mute')!;
  mute.removeAttribute('aria-disabled');
  mute.removeAttribute('title');
  syncLbMuteBtn(lb);
}

// Starts a trailer at the viewer's own mute, falling back to muted (and saying so) where the browser refuses sound.
function playLbTrailer(lb: HTMLElement, shot: MediaItem) {
  startLbMuted(lb);
  lb.classList.remove('lb--ended');
  playHls(lbVideoEl, shot.hls, showLbVideoError, () => lb.classList.add('lb--automuted'));
}

function syncLbTime(vc: HTMLElement, at: number, duration: number) {
  vc.querySelector('.lb-vc-time')!.textContent = `${fmtTime(at)} / ${fmtTime(duration)}`;
  vc.querySelector('.lb-vc-scrub')!.setAttribute('aria-valuetext', `${fmtTime(at)} of ${fmtTime(duration)}`);
}

// The viewer's mute (the button, M, the Unmute pill): kept for the next trailers, unlike the browser's or a preview's.
function setLbMuted(muted: boolean) {
  lbVideoEl.muted = muted;
  lbSilenced = false;
  if (!muted) lbChosen = true;
  document.getElementById('screenshot-lightbox')?.classList.remove('lb--automuted');
  if (presented()) lbPreviewSound = !muted;
  else storageSet('localStorage', LB_MUTED_KEY, muted ? '1' : '0'); // refused: the choice lasts this trailer
}

// Also called right after a render sets `muted`: a just-attached <video> may not report it in `volumechange`.
function syncLbMuteBtn(lb: HTMLElement) {
  const btn = lb.querySelector('.lb-vc-mute')!;
  btn.classList.toggle('lb-on', lbVideoEl.muted);
  btn.setAttribute('aria-label', lbVideoEl.muted ? 'Unmute' : 'Mute');
}

// A trailer's mute as it's drawn, the Unmute pill saying one the viewer didn't choose. Untracked: a step of the TV mustn't
// draw the preview again.
function startLbMuted(lb: HTMLElement) {
  const presenting = !!untrack(presented);
  const imposed = lbSilenced || (presenting && !lbPreviewSound);
  lbVideoEl.muted = imposed || (!presenting && storageGet('localStorage', LB_MUTED_KEY) === '1');
  lb.classList.toggle('lb--automuted', imposed);
  syncLbMuteBtn(lb);
}

// ── Chrome (toolbar/nav/video-controls) idle-hide ──────────────────────────

// Idle state hides ALL lightbox chrome (video controls, prev/next, toolbar)
// and the mouse cursor while the viewer is inactive — a video playing or
// paused, or a still image. A trailer that isn't playing keeps its large play
// button, which isn't part of the chrome.
function showLbChrome() {
  const lb = document.getElementById('screenshot-lightbox');
  if (!lb) return;
  lb.classList.remove('lb-idle');
  clearTimeout(lbVcTimer);
}

function hideLbChrome() {
  clearTimeout(lbVcTimer);
  document.getElementById('screenshot-lightbox')?.classList.add('lb-idle');
}

function schedHideLbChrome() {
  const lb = document.getElementById('screenshot-lightbox');
  if (!lb) return;
  clearTimeout(lbVcTimer);
  lbVcTimer = setTimeout(() => {
    // A keyboard user's focused control stays in sight (WCAG 2.4.7), as does one under a mouse (touch leaves
    // `:hover` stuck on the last tapped); checked again later.
    const held = matchMedia('(hover: hover)').matches ? ':is(:focus-visible, :hover)' : ':focus-visible';
    if (lb.querySelector(`.lb-stage :is(button, a, input)${held}`)) schedHideLbChrome();
    else lb.classList.add('lb-idle');
  }, 3000);
}

// Shows the chrome for a while — unless the viewer is on the keyboard, which only gets `osdLb`'s feedback.
function revealLbChrome() {
  if (lbByKey) return;
  showLbChrome();
  schedHideLbChrome();
}

// A keyboard action's feedback, in place of the chrome: play/pause/mute as an icon, a seek as the time and a line.
function osdLb(kind: 'play' | 'pause' | 'mute' | 'unmute' | 'seek') {
  const lb = document.getElementById('screenshot-lightbox');
  const osd = lb?.querySelector<LbFlashEl>('.lb-osd');
  if (!osd) return;
  osd.dataset.kind = kind;
  if (kind === 'seek') {
    const [t, dur] = lbTvTrailer() ? [lbTvTime(), lbTvClock.dur] : [lbVideoEl.currentTime, lbVideoEl.duration || 0];
    osd.querySelector('.lb-osd-time')!.textContent = `${fmtTime(t)} / ${fmtTime(dur)}`;
    osd.style.setProperty('--lb-osd-progress', String(dur ? t / dur : 0));
  }
  osd.classList.add('lb-osd--show');
  clearTimeout(osd._flashTimer);
  osd._flashTimer = setTimeout(() => osd.classList.remove('lb-osd--show'), 1000);
}

// With the chrome idle, a step flashes only the counter, plus the game's name on a game step.
function flashLbCounter(lb: HTMLElement, gameChanged: boolean) {
  if (!lb.classList.contains('lb-idle') || lbRenderedAppid === undefined) return; // a step, not the open
  lb.classList.add('lb--stepped');
  lb.classList.toggle('lb--stepped-game', gameChanged);
  clearTimeout(lbCounterTimer);
  lbCounterTimer = setTimeout(() => lb.classList.remove('lb--stepped', 'lb--stepped-game'), 1500);
}

// ── Hints ──────────────────────────────────────────────────────────────────

// Shown once on this device, over any other; any action, or 4 s, ends it.
function showLbHint(lb: HTMLElement, key: string, text: () => string) {
  // Refused storage: better no hint than one on every open.
  if (storageGet('localStorage', key) || !storageSet('localStorage', key, '1')) return;
  endLbHint?.();
  const hint = lb.querySelector<HTMLElement>('.lb-hint')!;
  hint.textContent = text();
  hint.classList.add('lb-hint--show');
  const abort = new AbortController();
  const end = () => {
    hint.classList.remove('lb-hint--show');
    abort.abort();
    clearTimeout(timer);
    endLbHint = null;
  };
  endLbHint = end;
  for (const type of ['keydown', 'pointerdown']) lb.addEventListener(type, end, { signal: abort.signal });
  const timer = setTimeout(end, 4000);
}

// What the hidden controls do.
function controlsHint() {
  const touch = matchMedia('(pointer: coarse)').matches;
  const games = untrack(() => _getGamePosition()) ? (touch ? 'swipe ↕ games · ' : '↑↓ games · ') : '';
  return games + (touch ? 'swipe ↔ media' : '←→ media');
}

// ── Focus helpers ──────────────────────────────────────────────────────────

function lbSurface(lb: HTMLElement): HTMLElement {
  return lb.querySelector<HTMLElement>('.lb-surface')!;
}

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
// body: the actual per-shot update logic lives in `renderLightbox` below (now a `createEffect`
// triggered by the `shots`/`idx`/`gameName` signals above), not in these handlers.

function wireButtons(lb: HTMLElement) {
  // Esc, or Android's Back: closed the same way as from ×. `close` covers a dialog the browser
  // closed itself, when it won't let `cancel` be cancelled (no user activation since the last one).
  lb.addEventListener('cancel', (e) => {
    e.preventDefault();
    closeLightbox();
  });
  lb.addEventListener('close', closeLightboxNow); // already closed: nothing left to morph from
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
  lb.querySelector('.lb-prev')!.addEventListener('click', () => stepLightbox(-1));
  lb.querySelector('.lb-next')!.addEventListener('click', () => stepLightbox(1));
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
  lb.querySelector('.lb-fullscreen')!.addEventListener('click', () => toggleLbFullscreen(lb));
  lb.querySelector('.lb-zoom')!.addEventListener('click', toggleLbZoom);
}

function wireKeyboard(lb: HTMLElement) {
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

      const vid = lbShowingVideo() ? lbVideoEl : null;
      const trailer = !!vid || lbTvTrailer();

      // A zoomed picture: the arrows pan it, and Esc zooms back out before it closes anything.
      if (lbZoom > 1 && e.key.startsWith('Arrow')) {
        e.preventDefault();
        const [dx, dy] = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]!;
        lbPanX += dx * LB_PAN_STEP;
        lbPanY += dy * LB_PAN_STEP;
        applyLbTransform();
        return;
      }
      if (lbZoom > 1 && e.key === 'Escape') {
        e.preventDefault(); // or the dialog's `cancel` would close it too
        resetLbZoom();
        return;
      }
      // ←/→ always step, a trailer playing or not; seeking is Shift+←/→ and J/L (YouTube's).
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const dir = e.key === 'ArrowRight' ? 1 : -1;
        if (!e.shiftKey) lightboxCommand(e.key);
        else if (trailer) {
          seekLb(dir * LB_SEEK_SECONDS);
          osdLb('seek');
        }
      }
      if (trailer && ['j', 'J', 'l', 'L'].includes(e.key)) {
        seekLb((e.key.toLowerCase() === 'l' ? 1 : -1) * LB_LONG_SEEK_SECONDS);
        osdLb('seek');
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
      if (e.key === 'f' || e.key === 'F') toggleLbFullscreen(lb);
      if ((e.key === 'z' || e.key === 'Z') && !trailer) toggleLbZoom();
      if (trailer) {
        // A focused button or link takes Space as its own press.
        if (e.key === ' ' && !(e.target as HTMLElement).closest('button, a')) {
          e.preventDefault();
          osdLb(lbPausedNow() ? 'play' : 'pause');
          toggleLbPlay();
        }
        if (e.key === 'm' || e.key === 'M') {
          const muted = lbTvTrailer() ? !!playback()?.muted : lbVideoEl.muted;
          toggleLbMute();
          osdLb(muted ? 'unmute' : 'mute');
        }
      }
    },
    { signal: _lbSignal },
  );
}

// The strip docked under the media: the TV's remote, or live, what says so.
const LB_DOCK = '.present-chip, .lb-live';
const onRemote = (e: Event) => !!(e.target as Element).closest(LB_DOCK);

// A press on it leaves the focus in the lightbox, whose keys go on stepping the preview: a button never
// takes it, its seek bar (which has to, to be dragged) gives it back once let go.
function wireRemotePress(lb: HTMLElement) {
  let back: HTMLElement | null = null;
  lb.addEventListener('pointerdown', (e) => {
    if (!onRemote(e)) return;
    const on = document.activeElement;
    back = on && lb.contains(on) && !on.closest(LB_DOCK) ? (on as HTMLElement) : lbSurface(lb);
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

function wireMouseHandlers(lb: HTMLElement) {
  const lbImg = lb.querySelector<HTMLImageElement>('.lb-img')!;
  // A trackpad's sideways swipe steps once per gesture: the gesture ends after a pause in its events.
  let swipeDx = 0,
    swiped = false,
    swipeEnd: ReturnType<typeof setTimeout> | undefined;
  lb.addEventListener(
    'wheel',
    (e) => {
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        e.preventDefault();
        if (onRemote(e)) return;
        clearTimeout(swipeEnd);
        swipeEnd = setTimeout(() => ((swipeDx = 0), (swiped = false)), 300);
        if (lbZoom > 1) {
          lbPanX -= e.deltaX;
          applyLbTransform();
        } else if (!swiped && Math.abs((swipeDx += e.deltaX)) > 40) {
          swiped = true;
          stepLightbox(Math.sign(swipeDx), true);
        }
        return;
      }
      // Over the picture only (a wheel elsewhere is no zoom), toward the cursor: the point under it stays put.
      if (e.target !== lbImg) return;
      e.preventDefault();
      const z0 = lbZoom;
      const z1 = Math.max(1, Math.min(4, z0 * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
      const rect = lbImg.getBoundingClientRect();
      const dx = e.clientX - (rect.left + rect.width / 2 - lbPanX);
      const dy = e.clientY - (rect.top + rect.height / 2 - lbPanY);
      lbPanX = dx - (z1 / z0) * (dx - lbPanX);
      lbPanY = dy - (z1 / z0) * (dy - lbPanY);
      lbZoom = z1;
      applyLbTransform();
    },
    { passive: false },
  );

  let lbDragging = false,
    lbDragStartX = 0,
    lbDragStartY = 0,
    lbPanStartX = 0,
    lbPanStartY = 0;
  lbImg.addEventListener('mousedown', (e) => {
    if (lbZoom <= 1) return;
    lbDragging = true;
    lbDragStartX = e.clientX;
    lbDragStartY = e.clientY;
    lbPanStartX = lbPanX;
    lbPanStartY = lbPanY;
    lbImg.style.cursor = 'grabbing';
    e.preventDefault();
  });
  document.addEventListener(
    'mousemove',
    (e) => {
      if (!lbDragging) return;
      lbPanX = lbPanStartX + (e.clientX - lbDragStartX);
      lbPanY = lbPanStartY + (e.clientY - lbDragStartY);
      applyLbTransform();
    },
    { signal: _lbSignal },
  );
  document.addEventListener(
    'mouseup',
    () => {
      if (!lbDragging) return;
      lbDragging = false;
      lbImg.style.cursor = lbZoom > 1 ? 'grab' : '';
    },
    { signal: _lbSignal },
  );
  lbImg.addEventListener('dblclick', (e) => toggleLbZoomAt(e.clientX, e.clientY));
}

// ── Swipe drag ─────────────────────────────────────────────────────────────

// The media element on screen: where a swipe leaves it.
function lbMediaEl(): HTMLElement | null {
  if (lbShowingImage()) {
    const img = document.querySelector<HTMLImageElement>('#screenshot-lightbox .lb-img')!;
    return img.getAttribute('src') ? img : lbFrame();
  }
  return lbShowingVideo() ? lbVideoEl : null;
}

// What a swipe drags: a picture with its frame, whichever shows (one decoded mid-drag lands under the finger), else the
// video. Zoom/pan owns `.lb-img`'s transform too, but a drag only ever runs at zoom 1, so the two never write it at once.
function lbDragEls(): HTMLElement[] {
  if (lbShowingImage()) return [document.querySelector<HTMLElement>('#screenshot-lightbox .lb-img')!, lbFrame()];
  return lbShowingVideo() ? [lbVideoEl] : [];
}

function setLbDrag(els: HTMLElement[], x: number, y: number) {
  for (const el of els) {
    el.style.transition = 'none';
    el.style.transform = `translate(${x}px, ${y}px)`;
  }
}

// The neighbour following the finger in from the side it's dragged toward, a screen's width away.
function setLbPeek(x: number) {
  const peek = document.querySelector<HTMLImageElement>('#screenshot-lightbox .lb-peek')!;
  const list = shots();
  const next = list[(idx() + (x < 0 ? 1 : -1) + list.length) % list.length];
  const src = next.type === 'video' ? next.thumb : next.thumb || next.main!;
  if (peek.getAttribute('src') !== src) peek.src = src;
  peek.style.transform = `translateX(${x + (x < 0 ? innerWidth : -innerWidth)}px)`;
  peek.classList.add('lb-peek--on');
}

function clearLbPeek() {
  document.querySelector('#screenshot-lightbox .lb-peek')!.classList.remove('lb-peek--on');
}

// `animate`: a swipe that didn't commit eases back. A committed one clears instantly instead —
// `renderLightbox`'s own enter animation takes the element over from there.
function clearLbDrag(els: HTMLElement[], animate: boolean) {
  for (const el of els) {
    el.style.transition = animate ? 'transform 0.2s ease, opacity 0.18s' : '';
    el.style.transform = '';
    if (animate)
      setTimeout(() => {
        el.style.transition = '';
      }, 200);
  }
}

function wireTouchHandlers(lb: HTMLElement) {
  let lbX = 0,
    lbY = 0,
    lbActive = false,
    dragEls: HTMLElement[] = [];
  // A pinch keeps the picture's point between the fingers under them: `pinchPoint` is that point,
  // in the unzoomed picture's coordinates from its centre.
  let pinchStartDist = 0,
    pinchStartZoom = 1,
    pinchCenterX = 0,
    pinchCenterY = 0,
    pinchPointX = 0,
    pinchPointY = 0;
  // Each tap past a double-tap seek on the same side seeks again, adding up (10 s, 20 s, 30 s).
  let seekStreak: { side: 'left' | 'right'; total: number; until: number } | null = null;
  let touchPanning = false,
    touchPanStartX = 0,
    touchPanStartY = 0,
    touchPanOriginX = 0,
    touchPanOriginY = 0;
  let lbLastTapTime = 0,
    lbLastTapX = 0,
    lbLastTapY = 0;
  // Swipe drag: the axis locked onto (null until the finger has moved far enough to tell), when
  // it started (for the flick threshold), and what each axis has to step to — the latter read
  // once per gesture rather than per touchmove, `_getGamePosition` reaching the route's own list
  // (see `renderLightbox`'s untracked read of it).
  let dragAxis: SwipeAxis | null = null;
  let dragStart = 0,
    dragMediaCount = 0,
    dragHasGameList = false;

  lb.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length === 2) {
        if (!lbShowingImage()) return;
        pinchStartDist = Math.hypot(
          e.touches[1].clientX - e.touches[0].clientX,
          e.touches[1].clientY - e.touches[0].clientY,
        );
        pinchStartZoom = lbZoom;
        const rect = lb.querySelector('.lb-img')!.getBoundingClientRect();
        pinchCenterX = rect.left + rect.width / 2 - lbPanX;
        pinchCenterY = rect.top + rect.height / 2 - lbPanY;
        pinchPointX = ((e.touches[0].clientX + e.touches[1].clientX) / 2 - pinchCenterX - lbPanX) / lbZoom;
        pinchPointY = ((e.touches[0].clientY + e.touches[1].clientY) / 2 - pinchCenterY - lbPanY) / lbZoom;
        lbActive = false;
        e.preventDefault();
      } else if (e.touches.length === 1) {
        // A touch starting on the chrome is operating it, not swiping the media behind it —
        // dragging the video scrubber sideways otherwise steps to the next shot as well.
        if (onRemote(e) || (e.target as Element).closest('.lb-vctrls, .lb-toolbar, .lb-btn, .lb-bigplay, .lb-unmute')) {
          lbActive = false;
          return;
        }
        lbX = e.touches[0].clientX;
        lbY = e.touches[0].clientY;
        lbActive = true;
        dragAxis = null;
        dragEls = lbDragEls();
        dragStart = performance.now();
        dragMediaCount = shots().length;
        dragHasGameList = _getGamePosition() !== null;
        if (lbZoom > 1) {
          touchPanning = true;
          touchPanStartX = e.touches[0].clientX;
          touchPanStartY = e.touches[0].clientY;
          touchPanOriginX = lbPanX;
          touchPanOriginY = lbPanY;
        }
      }
    },
    { passive: false },
  );

  lb.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches.length === 2) {
        if (!lbShowingImage()) return;
        const dist = Math.hypot(
          e.touches[1].clientX - e.touches[0].clientX,
          e.touches[1].clientY - e.touches[0].clientY,
        );
        lbZoom = Math.max(1, Math.min(4, (pinchStartZoom * dist) / pinchStartDist));
        lbPanX = (e.touches[0].clientX + e.touches[1].clientX) / 2 - pinchCenterX - lbZoom * pinchPointX;
        lbPanY = (e.touches[0].clientY + e.touches[1].clientY) / 2 - pinchCenterY - lbZoom * pinchPointY;
        applyLbTransform();
        e.preventDefault();
      } else if (e.touches.length === 1 && touchPanning) {
        lbPanX = touchPanOriginX + (e.touches[0].clientX - touchPanStartX);
        lbPanY = touchPanOriginY + (e.touches[0].clientY - touchPanStartY);
        applyLbTransform();
        e.preventDefault();
      } else if (e.touches.length === 1 && lbActive && lbZoom === 1) {
        const dx = e.touches[0].clientX - lbX,
          dy = e.touches[0].clientY - lbY;
        dragAxis ??= decideSwipeAxis(dx, dy);
        if (!dragAxis || !dragEls.length) return;
        // Nothing to step to on this axis: the media still follows the finger, damped, so the
        // gesture reads as resistance rather than as a step that silently didn't happen.
        const free = dragAxis === 'x' ? dragMediaCount > 1 : dragHasGameList || dy > 0; // down closes
        const slack = free ? 1 : LB_SWIPE_RESISTANCE;
        setLbDrag(dragEls, dragAxis === 'x' ? dx * slack : 0, dragAxis === 'y' ? dy * slack : 0);
        if (dragAxis === 'x' && dragMediaCount > 1) setLbPeek(dx);
        e.preventDefault();
      }
    },
    { passive: false },
  );

  lb.addEventListener(
    'touchend',
    (e) => {
      if (e.touches.length < 2) touchPanning = false;
      if (!lbActive) return;
      lbActive = false;
      const endX = e.changedTouches[0].clientX,
        endY = e.changedTouches[0].clientY;
      const dx = endX - lbX,
        dy = endY - lbY;
      if (dragAxis) {
        const action = resolveSwipe({
          axis: dragAxis,
          dx,
          dy,
          dt: performance.now() - dragStart,
          mediaCount: dragMediaCount,
          hasGameList: dragHasGameList,
        });
        dragAxis = null;
        const el = lbMediaEl();
        if (action === 'media-prev' || action === 'media-next') {
          lbSwipeLeft = el?.getBoundingClientRect() ?? null;
          lbSwipeEnterFrom = dx + (dx < 0 ? innerWidth : -innerWidth);
        } else if (action === 'game-prev' || action === 'game-next') {
          lbSwipeLeft = el?.getBoundingClientRect() ?? null;
          lbSwipeEnterFrom = dy + (dy < 0 ? innerHeight : -innerHeight);
        }
        clearLbPeek();
        clearLbDrag(dragEls, !action);
        if (action === 'close') closeLightbox();
        else if (action === 'media-prev' || action === 'media-next')
          stepLightbox(action === 'media-next' ? 1 : -1, true);
        else if (action) {
          stepGameNav(action === 'game-next' ? 1 : -1, true);
        }
        return;
      }
      const isTap = Math.abs(dx) < 10 && Math.abs(dy) < 10;
      const showingImg = lbShowingImage() && !lbTvTrailer();
      const showingVid = lbShowingVideo() || lbTvTrailer();
      if (isTap && showingVid && seekStreak && Date.now() < seekStreak.until) {
        const frac = (endX - lb.getBoundingClientRect().left) / lb.getBoundingClientRect().width;
        const side = frac < 1 / 3 ? 'left' : frac > 2 / 3 ? 'right' : null;
        if (side === seekStreak.side) {
          e.preventDefault();
          clearTimeout(lbChromeTapTimer);
          seekLb((side === 'left' ? -1 : 1) * LB_LONG_SEEK_SECONDS);
          seekStreak.total += LB_LONG_SEEK_SECONDS;
          seekStreak.until = Date.now() + 600;
          flashSeek(side, seekStreak.total);
          return;
        }
      }
      seekStreak = null;
      if (isTap && (showingImg || showingVid)) {
        const now = Date.now();
        const tapDist = Math.hypot(endX - lbLastTapX, endY - lbLastTapY);
        if (now - lbLastTapTime < LB_DOUBLE_TAP_MS && tapDist < LB_DOUBLE_TAP_DIST) {
          lbLastTapTime = 0; // consume, so a 3rd quick tap starts a fresh pair rather than re-triggering
          if (showingImg) {
            clearTimeout(lbChromeTapTimer);
            // Or the browser follows up with a dblclick, whose handler would toggle the zoom back.
            e.preventDefault();
            toggleLbZoomAt(endX, endY);
          } else {
            // Video: double-tap the left/right third to seek, YouTube-style; the middle third is left alone.
            const rect = lb.getBoundingClientRect();
            const frac = (endX - rect.left) / rect.width;
            const side = frac < 1 / 3 ? 'left' : frac > 2 / 3 ? 'right' : null;
            if (side) {
              clearTimeout(lbChromeTapTimer); // the first tap's toggle of the controls
              e.preventDefault();
              seekLb((side === 'left' ? -1 : 1) * LB_LONG_SEEK_SECONDS);
              seekStreak = { side, total: LB_LONG_SEEK_SECONDS, until: Date.now() + 600 };
              flashSeek(side, LB_LONG_SEEK_SECONDS);
            }
          }
        } else {
          lbLastTapTime = now;
          lbLastTapX = endX;
          lbLastTapY = endY;
        }
      }
    },
    { passive: false },
  );

  lb.addEventListener(
    'touchcancel',
    () => {
      lbActive = false;
      touchPanning = false;
      if (dragAxis) {
        dragAxis = null;
        clearLbPeek();
        clearLbDrag(dragEls, true);
      }
    },
    { passive: true },
  );
}

function wireVideoControls(lb: HTMLElement) {
  const vid2 = lbVideoEl;
  const vc2 = lb.querySelector<HTMLElement>('.lb-vctrls')!;
  const scrub = vc2.querySelector<HTMLInputElement>('.lb-vc-scrub')!;
  const playBtn = vc2.querySelector<HTMLElement>('.lb-vc-play')!;
  const muteBtn = vc2.querySelector<HTMLElement>('.lb-vc-mute')!;

  const updateScrubBg = () => {
    scrub.style.backgroundImage = lbScrubGradient(Number(scrub.value) * 100);
  };

  vid2.addEventListener('timeupdate', () => {
    if (!vid2.duration) return;
    scrub.value = String(vid2.currentTime / vid2.duration);
    syncLbTime(vc2, vid2.currentTime, vid2.duration);
    updateScrubBg();
  });
  vid2.addEventListener('durationchange', () => syncLbTime(vc2, vid2.currentTime, vid2.duration || 0));
  // Stalled: a spinner, after a moment so a brief wait doesn't flash one.
  const buffered = () => {
    clearTimeout(lbBufferTimer);
    lb.classList.remove('lb--buffering');
  };
  vid2.addEventListener('waiting', () => {
    clearTimeout(lbBufferTimer);
    lbBufferTimer = setTimeout(() => lb.classList.add('lb--buffering'), 400);
  });
  for (const type of ['playing', 'pause', 'emptied']) vid2.addEventListener(type, buffered);
  // On the TV it only says a click there gives sound: nothing to do here.
  lb.querySelector('.lb-unmute')!.addEventListener('click', () => !lbTvTrailer() && setLbMuted(false));
  vid2.addEventListener('play', () => {
    playBtn.classList.add('lb-on');
    playBtn.setAttribute('aria-label', 'Pause');
    bigPlay.classList.add('lb-on');
    bigPlay.setAttribute('aria-label', 'Pause trailer');
    lb.classList.remove('lb--ended');
    document.getElementById('screenshot-lightbox')?.classList.remove('lb--unstarted');
    syncLbPaused();
    schedHideLbChrome();
  });
  vid2.addEventListener('pause', () => {
    playBtn.classList.remove('lb-on');
    playBtn.setAttribute('aria-label', 'Play');
    bigPlay.classList.remove('lb-on');
    bigPlay.setAttribute('aria-label', 'Play trailer');
    syncLbPaused();
    if (!lbShowingVideo()) return; // stopHls' own pause, on a close or a step off the trailer
    revealLbChrome();
  });
  // Stays on its last frame, offering a replay: no moving on by itself.
  vid2.addEventListener('ended', () => {
    playBtn.classList.remove('lb-on');
    playBtn.setAttribute('aria-label', 'Play');
    bigPlay.classList.remove('lb-on');
    bigPlay.setAttribute('aria-label', 'Replay trailer');
    lb.classList.add('lb--ended');
    syncLbPaused();
    revealLbChrome();
  });
  vid2.addEventListener('volumechange', () => syncLbMuteBtn(lb));

  scrub.addEventListener('input', () => {
    updateScrubBg();
    if (lbTvTrailer()) return syncLbTime(vc2, Number(scrub.value) * lbTvClock.dur, lbTvClock.dur);
    if (!vid2.duration) return;
    lbChosen = true;
    vid2.currentTime = Number(scrub.value) * vid2.duration;
  });
  // On the TV, one seek where the scrubber is let go; keys held on it settle like steps.
  // A right press is no drag: its context menu may take the release.
  scrub.addEventListener('pointerdown', (e) => e.button === 0 && (lbScrubDragged = true));
  // After the `change` a release fires, if any: a press that moved nothing, or a cancelled one, fires none.
  scrub.addEventListener('pointerup', () => setTimeout(() => (lbScrubDragged = false)));
  scrub.addEventListener('pointercancel', () => (lbScrubDragged = false));
  scrub.addEventListener('change', () => {
    const dragged = lbScrubDragged;
    lbScrubDragged = false;
    if (!lbTvTrailer()) return;
    const t = Number(scrub.value) * lbTvClock.dur;
    const send = () => {
      control({ seekTo: t });
      lbScrubTarget = t;
      lbScrubUntil = Date.now() + 1000;
      lbTvClock = { ...lbTvClock, t, at: performance.now() };
    };
    clearTimeout(lbScrubTimer);
    if (dragged) send();
    else lbScrubTimer = setTimeout(send, LB_SETTLE_MEDIA_MS);
  });
  scrub.addEventListener('mousedown', () => clearTimeout(lbVcTimer));
  scrub.addEventListener('mouseup', () => schedHideLbChrome());

  playBtn.addEventListener('click', toggleLbPlay);
  const bigPlay = lb.querySelector<HTMLElement>('.lb-bigplay')!;
  bigPlay.addEventListener('click', toggleLbPlay);
  // Screen locked, app or tab switched: stop rather than play on unseen. Not resumed on return —
  // the large play button is there, and sound starting by itself on unlock would surprise.
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.visibilityState === 'hidden' && lbShowingVideo()) vid2.pause();
    },
    { signal: _lbSignal },
  );
  muteBtn.addEventListener('click', toggleLbMute);

  // A click plays or pauses; a finger's tap toggles the controls instead (below, which cancels its click).
  vid2.addEventListener('click', toggleLbPlay);

  // Any mouse move brings it all back (as video players do); leaving the window hides it at once.
  lb.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    lbByKey = false;
    revealLbChrome();
  });
  lb.addEventListener('mouseleave', () => isLightboxOpen() && hideLbChrome()); // not the close's own
  // A tap toggles the chrome; a swipe steps media without it.
  let tapRevealedChrome = false;
  let tapX = 0,
    tapY = 0;
  lb.addEventListener(
    'touchstart',
    (e) => {
      tapRevealedChrome = lb.classList.contains('lb-idle');
      tapX = e.touches[0].clientX;
      tapY = e.touches[0].clientY;
    },
    { passive: true },
  );
  lb.addEventListener(
    'touchend',
    (e) => {
      const t = e.changedTouches[0];
      // Already taken by wireTouchHandlers' own touchend: a double-tap's zoom or seek, a seek streak.
      if (e.defaultPrevented || onRemote(e)) return;
      if (Math.abs(t.clientX - tapX) >= 10 || Math.abs(t.clientY - tapY) >= 10) return;
      if ((e.target as HTMLElement).closest('button, a, input')) return revealLbChrome();
      if (lbShowingVideo() || lbTvTrailer()) e.preventDefault(); // its click would play or pause: the centre button does
      if (lb.classList.contains('lb--unstarted')) return toggleLbPlay();
      if (tapRevealedChrome) return revealLbChrome();
      clearTimeout(lbChromeTapTimer);
      // A trailer's middle third hides at once; elsewhere a tap waits out a possible second one (a zoom, a seek).
      const rect = lb.getBoundingClientRect();
      const frac = (t.clientX - rect.left) / rect.width;
      if ((lbShowingVideo() || lbTvTrailer()) && frac >= 1 / 3 && frac <= 2 / 3) hideLbChrome();
      else lbChromeTapTimer = setTimeout(hideLbChrome, LB_DOUBLE_TAP_MS);
    },
    { passive: false },
  );
}

// The viewer's play and pause, here or on the TV.
function toggleLbPlay() {
  if (lbTvTrailer()) {
    const pb = playback();
    return control(pb?.ended ? 'replay' : !pb || pb.paused ? 'play' : 'pause');
  }
  lbChosen = true;
  flipLbPlay();
}

// A held trailer (`lbHeld`) loads on its first play.
function flipLbPlay() {
  if (!lbVideoEl.paused) return lbVideoEl.pause();
  const shot = shots()[idx()];
  if (lbHeld && shot?.type === 'video') {
    lbHeld = lbWaits = false;
    const at = lbHeldAt;
    // Loading the stream resets the position: set once it's loaded.
    if (at) {
      lbHeldStart = () => (lbVideoEl.currentTime = at);
      lbVideoEl.addEventListener('loadedmetadata', lbHeldStart, { once: true });
    }
    playLbTrailer(document.getElementById('screenshot-lightbox')!, shot);
  } else lbVideoEl.play().catch(() => {});
}

// The large play button shows over a trailer that isn't playing — autoplay refused, paused, ended.
function syncLbPaused() {
  const lb = document.getElementById('screenshot-lightbox');
  lb?.classList.toggle('lb--paused', lbShowingVideo() && lbVideoEl.paused);
}

// ── Mount ────────────────────────────────────────────────────────────────
// Replaces the original lazy-singleton `getLightbox()` — mounted eagerly, once, from
// `initLightbox` (called once for the whole app, from AppShell.tsx's own `onMount` — see
// docs/dev/panel-and-lightbox.md), same "exists exactly once for the app's whole lifetime" shape
// the lazy getter amounted to in practice (nothing else ever unmounts it), just created up front
// instead of on first open — negligible cost for a
// ~20-node static tree, and it means every other function in this file can keep using a bare
// `document.getElementById('screenshot-lightbox')`/`.lb-*` lookup exactly as before, with no
// "has it been created yet" guard needed anywhere.
function mountLightboxDom(): () => void {
  const dispose = render(() => <LightboxDom />, document.body);
  const lb = document.getElementById('screenshot-lightbox')!;
  lbVideoEl = lb.querySelector<HlsVideo>('.lb-video')!;
  lbVideoAnchor = lb.querySelector('.lb-next')!; // re-inserted here, keeping the original order
  detachLbVideo(); // a closed lightbox shows nothing, so it holds no media element
  wireButtons(lb);
  wireKeyboard(lb);
  wireMouseHandlers(lb);
  wireRemotePress(lb);
  wireTouchHandlers(lb);
  wireVideoControls(lb);
  // On the image's drawn size, not the window's: it can load before it's laid out (width 0).
  const ro = new ResizeObserver(() => isLightboxOpen() && syncLbZoomBtn(lb));
  ro.observe(lb.querySelector('.lb-img')!);
  _lbSignal?.addEventListener('abort', () => ro.disconnect());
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
  const lb = document.getElementById('screenshot-lightbox') as HTMLDialogElement;
  // Focuses the surface (`autofocus`): the shortcuts work from there, and nothing shows a ring.
  if (!lb.open) {
    lb.showModal();
    if (lbByKey)
      hideLbChrome(); // opened from the keyboard: nothing on the media
    else revealLbChrome();
    if (!endLbHint) showLbHint(lb, LB_HINT_KEY, controlsHint); // the preview's first
  }
  document.body.classList.add('lb-open'); // a modal dialog doesn't stop the page scrolling
  _onLightboxParamChange(newShots[idx()].shotId);
}

// The panel hero's picture, clicked, morphs into the lightbox's; the backdrop and the chrome fade in around it.
export function openLightboxFrom(from: HTMLImageElement, game: Game, idxOrShotId: number) {
  const lb = document.getElementById('screenshot-lightbox')!;
  const backdrop = lb.querySelector<HTMLElement>('.lb-backdrop')!;
  morph({
    from,
    update: () => openLightbox(game, idxOrShotId),
    to: () => lb.querySelector<HTMLElement>('.lb-img'),
    ready: (img) => loadedWhen(lb, 'lb--loading', img as HTMLImageElement),
    focus: () => {
      if (isLightboxOpen() && !lb.contains(document.activeElement)) lbSurface(lb).focus();
    },
    start: () => {
      lb.classList.add('lb-morph');
      backdrop.style.viewTransitionName = 'lb-backdrop';
      lb.style.viewTransitionName = 'lb-chrome';
    },
    finish: () => {
      lb.classList.remove('lb-morph');
      backdrop.style.viewTransitionName = '';
      lb.style.viewTransitionName = '';
    },
  });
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
  const left = shots()[idx()];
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

// Shrinks a still back into the panel hero's picture when it's on screen; else the dialog fades (CSS).
function closeLightbox() {
  if (!isLightboxOpen()) return; // the `close` event that follows our own close()
  document.body.classList.remove('lb-open'); // the panel rendered again, so its hero can be measured
  const lb = document.getElementById('screenshot-lightbox')!;
  const img = lb.querySelector<HTMLImageElement>('.lb-img')!;
  const hero = document.querySelector<HTMLImageElement>('#panel-hero .panel-hero-img');
  const heroShown = hero?.checkVisibility() && hero.getBoundingClientRect().bottom > 0;
  // The hero loads nothing under the lightbox: only a full image shown here is in the cache it loads from on close.
  const sharp = img.getAttribute('src') === shots()[idx()]?.main && img.complete;
  if (!lbShowingImage() || !heroShown || !sharp || presented()) return closeLightboxNow();
  lbFrame().style.display = 'none'; // out of the snapshot: under a picture still fading in, it would morph with it
  const backdrop = lb.querySelector<HTMLElement>('.lb-backdrop')!;
  morph({
    from: img,
    update: closeLightboxNow,
    to: () => hero,
    ready: (to) => (to as HTMLImageElement).decode(),
    focus: () => {},
    start: () => {
      backdrop.style.viewTransitionName = 'lb-backdrop';
      lb.style.viewTransitionName = 'lb-chrome';
    },
    finish: () => {
      backdrop.style.viewTransitionName = '';
      lb.style.viewTransitionName = '';
    },
  });
}

function closeLightboxNow() {
  if (!isLightboxOpen()) return;
  flushLbTv(); // a step closed within its settle still reaches the TV
  clearTimeout(lbSettleTimer);
  cancelLbLoads(); // a burst's deferred loads would fire into the closed dialog
  lbImgToken++;
  setLbGame(null);
  setAwaitingMedia(null);
  clearTimeout(lbVcTimer);
  const lb = document.getElementById('screenshot-lightbox') as HTMLDialogElement;
  stopHls(lbVideoEl);
  detachLbVideo();
  lbFrame().style.display = 'none';
  lb.close();
  setLbLoading(lb, false);
  lb.classList.remove(
    'lb-idle',
    'lb--paused',
    'lb--unstarted',
    'lb--stepped',
    'lb--stepped-game',
    'lb--automuted',
    'lb--ended',
    'lb--buffering',
    'lb--tv',
    'lb--tv-playing',
    'lb--tv-failed',
  );
  endLbHint?.();
  lbRenderedAppid = lbRenderedShotId = undefined;
  lbRenderedOnTv = lbHeld = lbWaits = lbPreviewSound = false;
  setLbTvTrailer(false);
  clearInterval(lbTvTick);
  clearTimeout(lbScrubTimer);
  clearTimeout(lbStatusTimer);
  lbStatusNote = lbStatusMedia = lbStatusGame = '';
  lb.querySelector('.lb-status')!.textContent = '';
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
  lbLastAxis = 'x';
  const list = shots();
  const next = (idx() + dir + list.length) % list.length;
  // Entering from the side actually moved toward, so a wrap to the Cover slides in from the left —
  // except after a swipe, where it follows the finger.
  lbLastDir = swipe ? dir : Math.sign(next - idx()) || dir;
  lbLastSwipe = swipe;
  setIdx(next);
  _onLightboxParamChange(list[next].shotId);
}

// Absolute jump (Home/End) — still animates in the right direction rather
// than always sliding one way, same as a multi-step stepLightbox would.
function gotoLightbox(target: number) {
  if (target === idx()) return;
  setAwaitingMedia(null); // same reason as stepLightbox's
  lbShotChosen = true;

  lbLastDir = target > idx() ? 1 : -1;
  lbLastAxis = 'x';
  setIdx(target);
  _onLightboxParamChange(shots()[target].shotId);
}

// The caption, rendered on its own rather than as part of `renderLightbox` below. It carries
// the game/shot identity that used to exist only as invisible alt text (see `label` there), so
// switching games while the lightbox stays open (↑/↓, R) is visibly confirmed even when the new
// shot looks much like the old one — plus the position in the *list*, which the `Screenshot 1 of 12` media
// counter says nothing about. Split out because it's the one part reading the host's list
// position: that read must stay tracked for the position to follow a list still streaming in,
// and must not drag a full image reload along with it each time. Two text writes, no media.
// One status line, debounced so holding → doesn't queue every step; it names the game only when it changes.
// While live it says the item is on the TV; going live or back to a preview is a note before it.
let lbStatusTimer: ReturnType<typeof setTimeout> | undefined;
let lbStatusGame = '';
let lbStatusMedia = '';
let lbStatusNote = '';
function announceLb(lb: HTMLElement, game: string, media: string) {
  if (game) lbStatusGame = game;
  lbStatusMedia = media;
  sayLbStatus(lb);
}
function noteLb(lb: HTMLElement, note: string) {
  lbStatusNote = note;
  sayLbStatus(lb);
}
function sayLbStatus(lb: HTMLElement) {
  clearTimeout(lbStatusTimer);
  lbStatusTimer = setTimeout(() => {
    const item = lbStatusMedia && (untrack(linked) ? 'On TV: ' : '') + lbStatusGame + lbStatusMedia;
    const after = lbStatusNote.endsWith('.') ? ' ' : '. ';
    lb.querySelector('.lb-status')!.textContent = [lbStatusNote, item].filter(Boolean).join(after);
    lbStatusGame = lbStatusMedia = lbStatusNote = '';
  }, 300);
}

function renderLbCaption() {
  const lb = document.getElementById('screenshot-lightbox');
  if (!lb) return;
  const name = gameName();
  const pos = _getGamePosition();
  const caption = lb.querySelector<HTMLElement>('.lb-caption')!;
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

// The actual per-shot render — deliberately kept as a plain imperative function (called from
// inside a `createEffect` below, not decomposed into fine-grained JSX bindings) rather than
// converted the way `panel.tsx`'s own body was. Unlike that file, there's no template shape
// to gain from JSX here: every line below is either a targeted, already-hand-optimized DOM
// write (avoiding image flicker, restarting HLS/animation state correctly, preloading
// adjacent shots) or a side effect (network fetches, timers) — the same imperative style the
// original file used, now just re-triggered by a Solid effect instead of being called
// manually after mutating plain module variables.
// The pixel offset along `axis` the new item enters from: a screen away, or where a swipe's peek was.
function lbEnterFrom(dir: number, axis: SwipeAxis, swipeFrom: number | null) {
  return swipeFrom ?? dir * (axis === 'y' ? innerHeight : innerWidth);
}

function lbTranslate(axis: SwipeAxis, px: number) {
  return axis === 'y' ? `0 ${px}px` : `${px}px 0`;
}

// The item stepped from is pushed out from where it was (where a swipe left it) as the new one enters, the two a
// screen apart: overlapping, mismatched pictures read as a blur.
function pushOutLbItem(lb: HTMLElement, swipeLeft: DOMRect | null, axis: SwipeAxis, enterFrom: number) {
  const img = lb.querySelector<HTMLImageElement>('.lb-img')!;
  const frame = lbFrame();
  const video = lbShowingVideo() ? lbVideoEl : null;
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

function renderLightbox() {
  const list = shots();
  const i = idx();
  const name = gameName();
  const lb = document.getElementById('screenshot-lightbox')!;
  const shot = list[i];
  const img = lb.querySelector<HTMLImageElement>('.lb-img')!;
  const vid = lbVideoEl;
  const vc = lb.querySelector<HTMLElement>('.lb-vctrls')!;
  const dir = lbLastDir;
  const axis = lbLastAxis;
  const swiped = lbLastSwipe;
  lbLastDir = 0;
  lbLastAxis = 'x';
  lbLastSwipe = false;
  resetLbZoom();
  const appid = lbGame()?.appid;
  const gameChanged = appid !== lbRenderedAppid;
  const sameItem = !gameChanged && shot.shotId === lbRenderedShotId;
  const onTv = untrack(linked);
  const swipeLeft = lbSwipeLeft;
  const swipeFrom = lbSwipeEnterFrom;
  lbSwipeLeft = lbSwipeEnterFrom = null;
  // Within a burst of keys the item swaps in place: a slide and fade restarting at every step reads as flicker.
  const animate = () => dir !== 0 && (!settling || swiped);
  const enterFrom = lbEnterFrom(dir, axis, swipeFrom);
  const fadeOut = () => animate() && pushOutLbItem(lb, swipeLeft, axis, enterFrom);
  const enter = (el: HTMLElement, base: string) => enterLbItem(el, base, animate() ? dir : 0, axis, enterFrom);
  // A render that isn't a step keeps the picture on screen until the next one's own is in, briefly; not on an open
  // (it'd be the last session's). A step never waits: an input acknowledged only once the network answers reads as late.
  const keep =
    dir === 0 &&
    lbRenderedAppid !== undefined &&
    lbShowingImage() &&
    img.style.opacity !== '0' &&
    !!img.getAttribute('src');
  flashLbCounter(lb, gameChanged);
  clearTimeout(lbSettleTimer);
  // A step mid-slide ends the last one: its outgoing picture would cross the next.
  if (dir !== 0) for (const ghost of lb.querySelectorAll('.lb-ghost')) ghost.remove();
  const settling = dir !== 0 && Date.now() < lbStepBurstUntil;
  if (dir !== 0) {
    lbStepBurstUntil = Date.now() + LB_SETTLE_MEDIA_MS;
    lbStepGap = Date.now() - lbLastStepAt;
    lbLastStepAt = Date.now();
  }
  // Also the render a held key's game step triggers as its media land (`dir` 0, the latch).
  const rapid = lbStepGap < LB_RAPID_MS && Date.now() - lbLastStepAt < LB_RAPID_MS;
  // Drawn again (a refresh, the TV left or lost): what was on the TV, sent to it or paused doesn't start by itself.
  const paused = lbShowingVideo() && lbVideoEl.paused && !lb.classList.contains('lb--unstarted');
  const held = sameItem && (lbRenderedOnTv || lbWaits || paused);
  const heldAt = !held ? 0 : lbRenderedOnTv ? lbTvTime() : lbLocalTime();
  if (!sameItem) lbChosen = lbSilenced = false;
  lbHeld = shot.type === 'video' && !onTv && (held || settling);
  lbWaits = lbHeld && held;
  lbHeldAt = heldAt;
  lbRenderedAppid = appid;
  lbRenderedShotId = shot.shotId;
  lbRenderedOnTv = onTv && shot.type === 'video';
  setLbTvTrailer(lbRenderedOnTv);
  lb.classList.toggle('lb--tv', lbRenderedOnTv);
  lb.classList.remove('lb--tv-playing');
  lbTvClock = NO_CLOCK;
  lbScrubUntil = 0;
  lbScrubTarget = null;
  clearTimeout(lbScrubTimer); // a keyboard scrub of the item left
  if (lbHeldStart) lbVideoEl.removeEventListener('loadedmetadata', lbHeldStart);
  lbHeldStart = null;
  hideLbError();
  // Invalidate any image preload still in flight from a previous render — see lbImgToken decl.
  cancelLbLoads();
  lbImgToken++;
  // Untracked, and this is load-bearing: `_getGamePosition` reaches the route's list, which on
  // a list route is the table's `processedData()` — a signal recomputed on every batch of
  // streaming rows. Reading it in *this* effect subscribed the whole imperative render below to
  // it, so a list still loading behind the overlay restarted the image load several times a
  // second and the lightbox visibly blinked. The caption keeps it live in its own pass instead
  // (`renderLbCaption`); the alt text here is rebuilt on every step anyway.
  const pos = untrack(() => _getGamePosition());
  const label =
    `${name ? name + ' — ' : ''}${pos ? `game ${pos.index + 1} of ${pos.total} — ` : ''}` + mediaLabel(list, i);
  if (shot.type === 'video' && !onTv) {
    fadeOut();
    lbFrame().style.display = 'none';
    queueLbThumbPreloads();
    img.style.display = 'none';
    setLbLoading(lb, false);
    attachLbVideo();
    lb.classList.add('lb--unstarted');
    vid.poster = shot.thumb || '';
    enter(vid, 'lb-video');
    vid.setAttribute('aria-label', label);
    vc.style.display = '';
    resetLbVc(vc);
    resetLbVcLabels(lb);
    if (lbHeld) {
      stopHls(vid); // the trailer played here before this step, if any
      lbVideoEl.currentTime = lbHeldAt; // shown there until played (set again once loaded)
      startLbMuted(lb);
      lb.classList.remove('lb--ended');
      if (!held) lbSettleTimer = setTimeout(() => lbHeld && flipLbPlay(), LB_SETTLE_MEDIA_MS);
    } else playLbTrailer(lb, shot);
    syncLbPaused();
    schedHideLbChrome();
  } else {
    fadeOut();
    stopHls(vid);
    detachLbVideo();
    lb.classList.remove('lb--unstarted', 'lb--automuted', 'lb--ended', 'lb--buffering');
    syncLbPaused();
    vc.style.display = 'none';
    img.style.display = 'block';
    img.alt = label;
    img.onload = null;
    img.onerror = null;
    if (shot.type === 'video') {
      // On the TV: its poster here (the <video> stays detached — see `lbVideoEl`), its controls the TV's.
      enter(img, 'lb-img');
      lbFrame().style.display = 'none';
      queueLbThumbPreloads();
      img.style.opacity = '1';
      img.style.width = '';
      img.style.aspectRatio = '';
      img.src = shot.thumb || '';
      setLbLoading(lb, false);
      vc.style.display = '';
      resetLbVc(vc);
      lb.querySelector('.lb-vc-scrub')!.setAttribute('aria-label', 'Seek on the TV');
      syncLbZoomBtn(lb);
      schedHideLbChrome();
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
          const frame = lbFrame();
          if (frame.style.display !== 'none') enter(frame, 'lb-frame');
        },
      });
      schedHideLbChrome();
    }
  }
  // A picture syncs it as it goes in (`loadLbImage`): reading its size here forced a layout on every step.
  if (!lbShowingImage()) syncLbZoomBtn(lb);
  syncLbFullscreenShown(lb);
  const counter = lb.querySelector<HTMLElement>('.lb-counter')!;
  counter.querySelector('.lb-counter-n')!.textContent = `${i + 1} / ${list.length}`;
  counter.querySelector('.lb-counter-name')!.textContent = shot.name ? `· ${shot.name}` : '';
  counter.querySelector('.lb-counter-date')!.textContent = shot.date ? `· ${shot.date}` : '';
  counter.style.display = list.length > 1 ? '' : 'none';
  if (list.length === 1 && untrack(() => lbGame()?.mediaFailed)) lbStatusNote = MEDIA_FAILED;
  announceLb(
    lb,
    gameChanged && name ? `${name}, ${pos ? `game ${pos.index + 1} of ${pos.total}, ` : ''}` : '',
    mediaLabel(list, i),
  );
  lb.querySelector<HTMLButtonElement>('.lb-prev')!.disabled = list.length <= 1;
  lb.querySelector<HTMLButtonElement>('.lb-next')!.disabled = list.length <= 1;
  preloadLbNeighbours(shot.type === 'video' && 'fulls');
}

// The shown item's neighbours, made once the shown image is in or failed (a trailer at once): thumbnails ('thumbs', past
// a held key's pace), full images, posters, a trailer's manifest and hls.js ('fulls', past a burst); stale ones go.
function preloadLbNeighbours(create: 'thumbs' | 'fulls' | false) {
  const lb = document.getElementById('screenshot-lightbox')!;
  const list = untrack(shots);
  const i = untrack(idx);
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

// The one Solid-driven trigger for the whole file: re-runs `renderLightbox()` whenever
// `shots`/`idx`/`gameName` change (opening, closing, stepping, or a game switch via
// `onGameNav` all funnel through one of those three signals) — replacing every explicit
// `renderLightbox()` call the original file made right after mutating its own plain
// variables. Created once at module load (outside any component), same as `panel.tsx`'s own
// top-level `createRoot` block of effects — this module has page-lifetime scope, never torn
// down, so it's never explicitly disposed. Guarded on `shots().length` so it doesn't run
// `renderLightbox()` (which indexes into `shots()[idx()]`) while the lightbox is closed and
// empty.
// Wrapped in `createRoot` — like `panel.tsx`'s own top-level effects, this has page-lifetime
// scope (never torn down), so without a root it would warn "created outside a createRoot ...
// will never be disposed" (same fix panel.tsx's own top-level effects needed).
createRoot(() => {
  // Presenting over ends live, whoever ended it: presenting again, or its window back, starts from a preview.
  createEffect(() => {
    if (!presented()) setLive(false);
  });
  // Consumes the `awaitingMedia` latch (see `repointLightboxGame`): a game paged onto before
  // its media had loaded has only its banner to offer, so the moment the real media
  // lands, take it. Created *before* the render effect below so it runs first within the same
  // flush — the render then happens once, on the shot actually wanted, rather than painting the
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
  createEffect(() => {
    const list = shots();
    // A trailer is drawn differently on the TV (its poster) than here: going live or back redraws it.
    if (list[idx()]?.type === 'video') linked();
    gameName();
    lbGame()?.mediaFailed; // a failed load on the lone Cover shown: say so
    if (list.length) renderLightbox();
  });
  // Steers the TV: a step is presented at once, then a burst's later steps only where it stops (after the
  // settle); not while a game's media are still loading (the latch above picks what it lands on).
  createEffect(() => {
    const now = linked();
    const fresh = now && !lbTvLinked;
    lbTvLinked = now;
    const game = lbGame();
    const shot = shots()[idx()];
    if (!now || !game || !shot) return cancelLbTv();
    // Media just in with the latch still set: the latch's effect may run after this one, so wait for its pick.
    if (awaitingMedia() && (detailsPending(game) || shots().length > 1)) return cancelLbTv();
    if (isOnTv()) return cancelLbTv();
    clearTimeout(lbTvTimer);
    // What's on screen when it goes: any change since would have rescheduled it.
    // eslint-disable-next-line solid/reactivity -- read once when the settle ends, from a timer: nothing to track
    lbTvSend = () => {
      const g = lbGame();
      const item = shots()[idx()];
      if (g && item) present(g, item.shotId, undefined, { silent: true });
    };
    const settle = presented()?.appid === game.appid ? LB_SETTLE_MEDIA_MS : LB_SETTLE_GAME_MS;
    const burst = Date.now() < lbTvBurstUntil;
    lbTvBurstUntil = Date.now() + settle;
    if (fresh || !burst) flushLbTv();
    else lbTvTimer = setTimeout(flushLbTv, settle);
  });
  createEffect(() => {
    playback();
    presented();
    const onTv = linked();
    const trailer = lbTvTrailer();
    const lb = document.getElementById('screenshot-lightbox');
    if (lb) syncLbTv(lb, onTv, trailer);
  });
  // Says what the lightbox is, on opening while presenting and at each change.
  const tvState = createMemo(() => (lbGame() === null ? 'closed' : !presented() ? 'off' : live() ? 'live' : 'preview'));
  let lastTvState = 'closed';
  createEffect(() => {
    const now = tvState();
    const lb = document.getElementById('screenshot-lightbox');
    if (!lb) return;
    if (now === 'live') noteLb(lb, 'Live on TV');
    if (now === 'preview') {
      noteLb(lb, 'Preview');
      showLbHint(lb, LB_PREVIEW_HINT_KEY, () => "The room doesn't see this preview · P presents it");
    }
    if (now === 'off' && lastTvState !== 'closed')
      noteLb(lb, lbStopped ? 'Stopped presenting' : 'Presentation window closed');
    if (now === 'off' && lastTvState === 'preview' && lbShowingVideo()) lbSilenced = lbVideoEl.muted;
    // Presenting again by itself (the window's late hello): the trailer may have been playing aloud.
    if (now === 'preview' && lastTvState === 'off' && lbShowingVideo()) startLbMuted(lb);
    // The app's status line is inert under it: it says what the TV does. Live, it does in its own words.
    announceThrough(now === 'closed' || now === 'live' ? null : (message) => noteLb(lb, message));
    // Gone with the focus in it (the remote, the live strip, Present), the lightbox has that back.
    if (now !== 'closed' && lastTvState !== 'closed' && focusLost()) lbSurface(lb).focus();
    lbStopped = false;
    lastTvState = now;
  });
  createEffect(() => {
    if (shots().length) renderLbCaption();
  });
});
