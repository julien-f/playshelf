'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { prodCheck, expectedStatuses } = require('../scripts/prod-check');

const NOW = Date.parse('2026-11-05T16:00:00Z');
const EXPECTED = { getProtonDbStatus: ['404'] };
const healthy = () => ({
  since: Date.parse('2026-11-03T18:00:00Z'),
  commit: 'abc1234',
  alerts: [{ level: 'info', where: 'server', message: 'started less than an hour ago: lastHour is partial' }],
  sinceRestart: { eventLoop: { maxDelayMs: 26 } },
  daily: { '2026-11-05': { protondb: { getProtonDbStatus: { 200: 3, 404: 9 } } } },
  dailyInbound: { '2026-11-05': { 'GET /api/x': { '2xx': 5, '4xx': 1 } } },
});
const run = (m, opts = {}) => prodCheck(m, { behind: 0, expected: EXPECTED, now: NOW, ...opts });

test('prodCheck: nothing to say about a healthy production', () => {
  assert.deepEqual(run(healthy()).lines, []);
});

test('prodCheck: warn alerts and the ITAD end-date one, not other info', () => {
  const m = healthy();
  m.alerts.push(
    { level: 'warn', where: 'eventLoop', message: 'blocked 3567 ms in the last hour' },
    { level: 'info', where: 'itad-dates', message: 'ITAD agrees' },
  );
  assert.deepEqual(run(m).lines, ['prod eventLoop: blocked 3567 ms in the last hour', 'prod itad-dates: ITAD agrees']);
});

test('prodCheck: an event-loop block since the last run, past startup and not already alerted', () => {
  const m = healthy();
  m.sinceRestart.eventLoop = { maxDelayMs: 26827, maxDelayAt: '2026-11-04T21:01:16.334Z' };
  assert.deepEqual(run(m).lines, ['prod eventLoop: blocked 26827 ms at 2026-11-04T21:01:16.334Z']);
  m.sinceRestart.eventLoop.maxDelayCause = 'CPU 4 ms; requests: none';
  assert.deepEqual(run(m).lines, [
    'prod eventLoop: blocked 26827 ms at 2026-11-04T21:01:16.334Z (CPU 4 ms; requests: none)',
  ]);
  assert.deepEqual(run(m, { last: { at: '2026-11-05T08:00:00Z' } }).lines, []);
  m.sinceRestart.eventLoop.maxDelayAt = '2026-11-03T18:01:00Z'; // loading the cache
  assert.deepEqual(run(m).lines, []);
});

test('prodCheck: inbound 5xx per day, a restart since included, only what grew since the last run', () => {
  const m = healthy();
  m.dailyInbound['2026-11-04'] = { 'GET /api/x': { '2xx': 9, '4xx': 3, '5xx': 2 } };
  const first = run(m);
  assert.deepEqual(first.lines, ['prod GET /api/x 5xx: 2 on 2026-11-04']);
  const last = { at: '2026-11-04T15:00:00Z', seen: first.seen };
  assert.deepEqual(run(m, { last }).lines, []);
  m.dailyInbound['2026-11-04']['GET /api/x']['5xx'] = 5;
  assert.deepEqual(run(m, { last }).lines, ['prod GET /api/x 5xx: 3 on 2026-11-04']);
});

test('prodCheck: inbound 5xx whose daily count was not saved, from the live one', () => {
  const m = healthy();
  const at = '2026-11-05T10:00:00Z';
  m.sinceRestart.inbound = { 'GET /api/x': { statusClasses: { '5xx': 2 }, lastServerErrorAt: at } };
  assert.deepEqual(run(m).lines, [`prod GET /api/x: 2 server errors since restart, last at ${at}`]);
  assert.deepEqual(run(m, { last: { at: '2026-11-05T11:00:00Z' } }).lines, []);
  m.dailyInbound['2026-11-05']['GET /api/x']['5xx'] = 2;
  assert.deepEqual(run(m).lines, ['prod GET /api/x 5xx: 2 on 2026-11-05'], 'saved: said once');
});

test('prodCheck: unexpected upstream statuses, only what grew since the last run', () => {
  const m = healthy();
  m.daily['2026-11-05'].hltb = { search: { 200: 5, 429: 4 } };
  m.daily['2026-11-05']['steam-store'] = { getAppDetails: { network: 1 } };
  const first = run(m);
  assert.deepEqual(first.lines, [
    'prod hltb.search 429: 4 on 2026-11-05',
    'prod steam-store.getAppDetails network: 1 on 2026-11-05',
  ]);
  m.daily['2026-11-05'].hltb.search[429] = 6;
  assert.deepEqual(run(m, { last: { at: '2026-11-05T15:00:00Z', seen: first.seen } }).lines, [
    'prod hltb.search 429: 2 on 2026-11-05',
  ]);
});

test('prodCheck: a deployed commit behind origin/main, or unknown here', () => {
  assert.deepEqual(run(healthy(), { behind: 3 }).lines, [
    'prod deploy: production runs abc1234, 3 commit(s) behind origin/main',
  ]);
  assert.deepEqual(run(healthy(), { behind: null }).lines, [
    'prod deploy: production runs abc1234, unknown here (git fetch?)',
  ]);
});

test("expectedStatuses: reads each call's declared statuses from lib/", () => {
  const e = expectedStatuses();
  assert.deepEqual(e.getProtonDbStatus, ['404']);
  assert.deepEqual(e.getPlayerAchievements, ['400', '403']);
  assert.equal(Object.keys(e).length, 7, 'one per `expected: [` in lib/: a new one must be found too');
});

test('prodCheck (all): ignores the last run and reports the whole daily window', () => {
  const m = healthy();
  m.daily['2026-10-20'] = { hltb: { search: { 429: 3 } } };
  m.sinceRestart.eventLoop = { maxDelayMs: 26827, maxDelayAt: '2026-11-04T21:01:16.334Z' };
  const last = { at: '2026-11-05T15:00:00Z', seen: {} };
  assert.deepEqual(run(m, { last }).lines, []);
  assert.deepEqual(run(m, { last, all: true }).lines, [
    'prod eventLoop: blocked 26827 ms at 2026-11-04T21:01:16.334Z',
    'prod hltb.search 429: 3 on 2026-10-20',
  ]);
});
