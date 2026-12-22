'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  parseUrlState,
  reorderUrlParams,
  parseAccountParam,
  accountParamValues,
  withAccountParam,
  urlWithoutAccountParam,
  urlWithParams,
  normalizeSlots,
  compareUrl,
  COMPARE_PATH,
  gameUrl,
} = require('../public/urlState.ts');
const { encodeListFormula, shareListUrl } = require('../public/listShare.ts');

// ── parseUrlState — slots ─────────────────────────────────────────────────────

test('parseUrlState: parses two single-account slots', () => {
  const { slots } = parseUrlState('?u=alice&u=bob');
  assert.deepEqual(slots, [['alice'], ['bob']]);
});

test('parseUrlState: parses a multi-account slot (Steam Family)', () => {
  const { slots } = parseUrlState('?u=alice,bob_family');
  assert.deepEqual(slots, [['alice', 'bob_family']]);
});

test('parseUrlState: trims whitespace inside slots', () => {
  const { slots } = parseUrlState('?u=alice%2C+bob');
  assert.deepEqual(slots, [['alice', 'bob']]);
});

test('parseUrlState: slots is empty when no u= params', () => {
  const { slots } = parseUrlState('?game=12345');
  assert.deepEqual(slots, []);
});

// ── parseUrlState — game & shot ───────────────────────────────────────────────

test('parseUrlState: parses game appid', () => {
  const { game } = parseUrlState('?game=1307580');
  assert.equal(game, 1307580);
});

test('parseUrlState: game is null when absent', () => {
  const { game } = parseUrlState('?u=alice');
  assert.equal(game, null);
});

// ── reorderUrlParams ────────────────────────────────────────────────────────

test('reorderUrlParams: sorts known params into a fixed canonical order regardless of input order', () => {
  const params = new URLSearchParams('?tv=abc&game=440&u=alice&q=portal');
  assert.equal(reorderUrlParams(params).toString(), 'u=alice&q=portal&game=440&tv=abc');
});

test('reorderUrlParams: two equivalent states with fields set in different orders serialize identically', () => {
  const a = reorderUrlParams(new URLSearchParams('?u=alice&game=440&tv=abc'));
  const b = reorderUrlParams(new URLSearchParams('?tv=abc&u=alice&game=440'));
  assert.equal(a.toString(), b.toString());
});

test('reorderUrlParams: preserves repeated-key relative order (multiple u values)', () => {
  const params = new URLSearchParams('?foo=Indie&u=bob&foo=Coop&u=alice');
  assert.equal(reorderUrlParams(params).toString(), 'u=bob&u=alice&foo=Indie&foo=Coop');
});

test('reorderUrlParams: appends unknown params after every known one, preserving their order', () => {
  const params = new URLSearchParams('?foo=1&u=alice&bar=2');
  assert.equal(reorderUrlParams(params).toString(), 'u=alice&foo=1&bar=2');
});

test('reorderUrlParams: empty input yields empty output', () => {
  assert.equal(reorderUrlParams(new URLSearchParams()).toString(), '');
});

// ── urlWithParams ───────────────────────────────────────────────────────────

test('urlWithParams: appends the query in canonical order', () => {
  const params = new URLSearchParams('?game=440&u=alice');
  assert.equal(urlWithParams(params, '/lists/owned'), '/lists/owned?u=alice&game=440');
});

test('urlWithParams: yields the bare pathname rather than a lone "?" once nothing is left', () => {
  const params = new URLSearchParams('?game=440');
  params.delete('game');
  assert.equal(urlWithParams(params, '/lists/owned'), '/lists/owned');
  assert.equal(urlWithParams(new URLSearchParams(), '/'), '/');
});

test('urlWithParams: the list params (f, name) and its layout (view) sort ahead of game', () => {
  for (const key of ['f', 'name', 'view']) {
    const params = new URLSearchParams(`?game=440&${key}=x&u=alice`);
    assert.equal(urlWithParams(params, '/lists/p'), `/lists/p?u=alice&${key}=x&game=440`);
  }
});

test("urlWithParams: keeps a shared formula's :;(), literal, its leaves' escapes intact", () => {
  const url = '/lists/shared?f=union:(o:alice;d:Studio%2520%2528JP%2529,x)';
  const params = new URLSearchParams(url.split('?')[1]);
  params.set('game', '440');
  assert.equal(urlWithParams(params, '/lists/shared'), `${url}&game=440`);
});

// ── gameUrl ─────────────────────────────────────────────────────────────────

const at = (path) => new URL(path, 'http://localhost');

test("gameUrl: the page's own URL with the game open, replacing the one open and its shot", () => {
  assert.equal(
    gameUrl(440, undefined, at('/lists/owned?tv=x&game=620&shot=s1&u=alice')),
    '/lists/owned?u=alice&game=440&tv=x',
  );
});

test('gameUrl: a shot opens that media of the game in the lightbox', () => {
  assert.equal(gameUrl(440, 'banner', at('/search?q=hades')), '/search?q=hades&game=440&shot=banner');
});

test('gameUrl: Recently Looked Up names its game in the path', () => {
  assert.equal(gameUrl(440, undefined, at('/game')), '/game/440');
  assert.equal(gameUrl(440, 's2', at('/game/620?shot=s1&u=alice')), '/game/440?u=alice&shot=s2');
});

// What the address bar shows: browsers re-encode some characters (`'`) in an http(s) query.
function addressBar(path) {
  const url = new URL(path, 'http://localhost');
  return url.pathname + url.search;
}

test('urlWithParams: writes a shared formula as the address bar shows it', () => {
  const params = new URLSearchParams();
  params.set('f', "union:(d:Don'tNod!;p:a,b~c)");
  const written = urlWithParams(params, '/lists/shared');
  assert.equal(addressBar(written), written);
  assert.equal(written, '/lists/shared?f=union:(d:Don%27tNod!;p:a,b~c)');
});

// ── ?u= — the account-override param ──────────────────────────────────────────

test('parseAccountParam: a single identifier is the explored account', () => {
  assert.deepEqual(parseAccountParam('?u=alice'), { identifiers: ['alice'] });
});

test('parseAccountParam: comma-joined identifiers are one account (a Steam Family)', () => {
  assert.deepEqual(parseAccountParam('?u=alice,bob_family'), { identifiers: ['alice', 'bob_family'] });
});

test('parseAccountParam: several slots is a comparison, not an account to explore', () => {
  assert.deepEqual(parseAccountParam('?u=alice&u=bob&u=carol,dave'), { identifiers: [] });
});

test('parseAccountParam: no u= param (or an empty one) yields no identifiers', () => {
  assert.deepEqual(parseAccountParam('?game=440'), { identifiers: [] });
  assert.deepEqual(parseAccountParam('?u='), { identifiers: [] });
});

test('accountParamValues: returns the raw values, untouched, for forwarding', () => {
  assert.deepEqual(accountParamValues('?u=alice,bob&game=440&u=carol'), ['alice,bob', 'carol']);
  assert.deepEqual(accountParamValues('?game=440'), []);
});

test('withAccountParam: carries the u= value onto a bare path', () => {
  assert.equal(withAccountParam('/lists/owned', '?u=alice'), '/lists/owned?u=alice');
  assert.equal(withAccountParam('/lists/owned', '?u=alice,bob_family'), '/lists/owned?u=alice%2Cbob_family');
});

test("withAccountParam: a shared list's link reads the same with or without a u= carried along", () => {
  const sources = [
    { kind: 'developer', name: "Don't Nod (Paris)!" },
    { kind: 'publisher', name: 'a,b~c' },
  ];
  const result = encodeListFormula({ op: 'union', sources }, () => undefined);
  const url = shareListUrl(result.formula);
  assert.equal(withAccountParam(url, '?u=alice'), url.replace('?', '?u=alice&'));
});

test("withAccountParam: does not carry a comparison's several slots — they are not an override", () => {
  assert.equal(withAccountParam('/game/440', '?u=alice&u=bob'), '/game/440');
});

test('withAccountParam: merges into a path that has its own query, in canonical param order', () => {
  assert.equal(withAccountParam('/lists/owned?game=440', '?u=alice'), '/lists/owned?u=alice&game=440');
});

test("withAccountParam: a path's own u= wins over the one being carried over", () => {
  assert.equal(withAccountParam('/lists/owned?u=bob', '?u=alice'), '/lists/owned?u=bob');
});

test('withAccountParam: returns the path untouched when there is no u= to carry', () => {
  assert.equal(withAccountParam('/lists/owned', '?game=440'), '/lists/owned');
  assert.equal(withAccountParam('/lists/owned?game=440', ''), '/lists/owned?game=440');
});

test('urlWithoutAccountParam: strips u= and keeps the rest of the query in canonical order', () => {
  assert.equal(
    urlWithoutAccountParam('/lists/owned', '?u=alice&game=440&tag=Indie'),
    '/lists/owned?game=440&tag=Indie',
  );
});

test('urlWithoutAccountParam: strips every value of a repeated u=', () => {
  assert.equal(urlWithoutAccountParam('/', '?u=alice&u=bob'), '/');
});

test('urlWithoutAccountParam: yields the bare pathname rather than a lone "?" when nothing else is left', () => {
  assert.equal(urlWithoutAccountParam('/lists/owned', '?u=alice'), '/lists/owned');
});

test('urlWithoutAccountParam: a URL with no u= at all comes back unchanged', () => {
  assert.equal(urlWithoutAccountParam('/lists/owned', '?game=440'), '/lists/owned?game=440');
});

// ── /lists/compare — the comparison address ───────────────────────────────────

test('normalizeSlots: sorts members within a slot, then slots by their first member', () => {
  assert.deepEqual(normalizeSlots([['carol'], ['bob', 'alice']]), [['alice', 'bob'], ['carol']]);
});

test('normalizeSlots: two spellings of the same comparison normalize to one', () => {
  assert.deepEqual(normalizeSlots([['bob'], ['alice']]), normalizeSlots([['alice'], ['bob']]));
});

test('normalizeSlots: sorting is case-insensitive', () => {
  assert.deepEqual(normalizeSlots([['bob'], ['Alice']]), [['Alice'], ['bob']]);
});

test("compareUrl: one u= per slot, comma-joined within a slot — the old page's convention", () => {
  assert.equal(compareUrl([['alice'], ['bob', 'carol']]), '/lists/compare?u=alice&u=bob%2Ccarol');
});

test('compareUrl: omits the default op, so it matches a URL the old page would have written', () => {
  assert.equal(compareUrl([['alice'], ['bob']], 'group-by-membership'), '/lists/compare?u=alice&u=bob');
  assert.equal(compareUrl([['alice'], ['bob']]), '/lists/compare?u=alice&u=bob');
});

test('compareUrl: carries a non-default op, after the slots', () => {
  assert.equal(compareUrl([['alice'], ['bob']], 'intersect'), '/lists/compare?u=alice&u=bob&op=intersect');
});

test("compareUrl: rebuilds the players and op over the kept params, so a shared view isn't dropped", () => {
  assert.equal(
    compareUrl([['1'], ['2']], 'intersect', '?u=alice&tv=%7B%7D&op=union&game=10'),
    '/lists/compare?u=1&u=2&op=intersect&game=10&tv=%7B%7D',
  );
});

test('compareUrl: an old comparison link round-trips through parse and rebuild', () => {
  const { slots } = parseUrlState('?u=bob&u=alice');
  assert.equal(compareUrl(slots), `${COMPARE_PATH}?u=alice&u=bob`);
});

// ── currentAddress ────────────────────────────────────────────────────────────

const { currentAddress, noteAddressWrite, bindRouter, setSearchQueryParam } = require('../public/urlState.ts');
// The ESM build, as urlState.ts imports it: the CommonJS one is another instance, whose signals it can't track.
let solid;
test.before(async () => {
  solid = await import('solid-js');
});

// A bound router (its location's getters read signals, as the router's do) over a fake browser address.
function withRouter(t, start = '/lists/owned') {
  const { createRoot, createSignal } = solid;
  const listeners = new Set();
  globalThis.location = { pathname: start, search: '' };
  globalThis.window = {
    addEventListener: (_, f) => listeners.add(f),
    removeEventListener: (_, f) => listeners.delete(f),
  };
  const [path, setPath] = createSignal(start);
  const [routing, setRouting] = createSignal(false);
  const routerLocation = {
    get pathname() {
      return path().split('?')[0];
    },
    get search() {
      const q = path().split('?')[1];
      return q ? `?${q}` : '';
    },
  };
  const dispose = createRoot((dispose) => {
    const unbind = bindRouter(routerLocation, routing);
    return () => (unbind(), dispose());
  });
  globalThis.history = { state: null, replaceState: (_s, _t, url) => browserAt(url) };
  t.after(() => {
    dispose();
    delete globalThis.location;
    delete globalThis.window;
    delete globalThis.history;
  });
  const browserAt = (url) =>
    Object.assign(globalThis.location, {
      pathname: url.split('?')[0],
      search: url.includes('?') ? `?${url.split('?')[1]}` : '',
    });
  return {
    navigate: (url) => setPath(url),
    setRouting,
    write: (url) => (browserAt(url), noteAddressWrite()),
    browserAt,
    back: (url) => (browserAt(url), listeners.forEach((f) => f())),
  };
}
const here = () => {
  const { pathname, search } = currentAddress();
  return `${pathname}${search}`;
};

test('currentAddress: the router target while the browser still shows the page left', (t) => {
  const r = withRouter(t);
  r.navigate('/lists/wishlist');
  assert.equal(here(), '/lists/wishlist');
});

test('currentAddress: a rewrite since the router moved wins, until the next move', (t) => {
  const r = withRouter(t);
  r.write('/lists/owned?game=10');
  assert.equal(here(), '/lists/owned?game=10');
  r.navigate('/lists/wishlist');
  assert.equal(here(), '/lists/wishlist');
});

test('currentAddress: leaving and coming back to the same address voids a rewrite made before', (t) => {
  const r = withRouter(t);
  r.write('/lists/owned?game=10');
  r.navigate('/lists/wishlist');
  r.browserAt('/lists/wishlist');
  r.navigate('/lists/owned');
  assert.equal(here(), '/lists/owned');
});

test('currentAddress: mid-navigation, the target even after a rewrite', (t) => {
  const r = withRouter(t);
  r.navigate('/lists/wishlist');
  r.setRouting(true);
  r.write('/lists/owned?game=10');
  assert.equal(here(), '/lists/wishlist');
});

test("currentAddress: a Back the router doesn't see as a move (an overlay's entry) reads the browser", (t) => {
  const r = withRouter(t);
  const { createRoot, createEffect } = solid;
  r.write('/lists/owned?game=10');
  const seen = [];
  const dispose = createRoot((dispose) => {
    createEffect(() => seen.push(here()));
    return dispose;
  });
  t.after(dispose);
  r.back('/lists/owned');
  assert.deepEqual(seen, ['/lists/owned?game=10', '/lists/owned']);
});

test('currentAddress: with no router bound, the browser address', (t) => {
  globalThis.location = { pathname: '/present', search: '?main=1' };
  t.after(() => delete globalThis.location);
  assert.equal(here(), '/present?main=1');
});

test('currentAddress: an effect reading it re-runs on a rewrite', (t) => {
  const r = withRouter(t);
  const { createRoot, createEffect } = solid;
  const seen = [];
  const dispose = createRoot((dispose) => {
    createEffect(() => seen.push(here()));
    return dispose;
  });
  t.after(dispose);
  r.write('/lists/owned?game=10');
  assert.deepEqual(seen, ['/lists/owned', '/lists/owned?game=10']);
});

test("a rewrite edits the entry the browser shows, even mid-navigation: that's the entry replaceState changes", (t) => {
  const r = withRouter(t, '/search?q=glim');
  r.write('/search?q=glim&game=1');
  r.navigate('/lists/owned');
  r.setRouting(true);
  setSearchQueryParam('new');
  assert.equal(`${globalThis.location.pathname}${globalThis.location.search}`, '/search?q=new&game=1');
});

test("a game link built in an effect doesn't rebuild on each rewrite", (t) => {
  const r = withRouter(t);
  const { createRoot, createEffect } = solid;
  let runs = 0;
  const dispose = createRoot((dispose) => {
    createEffect(() => (gameUrl(10), runs++));
    return dispose;
  });
  t.after(dispose);
  r.write('/lists/owned?game=10');
  r.write('/lists/owned?game=10&shot=2');
  assert.equal(runs, 1);
});
