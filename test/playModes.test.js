'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { missingFeatures, playModes } = require('../public/playModes.ts');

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

const FULL = ['Single-player', 'Full controller support', 'Steam Cloud', 'Family Sharing'];
const meta = (categories, more = {}) => ({
  type: 'game',
  genres: ['Action'],
  isFree: false,
  comingSoon: false,
  categories,
  ...more,
});
const without = (feature) => FULL.filter((c) => c !== feature);

test('missingFeatures names what most games have and this one lacks', () => {
  assert.deepEqual(missingFeatures(meta(FULL)), []);
  assert.deepEqual(missingFeatures(meta(['Online PvP'])), [
    'No single-player',
    'No controller support',
    'No Steam Cloud',
    'No Family Sharing',
  ]);
  assert.deepEqual(missingFeatures(meta(without('Steam Cloud'))), ['No Steam Cloud']);
});

test('missingFeatures: a partial or controller-specific support is not none', () => {
  const others = without('Full controller support');
  assert.deepEqual(missingFeatures(meta([...others, 'Partial Controller Support'])), []);
  assert.deepEqual(playModes(['Partial Controller Support']), ['Partial Controller Support']);
  assert.deepEqual(missingFeatures(meta([...others, 'DualSense Controller Support'])), []);
  assert.deepEqual(missingFeatures(meta([...others, 'Gamepad Recommended'])), []);
});

test('missingFeatures: a page naming no mode at all does not say single-player is missing', () => {
  assert.deepEqual(missingFeatures(meta(without('Single-player'))), []);
});

test('missingFeatures: a free game has nothing to share, software no modes to miss', () => {
  assert.deepEqual(missingFeatures(meta(without('Family Sharing'), { isFree: true })), []);
  assert.deepEqual(missingFeatures(meta(['Steam Workshop'], { genres: ['Utilities'] })), ['No Family Sharing']);
});

test('missingFeatures says nothing without a full store page', () => {
  assert.deepEqual(missingFeatures(undefined), []);
  assert.deepEqual(missingFeatures(null), []);
  assert.deepEqual(missingFeatures(meta([])), []);
  assert.deepEqual(missingFeatures(meta(['Single-player'], { comingSoon: true })), []);
  assert.deepEqual(missingFeatures(meta(['Single-player'], { type: 'dlc' })), []);
});
