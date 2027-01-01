// Serves every /api call from fixtures.ts inside the browser (page.route), and blocks anything
// off localhost — so an e2e run needs no backend, touches no database, and sends nothing to
// Steam, HLTB, IsThereAnyDeal or ProtonDB. Response shapes follow server.js's routes.
//
// States reproduce what the fixtures alone can't (the `mock` cookie under `npm run dev:mock`,
// `mockApi(page, { states })` in a test):
//   no-itad        no ITAD_API_KEY: health says so, every ITAD route answers 503 as server.js does
//   upstream-down  HLTB, ProtonDB, Steam reviews and achievement rarity return nothing; ITAD routes answer 502
//   slow           game details stream in one at a time (dev:mock only — page.route can't stream)
//   store-down     Steam store pages return nothing (genres, release date, platforms…)
//   stale          libraries and wishlists read as fetched 12 days ago, until a refresh (D1)
//   untiered       the Co-op Pack lists every game in its first tier, the pricier one empty (as ITAD sends some)
//   resolve-failed the Co-op Pack's Portal 2 fails to resolve to Steam (its package lookup errored)
//   slow-media     every banner, screenshot and trailer poster takes 1.5 s to load (Hades, Terraria and Hollow Knight have media)
//   broken-trailer trailers point at a manifest that answers 501, so playback fails
//   playable-trailers Hades' and Terraria's trailers have a stream (a stubbed browser plays anything)
//   many-shots     Hades has 24 screenshots, a counter as long as a real game's
//   named-trailers trailers carry Steam's title ("Launch Trailer") and a dated thumbnail (Oct 2026)
//   slow-meta      a game's store metadata (GET /api/game-meta) takes 1.5 s to answer
//   signed-in      signed in with Steam as Alice, whose account already has prefs (fixtures.ts's signedInPrefs)
//   creator-capped a developer's/publisher's list is Steam's first page of 523 games
//   tagless        no game has Steam tags
//   client-limited this client spent its share of the outbound budgets: details say so (once per stream) and list Steam
//                  reviews and HLTB as refused, achievements and prices 429; with upstream-down, ProtonDB fails too
//   cdn-media      every game has 6 screenshots and a banner at Steam CDN URLs, no trailer (scripts/lightbox-measure.js)
//   hltb-two-down  HLTB fails for Hades and Portal 2 only; the other games answer (Retry on the status line)
//   giveaway       Epic gives It Takes Two away; Apex Legends is free to play (0 everywhere, no giveaway)
//   big-library    the library also owns bigLibrary.ts's 1200 synthetic games (scripts/perf-measure.js)
import { test, type Page, type Request } from '@playwright/test';
import {
  PLAYERS,
  CATALOG,
  BUNDLE,
  PICK_BUNDLE,
  SIGNED_IN,
  GAME_PASS_ARRIVALS,
  signedInPrefs,
  game,
  type MockArrivals,
  type Player,
} from './fixtures.ts';
import { flattenBundleGames, type Bundle } from '../public/bundleData.ts';
import { streamEvent } from '../lib/streamEvent.mjs';
import { BIG_LIBRARY_APPIDS, bigLibraryGame, withRealShape } from './bigLibrary.ts';

// Fixed per worker, for dates that need no freshness; a "fetched" stamp takes the answer's own time: a worker outlives a minute.
const NOW = Date.now();
// server.js's message for a client past its share of the outbound budgets (lib/metrics.js).
export const LIMITED =
  "Too many new lookups from your network this hour. What's already loaded still works; try again later.";

// As lib/arrivals.js's answer, for `appids` held by sources with `observed` dates (days ago → UTC days).
// Its merge follows answerArrivals there: change both together.
function arrivalsJson(appids: number[], observed: { arrivals: MockArrivals; holds: number[] }[]) {
  if (!observed.length) return undefined;
  const day = (days: number) => new Date(NOW - days * 86400_000).toISOString().slice(0, 10);
  const at: Record<number, [string, string]> = {};
  const unseen: number[] = [];
  for (const appid of appids) {
    const holders = observed.filter((o) => o.holds.includes(appid) && !o.arrivals.unseen?.includes(appid));
    if (!holders.length) unseen.push(appid);
    else if (holders.every((o) => o.arrivals.at[appid])) {
      const [arrived, after] = holders.map((o) => o.arrivals.at[appid]).reduce((a, b) => (b[0] > a[0] ? b : a));
      at[appid] = [day(arrived), day(after)];
    }
  }
  const since = day(Math.min(...observed.map((o) => o.arrivals.since)));
  return { since, at, ...(unseen.length && { unseen }) };
}

function findPlayer(identifier: string): Player | undefined {
  const id = identifier
    .trim()
    .replace(/\/+$/, '')
    .replace(/^.*\/(id|profiles)\//, '');
  return PLAYERS.find((p) => p.steamid === id || p.vanity === id.toLowerCase());
}

// Absolute, served by the /api/mock-media route: the app keeps only http(s) image URLs (`safeHref`).
const imageUrl = (origin: string, label: string) => `${origin}/api/mock-media/${encodeURIComponent(label)}.svg`;

function playerJson(p: Player, origin: string) {
  const avatar = p.noAvatar ? '' : imageUrl(origin, p.personaname[0]);
  return {
    steamid: p.steamid,
    communityvisibilitystate: p.private ? 1 : 3,
    personaname: p.personaname,
    profileurl: `https://steamcommunity.com/id/${p.vanity}/`,
    avatar,
    avatarmedium: avatar,
    avatarfull: avatar,
    timecreated: 1300000000,
    loccountrycode: 'FR',
    gameCount: p.owned.length,
  };
}

// Drawn inline rather than fetched, so the lightbox has media to page through under both a test
// and dev:mock. Hades is the media game (trailer, 3 screenshots); its neighbours in the library's
// default order differ, so stepping games in the lightbox lands on each kind: Terraria has a
// trailer too, Hollow Knight screenshots only. The rest keep just their banner.
const MEDIA_APPID = 1145360;
// The games with achievements: Hades, and Portal 2 for a second one.
const ACHIEVEMENT_APPIDS = [MEDIA_APPID, 620];
// Portal 2's official posts, newest first: the other games have none.
const NEWS_APPID = 620;
const NEWS = [
  {
    title: 'Patch 1.38 notes',
    url: 'https://example.com/news/2',
    date: Math.floor(NOW / 1000) - 86400,
    feedLabel: 'Community Announcements',
  },
  {
    title: 'Anniversary update',
    url: 'https://example.com/news/1',
    date: Math.floor(NOW / 1000) - 30 * 86400,
    feedLabel: 'Community Announcements',
  },
];
// Trailers and screenshots per game, and the prefix that tells its images apart from Hades'.
const MEDIA: Record<number, { movies: number; screenshots: number; label: string }> = {
  [MEDIA_APPID]: { movies: 1, screenshots: 3, label: '' },
  105600: { movies: 1, screenshots: 2, label: 'Terraria ' },
  367520: { movies: 0, screenshots: 2, label: 'Hollow Knight ' },
};
const UNSAFE_LINK_APPID = 892970;
// `hltb-two-down`'s games: Hades and Portal 2.
export const HLTB_DOWN_APPIDS = [MEDIA_APPID, NEWS_APPID];
const SLOW_MEDIA_MS = 1500;
// It Takes Two's made-up free demo: the panel's demo button and the wishlist's Demo pill.
export const DEMO_OF: Record<number, number> = { 1426210: 3999991 };
// The media game's DLC: more than the card's first page, so "Show more" appears.
const DLC_APPIDS = Array.from({ length: 25 }, (_, i) => 900001 + i);
const dlcMeta = (appid: number) => ({
  name: `Expansion ${appid - 900000}`,
  capsule: `https://cdn.akamai.steamstatic.com/steam/apps/${appid}/capsule_231x87.jpg`,
  // The last is announced, not out: a DLC list sorts it first.
  releaseDate: appid === DLC_APPIDS.at(-1) ? 'Coming soon' : `${(appid % 28) + 1} Jan, 2024`,
  comingSoon: appid === DLC_APPIDS.at(-1),
});
const svg = (label: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><rect width="100%" height="100%" fill="hsl(${[...label].reduce((h, c) => h + c.charCodeAt(0) * 7, 0) % 360} 45% 35%)"/><text x="50%" y="50%" fill="#fff" font-family="sans-serif" font-size="64" text-anchor="middle">${label}</text></svg>`;
// `slow-media` serves each image from /api/mock-media after SLOW_MEDIA_MS instead; `variant` keeps a
// screenshot's thumbnail and full image apart, as Steam's are.
const mediaUrl = (label: string, slow: boolean, variant = '') =>
  slow
    ? `/api/mock-media/${encodeURIComponent(label)}.svg${variant && `?${variant}`}`
    : `data:image/svg+xml,${encodeURIComponent(svg(label))}`;
// Public store art, which a test's browser blocks (off localhost) and dev:mock shows; drawn for the fixture games Steam
// doesn't have (39999xx).
const capsuleUrl = ({ appid, name }: { appid: number; name: string }, file: string) =>
  Math.floor(appid / 100) === 39999
    ? mediaUrl(name, true)
    : `https://cdn.akamai.steamstatic.com/steam/apps/${appid}/${file}`;
// `hls: null`, as Steam sends for a trailer with no H.264 stream: the player and its controls
// show, nothing plays (Playwright's Chromium has no H.264 decoder anyway).
// `cdn-media`: Steam's URL shapes, which scripts/lightbox-measure.js answers with sized JPEGs over a throttled link.
const CDN_SHOTS = 6;
const cdnMedia = (appid: number) => ({
  movies: [],
  screenshots: Array.from({ length: CDN_SHOTS }, (_, i) => {
    const base = `https://cdn.akamai.steamstatic.com/steam/apps/${appid}/ss_${i + 1}`;
    return { id: i + 1, thumbnail: `${base}.600x338.jpg`, full: `${base}.1920x1080.jpg` };
  }),
});
const media = (appid: number, states: ReadonlySet<string>) => {
  if (states.has('cdn-media')) return cdnMedia(appid);
  const m = MEDIA[appid];
  if (!m) return { movies: [], screenshots: [] };
  const slow = states.has('slow-media');
  const range = (length: number) => Array.from({ length }, (_, i) => i + 1);
  const shots = appid === MEDIA_APPID && states.has('many-shots') ? 24 : m.screenshots;
  return {
    movies: range(m.movies).map((id) => ({
      id,
      ...(states.has('named-trailers') && { name: 'Launch Trailer' }),
      thumbnail: states.has('named-trailers')
        ? `/api/mock-media/${encodeURIComponent(`${m.label}Trailer`)}.svg?t=1792682496`
        : mediaUrl(`${m.label}Trailer`, slow),
      hls: states.has('broken-trailer')
        ? '/api/mock-media/missing.m3u8'
        : states.has('playable-trailers')
          ? `/trailer-${appid}.m3u8`
          : null,
    })),
    screenshots: range(shots).map((id) => ({
      id,
      thumbnail: mediaUrl(`${m.label}Screenshot ${id}`, slow, 'thumb'),
      full: mediaUrl(`${m.label}Screenshot ${id}`, slow, 'full'),
    })),
  };
};

// Developers and publishers, as appdetails names them; one ends in ".io" and one holds a "/", which
// a path segment couldn't carry. The rest are Test Studio / Test Publisher.
const CREATORS: Record<number, { developers: string[]; publishers: string[] }> = {
  [MEDIA_APPID]: { developers: ['Supergiant Games'], publishers: ['Supergiant Games'] },
  105600: { developers: ['Re-Logic'], publishers: ['indie.io'] },
  367520: { developers: ['Team Cherry', 'Supergiant Games'], publishers: ['Feral Interactive (Mac/Linux)'] },
  1426210: { developers: ['Hazelight Studios'], publishers: ['indie.io'] },
  728880: { developers: ['Ghost Town Games'], publishers: ['indie.io'] },
};
const creators = (appid: number) => CREATORS[appid] ?? { developers: ['Test Studio'], publishers: ['Test Publisher'] };

// Out of rating order, so sorting by Tag Match visibly reorders a co-op filter.
const COOP_WEIGHT: Record<number, number> = { 620: 0.3, 105600: 0.9, 413150: 0.6, 892970: 1 };

function details(appid: number, states: ReadonlySet<string>) {
  const now = Date.now();
  const fetched = {
    appid,
    fetchedAt: now,
    fetchedAts: { rating: now, hltb: now, meta: now, tags: now, protondb: now },
  };
  const big = states.has('big-library') ? bigLibraryGame(appid) : undefined;
  // As server.js answers an appid with no store page: 200, every source empty rather than failed.
  if (!big && !CATALOG.some((g) => g.appid === appid))
    return {
      ...fetched,
      name: null,
      rating: null,
      hltb: null,
      meta: null,
      tagWeights: {},
      demo: null,
      protondb: null,
    };
  const g = big ?? game(appid);
  const answer = {
    ...fetched,
    name: g.name,
    // No reviews: null, as server.js answers.
    rating: g.reviews
      ? {
          score: g.score,
          desc: 'Very Positive',
          positive: Math.round((g.reviews * g.score) / 100),
          total: g.reviews,
        }
      : null,
    // 0: no HLTB entry (software, endless multiplayer, unreleased).
    hltb: !g.hltb
      ? null
      : g.hltbAllOnly
        ? { id: appid, main: null, extra: null, completionist: null, all: g.hltb }
        : { id: appid, main: g.hltb * 0.6, extra: g.hltb * 0.9, completionist: g.hltb * 1.5, all: g.hltb },
    meta: {
      name: g.name,
      type: 'game',
      genres: g.genres,
      categories: g.categories,
      ...creators(appid),
      description: big?.description ?? `${g.name}, a fixture game.`,
      releaseDate: g.release,
      comingSoon: g.comingSoon ?? false,
      // An unfiltered Steam field: the panel must not link a javascript: URL.
      metacritic: appid === UNSAFE_LINK_APPID ? { score: 85, url: 'javascript:alert(1)' } : null,
      capsule: capsuleUrl(g, 'capsule_184x69.jpg'),
      thumb: capsuleUrl(g, 'capsule_231x87.jpg'),
      banner: states.has('slow-media')
        ? mediaUrl(`Banner ${appid}`, true)
        : states.has('cdn-media')
          ? `https://cdn.akamai.steamstatic.com/steam/apps/${appid}/header.jpg`
          : null,
      ...media(appid, states),
      dlc: appid === MEDIA_APPID ? DLC_APPIDS : [],
      fullgame: null,
      // So the panel's More links menu has an entry.
      website: appid === MEDIA_APPID ? 'https://example.com/' : null,
      achievementCount: ACHIEVEMENT_APPIDS.includes(appid) ? ACHIEVEMENTS.length : 0,
      platforms: ['Windows'], // lib/steam.js's shape
      languages: big?.languages ?? [],
      isFree: g.free ?? false,
      priceInitial: null,
    },
    ...(g.tags
      ? { tagWeights: g.tags }
      : g.categories.includes('Co-op')
        ? { tagWeights: { Action: 1, 'Co-op': COOP_WEIGHT[appid] ?? 0.5 } }
        : { tagWeights: { Singleplayer: 1 } }),
    demo: DEMO_OF[appid] ?? null,
    protondb: g.protondb ? { tier: g.protondb, confidence: 'strong', total: 100 } : null,
  };
  return big ? withRealShape(answer) : answer;
}

const ACHIEVEMENTS = [
  { apiname: 'ACH_1', name: 'First steps', description: 'Finish the first chapter.', achieved: true, globalPct: 71.5 },
  { apiname: 'ACH_2', name: 'Completionist', description: 'Finish everything.', achieved: false, globalPct: 4.2 },
];

function achievements(steamids: string | null, rarityDown: boolean) {
  const list = ACHIEVEMENTS.map((a) => ({
    ...a,
    achieved: steamids ? a.achieved : false,
    unlocktime: steamids && a.achieved ? Math.floor(NOW / 1000) : null,
    globalPct: rarityDown ? null : a.globalPct,
    icon: mediaUrl(a.name, false),
    icongray: null,
    hidden: false,
  }));
  return {
    achievements: list,
    total: list.length,
    unlocked: list.filter((a) => a.achieved).length,
    private: false,
    playerCount: steamids ? steamids.split(',').length : 0,
    steamUrl: `https://steamcommunity.com/stats/${MEDIA_APPID}/achievements/`,
    ...(rarityDown && { rarityFailed: true }),
  };
}

const money = (amount: number) => ({ amount, amountInt: Math.round(amount * 100), currency: 'EUR' });

const GIVEN_AWAY = 1426210;
const FREE_TO_PLAY = 1172470;

function priceInfo(appid: number, states: ReadonlySet<string>) {
  if (states.has('giveaway') && (appid === GIVEN_AWAY || appid === FREE_TO_PLAY)) {
    const free = money(0);
    const regular = appid === GIVEN_AWAY ? money(20) : free;
    return {
      steamRegular: appid === GIVEN_AWAY ? regular : null,
      lowAll: free,
      lowY1: free,
      lowM3: free,
      bestDeal: { price: free, regular, shop: 'Epic Game Store', url: 'https://example.invalid/free' },
    };
  }
  const regular = 20;
  const best = 5 + (appid % 7);
  return {
    steamRegular: money(regular),
    lowAll: money(best - 1),
    lowY1: money(best),
    lowM3: money(best),
    bestDeal: { price: money(best), regular: money(regular), shop: 'Test Shop', url: 'https://example.invalid/deal' },
  };
}

function pickBundleJson(origin: string) {
  return {
    ...bundleJson(origin, PICK_BUNDLE),
    tiers: [
      {
        price: null,
        addon: false,
        games: PICK_BUNDLE.games.map((g) => bundleGameJson(g, origin)),
      },
    ],
    pickAndMix: PICK_BUNDLE.pickAndMix,
    pickAndMixNames: PICK_BUNDLE.pickAndMixNames,
  };
}

const bundleGameJson = (g: { gid: string; title: string }, origin: string) => ({
  id: g.gid,
  slug: g.gid,
  title: g.title,
  type: 'game',
  mature: false,
  assets: { banner145: imageUrl(origin, g.title) },
});

function bundleJson(origin: string, b: typeof BUNDLE | typeof PICK_BUNDLE = BUNDLE) {
  return {
    id: b.id,
    title: b.title,
    page: { id: 1, name: b.shop, shopId: 1 },
    url: 'https://example.invalid/bundle',
    details: 'https://example.invalid/itad-bundle',
    isMature: false,
    publish: new Date(NOW - 2 * 86400_000).toISOString(),
    // The pick-and-mix one ends within 48 h, for the Bundles page's "Ending soon".
    expiry: new Date(NOW + (b === PICK_BUNDLE ? 20 * 3600_000 : 10 * 86400_000)).toISOString(),
    note: null,
    counts: { games: b.games.length, media: 0 },
    tiers: BUNDLE.tiers.map((price, i) => ({
      price: money(price),
      addon: false,
      games: BUNDLE.games.filter((g) => g.tier === i + 1).map((g) => bundleGameJson(g, origin)),
    })),
  };
}

interface MockResponse {
  status: number;
  contentType: string;
  body: string;
  delayMs?: number;
}

const json = (body: unknown, status = 200): MockResponse => ({
  status,
  contentType: 'application/json',
  body: JSON.stringify(body),
});

const ITAD_ROUTE = /^\/api\/(bundles|game-offers|game-critics|prices|game-pass)(\/|$)/;

// Plain request in, response out: shared by mockApi() below and `npm run dev:mock` (vite.config.js).
export function respond(
  method: string,
  url: URL,
  rawBody: string | null,
  states: ReadonlySet<string> = new Set(),
): MockResponse {
  const path = url.pathname;
  const body = rawBody ? JSON.parse(rawBody) : {};

  if (states.has('no-itad') && ITAD_ROUTE.test(path))
    return json(
      { error: "Bundles and prices aren't available on this instance: it isn't connected to IsThereAnyDeal." },
      503,
    );
  if (states.has('upstream-down') && ITAD_ROUTE.test(path))
    return json({ error: 'IsThereAnyDeal request failed (mock: upstream-down)' }, 502);
  const limited = states.has('client-limited');
  if (limited && (path === '/api/prices' || path.startsWith('/api/achievements/')))
    return json({ error: LIMITED }, 429);
  const detailsFor = (appid: number) =>
    limited
      ? {
          ...details(appid, states),
          rating: null,
          hltb: null,
          refused: ['rating', 'hltb'],
          // With upstream-down too: one source refused, another unanswered.
          ...(states.has('upstream-down') && { protondb: null, failed: ['protondb'] }),
        }
      : states.has('upstream-down')
        ? {
            ...details(appid, states),
            rating: null,
            hltb: null,
            protondb: null,
            failed: ['rating', 'hltb', 'protondb'],
          }
        : states.has('store-down')
          ? { ...details(appid, states), meta: null, failed: ['meta'] }
          : states.has('hltb-two-down') && HLTB_DOWN_APPIDS.includes(appid)
            ? { ...details(appid, states), hltb: null, failed: ['hltb'] }
            : states.has('tagless')
              ? { ...details(appid, states), tagWeights: {} }
              : details(appid, states);
  const mediaPath = path.match(/^\/api\/mock-media\/(.+)\.svg$/);
  if (mediaPath)
    return {
      status: 200,
      contentType: 'image/svg+xml',
      body: svg(decodeURIComponent(mediaPath[1])),
      ...(states.has('slow-media') && { delayMs: SLOW_MEDIA_MS }),
    };

  if (path === '/api/health')
    return json({
      ok: true,
      configured: true,
      itadConfigured: !states.has('no-itad'),
      signInConfigured: true,
      cache: { entries: 0 },
    });
  if (path === '/api/me' && method === 'DELETE')
    return states.has('signed-in') ? json({ ok: true }) : json({ error: 'Not signed in' }, 401);
  if (path === '/api/me')
    return json(
      states.has('signed-in')
        ? { steamid: SIGNED_IN.steamid, prefs: signedInPrefs(NOW), signInConfigured: true }
        : { steamid: null, prefs: null, signInConfigured: true },
    );
  // Accepted, not stored: the next /api/me still answers the fixture prefs.
  if (states.has('signed-in') && method === 'PUT' && path.startsWith('/api/me/prefs/')) return json({ ok: true });

  // A refresh is fetched now; otherwise as of server start, or 12 days before it under `stale`.
  const accountFetchedAt = () =>
    url.searchParams.get('refresh') === '1'
      ? Date.now()
      : states.has('stale')
        ? Date.now() - 12 * 86400_000
        : Date.now();

  if (path === '/api/common-games') {
    const identifiers: string[] = body.members ?? [];
    const players = identifiers.map(findPlayer);
    const missing = identifiers.find((_, i) => !players[i]);
    if (missing) return json({ error: `Cannot find Steam account: "${missing}"` }, 400);
    const members = players as Player[];
    // As server.js's privateLibraryError: every private member named.
    const hidden = members.filter((p) => p.private);
    if (hidden.length)
      return json(
        {
          error: `${new Intl.ListFormat('en', { type: 'conjunction' }).format(hidden.map((p) => `${p.personaname}'s`))} games aren't public. In Steam: Edit Profile → Privacy Settings → My profile and Game details: Public.`,
          accounts: hidden.map((p) => ({ steamid: p.steamid, name: p.personaname })),
        },
        400,
      );
    const big = states.has('big-library');
    const appids = [...new Set([...members.flatMap((p) => p.owned), ...(big ? BIG_LIBRARY_APPIDS : [])])];
    const playtime = Object.fromEntries(
      appids.map((a) => [a, Object.fromEntries(members.map((p) => [p.steamid, p.playtime?.[a] ?? 0]))]),
    );
    const arrivals = arrivalsJson(
      appids,
      members.flatMap((p) => (p.arrivals ? [{ arrivals: p.arrivals, holds: p.owned }] : [])),
    );
    return json({
      games: appids.map((a) => ({ appid: a, name: ((big && bigLibraryGame(a)) || game(a)).name })),
      ...(arrivals && { arrivals }),
      players: members.map((p) => playerJson(p, url.origin)),
      playtime,
      lastPlayed: {},
      recentPlaytime: Object.fromEntries(
        appids.flatMap((a) => {
          const byPlayer = members
            .filter((p) => p.owned.includes(a) && p.recent?.[a])
            .map((p) => [p.steamid, p.recent![a]]);
          return byPlayer.length ? [[a, Object.fromEntries(byPlayer)]] : [];
        }),
      ),
      fetchedAt: accountFetchedAt(),
    });
  }
  if (path === '/api/wishlist') {
    const members = (body.members ?? []).map(findPlayer).filter(Boolean) as Player[];
    const items = members.flatMap((p) =>
      (p.wishlist ?? []).map((appid) => ({ appid, priority: 0, dateAdded: '2026-01-01' })),
    );
    const players = members.map((p) => ({ ...playerJson(p, url.origin), itemCount: p.wishlist?.length ?? 0 }));
    return json({ items, players, fetchedAt: accountFetchedAt() });
  }
  if (path === '/api/recently-played') {
    const members = (body.members ?? []).map(findPlayer).filter(Boolean) as Player[];
    const appids = [...new Set(members.flatMap((p) => Object.keys(p.recent ?? {}).map(Number)))];
    const sum = (minutes: (p: Player) => number | undefined) => members.reduce((n, p) => n + (minutes(p) ?? 0), 0);
    return json({
      games: appids.map((a) => ({
        appid: a,
        name: game(a).name,
        recentMinutes: sum((p) => p.recent?.[a]),
        totalMinutes: sum((p) => p.unowned?.[a] ?? p.playtime?.[a] ?? p.recent?.[a]),
      })),
      fetchedAt: Date.now(),
    });
  }
  // As server.js: the members' public friends lists merged, the members with a private one in `unavailable`.
  if (path === '/api/friends') {
    const members = (body.members ?? []).map(findPlayer).filter(Boolean) as Player[];
    const friends = [...new Set(members.flatMap((p) => p.friends ?? []))].map((vanity) => {
      const f = findPlayer(vanity)!;
      const { steamid, personaname, avatar, profileurl, timecreated, loccountrycode } = playerJson(f, url.origin);
      return { steamid, personaname, avatar, profileurl, timecreated, loccountrycode, realname: '' };
    });
    const unavailable = members.filter((p) => !p.friends).map((p) => p.steamid);
    return json({ friends, unavailable, fetchedAt: Date.now() });
  }

  if (path === '/api/game-details/stream') {
    const lines = (body.games ?? []).map(
      (g: { appid: number }) => `data: ${JSON.stringify(streamEvent(detailsFor(g.appid)))}\n\n`,
    );
    if (limited) lines.unshift(`data: ${JSON.stringify({ limited: LIMITED })}\n\n`);
    return {
      status: 200,
      contentType: 'text/event-stream',
      body: `${lines.join('')}data: {"done":true}\n\n`,
    };
  }
  const one = path.match(/^\/api\/game-details\/(\d+)$/);
  if (one) return json({ ...detailsFor(Number(one[1])), ...(limited && { limited: LIMITED }) });
  const metaOnly = path.match(/^\/api\/game-meta\/(\d+)$/);
  if (metaOnly) {
    const appid = Number(metaOnly[1]);
    const answer = json({ meta: DLC_APPIDS.includes(appid) ? dlcMeta(appid) : detailsFor(appid).meta });
    return states.has('slow-meta') ? { ...answer, delayMs: SLOW_MEDIA_MS } : answer;
  }
  if (path.startsWith('/api/achievements/'))
    return json(achievements(url.searchParams.get('steamids'), states.has('upstream-down')));
  if (path.startsWith('/api/game-news/')) {
    const news = Number(path.split('/').pop()) === NEWS_APPID ? NEWS : [];
    return json({ items: [], news });
  }

  if (path === '/api/search-games') {
    const q = (url.searchParams.get('q') ?? '').toLowerCase();
    const results = CATALOG.filter((g) => g.name.toLowerCase().includes(q)).map((g) => ({
      appid: g.appid,
      name: g.name,
      tinyImage: g.appid === MEDIA_APPID ? '' : imageUrl(url.origin, g.name), // F2: Hades shows none
    }));
    return json({ results });
  }

  if (path === '/api/creator-games') {
    if (states.has('store-down')) return json({ error: 'Steam store search error 500 (mock: store-down)' }, 502);
    const role = url.searchParams.get('role') as 'developer' | 'publisher';
    const name = url.searchParams.get('name');
    const appids = CATALOG.filter((g) => creators(g.appid)[`${role}s`].includes(name!)).map((g) => g.appid);
    const capped = states.has('creator-capped');
    return json({ appids, total: capped ? 523 : appids.length, capped, fetchedAt: Date.now() });
  }

  // Two of Alice's wishlist games among them; one game off Steam that Microsoft's catalog didn't name.
  if (path === '/api/game-pass') {
    const appids = [620, 1426210, 728880, 367520];
    const arrivals =
      url.searchParams.get('country') === GAME_PASS_ARRIVALS.market
        ? arrivalsJson(appids, [{ arrivals: GAME_PASS_ARRIVALS, holds: appids }])
        : undefined;
    return json({
      appids,
      ...(arrivals && { arrivals }),
      notOnSteam: [
        { id: '9NXBOXONLY01', title: 'Xbox Exclusive Quest' },
        { id: '9NUNNAMED002', title: null },
      ],
      failed: 0,
      fetchedAt: Date.now(),
    });
  }

  const bundleGames = [...BUNDLE.games, ...PICK_BUNDLE.games];
  const coopBundleJson = () => {
    const b = bundleJson(url.origin);
    if (!states.has('untiered')) return b;
    const [first, ...rest] = b.tiers;
    return {
      ...b,
      tiers: [{ ...first, games: b.tiers.flatMap((t) => t.games) }, ...rest.map((t) => ({ ...t, games: [] }))],
    };
  };
  if (path === '/api/bundles') {
    return json({
      bundles: [coopBundleJson(), pickBundleJson(url.origin)],
      offset: 0,
      limit: 50,
      fetchedAt: Date.now(),
    });
  }
  if (path === '/api/bundles/resolve') {
    const failed = states.has('resolve-failed') ? [BUNDLE.games[0].gid] : [];
    const resolved = bundleGames.filter((g) => !failed.includes(g.gid));
    return json({
      appids: Object.fromEntries(resolved.map((g) => [g.gid, g.appid])),
      ...(failed.length && { failed }),
    });
  }
  const bundle = path.match(/^\/api\/bundles\/(\d+)$/);
  if (bundle) {
    const found = { [BUNDLE.id]: coopBundleJson, [PICK_BUNDLE.id]: () => pickBundleJson(url.origin) }[
      Number(bundle[1])
    ];
    // An ended bundle only the game it was opened from (`from`) reaches, like server.js's fallback.
    const from = Number(url.searchParams.get('from'));
    const past = from ? pastBundles(from).find((b) => b.id === Number(bundle[1])) : undefined;
    if (!found && past) {
      return json({
        bundle: { ...coopBundleJson(), id: past.id, title: past.title, expiry: past.expiry },
        fetchedAt: Date.now(),
      });
    }
    return found ? json({ bundle: found(), fetchedAt: Date.now() }) : json({ error: 'Bundle not found' }, 404);
  }
  const inBundles = path.match(/^\/api\/game-offers\/(\d+)$/);
  if (inBundles) {
    const appid = Number(inBundles[1]);
    const bundles = [coopBundleJson(), pickBundleJson(url.origin)].flatMap((b) => {
      const tier = b.tiers.find((t) =>
        t.games.some((g) => [bundleGames.find((x) => x.gid === g.id)?.appid].flat().includes(appid)),
      );
      if (!tier) return [];
      const { id, title, page, url, expiry } = b;
      return [
        {
          id,
          title,
          shop: page.name,
          url,
          expiry,
          tierPrice: tier.price?.amount ?? null,
          tierCurrency: tier.price?.currency ?? null,
          tierPriceMax:
            flattenBundleGames(b as unknown as Bundle).find((g) => tier.games.some((t) => t.id === g.gid))
              ?.tierPriceMax ?? null,
          ...('pickAndMix' in b && { pickAndMix: b.pickAndMix }),
        },
      ];
    });
    // Game Pass leaving in 5 days, for its urgency color.
    const subscriptions =
      appid === 620
        ? [
            { id: 6, name: 'Game Pass', leaving: new Date(Date.now() + 5.5 * 86400000).toISOString() },
            { id: 5, name: 'Ubisoft+ Classics', leaving: null },
          ]
        : [];
    return json({ bundles, pastBundles: pastBundles(appid), subscriptions });
  }
  const criticsOf = path.match(/^\/api\/game-critics\/(\d+)$/);
  if (criticsOf) {
    // Hades only: Steam's store page has no Metacritic score for it here.
    const scores =
      Number(criticsOf[1]) === 1145360
        ? {
            metacritic: { score: 93, count: 53, url: 'https://metacritic.example/hades' },
            opencritic: { score: 94, count: 144, url: 'https://opencritic.example/hades' },
          }
        : { metacritic: null, opencritic: null };
    return json({ ...scores, fetchedAt: Date.now() });
  }
  if (path === '/api/prices') {
    const keys: (string | number)[] = body.gids ?? body.appids ?? [];
    const appidOf = (key: string | number) =>
      typeof key === 'number' ? key : [bundleGames.find((g) => g.gid === key)?.appid].flat()[0];
    const prices = Object.fromEntries(
      keys.flatMap((key) => (appidOf(key) ? [[key, priceInfo(appidOf(key)!, states)]] : [])),
    );
    return json({ prices, fetchedAt: Date.now() });
  }

  return json({ error: `e2e mock: no fixture for ${method} ${path}` }, 501);
}

// Ended bundles, newest first: 12 mixed for Portal 2, 1 with no shop for Hades, none for Valheim,
// 2 Fanatical ones for every other game.
function pastBundles(appid: number) {
  const ended = (i: number) => new Date(Date.UTC(2025, 10 - i, 15, 12)).toISOString();
  if (appid === 620)
    return Array.from({ length: 12 }, (_, i) => ({
      id: 9000 + i,
      title: `Past Bundle ${i + 1}`,
      shop: i % 3 ? 'Fanatical' : 'Humble Bundle',
      url: `https://shop.example/past-${i + 1}`,
      expiry: ended(i),
    }));
  if (appid === 1145360) return [{ id: 9100, title: 'Old Mystery Bundle', shop: null, url: null, expiry: ended(4) }];
  if (appid === 892970) return [];
  return [0, 1].map((i) => ({
    id: 9200 + i,
    title: `Fanatical Past ${i + 1}`,
    shop: 'Fanatical',
    url: null,
    expiry: ended(i),
  }));
}

export async function mockApi(page: Page, { states = [] as string[] } = {}): Promise<void> {
  // Names the test in vite.config.js's proxy error log when an /api call escapes these routes.
  await page.context().setExtraHTTPHeaders({ 'x-e2e-test': encodeURIComponent(test.info().title) });
  await page.context().route(
    (url) => url.hostname !== 'localhost' && url.hostname !== '127.0.0.1',
    (route) => route.abort(),
  );
  await page.context().route('**/api/**', async (route) => {
    const req = route.request();
    const { delayMs, ...response } = respond(req.method(), new URL(req.url()), req.postData(), new Set(states));
    if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
    return route.fulfill(response);
  });
}

// Answers `url` as the mock would (under `states`), its body changed by `edit`.
export const patchReply = (
  page: Page,
  url: string | RegExp,
  edit: (body: string, req: Request) => string,
  states: string[] = [],
) =>
  page.route(url, (route) => {
    const req = route.request();
    const reply = respond(req.method(), new URL(req.url()), req.postData(), new Set(states));
    return route.fulfill({ ...reply, body: edit(reply.body, req) });
  });

// The same for a JSON body, which `edit` changes in place.
export const patchJson = (
  page: Page,
  url: string | RegExp,
  edit: (body: any, req: Request) => void,
  states: string[] = [],
) =>
  patchReply(
    page,
    url,
    (text, req) => {
      const body = JSON.parse(text);
      edit(body, req);
      return JSON.stringify(body);
    },
    states,
  );

// A `patchJson` edit for /api/common-games: 10 h on every game, enough for the account to have a taste profile.
export function playTenHoursEach(body: { playtime: Record<string, Record<string, number>> }) {
  for (const perPlayer of Object.values(body.playtime)) for (const id of Object.keys(perPlayer)) perPlayer[id] = 600;
}

// The details stream as the mock sends it, one game's event overwritten by `patch`.
export const patchStreamEvent = (page: Page, appid: number, patch: object) =>
  patchReply(page, '**/api/game-details/stream', (body) =>
    body
      .split('\n\n')
      .map((line) => {
        const event = line.startsWith('data: ') && JSON.parse(line.slice(6));
        return event?.appid === appid ? `data: ${JSON.stringify({ ...event, ...patch })}` : line;
      })
      .join('\n\n'),
  );

// What to fulfill an image's route with: a plain picture of that size.
export const svgImage = (width: number, height: number, fill = '#456') => ({
  contentType: 'image/svg+xml',
  body: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${fill}"/></svg>`,
});
