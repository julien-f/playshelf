'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { playModes, isPlayModeFeature } = require('../public/playModes.ts');

test('playModes keeps the play-mode features in display order, whatever order Steam gives', () => {
  assert.deepEqual(
    playModes(['Steam Cloud', 'Full controller support', 'Online Co-op', 'Steam Achievements', 'Single-player']),
    ['Single-player', 'Online Co-op', 'Full controller support'],
  );
});

test('playModes is empty without categories or without any play-mode feature', () => {
  assert.deepEqual(playModes(undefined), []);
  assert.deepEqual(playModes(['Steam Trading Cards', 'Family Sharing']), []);
});

test('generic modes stay with the other features, saying less than the specific ones', () => {
  for (const generic of ['Multi-player', 'Co-op', 'PvP']) assert.equal(isPlayModeFeature(generic), false);
});
