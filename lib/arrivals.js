'use strict';

// When each game first appeared in a source's upstream fetches (docs/dev/lists-and-accounts.md#arrivals).
// A source: `owned:<steamid>` (items = appids) or `gamepass:<market>` (items = Microsoft Store product ids).

const { db, sweep, transaction } = require('./db');
const { ARRIVALS_RETENTION_MS, EXPIRED_SWEEP_INTERVAL_MS } = require('./config');

const DAY_MS = 24 * 60 * 60 * 1000;

// The UTC day of a fetch: all the server keeps, or answers, of when a game arrived.
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);

const ownedSource = (steamId) => `owned:${steamId}`;
const gamePassSource = (market) => `gamepass:${market}`;

const stmts = {
  source: db.prepare(
    'SELECT first_day, last_at, viewed_at, empty_at, hidden_unseen FROM arrival_sources WHERE source = ?',
  ),
  insertSource: db.prepare('INSERT INTO arrival_sources (source, first_day, last_at, viewed_at) VALUES (?, ?, ?, ?)'),
  setLast: db.prepare('UPDATE arrival_sources SET last_at = ?, empty_at = NULL, hidden_unseen = 0 WHERE source = ?'),
  markEmpty: db.prepare('UPDATE arrival_sources SET empty_at = ? WHERE source = ?'),
  view: db.prepare('UPDATE arrival_sources SET viewed_at = ? WHERE source = ? AND viewed_at <= ?'),
  rows: db.prepare('SELECT item, arrived_day, after_day, left_at FROM arrivals WHERE source = ?'),
  insertRow: db.prepare(
    'INSERT INTO arrivals (source, item, arrived_day, after_day, left_at) VALUES (?, ?, ?, ?, NULL)',
  ),
  arrive: db.prepare(
    'UPDATE arrivals SET arrived_day = ?, after_day = ?, left_at = NULL WHERE source = ? AND item = ?',
  ),
  back: db.prepare('UPDATE arrivals SET left_at = NULL WHERE source = ? AND item = ?'),
  leave: db.prepare('UPDATE arrivals SET left_at = ? WHERE source = ? AND item = ?'),
  deleteRows: db.prepare('DELETE FROM arrivals WHERE source = ?'),
  deleteSource: db.prepare('DELETE FROM arrival_sources WHERE source = ?'),
  staleRows: db.prepare(
    'DELETE FROM arrivals WHERE source IN (SELECT source FROM arrival_sources WHERE viewed_at < ?)',
  ),
  staleSources: db.prepare('DELETE FROM arrival_sources WHERE viewed_at < ?'),
};

// Records that a fetch written at `observedAt` held `items`. A value no newer than the last one recorded
// (a cached repeat, or one another request's refresh overtook) writes nothing. Only that order, `last_at` and
// `left_at`, keeps exact times; they're never answered.
function recordObservation(source, observedAt, items) {
  const present = new Set(items.map(String));
  // Steam answers some private or glitching libraries with nothing: never a baseline, never a mass departure.
  if (!present.size) return;
  transaction(db, () => {
    const prev = stmts.source.get(source);
    if (!prev) {
      stmts.insertSource.run(source, dayOf(observedAt), observedAt, observedAt);
      for (const item of present) stmts.insertRow.run(source, item, null, null);
      return;
    }
    if (observedAt <= prev.last_at) return;
    const known = new Map(stmts.rows.all(source).map((r) => [r.item, r]));
    // The first fetch since migration 16 also brings the games Steam hid: new or not, nobody knows (null, with a
    // `after_day`, unlike the baseline's).
    const arrivedDay = prev.hidden_unseen ? null : dayOf(observedAt);
    for (const item of present) {
      const row = known.get(item);
      if (!row) stmts.insertRow.run(source, item, arrivedDay, dayOf(prev.last_at));
      // Missing from the previous fetch only: GetOwnedGames drops games briefly, so it keeps its date.
      else if (row.left_at === prev.last_at) stmts.back.run(source, item);
      else if (row.left_at !== null) stmts.arrive.run(arrivedDay, dayOf(prev.last_at), source, item);
    }
    for (const [item, row] of known)
      if (row.left_at === null && !present.has(item)) stmts.leave.run(observedAt, source, item);
    stmts.setLast.run(observedAt, source);
  });
}

// A fetch answered without games (a private library, or a glitch): the first withholds the source's dates until a
// fetch with games; a second in a row deletes them, Steam's privacy setting being the account's opt-out.
function recordNoGames(source, now = Date.now()) {
  transaction(db, () => {
    const prev = stmts.source.get(source);
    if (!prev) return;
    if (prev.empty_at === null) return void stmts.markEmpty.run(now, source);
    stmts.deleteRows.run(source);
    stmts.deleteSource.run(source);
  });
}

// Each observed source's `{ firstDay, items: Map<item, { arrived, after, leftAt }> }` (UTC days), none withheld by
// recordNoGames; reading one keeps it past the retention sweep (`viewed_at`, written at most once a day).
function readArrivals(sources, now = Date.now()) {
  const out = new Map();
  for (const source of sources) {
    const row = stmts.source.get(source);
    if (!row || row.empty_at !== null) continue;
    stmts.view.run(now, source, now - DAY_MS);
    const items = new Map(
      stmts.rows.all(source).map((r) => [r.item, { arrived: r.arrived_day, after: r.after_day, leftAt: r.left_at }]),
    );
    out.set(source, { firstDay: row.first_day, items });
  }
  return out;
}

// A response's `arrivals` field, or undefined when none of its sources was observed. `holders`: appid → the
// [source, item] pairs that hold it (a Family's owners, a Game Pass game's products).
// UTC days throughout, never a fetch's time (it would tell when someone loaded the library).
// - `since`: the latest observed source's first observation, so "before since" holds for every undated game.
// - `at`: appid → [arrived, after], the earliest arrival among its holders; a game any holder had from its
//   first observation is undated, left out.
// - `unseen`: appids whose arrival nobody knows: no observed source holds them, or Steam used to hide them.
// Departures (`leftAt`) are never sent.
function answerArrivals(holders, now = Date.now()) {
  const sources = readArrivals(new Set([...holders.values()].flat().map(([source]) => source)), now);
  if (!sources.size) return undefined;
  const since = [...sources.values()].map((s) => s.firstDay).reduce((a, b) => (b > a ? b : a));
  const at = {};
  const unseen = [];
  for (const [appid, pairs] of holders) {
    const rows = pairs.flatMap(([source, item]) => sources.get(source)?.items.get(item) ?? []);
    if (rows.some((r) => r.arrived === null && r.after === null)) continue; // in a baseline
    if (!rows.length || rows.some((r) => r.arrived === null)) unseen.push(appid);
    else {
      const first = rows.reduce((a, b) => (b.arrived < a.arrived ? b : a));
      at[appid] = [first.arrived, first.after];
    }
  }
  return { since, at, ...(unseen.length && { unseen }) };
}

// Deletes sources nobody viewed for ARRIVALS_RETENTION_MS, with their rows.
function sweepArrivals(now = Date.now()) {
  sweep('arrivals', () =>
    transaction(db, () => {
      stmts.staleRows.run(now - ARRIVALS_RETENTION_MS);
      stmts.staleSources.run(now - ARRIVALS_RETENTION_MS);
    }),
  );
}
sweepArrivals();
setInterval(sweepArrivals, EXPIRED_SWEEP_INTERVAL_MS).unref();

// Test-only: forgets every source.
function _resetArrivals() {
  db.exec('DELETE FROM arrivals');
  db.exec('DELETE FROM arrival_sources');
}

module.exports = {
  ownedSource,
  gamePassSource,
  recordObservation,
  recordNoGames,
  readArrivals,
  answerArrivals,
  sweepArrivals,
  _resetArrivals,
};
