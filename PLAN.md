# Past waits and slowdowns stay readable in GET /api/metrics (C284, C287)

Branch: `wait-latency-metrics`

## Problem

- C284: a slow cold load already over leaves no trace of whether our own semaphores were the limit. `upstreams[group].semaphores` shows the queue as it is now, plus a lifetime high-water mark; only the rolling caps record how long calls waited (`windowWaits`).
- C287: `daily` (30 days, across restarts) keeps statuses but no latency, so the day an upstream slowed down can't be dated once a restart resets `sinceRestart`.

## Items

1. **Semaphore waits in `windowWaits`** (C284).
   - `lib/upstream.js`: `onQueueWait(fn)` registers one recorder, `fn(name, ms)`, for every named semaphore and window; `lib/metrics.js`, which already requires this module, registers `recordWindowWait` once. `createWindow`'s `onWait` option and its two closures (`lib/steam.js:89`, `lib/hltb.js:84`) go, and a new semaphore can't be forgotten [F3].
   - A semaphore call notes its time only when every slot is taken as it arrives (`active >= limit`: the queue is FIFO, so no scan of up to 20,000 jobs) [F4]; when `next()` starts it, the enqueue-to-start time is recorded. One that starts at once records nothing, as for a window, so `waits` counts calls that waited.
   - Six semaphores gain it: `store`, `tag`, `proton`, `reviews`, `hltb`, `itad-info`. None collides with the windows' names (`store-details`, `hltb-search`).
   - `lib/metrics.js`: `windowWaitEntry` adds `maxWaitAt` (a `waitMsMaxAt` sibling, which `addInto` already carries), so the worst wait since the restart is dated: when it ended [O7].
   - Docs: observability.md's `windowWaits` shape and bullet (a semaphore's wait includes the pacing and any 429 pause of the calls ahead, not the call's own pause, nor calls still queued; a call through both a window and a semaphore counts under each; one refused by a breaker once its turn came counts too [O3, F5]; long waits with normal latency = our pacing, with high latency = a slow upstream, and "waits with no 429s mean the cap" holds for rolling caps only [O1]), "Already answered elsewhere" and the `semaphores` bullet point to it for the past.
   - Proven by: `test/upstreamPacing.test.js`, fake clock, read through `getMetrics` so the wiring is covered too [F3]: a semaphore with a limit of 1 and an interval records nothing for the call that starts at once or the one `maxQueue` rejects, then each queued one's wait, pacing included, with the average, the maximum and its date, kept when a shorter wait follows; the existing `createWindow` wait test reads the same way.
2. **Daily latency quantiles** (C287).
   - `lib/db.js`: migration 15 creates `metrics_daily_latency (day, grp, label, bucket, count, PRIMARY KEY (day, grp, label, bucket))`. It only adds a table.
   - `lib/metrics.js`: `recordDaily` takes the duration and also bumps the call's `latencyBucket`, for every outcome as `lastHour` does; same `try` (a failed write warns and never fails the call), same 30-day prune.
   - Read as a new top-level `dailyLatency: { [day]: { [group]: { [label]: { calls, p50Ms, p95Ms } } } }`, after `daily`, newest day first. Each is its bucket's upper bound; one past the last edge reads 10000 too, so 10000 means over 5 s, timeouts included [O2]. Under `QUANTILE_MIN_SAMPLES` (10) calls that day both read `null`, as in `lastHour`; `calls` (the buckets' sum) says why, and shows a deploy day covering only part of `daily`'s count [O5].
   - Cost, measured on a disk database: 0.10 ms a call today, about 0.2 ms with the second write; no transaction, which saves nothing worth its code.
   - `_reset` empties the new table.
   - Docs: observability.md (shape, a bullet under Daily, "In memory, reset on restart, except…"), data.md's table list, `lib/metrics.js`'s header comment; low-volume labels (library loading) rarely reach 10 calls a day, p95 of 10–19 calls is the slowest one's bucket, no cap by the maximum [O4, O6].
   - Proven by: `test/metrics.test.js`: ten or more calls with chosen durations give the expected p50/p95 for their day; a network failure's duration counts; 9 calls read `null` and 10 don't; a 6 s call and an `over` one read 10000 (rows inserted directly, as the test file's budget refuses a 6th call an hour [F1]; one test records through `trackedFetch` on a fake clock); days past 30 leave the table itself [F2]; a failed latency write warns, still returns the response and leaves `daily`'s count [F6]. `test/db.test.js`: migration 15 from version 14 keeps `metrics_daily`'s rows.
3. **Close the items**: C284 and C287 leave `docs/dev/code-backlog.md`. Each goes in its own item's commit; the CHANGELOG entry (Development) goes in the merge.
   - Proven by: `npm run check`.

## Out of scope

- C286 (inbound 5xx per day), C295 (who may read the metrics), alerts or `prod-check.js` lines on a latency trend (observability.md declines trend warnings).
- Anything changing how many calls run, or when.

## Dropped

- Latency inside `daily`'s label maps: `prod-check.js` reads every key there as a status, and it runs against a production that may be older or newer than the checkout.
- Buckets as pseudo-statuses in `metrics_daily`: no migration, but every reader would have to tell them from statuses.
- A bucket column in `metrics_daily`'s key: SQLite would need the table rebuilt, and migrations here only add.
- Accumulating in memory and writing each minute: loses up to a minute at each restart and adds a timer, to save 0.1 ms a call.
- Renaming `windowWaits`: a published key, for a name its doc line can explain.
- Leaving out a label under 10 calls (F): absence would read as "no calls" or "before the migration" (O).
- `maxDoneAt` on `streams` (O7): `maxWaitAt` alone dates the wait.
