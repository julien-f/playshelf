import { createSignal, onCleanup, type Accessor } from 'solid-js';

const TICK_MS = 60_000;

// The time, updated every minute while the page is visible and at once when it becomes visible again.
export function createMinuteClock(): Accessor<number> {
  const [now, setNow] = createSignal(Date.now());
  let timer: ReturnType<typeof setInterval> | undefined;
  const sync = () => {
    clearInterval(timer);
    if (document.visibilityState === 'hidden') return;
    setNow(Date.now());
    timer = setInterval(() => setNow(Date.now()), TICK_MS);
  };
  sync();
  document.addEventListener('visibilitychange', sync);
  onCleanup(() => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', sync);
  });
  return now;
}
