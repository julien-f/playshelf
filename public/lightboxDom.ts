// The lightbox's elements, found once as it mounts, for it and the modules it's made of; what a step adds (outgoing
// pictures, preloads) stays queried. Null until then: the lightbox's effects run before.
import type { HlsVideo } from './hlsPlayer.ts';

function findParts(lb: HTMLDialogElement) {
  const part = <T extends HTMLElement = HTMLElement>(selector: string) => lb.querySelector<T>(selector)!;
  return {
    lb,
    surface: part('.lb-surface'),
    img: part<HTMLImageElement>('.lb-img'),
    // The picture's box while it loads.
    frame: part('.lb-frame'),
    peek: part<HTMLImageElement>('.lb-peek'),
    video: part<HlsVideo>('.lb-video'),
    error: part('.lb-error'),
    prev: part<HTMLButtonElement>('.lb-prev'),
    next: part<HTMLButtonElement>('.lb-next'),
    bigPlay: part('.lb-bigplay'),
    controls: part('.lb-vctrls'),
    scrub: part<HTMLInputElement>('.lb-vc-scrub'),
    play: part('.lb-vc-play'),
    mute: part('.lb-vc-mute'),
    time: part('.lb-vc-time'),
    caption: part('.lb-caption'),
    counter: part('.lb-counter'),
    fullscreen: part('.lb-fullscreen'),
    zoom: part('.lb-zoom'),
    status: part('.lb-status'),
    osd: part('.lb-osd'),
    hint: part('.lb-hint'),
  };
}

export let dom: ReturnType<typeof findParts> | null = null;
export function mountParts(lb: HTMLDialogElement) {
  return (dom = findParts(lb));
}

// The <video> is in the page only while a trailer is on screen: a connected one arms media keys, Picture-in-Picture and
// extensions, Video Speed Controller swallowing R and other keys before this app sees them.
export function attachLbVideo() {
  const { video, next } = dom!;
  if (!video.isConnected) next.before(video); // its place in the markup
}
export function detachLbVideo() {
  dom!.video.remove();
}
export function lbShowingVideo() {
  return dom!.video.isConnected;
}
export function lbShowingImage() {
  return dom!.img.style.display !== 'none';
}

// The strip docked under the media: the TV's remote, or live, what says so.
export const LB_DOCK = '.present-chip, .lb-live';
export const onRemote = (e: Event) => !!(e.target as Element).closest(LB_DOCK);
