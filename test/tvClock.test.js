'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { NO_CLOCK, tvClock, tvTime } = require('../public/tvClock.ts');

// The TV's report at 10 s of 90, received at 5000 ms.
const report = {
  paused: false,
  muted: false,
  t: 10,
  dur: 90,
  ended: false,
  failed: false,
  needsClick: false,
  buffering: false,
  at: 5000,
};

test("the TV's time runs on between its reports", () => {
  assert.equal(tvTime(tvClock(report), 5000), 10);
  assert.equal(tvTime(tvClock(report), 5750), 10.75);
});

test("the TV's time stops at the trailer's end", () => {
  assert.equal(tvTime(tvClock({ ...report, t: 89.5 }), 7000), 90);
});

test("the TV's time stands still paused, ended, buffering or before any report", () => {
  for (const state of [{ paused: true }, { ended: true }, { buffering: true }])
    assert.equal(tvTime(tvClock({ ...report, ...state }), 9000), 10, JSON.stringify(state));
  assert.deepEqual(tvClock(null), NO_CLOCK);
  assert.equal(tvTime(NO_CLOCK, 9000), 0);
});
