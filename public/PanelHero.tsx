// The panel's hero: the open game's media, one at a time over a filmstrip, stepped by buttons, keys, swipe or the
// lightbox above it. Owns which item shows.
import { createEffect, createMemo, createSignal, For, Show, type JSX } from 'solid-js';
import Cast from 'lucide-solid/icons/cast';
import { pointGameLink } from './gameLink.ts';
import { lightboxOpen, lightboxShot, openLightbox } from './lightbox.tsx';
import { decideSwipeAxis, type SwipeAxis } from './lightboxSwipe.ts';
import { gameMediaItems, mediaLabel, resolveShotIndex, type MediaItem } from './mediaItems.ts';
import { panelGame } from './panelResources.ts';
import { present, presented } from './presentation.ts';
import { fadeInOnLoad, isPlainClick, MEDIA_FAILED, pressOnSpace } from './utils.ts';

const [heroIdx, setHeroIdx] = createSignal(0);
// The hero's index within a game's `length` media: a stale one from a longer list would overrun it.
const clampedHeroIdx = (length: number) => Math.max(0, Math.min(heroIdx(), length - 1));

export const resetHero = () => setHeroIdx(0);

export function heroItems(): MediaItem[] {
  const g = panelGame();
  return g ? gameMediaItems(g) : [];
}

// dir: -1 (previous) or 1 (next). wrap: true for keyboard arrow navigation
// (cycles through all media), false for the hero prev/next buttons and the
// swipe (clamps at the ends, returning false there).
export function panelStepHero(dir: number, { wrap = false } = {}) {
  if (!panelGame()) return false;
  const items = heroItems();
  if (wrap) {
    if (items.length <= 1) return false;
    setHeroIdx((heroIdx() + dir + items.length) % items.length);
  } else {
    const next = Math.max(0, Math.min(heroIdx() + dir, items.length - 1));
    if (next === heroIdx()) return false;
    setHeroIdx(next);
  }
  if (wrap) (document.getElementById('panel-hero')?.querySelector('.panel-hero-open') as HTMLElement | null)?.focus();
  return true;
}

// Whether the hero's current media is what the presentation window shows.
export function heroOnTv(): boolean {
  const on = presented();
  const items = heroItems();
  return !!on && on.appid === panelGame()?.appid && on.item.shotId === items[clampedHeroIdx(items.length)]?.shotId;
}

// P and the Present button: the hero's current media goes to the presentation window.
export function presentHero(): void {
  const g = panelGame();
  const items = heroItems();
  if (g && items.length) present(g, items[clampedHeroIdx(items.length)].shotId);
}

function HeroMain(props: { items: MediaItem[]; idx: number }): JSX.Element {
  const idx = () => props.idx;
  const current = () => props.items[idx()];
  const name = () => panelGame()?.name ?? '';
  const isShot = () => idx() > 0;
  const hasMany = () => props.items.length > 1;
  // Nothing under the lightbox: each step's image here, unseen, held up the lightbox's own. Loaded on close.
  const src = () => (lightboxOpen() ? undefined : current().type === 'video' ? current().thumb : current().main);
  // The cover's stand-in is the table's capsule, likely cached: the cover has no smaller version.
  const standIn = () => (current().shotId === 'banner' ? panelGame()?.thumb || current().thumb : current().thumb);
  // Which source has finished, rather than a flag the last load cleared: a browser keeps painting
  // the previous image until the next one has loaded, so on a slow connection the hero showed the
  // last item (or the last game's) under the new one's name. Until `src()` itself is in, the image
  // is hidden and its frame shows the item's thumbnail, already loaded by the filmstrip.
  const [loadedSrc, setLoadedSrc] = createSignal<string>();
  const [brokenSrc, setBrokenSrc] = createSignal<string>();
  const broken = () => !!src() && brokenSrc() === src();
  const loading = () => loadedSrc() !== src() && !broken();
  // A broken image shows the stand-in instead, or the game's name when that's broken or the same image.
  const [brokenStandIn, setBrokenStandIn] = createSignal<string>();
  const fallbackArt = () => (standIn() !== src() && brokenStandIn() !== standIn() ? standIn() : undefined);
  const isOnTv = createMemo(heroOnTv);
  // Any other than a plain click opens the link's address the browser's way.
  let openLink!: HTMLAnchorElement;
  createEffect(() => {
    const g = panelGame();
    if (g) pointGameLink(openLink, g.appid, current().shotId);
  });
  const openCurrent = (e: MouseEvent) => {
    const g = panelGame();
    if (!g || !isPlainClick(e)) return;
    e.preventDefault();
    openLightbox(g, idx());
  };
  // A broken image is only marked so: its video still plays, and the prev/next buttons still work.
  return (
    <div
      class={`panel-hero-main${current().type === 'video' ? ' is-video' : ''}${loading() ? ' panel-hero-main--loading' : ''}`}
      style={{ 'background-image': src() && loading() && standIn() !== src() ? `url("${standIn()}")` : undefined }}
    >
      <a
        class="panel-hero-open"
        aria-label="Open in lightbox"
        // Space too, as when it was a button: on release, so the lightbox's Close doesn't take it as well.
        ref={(el) => {
          openLink = el;
          pressOnSpace(el);
        }}
        on:click={openCurrent}
      >
        <img
          class={`panel-hero-img${loading() ? ' loading' : ''}${broken() ? ' panel-hero-img--broken' : ''}${isShot() ? ' panel-hero-img--shot' : ''}`}
          src={src()}
          alt={name()}
          onLoad={(e) => setLoadedSrc(e.currentTarget.getAttribute('src') ?? undefined)}
          onError={(e) => setBrokenSrc(e.currentTarget.getAttribute('src') ?? undefined)}
        />
        <Show when={broken()}>
          <span class="panel-hero-fallback">
            {name()}
            <Show when={fallbackArt()}>
              {(art) => (
                <img class="panel-hero-fallback-img" src={art()} alt="" onError={() => setBrokenStandIn(art())} />
              )}
            </Show>
          </span>
        </Show>
      </a>
      {/* P for the mouse. Still a button once on TV: a double-click's second click would else open the lightbox. */}
      <button
        type="button"
        class="btn--glass btn--glass-present panel-hero-present lb-glass"
        classList={{ 'panel-hero-present--shown': !!presented() }}
        aria-label={isOnTv() ? 'On TV: present again' : 'Present this media'}
        aria-keyshortcuts="P"
        title={isOnTv() ? 'On the second screen: present again (P)' : 'Present on second screen (P)'}
        onClick={presentHero}
      >
        <Show when={isOnTv()} fallback={<Cast />}>
          <span class="panel-hero-present-dot" />
        </Show>
        {isOnTv() ? 'On TV' : 'Present'}
      </button>
      <Show when={hasMany()}>
        <button
          class="icon-btn--scrim icon-btn--scrim-hero panel-hero-btn panel-hero-prev"
          disabled={idx() <= 0}
          aria-label="Previous"
          onClick={() => panelStepHero(-1)}
        >
          &#8249;
        </button>
        <button
          class="icon-btn--scrim icon-btn--scrim-hero panel-hero-btn panel-hero-next"
          disabled={idx() >= props.items.length - 1}
          aria-label="Next"
          onClick={() => panelStepHero(1)}
        >
          &#8250;
        </button>
      </Show>
    </div>
  );
}

export function PanelHero(): JSX.Element {
  const idx = () => clampedHeroIdx(heroItems().length);
  const hasMany = () => heroItems().length > 1;
  let filmstripEl: HTMLUListElement | undefined;

  // Follows the lightbox over it, so closing that leaves the hero on the last item looked at.
  createEffect(() => {
    const shot = lightboxShot();
    if (shot && shot.appid === panelGame()?.appid) setHeroIdx(resolveShotIndex(heroItems(), shot.shotId));
  });

  // Keeps the active filmstrip thumb scrolled into view.
  createEffect(() => {
    heroIdx();
    if (lightboxOpen()) return; // following the lightbox unseen: scrolled on close
    filmstripEl?.querySelector('.panel-film-item.active')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  });

  // `error` doesn't bubble: caught on its way down, once for all thumbnails.
  const onFilmstripRef = (el: HTMLUListElement) => {
    filmstripEl = el;
    el.addEventListener(
      'error',
      (e) => {
        const img = e.target as HTMLImageElement;
        if (!img.classList?.contains('panel-film-thumb')) return;
        const fallback = img.dataset.fallback;
        if (fallback && img.src !== fallback) {
          img.src = fallback;
          return;
        }
        img.classList.add('panel-film-thumb--broken');
      },
      true,
    );
    el.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        el.scrollLeft += e.deltaY || e.deltaX;
      },
      { passive: false },
    );
  };

  return (
    <div id="panel-hero" class="panel-hero" ref={initHeroSwipe}>
      <Show when={heroItems().length}>
        <HeroMain items={heroItems()} idx={idx()} />
      </Show>
      <Show when={hasMany()}>
        <ul class="panel-filmstrip" ref={onFilmstripRef} aria-label="Media">
          <For each={heroItems()}>
            {(item, i) => {
              // Screenshots have a separate full-res `main` behind the small `thumb` — if
              // the thumbnail variant 404s (a stale/broken CDN asset upstream), retrying
              // with the full-res image gives the filmstrip a second shot before giving up.
              // Videos have no such fallback, so a broken video thumb goes straight to the
              // broken-image state.
              const fallback = item.type === 'image' && item.main !== item.thumb ? item.main : '';
              return (
                <li>
                  <button
                    type="button"
                    class={`panel-film-item${i() === idx() ? ' active' : ''}${item.type === 'video' ? ' is-video' : ''}`}
                    aria-label={mediaLabel(heroItems(), i())}
                    title={[item.name, item.date].filter(Boolean).join(' · ') || undefined}
                    aria-current={i() === idx() ? 'true' : undefined}
                    onClick={() => setHeroIdx(i())}
                  >
                    <img
                      class="panel-film-thumb"
                      ref={fadeInOnLoad}
                      src={item.thumb}
                      data-fallback={fallback}
                      alt=""
                      loading="lazy"
                    />
                  </button>
                </li>
              );
            }}
          </For>
        </ul>
      </Show>
      <Show when={panelGame()?.mediaFailed}>
        <div class="panel-no-data">{MEDIA_FAILED}</div>
      </Show>
    </div>
  );
}

function initHeroSwipe(hero: HTMLElement): void {
  let startX = 0,
    startY = 0,
    tracking = false,
    axis: SwipeAxis | null = null;

  hero.addEventListener(
    'touchstart',
    (e) => {
      const target = e.target as Element;
      if (e.touches.length !== 1 || target.closest('.panel-filmstrip')) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      tracking = true;
      axis = null;
    },
    { passive: true },
  );

  hero.addEventListener(
    'touchmove',
    (e) => {
      if (!tracking || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - startX;
      const dy = e.touches[0].clientY - startY;
      axis ??= decideSwipeAxis(dx, dy, 8);
    },
    { passive: true },
  );

  hero.addEventListener(
    'touchend',
    (e) => {
      if (!tracking || axis !== 'x') {
        tracking = false;
        return;
      }
      tracking = false;
      const dx = e.changedTouches[0].clientX - startX;
      if (Math.abs(dx) < 40) return;
      panelStepHero(dx < 0 ? 1 : -1);
    },
    { passive: true },
  );

  hero.addEventListener(
    'touchcancel',
    () => {
      tracking = false;
    },
    { passive: true },
  );
}
