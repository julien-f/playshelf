'use strict';

const { AsyncResource } = require('node:async_hooks');

// Shared by every upstream client (lib/steam.js, lib/hltb.js, lib/itad.js).

function upstreamError(msg) {
  return Object.assign(new Error(msg), { isUpstream: true });
}

// Generous relative to any single request's realistic fan-out (server.js's STREAM_MAX_GAMES
// caps that directly) — this only guards against queue depth growing genuinely unbounded, see
// createSemaphore's comment below.
const SEMAPHORE_MAX_QUEUE = 20000;

const semaphores = new Map(); // name -> semaphore, for getUpstreamStats()

// `fn(name, ms)`: a call that had to queue for a named semaphore or window, once its turn comes. Registered by
// lib/metrics.js, which requires this module.
let recordWait = () => {};
function onQueueWait(fn) {
  recordWait = fn;
}

// Limit concurrent requests and enforce a minimum interval between them.
// minIntervalMs delays slot release after each request so throughput stays under the rate limit
// even when many requests are queued (concurrency alone isn't enough — Steam limits by req/s).
// maxQueue is a coarse safety valve, not a normal operating limit — this queue is shared
// process-wide across every caller/client, and a single legitimate large-library first load
// can easily enqueue thousands of jobs on its own (fetchGameDetails fans out per appid, and
// server.js's STREAM_MAX_GAMES/detailsLimit already bound how much any one request/IP can
// enqueue per minute — see server.js). This just stops queue depth from growing without
// bound if those upstream bounds are ever misconfigured, rather than rejecting realistic use.
// `name` keys it in getUpstreamStats() and labels its log lines; `group` is the outbound group it paces.
function createSemaphore(limit, minIntervalMs, name, { group, maxQueue = SEMAPHORE_MAX_QUEUE } = {}) {
  let active = 0;
  const queue = [];
  // Lifetime high-water mark on queue depth — see getUpstreamStats() below. Distinct from
  // `active`/`queue.length`, which are live snapshots: this is the one number that shows
  // whether contention has ever gotten bad, even if the queue happens to be empty right now
  // when /api/metrics is read.
  let maxQueueSeen = 0;
  // Lifetime count of calls actually turned away by the `maxQueue` safety valve below — as
  // opposed to `queued`/`maxQueueSeen`, which describe healthy-but-busy contention, this is
  // the queue having been completely saturated and a caller getting a hard rejection instead
  // of just waiting its turn. `maxQueue` is deliberately generous (SEMAPHORE_MAX_QUEUE by
  // default) precisely so this should stay at 0 in practice — a nonzero value here means
  // that safety valve actually fired.
  let rejected = 0;
  function release() {
    active--;
    next();
  }
  function next() {
    if (active < limit && queue.length > 0) {
      active++;
      const { fn, resolve, reject, queuedAt } = queue.shift();
      if (queuedAt !== undefined) recordWait(name, Date.now() - queuedAt);
      fn().then(
        (val) => {
          resolve(val);
          minIntervalMs > 0 ? setTimeout(release, minIntervalMs) : release();
        },
        (err) => {
          reject(err);
          // A call a budget refused never reached the upstream, so there's no pace to keep.
          minIntervalMs > 0 && !err?.isBudgetExhausted ? setTimeout(release, minIntervalMs) : release();
        },
      );
    }
  }
  const semaphore = (fn) =>
    new Promise((resolve, reject) => {
      if (queue.length >= maxQueue) {
        rejected++;
        // Not throttled/deduped like the circuit-breaker trip warning — maxQueue is generous
        // enough (SEMAPHORE_MAX_QUEUE) that this is expected to fire essentially never, so
        // unlike a genuine outage's worth of near-identical per-request errors, each
        // occurrence here is itself individually noteworthy rather than repetitive noise.
        console.warn(`[semaphore:${name}] queue saturated (${queue.length}/${maxQueue}) — rejecting request`);
        reject(upstreamError('Too many queued upstream requests — try again shortly'));
        return;
      }
      // Bound to the caller's async context: another job's release runs it, and its calls are charged to the caller's client.
      const queuedAt = active >= limit ? Date.now() : undefined; // a free slot: it starts at once
      queue.push({ fn: AsyncResource.bind(fn), resolve, reject, queuedAt });
      if (queue.length > maxQueueSeen) maxQueueSeen = queue.length;
      next();
    });
  semaphore.getStats = () => ({ active, queued: queue.length, maxQueueSeen, rejected });
  semaphore.group = group;
  semaphores.set(name, semaphore);
  return semaphore;
}

// After a 429, every request to that upstream waits its Retry-After (seconds or a date), else 2 s doubling up to
// 30 s; an answer to a request sent (`sentAt`) by the last 429 belongs to that burst, so it can't escalate or reset.
function createPause() {
  let until = 0;
  let strikes = 0;
  let lastHitAt = -Infinity;
  return {
    async wait() {
      // Again after each sleep: a later 429 may have pushed it further.
      for (let ms; (ms = until - Date.now()) > 0;) await new Promise((resolve) => setTimeout(resolve, ms));
    },
    hit(res, sentAt) {
      const retryAfter = res.headers?.get('retry-after');
      const seconds = Number(retryAfter);
      const askedMs = retryAfter && (Number.isNaN(seconds) ? Date.parse(retryAfter) - Date.now() : seconds * 1000);
      const newBurst = sentAt > lastHitAt;
      const delay = askedMs > 0 ? askedMs : Math.min(30000, 2000 * 2 ** (newBurst ? strikes : strikes - 1));
      if (newBurst) {
        strikes++;
        lastHitAt = Date.now();
      }
      until = Math.max(until, Date.now() + delay);
    },
    ok(sentAt) {
      if (sentAt > lastHitAt) strikes = 0;
    },
    reset() {
      until = 0;
      strikes = 0;
      lastHitAt = -Infinity;
    },
  };
}

const windows = new Map(); // name -> window, for getUpstreamStats()

// At most `max` requests sent in any rolling `ms`, so a known upstream cap is never hit instead of found by 429s.
// `reserve(priority)` resolves once a place is free, a priority one ahead of the others; `send()` stamps it,
// `release()` frees a place never sent.
function createWindow(max, ms, { name, group } = {}) {
  const entries = []; // { at }: Infinity while reserved but not yet sent
  const waiters = []; // { resolve, queuedAt, queued, priority }
  let timer = null;
  let maxQueueSeen = 0;
  const prune = () => {
    const cutoff = Date.now() - ms;
    for (let i = entries.length - 1; i >= 0; i--) if (entries[i].at <= cutoff) entries.splice(i, 1);
  };
  const pump = () => {
    prune();
    while (waiters.length && entries.length < max) {
      const entry = { at: Infinity };
      entries.push(entry);
      const waiter = waiters.shift();
      if (waiter.queued && name) recordWait(name, Date.now() - waiter.queuedAt);
      waiter.resolve({
        send: () => {
          entry.at = Date.now();
          pump(); // starts the timer a waiter needs once every place had been unsent
        },
        release: () => {
          if (entry.at !== Infinity) return;
          entries.splice(entries.indexOf(entry), 1);
          pump();
        },
      });
    }
    const oldest = Math.min(...entries.map((e) => e.at));
    if (waiters.length && !timer && oldest !== Infinity)
      timer = setTimeout(
        () => {
          timer = null;
          pump();
        },
        oldest + ms - Date.now(),
      );
  };
  const window = {
    reserve: (priority = false) =>
      new Promise((resolve) => {
        const waiter = { resolve, queuedAt: Date.now(), queued: false, priority };
        const at = priority ? waiters.findIndex((w) => !w.priority) : -1;
        waiters.splice(at === -1 ? waiters.length : at, 0, waiter);
        pump();
        waiter.queued = waiters.includes(waiter);
        maxQueueSeen = Math.max(maxQueueSeen, waiters.length);
      }),
    getStats: () => {
      prune();
      const reserved = entries.filter((e) => e.at === Infinity).length;
      return { max, inWindow: entries.length - reserved, reserved, waiting: waiters.length, maxQueueSeen };
    },
  };
  window.group = group;
  if (name) windows.set(name, window);
  return window;
}

// Every semaphore's and rolling cap's live state, per outbound group, for GET /api/metrics. A semaphore's
// high latency (lib/metrics.js) with a near-zero queue = a slow upstream; a deep queue = our own cap.
function getUpstreamStats() {
  const out = {};
  for (const [kind, map] of [
    ['semaphores', semaphores],
    ['windows', windows],
  ]) {
    for (const [name, item] of map) ((out[item.group] ??= {})[kind] ??= {})[name] = item.getStats();
  }
  return out;
}

// A batch endpoint's chunks of `items`, `size` each, sent BATCH_CONCURRENCY at a time; fn's results in
// chunk order. A failure starts no further chunk, and rejects once those in flight have settled.
const BATCH_CONCURRENCY = 3;
async function mapChunks(items, size, fn) {
  const chunks = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  const results = new Array(chunks.length);
  let next = 0;
  let failure = null;
  const worker = async () => {
    while (!failure && next < chunks.length) {
      const i = next++;
      try {
        results[i] = await fn(chunks[i]);
      } catch (error) {
        failure ??= { error };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(BATCH_CONCURRENCY, chunks.length) }, worker));
  if (failure) throw failure.error;
  return results;
}

// `trackedFetch` in `limit` behind `breaker`, retrying a 429 `retries` times; a 429 pauses every queued request in its slot.
// `record(res)` replaces `breaker.record(res.status)` where a block isn't a plain 403, and may throw to refuse a reply.
// `window` (createWindow) is taken before `limit`, so a request waiting on it doesn't hold a slot others share.
// `init` may be a function, called once the request holds its slot: a token read before a long wait goes stale.
function createRetryingFetch({ limit = (fn) => fn(), window, trackedFetch, name, breaker, retries = 0 }) {
  const pause = createPause();
  const retryingFetch = async (
    label,
    url,
    init,
    { record = (res) => breaker?.record(res.status), priority = false } = {},
  ) => {
    breaker?.assertClosed();
    for (let attempt = 0; ; attempt++) {
      const place = await window?.reserve(priority);
      const res = await limit(async () => {
        await pause.wait();
        // Again here: the breaker may have tripped while this request (or its retry) was queued.
        breaker?.assertClosed();
        const resolvedInit = typeof init === 'function' ? await init() : init;
        const sentAt = Date.now();
        place?.send();
        const res = await trackedFetch(label, url, resolvedInit);
        // Before the slot frees, so the next queued request already sees a trip, or the pause.
        if (res.status === 429) pause.hit(res, sentAt);
        else {
          await record(res);
          pause.ok(sentAt);
        }
        return res;
      }).finally(() => place?.release());
      if (res.status !== 429) return res;
      if (attempt === retries) throw upstreamError(`${name}: rate limited (429)${retries ? ' after retries' : ''}`);
    }
  };
  retryingFetch.resetPause = pause.reset;
  return retryingFetch;
}

// Remembers a failure for `ms`, so callers hold off instead of retrying it once per game.
function createHoldOff(ms) {
  let at = -Infinity;
  let reason;
  return {
    fail(err) {
      at = Date.now();
      reason = err;
    },
    clear() {
      at = -Infinity;
      reason = undefined;
    },
    isHeld: () => Date.now() - at < ms,
    get reason() {
      return reason;
    },
  };
}

module.exports = {
  upstreamError,
  createSemaphore,
  createWindow,
  getUpstreamStats,
  onQueueWait,
  createRetryingFetch,
  createHoldOff,
  mapChunks,
};
