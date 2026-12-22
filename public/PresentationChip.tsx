// In the site nav while presenting (presentation.ts): what's on the TV, opening it in the lightbox (`onOpen`), and
// the host's remote: a trailer's play/pause/replay, mute and seek bar, ‹ › through the game's media, Retry, × to stop.
import { createEffect, createSignal, onCleanup, Show, untrack, type JSX } from 'solid-js';
import ChevronLeft from 'lucide-solid/icons/chevron-left';
import ChevronRight from 'lucide-solid/icons/chevron-right';
import Pause from 'lucide-solid/icons/pause';
import Play from 'lucide-solid/icons/play';
import RotateCcw from 'lucide-solid/icons/rotate-ccw';
import TriangleAlert from 'lucide-solid/icons/triangle-exclamation-point';
import Volume2 from 'lucide-solid/icons/volume-2';
import VolumeX from 'lucide-solid/icons/volume-x';
import X from 'lucide-solid/icons/x';
import { announce } from './announce.ts';
import { control, onAirMedia, playback, presented, stepOnAir, stopPresenting } from './presentation.ts';
import { tvClock, tvTime } from './tvClock.ts';
import { fmtTime } from './utils.ts';
import IconButton from './IconButton.tsx';

const SEEK_SECONDS = 5;
const HOLD_MS = 1000;

// The TV's trailer, its time run on between its reports; dragged, or just let go, the bar shows its own value.
function SeekBar(): JSX.Element {
  const clock = () => tvClock(playback());
  const [running, setRunning] = createSignal(0);
  const [held, setHeld] = createSignal<number | null>(null);
  const at = () => held() ?? running();
  let dragging = false;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  const release = () => {
    clearTimeout(holdTimer);
    setHeld(null);
  };
  createEffect(() => {
    const now = clock();
    setRunning(tvTime(now));
    // The report of the seek asked for ends its hold (HOLD_MS at most).
    const sought = untrack(held);
    if (!dragging && sought !== null && Math.abs(now.t - sought) < 1) release();
    if (!now.playing) return;
    const tick = setInterval(() => setRunning(tvTime(now)), 250);
    onCleanup(() => clearInterval(tick));
  });
  const seekTo = (t: number) => {
    dragging = false;
    control({ seekTo: t });
    setHeld(t);
    clearTimeout(holdTimer);
    holdTimer = setTimeout(release, HOLD_MS);
  };
  let drag: AbortController | undefined;
  const onPress = (e: PointerEvent & { currentTarget: HTMLInputElement }) => {
    clearTimeout(holdTimer);
    dragging = true;
    setHeld(Number(e.currentTarget.value));
    drag?.abort();
    drag = new AbortController();
    const end = () => {
      drag?.abort();
      if (dragging) release();
      dragging = false;
    };
    // On the window: let go anywhere. After the `change` a release fires, if any; a cancelled one fires none.
    addEventListener('pointerup', () => setTimeout(end), { signal: drag.signal });
    addEventListener('pointercancel', end, { signal: drag.signal });
  };
  onCleanup(() => {
    clearTimeout(holdTimer);
    drag?.abort();
  });
  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const { dur } = clock();
    const seek = {
      ArrowLeft: { seekBy: -SEEK_SECONDS },
      ArrowRight: { seekBy: SEEK_SECONDS },
      PageDown: { seekBy: -dur / 10 },
      PageUp: { seekBy: dur / 10 },
      Home: { seekTo: 0 },
      End: { seekTo: dur },
      ArrowUp: null,
      ArrowDown: null,
    }[e.key];
    if (seek === undefined) return;
    e.preventDefault();
    e.stopPropagation(); // the panel's media and games, or the lightbox's
    release();
    if (seek) control(seek);
  };
  return (
    <>
      <span class="present-chip-time" aria-hidden="true">
        {fmtTime(at())}
      </span>
      <input
        class="present-chip-seek"
        type="range"
        aria-label="Seek on the TV"
        aria-valuetext={`${fmtTime(at())} of ${fmtTime(clock().dur)}`}
        min="0"
        max={clock().dur}
        step="0.1"
        value={at()}
        style={{ '--present-progress': `${(100 * at()) / clock().dur}%` }}
        onPointerDown={onPress}
        onInput={(e) => setHeld(Number(e.currentTarget.value))}
        onChange={(e) => seekTo(Number(e.currentTarget.value))}
        on:keydown={onKey} // native, as the chip's
      />
    </>
  );
}

export function PresentationChip(props: { onOpen: () => void }): JSX.Element {
  const failed = () => !!playback()?.failed;
  const isVideo = () => presented()?.item.type === 'video';
  const ended = () => !!playback()?.ended;
  const paused = () => playback()?.paused ?? false;
  const muted = () => !!playback()?.muted;
  const playPause = () => control(ended() ? 'replay' : paused() ? 'play' : 'pause');
  // Waiting for a click on the TV, unmuting here can do nothing: it says so instead.
  const needsClick = () => !!playback()?.needsClick;
  const muteToggle = () => (needsClick() ? announce('Click the TV for sound') : control(muted() ? 'unmute' : 'mute'));
  // Space, M and ←/→ on the focused chip itself or its seek bar, as on a player; its buttons keep their own Space.
  const onKey = (e: KeyboardEvent & { currentTarget: HTMLElement }) => {
    const ours = e.target === e.currentTarget || (e.target as Element).matches('.present-chip-seek');
    if (!ours || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const dir = e.key === 'ArrowRight' ? 1 : -1;
      e.preventDefault();
      e.stopPropagation(); // the panel's media, or a ranking's answer
      if (e.shiftKey) control({ seekBy: dir * SEEK_SECONDS });
      else if (!e.repeat) stepOnAir(dir); // held, it would flash through them on the TV
      return;
    }
    if (!isVideo()) return;
    if (e.key === ' ' || e.key === 'k' || e.key === 'K') {
      e.preventDefault(); // not the page's scroll
      playPause();
    }
    if (e.key === 'm' || e.key === 'M') muteToggle();
  };
  return (
    <Show when={presented()}>
      {(onAir) => (
        <div
          class="present-chip"
          role="group"
          aria-label={`Presenting ${onAir().name}, ${onAir().spoken}`}
          aria-keyshortcuts="Space K M ArrowLeft ArrowRight Shift+ArrowLeft Shift+ArrowRight"
          tabindex="0"
          on:keydown={onKey} // native: a delegated one runs at the document, too late to stop its other listeners
        >
          <button type="button" class="present-chip-open" title="Open what's on the TV" onClick={() => props.onOpen()}>
            <Show
              when={!failed()}
              fallback={<TriangleAlert class="present-chip-alert" role="img" aria-label="Couldn't load on the TV" />}
            >
              <img class="present-chip-thumb" src={onAir().item.thumb} alt="" />
            </Show>
            <span class="present-chip-name">{onAir().name}</span>
            <span class="present-chip-item">{onAir().label}</span>
            <span class="visually-hidden">: open what's on the TV</span>
          </button>
          <Show when={failed()}>
            <button type="button" class="btn--text btn--text-present" onClick={() => control('retry')}>
              Retry
            </button>
          </Show>
          <Show when={isVideo() && !failed()}>
            <IconButton
              kind="ghost"
              class="icon-btn--ghost-present"
              label={ended() ? 'Replay on the TV' : paused() ? 'Play on the TV' : 'Pause the TV'}
              title={ended() ? 'Replay' : paused() ? 'Play' : 'Pause'}
              onClick={playPause}
            >
              <Show when={ended()} fallback={paused() ? <Play /> : <Pause />}>
                <RotateCcw />
              </Show>
            </IconButton>
            <IconButton
              kind="ghost"
              class="icon-btn--ghost-present"
              label={muted() || needsClick() ? 'Unmute the TV' : 'Mute the TV'}
              aria-disabled={needsClick()}
              title={needsClick() ? 'Click the TV for sound' : muted() ? 'Unmute' : 'Mute'}
              onClick={muteToggle}
            >
              <Show when={muted()} fallback={<Volume2 />}>
                <VolumeX />
              </Show>
            </IconButton>
            <Show when={(playback()?.dur ?? 0) > 0}>
              <SeekBar />
            </Show>
          </Show>
          {/* After what comes and goes with a trailer: the chip usually ends its row, so they stay under the pointer. */}
          <Show when={onAirMedia().length > 1}>
            <IconButton
              kind="ghost"
              class="icon-btn--ghost-present"
              label="Previous media on the TV"
              title="Previous media"
              onClick={() => stepOnAir(-1)}
            >
              <ChevronLeft />
            </IconButton>
            <IconButton
              kind="ghost"
              class="icon-btn--ghost-present"
              label="Next media on the TV"
              title="Next media"
              onClick={() => stepOnAir(1)}
            >
              <ChevronRight />
            </IconButton>
          </Show>
          <IconButton
            kind="ghost"
            class="icon-btn--ghost-present present-chip-stop"
            label={`Stop presenting ${onAir().name}`}
            title="Stop presenting"
            onClick={stopPresenting}
          >
            <X />
          </IconButton>
        </div>
      )}
    </Show>
  );
}
