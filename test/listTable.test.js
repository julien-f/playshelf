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
const { listTable, listTraits, rowsToPrice, PRICE_KEYS } = require('../public/listTable.ts');
const { priceChunks } = require('../public/priceLoading.ts');
const { inMemoryDynamicList } = require('../public/listShare.ts');
const { setStoredRegion } = require('../public/region.ts');

const none = () => null;
const player = (label) => ({ label, owners: new Map() });

const owned = (accountId) => ({ kind: 'account-owned', accountId });
const wishlist = (accountId) => ({ kind: 'account-wishlist', accountId });
const BUNDLE = { kind: 'bundle', bundleId: 'b1' };
const RECENT = { kind: 'recent-games' };
const nested = (listId) => ({ kind: 'user', listId });
// A formula as a shared link or a comparison holds it; saved(), as stored under /lists/<id>.
const formula = (op, ...sources) => inMemoryDynamicList(op, sources);
const saved = (list, id = 'saved') => ({ ...list, id });
const MANUAL = saved({ ...formula('union'), kind: 'manual', appids: [] }, 'manual');
const ranked = (source) => saved({ ...formula('union'), kind: 'ranked', source }, 'ranked');

// `kind`, `list`, `lists` (what nested sources resolve to) and `loaded` make the traits; the rest is listTable's.
function traitsOf({ kind = 'owned', list = null, lists = [], loaded } = {}) {
  return listTraits(kind, list, (id) => lists.find((l) => l.id === id), loaded);
}
function table({ kind, list, lists, loaded, ...inputs }) {
  return listTable(traitsOf({ kind, list, lists, loaded }), {
    itad: false,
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

// Literal, not built from listTable.ts' constants: these pin each list's table as it was before traits.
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
    inputs: { kind: 'wishlist', itad: true },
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
    inputs: { kind: 'wishlist', itad: true, tastePresent: false },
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
    inputs: { kind: 'bundle', bundleMeta: { tiers: [], model: 'pick' }, loaded: { pickBundle: true } },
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
    inputs: { kind: 'user', list: MANUAL },
    columns:
      'capsule name ownershipStatus steamdbRating score positivePct metacritic reviewsTotal hltbAll hltbMain hltbExtra hltbCompletionist playtime lastPlayed status releaseDate failedLookup availability genres categories tags tagMatch similarity tasteFit developers publishers languages type productionTier platforms protondb hasDemo achievementCount dlcCount',
    defaultVisible: ['capsule', 'name', 'steamdbRating', 'hltbAll', 'releaseDate', 'genres'],
    sort: BY_RATING,
    groupBy: null,
  },
  {
    name: 'priced user list',
    inputs: { kind: 'user', list: saved(formula('union', wishlist('a'))), itad: true },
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
    inputs: { kind: 'user', list: saved(formula('union', BUNDLE)), loaded: { tiered: true }, itad: true },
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
    inputs: { kind: 'user', list: ranked(wishlist('a')), itad: true },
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
    inputs: { kind: 'user', list: ranked(owned('a')) },
    columns:
      'capsule rank name ownershipStatus steamdbRating score positivePct metacritic reviewsTotal hltbAll hltbMain hltbExtra hltbCompletionist playtime lastPlayed status releaseDate failedLookup availability genres categories tags tagMatch similarity tasteFit developers publishers languages type productionTier platforms protondb hasDemo achievementCount dlcCount',
    defaultVisible: ['rank', 'capsule', 'name', 'steamdbRating', 'hltbAll', 'releaseDate', 'genres'],
    sort: [{ key: 'rank', dir: 'asc' }],
    groupBy: null,
  },
  {
    name: 'priced shared list',
    inputs: { kind: 'shared', list: formula('union', wishlist('a')), itad: true },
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
    inputs: { kind: 'shared', list: formula('union', BUNDLE), loaded: { tiered: true }, itad: true },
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
    inputs: { kind: 'shared', list: formula('union', RECENT) },
    columns:
      'capsule name ownershipStatus steamdbRating score positivePct metacritic reviewsTotal hltbAll hltbMain hltbExtra hltbCompletionist releaseDate failedLookup availability genres categories tags tagMatch similarity tasteFit developers publishers languages type productionTier platforms protondb hasDemo achievementCount dlcCount',
    defaultVisible: ['capsule', 'name', 'steamdbRating', 'hltbAll', 'releaseDate', 'genres'],
    sort: BY_RATING,
    groupBy: null,
  },
  {
    name: 'priced creator list',
    inputs: { kind: 'creator', itad: true },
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
    inputs: { kind: 'game-pass', itad: true },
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
      list: formula('group-by-membership', owned('a'), owned('b')),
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
    inputs: {
      kind: 'compare',
      list: formula('union', owned('a'), owned('b'), owned('c')),
      players: [player('Alice'), player('Bob'), player('Carol')],
    },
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

const TRAIT_CASES = [
  { name: 'one Owned source', list: formula('union', owned('a')), players: [], priced: false },
  { name: 'a Family alone', list: formula('union', owned('a+b')), players: [], priced: false },
  { name: 'a Family and an account', list: formula('intersect', owned('a+b'), owned('c')), players: ['a+b', 'c'] },
  { name: 'the same account twice', list: formula('union', owned('a'), owned('a')), players: [] },
  {
    name: 'a nested list holding Owned sources',
    list: formula('subtract', nested('pair'), owned('c')),
    lists: [saved(formula('union', owned('a'), owned('b')), 'pair')],
    players: [],
  },
  { name: 'Owned and a Wishlist', list: formula('union', owned('a'), wishlist('a')), players: [], priced: true },
  {
    name: 'two Owned and a Wishlist',
    list: formula('union', owned('a'), owned('b'), wishlist('a')),
    players: ['a', 'b'],
    priced: true,
    pricedByPlayers: false,
  },
  {
    name: 'a Union of players: priced for what one lacks',
    list: formula('union', owned('a'), owned('b')),
    players: ['a', 'b'],
    priced: true,
    pricedByPlayers: true,
  },
  {
    name: 'a Subtract of players',
    list: formula('subtract', owned('a'), owned('b')),
    players: ['a', 'b'],
    priced: true,
    pricedByPlayers: true,
  },
  {
    name: 'grouped by membership',
    list: formula('group-by-membership', owned('a'), owned('b')),
    players: ['a', 'b'],
    priced: true,
    pricedByPlayers: true,
  },
  {
    name: 'an Intersect of players: every row owned by all, no prices',
    list: formula('intersect', owned('a'), owned('b')),
    players: ['a', 'b'],
    priced: false,
    pricedByPlayers: false,
  },
  {
    name: 'a ranked list over a comparison',
    list: ranked(nested('pair')),
    lists: [saved(formula('union', owned('a'), owned('b')), 'pair')],
    players: [],
    ranked: true,
  },
];
for (const c of TRAIT_CASES)
  test(`listTraits: ${c.name}`, () => {
    const t = traitsOf({ kind: 'shared', list: c.list, lists: c.lists });
    assert.deepEqual(t.players, c.players);
    if ('priced' in c) assert.equal(t.priced, c.priced);
    if ('pricedByPlayers' in c) assert.equal(t.pricedByPlayers, c.pricedByPlayers);
    assert.equal(t.ranked, !!c.ranked);
  });

test('listTraits: a route kind without a formula is its one source', () => {
  assert.deepEqual(traitsOf({ kind: 'game-pass' }), {
    source: 'game-pass',
    stored: false,
    players: [],
    priced: true,
    pricedByPlayers: false,
    tiered: false,
    gamePass: true,
    ranked: false,
    pickBundle: false,
  });
  assert.equal(traitsOf({ kind: 'bundle' }).priced, false);
  assert.equal(traitsOf({ kind: 'user', list: MANUAL }).stored, true);
});

// listTable never reads the current account: whether it's one of the players or not, players replace its columns.
test("listTable: a saved comparison shows each player's Played, not the current account's", () => {
  const t = table({
    kind: 'user',
    list: saved(formula('union', owned('me'), owned('b'))),
    players: [player('Me'), player('Bob')],
  });
  const keys = t.columns.map((c) => c.key);
  assert.ok(!keys.includes('playtime') && !keys.includes('lastPlayed'));
  assert.deepEqual(keys.slice(keys.indexOf('hltbCompletionist') + 1, keys.indexOf('releaseDate')), [
    'playtime:0',
    'playtime:1',
    'recentPlaytime:0',
    'recentPlaytime:1',
    'groupFit',
    'status',
  ]);
  assert.deepEqual(t.defaultVisible.slice(-3), ['playtime:0', 'playtime:1', 'groupFit']);
});

test('listTable: with players, Best Deal is the only default-visible price column', () => {
  const t = table({
    kind: 'shared',
    list: formula('union', owned('a'), owned('b'), wishlist('a')),
    players: [player('Alice'), player('Bob')],
    itad: true,
  });
  const keys = t.columns.map((c) => c.key);
  assert.ok(keys.includes('bestDealPrice') && keys.includes('bestDealCut'));
  assert.deepEqual(
    t.defaultVisible.filter((key) => PRICE_KEYS.has(key)),
    ['bestDealPrice'],
  );
});

// A price column's group total, as the table's group header shows it, for `rows`.
function groupTotal(t, key, rows) {
  const col = t.columns.find((c) => c.key === key);
  if (!col.aggregate) return undefined;
  const value = col.aggregate(rows);
  return value == null ? null : col.aggregateFormat(value, rows);
}

test('listTable: grouped price columns total in the region currency, marking estimates and unpriced games', () => {
  setStoredRegion('US');
  const t = table({ kind: 'wishlist', itad: true });
  const usd = (appid, price) => ({ appid, bestDealPrice: price, lowY1: price, priceCurrency: 'USD' });
  assert.equal(groupTotal(t, 'bestDealPrice', [usd(1, 5), usd(2, 7.5)]), '$12.50');
  // 10 EUR ≈ 11.70 USD at currency.ts' rates.
  const eur = { appid: 3, bestDealPrice: 10, priceCurrency: 'EUR' };
  assert.equal(groupTotal(t, 'bestDealPrice', [usd(1, 5), eur]), '≈ $16.70');
  assert.equal(groupTotal(t, 'bestDealPrice', [usd(1, 5), usd(2, null)]), '≥ $5.00');
  assert.equal(groupTotal(t, 'lowY1', [usd(1, 5), usd(2, undefined)]), '…');
  // A game every player owns isn't priced, and isn't missing from the total either.
  const notAsked = { appid: 4, bestDealPrice: null, pricesNotAsked: true };
  assert.equal(groupTotal(t, 'bestDealPrice', [usd(1, 5), notAsked]), '$5.00');
  assert.equal(groupTotal(t, 'bestDealPrice', [notAsked]), null);
  for (const key of ['steamRegular', 'lowAll', 'lowM3']) assert.equal(typeof groupTotal(t, key, []), 'object');
  assert.equal(groupTotal(t, 'bestDealCut', [usd(1, 5)]), undefined);
});

test("listTable: a bundle's price totals count a Steam package's rows once; a Pick & mix one has none", () => {
  setStoredRegion('US');
  const bundleGames = [
    { appid: 1, gid: 'pkg' },
    { appid: 2, gid: 'pkg' },
    { appid: 3, gid: 'solo' },
  ];
  const rows = [1, 2, 3].map((appid) => ({ appid, bestDealPrice: 10, priceCurrency: 'USD' }));
  const tiered = table({ kind: 'bundle', bundleMeta: { tiers: [], model: 'tiered' }, bundleGames });
  assert.equal(groupTotal(tiered, 'bestDealPrice', rows), '$20.00');
  const pick = table({
    kind: 'bundle',
    bundleMeta: { tiers: [], model: 'pick' },
    bundleGames,
    loaded: { pickBundle: true },
  });
  assert.equal(groupTotal(pick, 'bestDealPrice', rows), undefined);
});

// Owners by appid, as a player's Owned source reports them.
const lib = (...appids) => new Map(appids.map((appid) => [appid, []]));
const rowsOf = (...appids) => appids.map((appid) => ({ appid }));
const priced = (rows, owners) => rowsToPrice(rows, owners).map((r) => r.appid);

test('rowsToPrice: a Subtract prices every row, an Intersect none', () => {
  // a − b: every row is one b lacks; a ∩ b: both own each.
  assert.deepEqual(priced(rowsOf(1, 2), [lib(1, 2, 3), lib(3)]), [1, 2]);
  assert.deepEqual(priced(rowsOf(3), [lib(1, 2, 3), lib(3)]), []);
});

test('rowsToPrice: grouped by membership, the group everyone owns is left out', () => {
  assert.deepEqual(priced(rowsOf(1, 2, 3), [lib(1, 2), lib(2, 3)]), [1, 3]);
});

test('rowsToPrice: a Family is one owner, owning what any member does', () => {
  // The Family's owners are already merged by its source: one map.
  assert.deepEqual(priced(rowsOf(1, 2), [lib(1, 2), lib(1)]), [2]);
});

test("rowsToPrice: a player whose owners aren't loaded yet is left out; an empty library is kept", () => {
  assert.deepEqual(priced(rowsOf(1, 2), [lib(1, 2), undefined]), []);
  assert.deepEqual(priced(rowsOf(1, 2), [lib(1, 2), new Map()]), [1, 2]);
});

test("rowsToPrice: 5 players' Union leaves out only what all own", () => {
  const all = [1, 2, 3, 4, 5, 6];
  const owners = [lib(1, 6), lib(2, 6), lib(3, 6), lib(4, 6), lib(5, 6)];
  assert.deepEqual(priced(rowsOf(...all), owners), [1, 2, 3, 4, 5]);
});

test('rowsToPrice: 501 lacked rows take 2 price requests', () => {
  const rows = rowsOf(...Array.from({ length: 600 }, (_, i) => i + 1));
  const owners = [lib(...rows.map((r) => r.appid)), lib(...rows.slice(501).map((r) => r.appid))];
  const lacked = rowsToPrice(rows, owners);
  assert.equal(lacked.length, 501);
  assert.deepEqual(
    priceChunks(lacked).map((c) => c.length),
    [500, 1],
  );
});
