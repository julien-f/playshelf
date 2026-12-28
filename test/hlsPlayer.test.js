'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { bufferedEnd } = require('../public/hlsPlayer.ts');

const ranges = (...list) => ({ length: list.length, start: (i) => list[i][0], end: (i) => list[i][1] });

test('loaded runs to the end of the range under the playhead, not to a later one', () => {
  assert.equal(bufferedEnd(ranges([0, 30], [60, 80]), 10), 30);
  assert.equal(bufferedEnd(ranges([0, 30], [60, 80]), 70), 80);
});

test('a hole short enough to play through does not end it', () => {
  assert.equal(bufferedEnd(ranges([0, 30], [30.08, 50]), 10), 50);
  assert.equal(bufferedEnd(ranges([0.05, 30]), 0), 30);
});

test('nothing loaded at the playhead: the playhead itself', () => {
  assert.equal(bufferedEnd(ranges(), 10), 10);
  assert.equal(bufferedEnd(ranges([0, 30], [60, 80]), 45), 45);
});
