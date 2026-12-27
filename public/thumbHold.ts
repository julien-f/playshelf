// While a list's details stream in, each flush re-sorts it: a row passing through view would download its thumbnail
// for nothing, slowing the stream on a phone. So a thumbnail waits until its row has stayed in view for a moment.

export const HOLD_MS = 500; // a few of streamBatcher.ts's flushes

interface Waiting {
  src: string;
  timer?: ReturnType<typeof setTimeout>;
}
const waiting = new Map<Element, Waiting>();
// Cached by the browser: a cell drawn again (its row changed or came back) shows its image at once.
const loaded = new Set<string>();
let holds = 0;
let observer: IntersectionObserver | undefined; // made on first use: Node loads this module too

function show(img: HTMLImageElement, { src, timer }: Waiting): void {
  clearTimeout(timer);
  waiting.delete(img);
  observer?.unobserve(img);
  img.src = src;
}

function onViewChange(entries: IntersectionObserverEntry[]): void {
  for (const { target, isIntersecting } of entries) {
    const held = waiting.get(target);
    if (!held) continue;
    clearTimeout(held.timer);
    if (isIntersecting) held.timer = setTimeout(() => show(target as HTMLImageElement, held), HOLD_MS);
  }
}

// Sets a lazy image's `src`: at once, or during a hold once it has stayed in view for HOLD_MS, unless loaded before.
export function loadThumb(img: HTMLImageElement, src: string): void {
  img.addEventListener('load', () => loaded.add(src), { once: true });
  if (!holds || loaded.has(src)) {
    img.src = src;
    return;
  }
  observer ??= new IntersectionObserver(onViewChange);
  waiting.set(img, { src });
  observer.observe(img);
}

// Holds thumbnails back until the returned function is called; the browser's own lazy loading then takes over.
export function holdThumbs(): () => void {
  holds++;
  return () => {
    if (--holds) return;
    for (const [img, held] of waiting) show(img as HTMLImageElement, held);
  };
}
