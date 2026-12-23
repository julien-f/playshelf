// Batches high-frequency row mutations (an SSE detail stream, one event per game) so a page's
// table doesn't fully re-sort/re-filter/re-paginate once per streamed game: `tableData()` reacts live to the
// row store, and an unbatched stream of a ~1150-game library froze the page for up to a minute.
//
// Deliberately NOT folded into `rowStore.ts`'s `mutateRow` itself — `mutateRow` also backs
// one-off calls (a single achievements load, a DLC toggle, a "↻ Refresh" click) that need to
// apply immediately, not wait out a flush window. Batching only belongs on the specific
// high-frequency path (a streaming loop), which explicitly opts into it via this module instead.
import { batch } from 'solid-js';

export interface StreamBatcher<E> {
  // Queues one event, tagged with the generation (see staleGuard.ts) it belongs to — applied at
  // the next flush, not immediately.
  push(event: E, gen: number): void;
  // Applies everything queued so far in one `batch()`, then calls `onFlush` — clears any pending
  // timer first, so this is safe to call both on the regular cadence and explicitly at stream
  // end (to avoid dropping whatever's queued from since the last flush).
  flushNow(): void;
}

// Few enough table recomputes to keep a large stream responsive, often enough to look live.
export const FLUSH_MS = 150;

export function createStreamBatcher<E>(opts: {
  // Called once per non-stale queued event, inside the one `batch()` a flush wraps every event
  // in — same "which events survive" contract every other generation-tagged checkpoint in this
  // app already uses.
  apply: (event: E) => void;
  isStale: (gen: number) => boolean;
  // Runs once per flush, after the batch — e.g. the page's own status-text/tooltip update,
  // which needs the same amortized cadence but isn't itself a per-event row mutation.
  onFlush?: () => void;
}): StreamBatcher<E> {
  let pending: { event: E; gen: number }[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;

  function flushNow(): void {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (pending.length > 0) {
      const events = pending;
      pending = [];
      batch(() => {
        for (const { event, gen } of events) {
          if (opts.isStale(gen)) continue;
          opts.apply(event);
        }
      });
    }
    opts.onFlush?.();
  }

  function push(event: E, gen: number): void {
    pending.push({ event, gen });
    if (timer === null) timer = setTimeout(flushNow, FLUSH_MS);
  }

  return { push, flushNow };
}
