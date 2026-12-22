'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { registerHooks } = require('node:module');

// As gameColumns.test.js: @vates/data-table-solid touches `window` on load.
registerHooks({
  resolve(specifier, context, next) {
    return next(specifier === '@vates/data-table-solid' ? '@vates/data-table-core' : specifier, context);
  },
});

const { makeMemoryLocalStorage } = require('./memoryStorage.js');

global.localStorage = makeMemoryLocalStorage();
const { listTable } = require('../public/listTable.ts');

const none = () => null;
const player = (label) => ({ label, owners: new Map() });

function table(inputs) {
  return listTable({
    kind: 'owned',
    pricesShown: false,
    tiered: false,
    ranked: false,
    bundleMeta: null,
    bundleGames: [],
    arrivals: false,
    newSource: false,
    tastePresent: true,
    groups: null,
    sourceNames: new Map(),
    players: [],
    tierValues: none,
    groupFits: none,
    newGames: none,
    selectedTags: () => undefined,
    allTags: () => false,
    similarityScores: none,
    tasteFitSource: none,
    ...inputs,
  });
}

// Literal, not built from listTable.ts' constants: these pin each list's table as it was before the move.
const keys = (s) => s.split(' ');
const BY_RATING = [{ key: 'steamdbRating', dir: 'desc' }];
const CASES = [
  {
    name: 'Owned',
    inputs: {},
    columns:
      'capsule name steamdbRating score positivePct metacritic reviewsTotal hltbAll hltbMain hltbExtra hltbCompletionist playtime lastPlayed status releaseDate failedLookup availability genres categories tags tagMatch similarity tasteFit developers publishers languages type productionTier platforms protondb hasDemo achievementCount dlcCount',
    defaultVisible: ['capsule', 'name', 'steamdbRating', 'hltbAll', 'releaseDate', 'genres', 'playtime'],
    sort: BY_RATING,
    groupBy: null,
  },
  {
    name: 'Owned with arrivals and New',
    inputs: { arrivals: true, newSource: true },
    columns:
      'capsule name steamdbRating score positivePct metacritic reviewsTotal hltbAll hltbMain hltbExtra hltbCompletionist playtime lastPlayed status releaseDate arrivalNew failedLookup arrived availability genres categories tags tagMatch similarity tasteFit developers publishers languages type productionTier platforms protondb hasDemo achievementCount dlcCount',
    defaultVisible: ['capsule', 'name', 'steamdbRating', 'hltbAll', 'releaseDate', 'genres', 'playtime'],
    sort: BY_RATING,
    groupBy: null,
  },
  {
    name: 'Wishlist priced',
    inputs: { kind: 'wishlist', pricesShown: true },
    columns:
      'capsule name priority steamRegular bestDealPrice bestDealCut priceStatus bestDealShop lowAll lowY1 lowM3 steamdbRating score positivePct metacritic reviewsTotal hltbAll hltbMain hltbExtra hltbCompletionist releaseDate failedLookup dateAdded availability genres categories tags tagMatch similarity tasteFit developers publishers languages type productionTier platforms protondb hasDemo achievementCount dlcCount',
    defaultVisible: [
      'capsule',
      'name',
      'dateAdded',
      'steamdbRating',
      'tasteFit',
      'hltbAll',
      'releaseDate',
      'genres',
      'hasDemo',
      'bestDealPrice',
      'bestDealCut',
    ],
    sort: BY_RATING,
    groupBy: null,
  },
  {
    name: 'Wishlist priced, no stored taste',
    inputs: { kind: 'wishlist', pricesShown: true, tastePresent: false },
    columns:
      'capsule name priority steamRegular bestDealPrice bestDealCut priceStatus bestDealShop lowAll lowY1 lowM3 steamdbRating score positivePct metacritic reviewsTotal hltbAll hltbMain hltbExtra hltbCompletionist releaseDate failedLookup dateAdded availability genres categories tags tagMatch similarity tasteFit developers publishers languages type productionTier platforms protondb hasDemo achievementCount dlcCount',
    defaultVisible: [
      'capsule',
      'name',
      'dateAdded',
      'steamdbRating',
      'hltbAll',
      'releaseDate',
      'genres',
      'hasDemo',
      'bestDealPrice',
      'bestDealCut',
    ],
    sort: BY_RATING,
    groupBy: null,
  },
  {
    name: 'Wishlist unpriced',
    inputs: { kind: 'wishlist' },
    columns:
      'capsule name priority steamdbRating score positivePct metacritic reviewsTotal hltbAll hltbMain hltbExtra hltbCompletionist releaseDate failedLookup dateAdded availability genres categories tags tagMatch similarity tasteFit developers publishers languages type productionTier platforms protondb hasDemo achievementCount dlcCount',
    defaultVisible: [
      'capsule',
      'name',
      'dateAdded',
      'steamdbRating',
      'tasteFit',
      'hltbAll',
      'releaseDate',
      'genres',
      'hasDemo',
    ],
    sort: BY_RATING,
    groupBy: null,
  },
  {
    name: 'Recently Looked Up',
    inputs: { kind: 'recent' },
    columns:
      'capsule lookedUp name ownershipStatus steamdbRating score positivePct metacritic reviewsTotal hltbAll hltbMain hltbExtra hltbCompletionist releaseDate failedLookup availability genres categories tags tagMatch similarity tasteFit developers publishers languages type productionTier platforms protondb hasDemo achievementCount dlcCount',
    defaultVisible: ['lookedUp', 'capsule', 'name', 'steamdbRating', 'hltbAll', 'releaseDate', 'genres'],
    sort: [{ key: 'lookedUp', dir: 'desc' }],
    groupBy: null,
  },
  {
    name: 'tiered bundle',
    inputs: { kind: 'bundle', bundleMeta: { tiers: [], model: 'tiered' } },
    columns:
      'capsule name ownershipStatus tierPrice addon steamRegular bestDealPrice bestDealCut priceStatus bestDealShop lowAll lowY1 lowM3 steamdbRating score positivePct metacritic reviewsTotal hltbAll hltbMain hltbExtra hltbCompletionist releaseDate failedLookup availability genres categories tags tagMatch similarity tasteFit developers publishers languages type productionTier platforms protondb hasDemo achievementCount dlcCount',
    defaultVisible: [
      'capsule',
      'name',
      'tierPrice',
      'bestDealPrice',
      'bestDealCut',
      'steamdbRating',
      'tasteFit',
      'hltbAll',
      'releaseDate',
      'genres',
    ],
    sort: [
      { key: 'tierPrice', dir: 'asc' },
      { key: 'steamdbRating', dir: 'desc' },
    ],
    groupBy: ['tierPrice'],
  },
  {
    name: 'pick-and-mix bundle',
    inputs: { kind: 'bundle', bundleMeta: { tiers: [], model: 'pick' } },
    columns:
      'capsule name ownershipStatus tierPrice addon steamRegular bestDealPrice bestDealCut priceStatus bestDealShop lowAll lowY1 lowM3 steamdbRating score positivePct metacritic reviewsTotal hltbAll hltbMain hltbExtra hltbCompletionist releaseDate failedLookup availability genres categories tags tagMatch similarity tasteFit developers publishers languages type productionTier platforms protondb hasDemo achievementCount dlcCount',
    defaultVisible: [
      'capsule',
      'name',
      'bestDealPrice',
      'bestDealCut',
      'steamdbRating',
      'tasteFit',
      'hltbAll',
      'releaseDate',
      'genres',
    ],
    sort: [
      { key: 'ownershipStatus', dir: 'asc' },
      { key: 'steamdbRating', dir: 'desc' },
    ],
    groupBy: ['ownershipStatus'],
  },
  {
    name: 'user list',
    inputs: { kind: 'user' },
    columns:
      'capsule name ownershipStatus steamdbRating score positivePct metacritic reviewsTotal hltbAll hltbMain hltbExtra hltbCompletionist playtime lastPlayed status releaseDate failedLookup availability genres categories tags tagMatch similarity tasteFit developers publishers languages type productionTier platforms protondb hasDemo achievementCount dlcCount',
    defaultVisible: ['capsule', 'name', 'steamdbRating', 'hltbAll', 'releaseDate', 'genres'],
    sort: BY_RATING,
    groupBy: null,
  },
  {
    name: 'priced user list',
    inputs: { kind: 'user', pricesShown: true },
    columns:
      'capsule name ownershipStatus steamRegular bestDealPrice bestDealCut priceStatus bestDealShop lowAll lowY1 lowM3 steamdbRating score positivePct metacritic reviewsTotal hltbAll hltbMain hltbExtra hltbCompletionist playtime lastPlayed status releaseDate failedLookup availability genres categories tags tagMatch similarity tasteFit developers publishers languages type productionTier platforms protondb hasDemo achievementCount dlcCount',
    defaultVisible: [
      'capsule',
      'name',
      'steamdbRating',
      'hltbAll',
      'releaseDate',
      'genres',
      'bestDealPrice',
      'bestDealCut',
    ],
    sort: BY_RATING,
    groupBy: null,
  },
  {
    name: 'tiered user list',
    inputs: { kind: 'user', pricesShown: true, tiered: true },
    columns:
      'capsule name ownershipStatus tierPrice steamRegular bestDealPrice bestDealCut priceStatus bestDealShop lowAll lowY1 lowM3 steamdbRating score positivePct metacritic reviewsTotal hltbAll hltbMain hltbExtra hltbCompletionist playtime lastPlayed status releaseDate failedLookup availability genres categories tags tagMatch similarity tasteFit developers publishers languages type productionTier platforms protondb hasDemo achievementCount dlcCount',
    defaultVisible: [
      'capsule',
      'name',
      'steamdbRating',
      'hltbAll',
      'releaseDate',
      'genres',
      'tierPrice',
      'bestDealPrice',
      'bestDealCut',
    ],
    sort: BY_RATING,
    groupBy: null,
  },
  {
    name: 'priced ranked list',
    inputs: { kind: 'user', ranked: true, pricesShown: true },
    columns:
      'capsule rank name ownershipStatus steamRegular bestDealPrice bestDealCut priceStatus bestDealShop lowAll lowY1 lowM3 steamdbRating score positivePct metacritic reviewsTotal hltbAll hltbMain hltbExtra hltbCompletionist playtime lastPlayed status releaseDate failedLookup availability genres categories tags tagMatch similarity tasteFit developers publishers languages type productionTier platforms protondb hasDemo achievementCount dlcCount',
    defaultVisible: [
      'rank',
      'capsule',
      'name',
      'steamdbRating',
      'hltbAll',
      'releaseDate',
      'genres',
      'bestDealPrice',
      'bestDealCut',
    ],
    sort: [{ key: 'rank', dir: 'asc' }],
    groupBy: null,
  },
  {
    name: 'unpriced ranked list',
    inputs: { kind: 'user', ranked: true },
    columns:
      'capsule rank name ownershipStatus steamdbRating score positivePct metacritic reviewsTotal hltbAll hltbMain hltbExtra hltbCompletionist playtime lastPlayed status releaseDate failedLookup availability genres categories tags tagMatch similarity tasteFit developers publishers languages type productionTier platforms protondb hasDemo achievementCount dlcCount',
    defaultVisible: ['rank', 'capsule', 'name', 'steamdbRating', 'hltbAll', 'releaseDate', 'genres'],
    sort: [{ key: 'rank', dir: 'asc' }],
    groupBy: null,
  },
  {
    name: 'priced shared list',
    inputs: { kind: 'shared', pricesShown: true },
    columns:
      'capsule name ownershipStatus steamRegular bestDealPrice bestDealCut priceStatus bestDealShop lowAll lowY1 lowM3 steamdbRating score positivePct metacritic reviewsTotal hltbAll hltbMain hltbExtra hltbCompletionist releaseDate failedLookup availability genres categories tags tagMatch similarity tasteFit developers publishers languages type productionTier platforms protondb hasDemo achievementCount dlcCount',
    defaultVisible: [
      'capsule',
      'name',
      'steamdbRating',
      'hltbAll',
      'releaseDate',
      'genres',
      'bestDealPrice',
      'bestDealCut',
    ],
    sort: BY_RATING,
    groupBy: null,
  },
  {
    name: 'tiered shared list',
    inputs: { kind: 'shared', pricesShown: true, tiered: true },
    columns:
      'capsule name ownershipStatus tierPrice steamRegular bestDealPrice bestDealCut priceStatus bestDealShop lowAll lowY1 lowM3 steamdbRating score positivePct metacritic reviewsTotal hltbAll hltbMain hltbExtra hltbCompletionist releaseDate failedLookup availability genres categories tags tagMatch similarity tasteFit developers publishers languages type productionTier platforms protondb hasDemo achievementCount dlcCount',
    defaultVisible: [
      'capsule',
      'name',
      'steamdbRating',
      'hltbAll',
      'releaseDate',
      'genres',
      'tierPrice',
      'bestDealPrice',
      'bestDealCut',
    ],
    sort: BY_RATING,
    groupBy: null,
  },
  {
    name: 'unpriced shared list',
    inputs: { kind: 'shared' },
    columns:
      'capsule name ownershipStatus steamdbRating score positivePct metacritic reviewsTotal hltbAll hltbMain hltbExtra hltbCompletionist releaseDate failedLookup availability genres categories tags tagMatch similarity tasteFit developers publishers languages type productionTier platforms protondb hasDemo achievementCount dlcCount',
    defaultVisible: ['capsule', 'name', 'steamdbRating', 'hltbAll', 'releaseDate', 'genres'],
    sort: BY_RATING,
    groupBy: null,
  },
  {
    name: 'priced creator list',
    inputs: { kind: 'creator', pricesShown: true },
    columns:
      'capsule name ownershipStatus steamRegular bestDealPrice bestDealCut priceStatus bestDealShop lowAll lowY1 lowM3 steamdbRating score positivePct metacritic reviewsTotal hltbAll hltbMain hltbExtra hltbCompletionist releaseDate failedLookup availability genres categories tags tagMatch similarity tasteFit developers publishers languages type productionTier platforms protondb hasDemo achievementCount dlcCount',
    defaultVisible: [
      'capsule',
      'name',
      'steamdbRating',
      'hltbAll',
      'releaseDate',
      'genres',
      'bestDealPrice',
      'bestDealCut',
    ],
    sort: BY_RATING,
    groupBy: null,
  },
  {
    name: 'unpriced creator list',
    inputs: { kind: 'creator' },
    columns:
      'capsule name ownershipStatus steamdbRating score positivePct metacritic reviewsTotal hltbAll hltbMain hltbExtra hltbCompletionist releaseDate failedLookup availability genres categories tags tagMatch similarity tasteFit developers publishers languages type productionTier platforms protondb hasDemo achievementCount dlcCount',
    defaultVisible: ['capsule', 'name', 'steamdbRating', 'hltbAll', 'releaseDate', 'genres', 'tasteFit'],
    sort: BY_RATING,
    groupBy: null,
  },
  {
    name: 'unpriced creator list, no stored taste',
    inputs: { kind: 'creator', tastePresent: false },
    columns:
      'capsule name ownershipStatus steamdbRating score positivePct metacritic reviewsTotal hltbAll hltbMain hltbExtra hltbCompletionist releaseDate failedLookup availability genres categories tags tagMatch similarity tasteFit developers publishers languages type productionTier platforms protondb hasDemo achievementCount dlcCount',
    defaultVisible: ['capsule', 'name', 'steamdbRating', 'hltbAll', 'releaseDate', 'genres'],
    sort: BY_RATING,
    groupBy: null,
  },
  {
    name: 'priced Game Pass',
    inputs: { kind: 'game-pass', pricesShown: true },
    columns:
      'capsule name ownershipStatus steamRegular bestDealPrice bestDealCut priceStatus bestDealShop lowAll lowY1 lowM3 steamdbRating score positivePct metacritic reviewsTotal hltbAll hltbMain hltbExtra hltbCompletionist releaseDate failedLookup availability genres categories tags tagMatch similarity tasteFit developers publishers languages type productionTier platforms protondb hasDemo achievementCount dlcCount',
    defaultVisible: [
      'capsule',
      'name',
      'steamdbRating',
      'hltbAll',
      'releaseDate',
      'genres',
      'bestDealPrice',
      'bestDealCut',
    ],
    sort: BY_RATING,
    groupBy: null,
  },
  {
    name: 'unpriced Game Pass',
    inputs: { kind: 'game-pass' },
    columns:
      'capsule name ownershipStatus steamdbRating score positivePct metacritic reviewsTotal hltbAll hltbMain hltbExtra hltbCompletionist releaseDate failedLookup availability genres categories tags tagMatch similarity tasteFit developers publishers languages type productionTier platforms protondb hasDemo achievementCount dlcCount',
    defaultVisible: ['capsule', 'name', 'steamdbRating', 'hltbAll', 'releaseDate', 'genres', 'tasteFit'],
    sort: BY_RATING,
    groupBy: null,
  },
  {
    name: 'comparison of 2, grouped by membership',
    inputs: {
      kind: 'compare',
      players: [player('Alice'), player('Bob')],
      groups: [{ keys: ['a', 'b'], appids: [1] }],
      sourceNames: new Map([
        ['a', 'Alice'],
        ['b', 'Bob'],
      ]),
    },
    columns:
      'capsule name ownershipStatus steamdbRating score positivePct metacritic reviewsTotal hltbAll hltbMain hltbExtra hltbCompletionist playtime:0 playtime:1 recentPlaytime:0 recentPlaytime:1 groupFit releaseDate failedLookup availability genres categories tags tagMatch similarity tasteFit developers publishers languages type productionTier platforms protondb hasDemo achievementCount dlcCount membership',
    defaultVisible: [
      'capsule',
      'name',
      'steamdbRating',
      'hltbAll',
      'releaseDate',
      'genres',
      'playtime:0',
      'playtime:1',
      'groupFit',
    ],
    sort: BY_RATING,
    groupBy: ['membership'],
  },
  {
    name: 'comparison of 3',
    inputs: { kind: 'compare', players: [player('Alice'), player('Bob'), player('Carol')] },
    columns:
      'capsule name ownershipStatus steamdbRating score positivePct metacritic reviewsTotal hltbAll hltbMain hltbExtra hltbCompletionist playtime:0 playtime:1 playtime:2 recentPlaytime:0 recentPlaytime:1 recentPlaytime:2 groupFit releaseDate failedLookup availability genres categories tags tagMatch similarity tasteFit developers publishers languages type productionTier platforms protondb hasDemo achievementCount dlcCount',
    defaultVisible: [
      'capsule',
      'name',
      'steamdbRating',
      'hltbAll',
      'releaseDate',
      'genres',
      'playtime:0',
      'playtime:1',
      'playtime:2',
      'groupFit',
    ],
    sort: BY_RATING,
    groupBy: null,
  },
];

for (const c of CASES)
  test(`listTable: ${c.name}`, () => {
    const t = table(c.inputs);
    assert.deepEqual(
      t.columns.map((col) => col.key),
      keys(c.columns),
    );
    assert.deepEqual(t.defaultVisible, c.defaultVisible);
    assert.deepEqual(t.sort, c.sort);
    assert.deepEqual(t.groupBy, c.groupBy);
  });

test('listTable: a comparison labels its per-player columns and its membership column by player', () => {
  const t = table(CASES.find((c) => c.name.startsWith('comparison of 2')).inputs);
  const label = (key) => t.columns.find((col) => col.key === key).label;
  assert.equal(label('playtime:1'), 'Played (h) · Bob');
  assert.equal(label('recentPlaytime:0'), 'Last 2 weeks (h) · Alice');
  assert.equal(label('membership'), 'Owned by');
});
