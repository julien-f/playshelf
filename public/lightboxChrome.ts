// What shows over the lightbox's media: its controls hiding when idle, a keyboard action's feedback, hints, the error card
// and the spoken status line.
import { dom } from './lightboxDom.ts';
import { storageGet, storageSet } from './safeStorage.ts';
import { fmtTime } from './utils.ts';

type LbFlashEl = HTMLElement & { _flashTimer?: ReturnType<typeof setTimeout> };

// The viewer drives it by keyboard: no chrome then, only brief feedback (`osdLb`); a pointer or a touch ends it.
let lbByKey = false;
let lbIdleTimer: ReturnType<typeof setTimeout> | undefined;
let lbCounterTimer: ReturnType<typeof setTimeout> | undefined;
let endLbHint: (() => void) | null = null;

export function wireChrome(signal: AbortSignal) {
  const { lb } = dom!;
  document.addEventListener('keydown', (e) => e.key !== 'Tab' && (lbByKey = true), { capture: true, signal });
  document.addEventListener('pointerdown', () => (lbByKey = false), { capture: true, signal });
  // Any mouse move brings it all back (as video players do); leaving the window hides it at once.
  lb.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    lbByKey = false;
    revealLbChrome();
  });
  lb.addEventListener('mouseleave', () => lb.open && hideLbChrome()); // not the close's own
}

// On close.
export function resetLbChrome() {
  clearTimeout(lbIdleTimer);
  setLbLoading(false);
  dom!.lb.classList.remove('lb-idle', 'lb--stepped', 'lb--stepped-game');
  endLbHint?.();
  clearTimeout(lbStatusTimer);
  lbStatusNote = lbStatusMedia = lbStatusGame = '';
  dom!.status.textContent = '';
}

// ── Load errors (image/video) ──────────────────────────────────────────────

export function setLbLoading(on: boolean) {
  dom!.lb.classList.toggle('lb--loading', on);
  dom!.surface.ariaBusy = String(on);
}

export function showLbError(msg: string) {
  const { error } = dom!;
  setLbLoading(false);
  error.querySelector<HTMLElement>('.lb-error-msg')!.textContent = msg;
  error.style.display = 'flex';
}

export function hideLbError() {
  dom!.error.style.display = 'none';
}

// ── Chrome (toolbar/nav/video-controls) idle-hide ──────────────────────────

// Idle state hides ALL lightbox chrome (video controls, prev/next, toolbar)
// and the mouse cursor while the viewer is inactive — a video playing or
// paused, or a still image. A trailer that isn't playing keeps its large play
// button, which isn't part of the chrome.
export function showLbChrome() {
  dom!.lb.classList.remove('lb-idle');
  clearTimeout(lbIdleTimer);
}

export function hideLbChrome() {
  clearTimeout(lbIdleTimer);
  dom!.lb.classList.add('lb-idle');
}

// While the scrubber is dragged.
export function holdLbChrome() {
  clearTimeout(lbIdleTimer);
}

export function schedHideLbChrome() {
  const { lb } = dom!;
  clearTimeout(lbIdleTimer);
  lbIdleTimer = setTimeout(() => {
    // A keyboard user's focused control stays in sight (WCAG 2.4.7), as does one under a mouse (touch leaves
    // `:hover` stuck on the last tapped); checked again later.
    const held = matchMedia('(hover: hover)').matches ? ':is(:focus-visible, :hover)' : ':focus-visible';
    if (lb.querySelector(`.lb-stage :is(button, a, input)${held}`)) schedHideLbChrome();
    else lb.classList.add('lb-idle');
  }, 3000);
}

// Shows the chrome for a while — unless the viewer is on the keyboard, which only gets `osdLb`'s feedback.
export function revealLbChrome() {
  if (lbByKey) return;
  showLbChrome();
  schedHideLbChrome();
}

// As it opens: from the keyboard, nothing on the media.
export function openLbChrome() {
  if (lbByKey) hideLbChrome();
  else revealLbChrome();
}

// A keyboard action's feedback, in place of the chrome: play/pause/mute as an icon, a seek (`at` of `dur` seconds) as
// the time and a line.
export function osdLb(kind: 'play' | 'pause' | 'mute' | 'unmute' | 'seek', [at, dur] = [0, 0]) {
  const osd = dom!.osd as LbFlashEl;
  osd.dataset.kind = kind;
  if (kind === 'seek') {
    osd.querySelector('.lb-osd-time')!.textContent = `${fmtTime(at)} / ${fmtTime(dur)}`;
    osd.style.setProperty('--lb-osd-progress', String(dur ? at / dur : 0));
  }
  osd.classList.add('lb-osd--show');
  clearTimeout(osd._flashTimer);
  osd._flashTimer = setTimeout(() => osd.classList.remove('lb-osd--show'), 1000);
}

// Transient "⏪10s" / "10s⏩" flash shown on a touch double-tap seek. Each
// side tracks its own hide timer (rather than one shared timer) so a
// double-tap on one side can't be cut short by one on the other.
export function flashSeek(side: 'left' | 'right', seconds: number) {
  const flash = dom!.lb.querySelector<LbFlashEl>(`.lb-seek-flash-${side}`)!;
  flash.querySelector('.lb-seek-flash-n')!.textContent = `${seconds}s`;
  clearTimeout(flash._flashTimer);
  flash.classList.add('lb-seek-flash--show');
  flash._flashTimer = setTimeout(() => flash.classList.remove('lb-seek-flash--show'), 500);
}

// With the chrome idle, a step flashes only the counter, plus the game's name on a game step.
export function flashLbCounter(gameChanged: boolean) {
  const { lb } = dom!;
  if (!lb.classList.contains('lb-idle')) return;
  lb.classList.add('lb--stepped');
  lb.classList.toggle('lb--stepped-game', gameChanged);
  clearTimeout(lbCounterTimer);
  lbCounterTimer = setTimeout(() => lb.classList.remove('lb--stepped', 'lb--stepped-game'), 1500);
}

// ── Hints ──────────────────────────────────────────────────────────────────

export const lbHintShown = () => endLbHint !== null;

// Shown once on this device, over any other; any action, or 4 s, ends it.
export function showLbHint(key: string, text: () => string) {
  // Refused storage: better no hint than one on every open.
  if (storageGet('localStorage', key) || !storageSet('localStorage', key, '1')) return;
  endLbHint?.();
  const { lb, hint } = dom!;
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

// ── Status line ────────────────────────────────────────────────────────────

// One status line, debounced so holding → doesn't queue every step; it names the game only when it changes.
// While live it says the item is on the TV; going live or back to a preview is a note before it.
let lbStatusTimer: ReturnType<typeof setTimeout> | undefined;
let lbStatusGame = '';
let lbStatusMedia = '';
let lbStatusNote = '';
let lbStatusOnTv = () => false;

// `onTv`: read as it's said.
export function announceLb(game: string, media: string, onTv: () => boolean) {
  if (game) lbStatusGame = game;
  lbStatusMedia = media;
  lbStatusOnTv = onTv;
  sayLbStatus();
}

export function noteLb(note: string) {
  lbStatusNote = note;
  sayLbStatus();
}

function sayLbStatus() {
  clearTimeout(lbStatusTimer);
  lbStatusTimer = setTimeout(() => {
    const item = lbStatusMedia && (lbStatusOnTv() ? 'On TV: ' : '') + lbStatusGame + lbStatusMedia;
    const after = lbStatusNote.endsWith('.') ? ' ' : '. ';
    dom!.status.textContent = [lbStatusNote, item].filter(Boolean).join(after);
    lbStatusGame = lbStatusMedia = lbStatusNote = '';
  }, 300);
}
