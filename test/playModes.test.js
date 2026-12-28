'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { playModes } = require('../public/playModes.ts');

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

test('a generic mode shows only when no specific one says more', () => {
  assert.deepEqual(playModes(['Multi-player']), ['Multi-player']);
  assert.deepEqual(playModes(['Multi-player', 'Co-op', 'PvP']), ['Co-op', 'PvP']);
  assert.deepEqual(playModes(['Multi-player', 'Co-op', 'Online Co-op', 'PvP']), ['Online Co-op', 'PvP']);
  assert.deepEqual(playModes(['Multi-player', 'PvP', 'LAN PvP']), ['LAN PvP']);
  assert.deepEqual(playModes(['Multi-player', 'Shared/Split Screen']), ['Shared/Split Screen']);
  assert.deepEqual(playModes(['Shared/Split Screen', 'Shared/Split Screen Co-op', 'Co-op']), [
    'Shared/Split Screen Co-op',
  ]);
  assert.deepEqual(playModes(['Multi-player', 'Remote Play Together']), ['Multi-player', 'Remote Play Together']);
});

test('MMO and cross-platform show beside the other modes', () => {
  assert.deepEqual(playModes(['Cross-Platform Multiplayer', 'Online PvP', 'MMO', 'Multi-player']), [
    'MMO',
    'Online PvP',
    'Cross-Platform Multiplayer',
  ]);
});
