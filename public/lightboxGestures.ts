// The lightbox's mouse and touch: zoom and pan, swipes that drag the media with the finger, taps.
import { dom, lbShowingImage, lbShowingVideo, onRemote } from './lightboxDom.ts';
import { flashSeek, hideLbChrome, revealLbChrome } from './lightboxChrome.ts';
import { lbTrailerShown, seekLb, toggleLbPlay } from './lightboxTrailer.ts';
import { decideSwipeAxis, resolveSwipe, LB_SWIPE_RESISTANCE } from './lightboxSwipe.ts';
import type { SwipeAxis } from './lightboxSwipe.ts';

export const LB_LONG_SEEK_SECONDS = 10; // a double-tap's and J/L's, as YouTube's
const LB_DOUBLE_TAP_MS = 300;
const LB_DOUBLE_TAP_DIST = 30;

// What a gesture steps or closes.
export interface GestureTarget {
  step(dir: number): void;
  stepGame(dir: number): void;
  close(): void;
  mediaCount(): number;
  hasGameList(): boolean;
  neighbourThumb(dir: number): string;
}

let lbZoom = 1,
  lbPanX = 0,
  lbPanY = 0;
// Whether the picture was last seen zoomed, so the zoom button resyncs only when that changes.
let lbZoomShown = false;
// A tap's hiding of the chrome, waiting out a possible second one.
let lbChromeTapTimer: ReturnType<typeof setTimeout> | undefined;
// Where a committed swipe left the item and its incoming neighbour, so the step carries on from there.
let lbSwipe: { left: DOMRect | null; enterFrom: number } | null = null;

export function wireGestures(target: GestureTarget, signal: AbortSignal) {
  wireMouse(target, signal);
  wireTouch(target);
  wireTaps();
  // On the image's drawn size, not the window's: it can load before it's laid out (width 0).
  const ro = new ResizeObserver(() => dom!.lb.open && syncZoomBtn());
  ro.observe(dom!.img);
  signal.addEventListener('abort', () => ro.disconnect());
}

// The swipe that led to the step being drawn, if any; taken once.
export function takeSwipe() {
  const swipe = lbSwipe;
  lbSwipe = null;
  return swipe;
}

// ── Zoom / pan ─────────────────────────────────────────────────────────────

export const isZoomed = () => lbZoom > 1;

export function panBy(dx: number, dy: number) {
  lbPanX += dx;
  lbPanY += dy;
  applyLbTransform();
}

function applyLbTransform() {
  const { img, zoom } = dom!;
  zoom.setAttribute('aria-pressed', String(lbZoom > 1));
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
    syncZoomBtn();
  }
}

export function resetZoom() {
  lbZoom = 1;
  applyLbTransform();
}

// Zooms 2x centered on a given viewport point — shared by desktop dblclick
// and touch double-tap.
function zoomTowardPoint(clientX: number, clientY: number) {
  const rect = dom!.img.getBoundingClientRect();
  lbZoom = 2;
  lbPanX = -(clientX - rect.left - rect.width / 2);
  lbPanY = -(clientY - rect.top - rect.height / 2);
  applyLbTransform();
}

// Double-click, double-tap and the zoom button: 2x toward the point, or back.
function toggleZoomAt(clientX: number, clientY: number) {
  if (lbZoom > 1) resetZoom();
  else zoomTowardPoint(clientX, clientY);
}

// Shown only where zooming reveals more: a still drawn below its natural size.
export function syncZoomBtn() {
  const { img, zoom } = dom!;
  const shrunk = lbShowingImage() && img.naturalWidth > img.offsetWidth + 1;
  zoom.style.display = shrunk || lbZoom > 1 ? '' : 'none';
}

// The visible way to what double-click, double-tap and pinch do: 2x on the image's centre, or back.
export function toggleZoom() {
  if (!lbShowingImage()) return;
  const r = dom!.img.getBoundingClientRect();
  toggleZoomAt(r.left + r.width / 2, r.top + r.height / 2);
}

function wireMouse(target: GestureTarget, signal: AbortSignal) {
  const { lb, img } = dom!;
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
        if (lbZoom > 1) panBy(-e.deltaX, 0);
        else if (!swiped && Math.abs((swipeDx += e.deltaX)) > 40) {
          swiped = true;
          target.step(Math.sign(swipeDx));
        }
        return;
      }
      // Over the picture only (a wheel elsewhere is no zoom), toward the cursor: the point under it stays put.
      if (e.target !== img) return;
      e.preventDefault();
      const z0 = lbZoom;
      const z1 = Math.max(1, Math.min(4, z0 * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
      const rect = img.getBoundingClientRect();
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
  img.addEventListener('mousedown', (e) => {
    if (lbZoom <= 1) return;
    lbDragging = true;
    lbDragStartX = e.clientX;
    lbDragStartY = e.clientY;
    lbPanStartX = lbPanX;
    lbPanStartY = lbPanY;
    img.style.cursor = 'grabbing';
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
    { signal },
  );
  document.addEventListener(
    'mouseup',
    () => {
      if (!lbDragging) return;
      lbDragging = false;
      img.style.cursor = lbZoom > 1 ? 'grab' : '';
    },
    { signal },
  );
  img.addEventListener('dblclick', (e) => toggleZoomAt(e.clientX, e.clientY));
}

// ── Swipe drag ─────────────────────────────────────────────────────────────

// The media element on screen: where a swipe leaves it.
function lbMediaEl(): HTMLElement | null {
  const { img, frame, video } = dom!;
  if (lbShowingImage()) return img.getAttribute('src') ? img : frame;
  return lbShowingVideo() ? video : null;
}

// What a swipe drags: a picture with its frame, whichever shows (one decoded mid-drag lands under the finger), else the
// video. Zoom/pan owns `.lb-img`'s transform too, but a drag only ever runs at zoom 1, so the two never write it at once.
function lbDragEls(): HTMLElement[] {
  const { img, frame, video } = dom!;
  if (lbShowingImage()) return [img, frame];
  return lbShowingVideo() ? [video] : [];
}

function setLbDrag(els: HTMLElement[], x: number, y: number) {
  for (const el of els) {
    el.style.transition = 'none';
    el.style.transform = `translate(${x}px, ${y}px)`;
  }
}

// The neighbour following the finger in from the side it's dragged toward, a screen's width away.
function setLbPeek(x: number, src: string) {
  const { peek } = dom!;
  if (peek.getAttribute('src') !== src) peek.src = src;
  peek.style.transform = `translateX(${x + (x < 0 ? innerWidth : -innerWidth)}px)`;
  peek.classList.add('lb-peek--on');
}

function clearLbPeek() {
  dom!.peek.classList.remove('lb-peek--on');
}

// `animate`: a swipe that didn't commit eases back. A committed one clears instantly instead —
// `drawLbItem`'s own enter animation takes the element over from there.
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

function wireTouch(target: GestureTarget) {
  const { lb, img } = dom!;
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
  // Swipe drag: the axis locked onto (null until the finger tells), when it started (for the flick threshold), and what
  // each axis has to step to, read once per gesture: `hasGameList` reaches the route's own list.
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
        const rect = img.getBoundingClientRect();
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
        dragMediaCount = target.mediaCount();
        dragHasGameList = target.hasGameList();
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
        if (dragAxis === 'x' && dragMediaCount > 1) setLbPeek(dx, target.neighbourThumb(dx < 0 ? 1 : -1));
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
        const media = action === 'media-prev' || action === 'media-next';
        if (action && action !== 'close')
          lbSwipe = {
            left: lbMediaEl()?.getBoundingClientRect() ?? null,
            enterFrom: media ? dx + (dx < 0 ? innerWidth : -innerWidth) : dy + (dy < 0 ? innerHeight : -innerHeight),
          };
        clearLbPeek();
        clearLbDrag(dragEls, !action);
        if (action === 'close') target.close();
        else if (media) target.step(action === 'media-next' ? 1 : -1);
        else if (action) target.stepGame(action === 'game-next' ? 1 : -1);
        return;
      }
      const isTap = Math.abs(dx) < 10 && Math.abs(dy) < 10;
      const showingVid = lbTrailerShown();
      const showingImg = lbShowingImage() && !showingVid;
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
            toggleZoomAt(endX, endY);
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

function wireTaps() {
  const { lb } = dom!;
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
      // Already taken by `wireTouch`'s touchend: a double-tap's zoom or seek, a seek streak.
      if (e.defaultPrevented || onRemote(e)) return;
      if (Math.abs(t.clientX - tapX) >= 10 || Math.abs(t.clientY - tapY) >= 10) return;
      if ((e.target as HTMLElement).closest('button, a, input')) return revealLbChrome();
      if (lbTrailerShown()) e.preventDefault(); // its click would play or pause: the centre button does
      if (lb.classList.contains('lb--unstarted')) return toggleLbPlay();
      if (tapRevealedChrome) return revealLbChrome();
      clearTimeout(lbChromeTapTimer);
      // A trailer's middle third hides at once; elsewhere a tap waits out a possible second one (a zoom, a seek).
      const rect = lb.getBoundingClientRect();
      const frac = (t.clientX - rect.left) / rect.width;
      if (lbTrailerShown() && frac >= 1 / 3 && frac <= 2 / 3) hideLbChrome();
      else lbChromeTapTimer = setTimeout(hideLbChrome, LB_DOUBLE_TAP_MS);
    },
    { passive: false },
  );
}
