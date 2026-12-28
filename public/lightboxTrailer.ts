// The lightbox's trailer: played here, or live, its controls driving the TV's (one or the other: `lbTvTrailer`).
import { detachLbVideo, dom, lbShowingVideo } from './lightboxDom.ts';
import { holdLbChrome, noteLb, revealLbChrome, schedHideLbChrome, showLbError } from './lightboxChrome.ts';
import { bufferedEnd, playHls, stopHls } from './hlsPlayer.ts';
import { control, playback, presented } from './presentation.ts';
import { NO_CLOCK, tvClock, tvTime } from './tvClock.ts';
import { storageGet, storageSet } from './safeStorage.ts';
import { fmtTime } from './utils.ts';
import type { MediaItem } from './mediaItems.ts';
import { createSignal, untrack } from 'solid-js';

// How long after a step another one makes a burst: only where it stops is a trailer started, a seek sent.
export const LB_SETTLE_MEDIA_MS = 200;
// The viewer's own mute choice, kept across trailers and visits (a browser's refused sound isn't one).
const LB_MUTED_KEY = 'steam.isonoe.net:lightbox-muted';

// The item on screen, set as it mounts: a refresh can change its stream's address before it's played.
let shownItem: () => MediaItem | undefined = () => undefined;
// A trailer held unloaded: the first play loads it, from `lbHeldAt`.
let lbHeld = false;
let lbHeldAt = 0;
// Its start, once the stream's metadata is in; dropped by the next draw (a step before it loads).
let lbHeldStart: (() => void) | null = null;
// A trailer a burst of steps landed on starts once this ends.
let lbSettleTimer: ReturnType<typeof setTimeout> | undefined;
// Whether the viewer chose the trailer's moment (sought, played, paused or unmuted it): P then starts the TV there.
let lbChosen = false;
// Sent to the TV, or presenting ended over it: it's muted here until unmuted.
let lbSilenced = false;
// Whether a preview has sound, the TV having the room's: unmuted, until the lightbox closes.
let lbPreviewSound = false;
let lbBufferTimer: ReturnType<typeof setTimeout> | undefined;
// A live trailer on screen: its controls drive the TV and mirror its `playback`.
const [lbTvTrailer, setLbTvTrailer] = createSignal(false);
export { lbTvTrailer };
// The TV's playhead as last reported, run on locally between its 1 s reports.
let lbTvClock = NO_CLOCK;
let lbTvTick: ReturnType<typeof setInterval> | undefined;
// The scrubber's own value wins while it's dragged, and until the TV reports its seek (1 s at most).
let lbScrubDragged = false;
let lbScrubTarget: number | null = null;
let lbScrubUntil = 0;
let lbScrubTimer: ReturnType<typeof setTimeout> | undefined;

// A trailer on screen, playing here or on the TV.
export const lbTrailerShown = () => lbShowingVideo() || lbTvTrailer();

// ── Drawing ────────────────────────────────────────────────────────────────

// Before another item is drawn, or the same one going live or back (`sameItem`): drops what the last one had pending.
// Returns where it was on the TV when it leaves it: there it waits, rather than start here by itself.
export function leaveLbTrailer(sameItem: boolean): number | null {
  const leftAt = sameItem && lbTvTrailer() ? lbTvTime() : null;
  clearTimeout(lbSettleTimer);
  if (!sameItem) lbChosen = lbSilenced = false;
  lbHeld = false;
  lbHeldAt = 0;
  setLbOnTv(false);
  if (lbHeldStart) dom!.video.removeEventListener('loadedmetadata', lbHeldStart);
  lbHeldStart = null;
  return leftAt;
}

function setLbOnTv(onTv: boolean) {
  setLbTvTrailer(onTv);
  dom!.lb.classList.toggle('lb--tv', onTv);
  dom!.lb.classList.remove('lb--tv-playing');
  lbTvClock = NO_CLOCK;
  lbScrubUntil = 0;
  lbScrubTarget = null;
  clearTimeout(lbScrubTimer); // a keyboard scrub of the item left
}

// Shows `item` in the attached <video>: playing, or waiting at `leftAt` for the viewer's press, or (`settling`) for a
// burst of steps to end.
export function showLbTrailer(item: MediaItem, leftAt: number | null, settling: boolean) {
  const { lb, video, controls } = dom!;
  lb.classList.add('lb--unstarted');
  video.poster = item.thumb || '';
  controls.style.display = '';
  resetLbVc();
  resetLbVcLabels();
  if (leftAt !== null || settling) {
    lbHeld = true;
    lbHeldAt = leftAt ?? 0;
    stopHls(video); // the trailer played here before this step, if any
    video.currentTime = lbHeldAt; // shown there until played (set again once loaded)
    startLbMuted();
    lb.classList.remove('lb--ended');
    if (leftAt === null) lbSettleTimer = setTimeout(() => lbHeld && flipLbPlay(), LB_SETTLE_MEDIA_MS);
  } else playLbTrailer(item);
  syncLbPaused();
}

// Its controls, for the trailer playing on the TV: its poster stands here (`drawLbItem`), the <video> stays detached.
export function showLbTvTrailer() {
  const { controls, scrub } = dom!;
  setLbOnTv(true);
  controls.style.display = '';
  resetLbVc();
  scrub.setAttribute('aria-label', 'Seek on the TV');
}

function stopLbTrailer() {
  const { lb, video } = dom!;
  stopHls(video);
  detachLbVideo();
  lb.classList.remove('lb--unstarted', 'lb--paused', 'lb--automuted', 'lb--ended', 'lb--buffering');
}

export function hideLbTrailer() {
  stopLbTrailer();
  dom!.controls.style.display = 'none';
}

// On close.
export function resetLbTrailer() {
  leaveLbTrailer(false);
  stopLbTrailer();
  lbPreviewSound = false;
  clearInterval(lbTvTick);
}

// Starts a trailer at the viewer's own mute, falling back to muted (and saying so) where the browser refuses sound.
export function playLbTrailer(item: MediaItem) {
  const { lb, video } = dom!;
  startLbMuted();
  lb.classList.remove('lb--ended');
  playHls(video, item.hls, showLbVideoError, () => lb.classList.add('lb--automuted'));
}

// Only while it's on screen: a load failing late, after a step or a handover to the TV, isn't the item shown.
function showLbVideoError() {
  if (lbShowingVideo()) showLbError("Couldn't load this video.");
}

// Failed before it ever played, a refresh may try it again; once played or sent to the TV, it'd start by itself.
export const lbTrailerRetriable = () => dom!.lb.classList.contains('lb--unstarted') && !lbHeld;

// ── Sent to the TV and back ────────────────────────────────────────────────

// Where the TV starts it: only a moment the viewer chose here.
export function lbChosenStart() {
  const { video } = dom!;
  if (!lbShowingVideo() || !lbChosen) return undefined;
  return { startAt: lbHeld ? lbHeldAt : video.ended ? 0 : video.currentTime };
}

// Sent to the TV, the trailer here waits, silent, where it was.
export function holdSentTrailer() {
  if (!lbShowingVideo()) return;
  const { lb, video } = dom!;
  clearTimeout(lbSettleTimer);
  if (!lbHeld && lb.classList.contains('lb--unstarted')) {
    lbHeldAt = video.currentTime;
    stopHls(video); // still loading: it would start once in
    lbHeld = true;
  } else video.pause();
  lbSilenced = true;
  startLbMuted();
  syncLbPaused();
}

// Presenting ended under a preview: the trailer playing here stays as silent as it was.
export function keepLbSilence() {
  if (lbShowingVideo()) lbSilenced = dom!.video.muted;
}

// See `FIREFOX_ANDROID`. Returns whether it was playing, to start it again once in.
export function holdLbTrailerForFullscreen() {
  const { video } = dom!;
  if (!lbShowingVideo() || lbHeld || lbTvTrailer() || !video.currentSrc) return false;
  const wasPlaying = !video.paused;
  const at = video.ended ? 0 : video.currentTime;
  stopHls(video);
  video.load(); // removing `src` alone keeps the media loaded, and its session with it
  lbHeld = true;
  lbHeldAt = at;
  video.currentTime = at;
  syncLbPaused();
  return wasPlaying;
}

// ── The viewer's controls, here or on the TV ───────────────────────────────

function lbTvTime() {
  return tvTime(lbTvClock);
}

// The playhead and length shown.
export const lbTrailerTime = (): [number, number] => {
  const { currentTime, duration } = dom!.video;
  return lbTvTrailer() ? [lbTvTime(), lbTvClock.dur] : [currentTime, duration || 0];
};

// Seeking, here or on the TV: Shift+←/→, J/L, a double-tap's third.
export function seekLb(delta: number) {
  if (!lbTvTrailer()) {
    lbChosen = true;
    if (lbHeld) lbHeldAt = Math.max(0, lbHeldAt + delta);
    const { video } = dom!;
    video.currentTime = Math.max(0, Math.min(video.duration || Infinity, video.currentTime + delta));
    return;
  }
  control({ seekBy: delta });
  // Shown at once (the OSD, the line), the TV's report confirming it.
  lbTvClock = { ...lbTvClock, t: Math.max(0, lbTvTime() + delta), at: performance.now() };
  drawLbTvTime();
}

export function lbPausedNow() {
  if (!lbTvTrailer()) return dom!.video.paused;
  const pb = playback();
  return !pb || pb.paused || pb.ended;
}

export const lbMutedNow = () => (lbTvTrailer() ? !!playback()?.muted : dom!.video.muted);

export function toggleLbMute() {
  const pb = playback();
  if (!lbTvTrailer()) setLbMuted(!dom!.video.muted);
  else if (pb?.needsClick) noteLb('Click the TV for sound');
  else control(pb?.muted ? 'unmute' : 'mute');
}

// The viewer's mute (the button, M, the Unmute pill): kept for the next trailers, unlike the browser's or a preview's.
function setLbMuted(muted: boolean) {
  dom!.video.muted = muted;
  lbSilenced = false;
  if (!muted) lbChosen = true;
  dom!.lb.classList.remove('lb--automuted');
  if (presented()) lbPreviewSound = !muted;
  else storageSet('localStorage', LB_MUTED_KEY, muted ? '1' : '0'); // refused: the choice lasts this trailer
}

// Also called right after a draw sets `muted`: a just-attached <video> may not report it in `volumechange`.
function syncLbMuteBtn() {
  const { video, mute } = dom!;
  mute.classList.toggle('lb-on', video.muted);
  mute.setAttribute('aria-label', video.muted ? 'Unmute' : 'Mute');
}

// A trailer's mute as it's drawn, the Unmute pill saying one the viewer didn't choose. Untracked: an effect
// calls it, which a step of the TV mustn't run again.
export function startLbMuted() {
  const { lb, video } = dom!;
  const presenting = !!untrack(presented);
  const imposed = lbSilenced || (presenting && !lbPreviewSound);
  video.muted = imposed || (!presenting && storageGet('localStorage', LB_MUTED_KEY) === '1');
  lb.classList.toggle('lb--automuted', imposed);
  syncLbMuteBtn();
}

// The viewer's play and pause, here or on the TV.
export function toggleLbPlay() {
  if (lbTvTrailer()) {
    const pb = playback();
    return control(pb?.ended ? 'replay' : !pb || pb.paused ? 'play' : 'pause');
  }
  lbChosen = true;
  flipLbPlay();
}

// A held trailer (`lbHeld`) loads on its first play.
export function flipLbPlay() {
  const { video } = dom!;
  if (!video.paused) return video.pause();
  const item = shownItem();
  if (lbHeld && item) {
    lbHeld = false;
    const at = lbHeldAt;
    // Loading the stream resets the position: set once it's loaded.
    if (at) {
      lbHeldStart = () => (video.currentTime = at);
      video.addEventListener('loadedmetadata', lbHeldStart, { once: true });
    }
    playLbTrailer(item);
  } else video.play().catch(() => {});
}

// The large play button shows over a trailer that isn't playing — autoplay refused, paused, ended.
function syncLbPaused() {
  const { lb, video } = dom!;
  lb.classList.toggle('lb--paused', lbShowingVideo() && video.paused);
}

// ── The seek bar ───────────────────────────────────────────────────────────

// How far the trailer here is loaded, from its playhead (0–1). None on the TV, which doesn't report it, nor held: the
// element can keep the last stream's ranges.
function lbLoaded() {
  const { video } = dom!;
  if (!lbShowingVideo() || lbHeld || !video.duration) return 0;
  return bufferedEnd(video.buffered, video.currentTime) / video.duration;
}

// Played, loaded, the rest. No scrim under it: over bright footage, the loaded part would sink into the picture.
function drawLbLine(loaded = lbLoaded()) {
  const { scrub } = dom!;
  const played = Number(scrub.value) * 100;
  const end = Math.max(played, loaded * 100);
  scrub.style.backgroundImage = `linear-gradient(to right, var(--accent) ${played}%, var(--veil-60) ${played}% ${end}%, var(--veil-30) ${end}%)`;
}

// Zeroes out the scrubber/time labels immediately so a newly-loaded video
// doesn't briefly show the previous video's playhead position — the video
// element's own 'timeupdate'/'durationchange' events lag behind the src swap.
function resetLbVc() {
  const { scrub } = dom!;
  scrub.value = String(0);
  drawLbLine(0);
  syncLbTime(0, 0);
}

// A local trailer's control names (a live one's say "on TV": `syncLbTvTrailer`); its events keep them after.
function resetLbVcLabels() {
  const { play, bigPlay, scrub, mute } = dom!;
  play.setAttribute('aria-label', 'Play');
  bigPlay.setAttribute('aria-label', 'Play trailer');
  scrub.setAttribute('aria-label', 'Seek');
  mute.removeAttribute('aria-disabled');
  mute.removeAttribute('title');
  syncLbMuteBtn();
}

function syncLbTime(at: number, duration: number) {
  dom!.time.textContent = `${fmtTime(at)} / ${fmtTime(duration)}`;
  dom!.scrub.setAttribute('aria-valuetext', `${fmtTime(at)} of ${fmtTime(duration)}`);
}

function drawLbTvTime() {
  if (lbScrubDragged || Date.now() < lbScrubUntil) return;
  const { dur } = lbTvClock;
  const t = lbTvTime();
  const { scrub } = dom!;
  scrub.value = String(dur ? t / dur : 0);
  drawLbLine();
  syncLbTime(t, dur);
}

// Mirrors the TV's report on a live trailer (null: none on it yet): its state, one overlay at a time (CSS): buffering,
// paused or ended, playing.
export function syncLbTvTrailer(pb: ReturnType<typeof playback>) {
  clearInterval(lbTvTick);
  if (!lbTvTrailer()) return;
  const { lb, play, bigPlay, mute } = dom!;
  const paused = !pb || pb.paused || pb.ended;
  lb.classList.toggle('lb--paused', !!pb && paused);
  lb.classList.toggle('lb--ended', !!pb?.ended);
  lb.classList.toggle('lb--buffering', !!pb?.buffering);
  lb.classList.toggle('lb--tv-playing', !!pb && !paused && !pb.buffering);
  if (!!pb?.needsClick !== lb.classList.contains('lb--automuted') && pb?.needsClick) noteLb('Click the TV for sound');
  lb.classList.toggle('lb--automuted', !!pb?.needsClick);
  play.classList.toggle('lb-on', !paused);
  play.setAttribute('aria-label', paused ? 'Play on the TV' : 'Pause the TV');
  bigPlay.classList.toggle('lb-on', !paused);
  bigPlay.setAttribute(
    'aria-label',
    pb?.ended ? 'Replay on the TV' : paused ? 'Play trailer on the TV' : 'Pause the trailer on the TV',
  );
  mute.classList.toggle('lb-on', !!pb?.muted);
  // Waiting for a click on the TV, unmuting here can do nothing (`toggleLbMute` says so).
  mute.setAttribute('aria-label', pb?.muted || pb?.needsClick ? 'Unmute the TV' : 'Mute the TV');
  mute.setAttribute('aria-disabled', String(!!pb?.needsClick));
  mute.setAttribute('title', pb?.needsClick ? 'Click the TV for sound' : '');
  if (pb) lbTvClock = tvClock(pb);
  // The TV's report of the seek the scrubber asked for ends its hold.
  if (lbScrubTarget !== null && pb && Math.abs(pb.t - lbScrubTarget) < 1) lbScrubUntil = 0;
  drawLbTvTime();
  if (lbTvClock.playing) lbTvTick = setInterval(drawLbTvTime, 250);
}

// ── Mount ──────────────────────────────────────────────────────────────────

// `item`: the one on screen.
export function wireTrailer(item: typeof shownItem, signal: AbortSignal) {
  shownItem = item;
  const { lb, video, scrub, play, bigPlay, mute } = dom!;
  signal.addEventListener('abort', () => {
    clearInterval(lbTvTick);
    clearTimeout(lbScrubTimer);
  });

  video.addEventListener('timeupdate', () => {
    if (!video.duration) return;
    scrub.value = String(video.currentTime / video.duration);
    syncLbTime(video.currentTime, video.duration);
    drawLbLine();
  });
  // Loading goes on while paused, when no `timeupdate` comes.
  for (const type of ['progress', 'emptied']) video.addEventListener(type, () => drawLbLine());
  video.addEventListener('durationchange', () => syncLbTime(video.currentTime, video.duration || 0));
  // Stalled: a spinner, after a moment so a brief wait doesn't flash one.
  const buffered = () => {
    clearTimeout(lbBufferTimer);
    lb.classList.remove('lb--buffering');
  };
  video.addEventListener('waiting', () => {
    clearTimeout(lbBufferTimer);
    lbBufferTimer = setTimeout(() => lb.classList.add('lb--buffering'), 400);
  });
  for (const type of ['playing', 'pause', 'emptied']) video.addEventListener(type, buffered);
  // On the TV it only says a click there gives sound: nothing to do here.
  lb.querySelector('.lb-unmute')!.addEventListener('click', () => !lbTvTrailer() && setLbMuted(false));
  video.addEventListener('play', () => {
    play.classList.add('lb-on');
    play.setAttribute('aria-label', 'Pause');
    bigPlay.classList.add('lb-on');
    bigPlay.setAttribute('aria-label', 'Pause trailer');
    lb.classList.remove('lb--ended', 'lb--unstarted');
    syncLbPaused();
    schedHideLbChrome();
  });
  video.addEventListener('pause', () => {
    play.classList.remove('lb-on');
    play.setAttribute('aria-label', 'Play');
    bigPlay.classList.remove('lb-on');
    bigPlay.setAttribute('aria-label', 'Play trailer');
    syncLbPaused();
    if (!lbShowingVideo()) return; // stopHls' own pause, on a close or a step off the trailer
    revealLbChrome();
  });
  // Stays on its last frame, offering a replay: no moving on by itself.
  video.addEventListener('ended', () => {
    play.classList.remove('lb-on');
    play.setAttribute('aria-label', 'Play');
    bigPlay.classList.remove('lb-on');
    bigPlay.setAttribute('aria-label', 'Replay trailer');
    lb.classList.add('lb--ended');
    syncLbPaused();
    revealLbChrome();
  });
  video.addEventListener('volumechange', syncLbMuteBtn);

  scrub.addEventListener('input', () => {
    if (!lbTvTrailer() && video.duration) {
      lbChosen = true;
      video.currentTime = Number(scrub.value) * video.duration;
    }
    drawLbLine();
    if (lbTvTrailer()) syncLbTime(Number(scrub.value) * lbTvClock.dur, lbTvClock.dur);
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
  scrub.addEventListener('mousedown', holdLbChrome);
  scrub.addEventListener('mouseup', schedHideLbChrome);

  play.addEventListener('click', toggleLbPlay);
  bigPlay.addEventListener('click', toggleLbPlay);
  // Screen locked, app or tab switched: stop rather than play on unseen. Not resumed on return —
  // the large play button is there, and sound starting by itself on unlock would surprise.
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.visibilityState === 'hidden' && lbShowingVideo()) video.pause();
    },
    { signal },
  );
  mute.addEventListener('click', toggleLbMute);

  // A click plays or pauses; a finger's tap toggles the controls instead (`wireTaps`, which cancels its click).
  video.addEventListener('click', toggleLbPlay);
}
