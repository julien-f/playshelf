'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  GAME_SEARCH_DEBOUNCE_MS,
  GAME_SEARCH_MIN_CHARS,
  parseDirectAppid,
  gameSearchResultHtml,
  gameSearchSectionHtml,
  gameSearchEmptyHtml,
  gameSearchMoreHtml,
  shouldShowRecents,
} = require('../public/gameSearch.ts');

// `initGameSearch` itself (the debounced fetch/keyboard-nav widget) isn't covered here — it
// needs a real input/results element pair plus fetch/timer mocking for meaningful coverage,
// disproportionate to its risk next to the pure logic below. The pure pieces it's built from
// (parseDirectAppid, gameSearchResultHtml) are what's tested. The "recently looked up games"
// storage/widget this file used to also cover moved to recentGames.test.js, alongside the
// module it now lives in (recentGames.ts) — see docs/dev/lists-and-accounts.md.

// ── parseDirectAppid ─────────────────────────────────────────────────────────

test('parseDirectAppid: recognizes a bare numeric appid', () => {
  assert.equal(parseDirectAppid('1245620'), 1245620);
});

test('parseDirectAppid: recognizes an appid embedded in a store URL', () => {
  assert.equal(parseDirectAppid('https://store.steampowered.com/app/1245620/ELDEN_RING/'), 1245620);
  assert.equal(parseDirectAppid('store.steampowered.com/app/1245620'), 1245620);
});

test('parseDirectAppid: trims surrounding whitespace', () => {
  assert.equal(parseDirectAppid('  1245620  '), 1245620);
});

test('parseDirectAppid: returns null for a plain game name', () => {
  assert.equal(parseDirectAppid('Elden Ring'), null);
});

test('parseDirectAppid: returns null for a non-numeric string that merely contains digits', () => {
  assert.equal(parseDirectAppid('Portal 2'), null);
});

// ── gameSearchResultHtml ─────────────────────────────────────────────────────

test('gameSearchResultHtml: escapes the name and marks the active result', () => {
  const html = gameSearchResultHtml({ appid: 620, name: '<b>Portal 2</b>' }, '/game/620', true);
  assert.ok(html.includes('&lt;b&gt;Portal 2&lt;/b&gt;'));
  assert.ok(html.includes('class="game-search-result active"'));
  assert.ok(html.includes('aria-selected="true"'));
});

test('gameSearchResultHtml: is a link to its href, escaped, out of the tab order', () => {
  const html = gameSearchResultHtml({ appid: 620, name: 'Portal 2' }, '/game/620?u=a&b', false);
  assert.match(html, /^\s*<a href="\/game\/620\?u=a&amp;b" [^>]*role="option"[^>]*tabindex="-1"/);
});

test('gameSearchResultHtml: escapes the appid too (a cached result from upstream, typed only by convention)', () => {
  const html = gameSearchResultHtml({ appid: '"><img src=x>', name: 'X' }, '/game/620', false);
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes('data-appid="&quot;&gt;&lt;img src=x&gt;"'));
});

test("gameSearchResultHtml: renders a placeholder thumb with the game's initial when tinyImage is absent", () => {
  const html = gameSearchResultHtml({ appid: 620, name: 'portal 2' }, '/game/620', false);
  assert.ok(
    html.includes('<span class="game-search-thumb thumb-placeholder" aria-hidden="true" data-initial="P"></span>'),
  );
  assert.ok(!html.includes('<img'));
});

test('gameSearchResultHtml: renders an <img> thumb when tinyImage is present', () => {
  const html = gameSearchResultHtml({ appid: 620, name: 'Portal 2', tinyImage: 'https://x/y.jpg' }, '/game/620', false);
  assert.ok(html.includes('<img class="game-search-thumb" src="https://x/y.jpg"'));
});

test('GAME_SEARCH_DEBOUNCE_MS/GAME_SEARCH_MIN_CHARS: exported as the expected constants', () => {
  assert.equal(GAME_SEARCH_DEBOUNCE_MS, 300);
  assert.equal(GAME_SEARCH_MIN_CHARS, 2);
});

test('gameSearchResultHtml: no ownership markers when the ownership arg is omitted/null', () => {
  const html = gameSearchResultHtml({ appid: 620, name: 'Portal 2' }, '/game/620', false);
  assert.ok(!html.includes('status-mark'));
});

test('gameSearchResultHtml: renders an owned marker', () => {
  const html = gameSearchResultHtml({ appid: 620, name: 'Portal 2' }, '/game/620', false, {
    inLibrary: true,
    onWishlist: false,
  });
  assert.ok(html.includes('status-mark owned'));
  assert.ok(!html.includes('status-mark wishlisted'));
});

test('gameSearchResultHtml: renders a wishlisted marker', () => {
  const html = gameSearchResultHtml({ appid: 620, name: 'Portal 2' }, '/game/620', false, {
    inLibrary: false,
    onWishlist: true,
  });
  assert.ok(!html.includes('status-mark owned'));
  assert.ok(html.includes('status-mark wishlisted'));
});

test('gameSearchResultHtml: renders both markers when both are true', () => {
  const html = gameSearchResultHtml({ appid: 620, name: 'Portal 2' }, '/game/620', false, {
    inLibrary: true,
    onWishlist: true,
  });
  assert.ok(html.includes('status-mark owned'));
  assert.ok(html.includes('status-mark wishlisted'));
});

test('gameSearchResultHtml: no markers when both are false', () => {
  const html = gameSearchResultHtml({ appid: 620, name: 'Portal 2' }, '/game/620', false, {
    inLibrary: false,
    onWishlist: false,
  });
  assert.ok(!html.includes('status-mark'));
});

// ── recents chrome (the "recently looked up" view of the same dropdown) ──────

test('shouldShowRecents: only for a genuinely empty box', () => {
  assert.equal(shouldShowRecents(''), true);
  assert.equal(shouldShowRecents('   '), true);
  // A half-typed term is a search in progress, not a request for recents.
  assert.equal(shouldShowRecents('p'), false);
  assert.equal(shouldShowRecents('Portal'), false);
});

test('gameSearchSectionHtml: escapes its label and stays out of the listbox options', () => {
  const html = gameSearchSectionHtml('Recently <looked> up');
  assert.ok(html.includes('Recently &lt;looked&gt; up'));
  assert.ok(html.includes('role="presentation"'));
  assert.ok(!html.includes('role="option"'));
});

test('gameSearchEmptyHtml: names the term, escaped, and tells a failure from no match', () => {
  const none = gameSearchEmptyHtml('<b>zz</b>');
  assert.ok(none.includes('No games match'));
  assert.ok(none.includes('&lt;b&gt;zz&lt;/b&gt;'));
  assert.ok(none.includes('role="status"'));
  assert.ok(gameSearchEmptyHtml('zz', true).includes('Search failed'));
});

test('gameSearchMoreHtml: renders a selectable, non-focusable option row', () => {
  const html = gameSearchMoreHtml('See all', '/search?q=a&b');
  assert.ok(html.startsWith('<a href="/search?q=a&amp;b" '));
  assert.ok(html.includes('class="game-search-more"'));
  assert.ok(!html.includes('game-search-more active'));
  // A real option — reachable by ArrowUp/ArrowDown as the roving selection's last index.
  assert.ok(html.includes('role="option"'));
  assert.ok(html.includes('aria-selected="false"'));
  // Real DOM focus stays on the input, same as every result option.
  assert.ok(html.includes('tabindex="-1"'));
});

test('gameSearchMoreHtml: marks the row active when it is the highlighted option', () => {
  const html = gameSearchMoreHtml('See all', '/game', true);
  assert.ok(html.includes('class="game-search-more active"'));
  assert.ok(html.includes('aria-selected="true"'));
});
