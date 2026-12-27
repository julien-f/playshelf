# Past waits and slowdowns stay readable in GET /api/metrics (C284, C287)

Branch: `wait-latency-metrics`

## Problem

- C284: a slow cold load already over leaves no trace of whether our own semaphores were the limit. `upstreams[group].semaphores` shows the queue as it is now, plus a lifetime high-water mark; only the rolling caps record how long calls waited (`windowWaits`).
- C287: `daily` (30 days, across restarts) keeps statuses but no latency, so the day an upstream slowed down can't be dated once a restart resets `sinceRestart`.

## Items

1. **Semaphore waits in `windowWaits`** (C284).
   - `lib/upstream.js`: `createSemaphore` takes the same `onWait` option as `createWindow`. A call still queued after its own `next()` is marked queued; when `next()` starts it, `onWait` gets the enqueue-to-start time. One that starts at once records nothing, as for a window, so `waits` counts calls that waited.
   - Both callbacks become `onWait(name, ms)`, so the creation site passes `recordWindowWait` itself and no name is written twice; the two existing closures (`lib/steam.js:89`, `lib/hltb.js:84`) go.
   - Wired on all six semaphores: `store`, `tag`, `proton`, `reviews` (`lib/steam.js:53-66`), `hltb` (`lib/hltb.js:74`), `itad-info` (`lib/itad.js:197`). None collides with the windows' names (`store-details`, `hltb-search`).
   - `lib/metrics.js`: `windowWaitEntry` adds `maxWaitAt` (a `waitMsMaxAt` sibling, which `addInto` already carries), so the worst wait can be matched to a load after its hour has passed.
   - Injected, not required: `lib/metrics.js` already requires `lib/upstream.js`.
   - Docs: observability.md's `windowWaits` shape and bullet (a semaphore's wait includes the per-slot pacing and any 429 pause held by the calls ahead; a call going through both a window and a semaphore counts under each), "Already answered elsewhere" and the `semaphores` bullet point to it for the past.
   - Proven by: `test/upstreamPacing.test.js`, fake clock: `createSemaphore` with a limit of 1 and an interval reports nothing for the call that starts at once, then the exact wait of each queued one, pacing included, and nothing for one rejected by `maxQueue`; the existing `createWindow` wait test under the new signature; `test/metrics.test.js`: `windowWaits` gives waits, average, maximum and its date in both windows, and keeps the larger wait's date; and a source check that every `createSemaphore`/`createWindow` in `lib/` passes `onWait`, seen failing first.
2. **Daily latency quantiles** (C287).
   - `lib/db.js`: migration 15 creates `metrics_daily_latency (day, grp, label, bucket, count, PRIMARY KEY (day, grp, label, bucket))`. It only adds a table.
   - `lib/metrics.js`: `recordDaily` takes the duration and also bumps the call's `latencyBucket`, for every outcome as `lastHour` does; same `try` (a failed write warns and never fails the call), same 30-day prune.
   - Read as a new top-level `dailyLatency: { [day]: { [group]: { [label]: { p50Ms, p95Ms } } } }`, after `daily`, newest day first. Each is its bucket's upper bound; one past the last edge reads 10000, the default timeout: "10 s or more". Under `QUANTILE_MIN_SAMPLES` (10) calls that day, the label is left out; `daily` still has its count.
   - Cost, measured on a disk database: 0.10 ms a call today, about 0.2 ms with the second write; no transaction, which saves nothing worth its code.
   - `_reset` empties the new table.
   - Docs: observability.md (shape, a bullet under Daily, "In memory, reset on restart, except…"), data.md's table list, `lib/metrics.js`'s header comment.
   - Proven by: `test/metrics.test.js`: ten or more calls with chosen durations give the expected p50/p95 for their day; a network failure's duration counts; a day under 10 calls is absent and one at exactly 10 is present; an `over` bucket reads 10000; rows survive a `sinceRestart` reset (read from the table alone); days past 30 are dropped; a failed latency write warns and still returns the response. `test/db.test.js`: migration 15 from version 14 keeps `metrics_daily`'s rows.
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

## Open questions

- Is `maxWaitAt` worth its line?
- Should a label under 10 calls in a day be left out, or read `null` as in `lastHour`?
