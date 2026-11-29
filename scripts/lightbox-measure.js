'use strict';

// Measures how the lightbox steps under fast input: production build, `big-library,cdn-media` mock, Steam's CDN
// answered locally (HTTP/2, sized JPEGs) and throttled by Chromium. On demand only, like perf-measure.js.
//   node scripts/lightbox-measure.js [--runs=N] [--profile=phone|desktop] [--no-build]
// Prints each scenario's metrics (median over runs) and records them in .git/dev-metrics/lightbox.jsonl.

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const http2 = require('node:http2');
const os = require('node:os');
const path = require('node:path');
const { portOf } = require('./ports');
const { claimPort } = require('./e2e');
const { record, history } = require('./dev-metrics');
const { startPreview, alicePrefs } = require('./perf-measure');

const ROOT = path.join(__dirname, '..');
const CACHE = path.join(ROOT, 'node_modules/.cache/lightbox-measure');
// The mock's screenshots, and the big library's banners (Steam's newer asset host).
const CDN_HOSTS = ['cdn.akamai.steamstatic.com', 'shared.akamai.steamstatic.com'];
const START_GAME = 1145360; // Hades: Alice's, in the big library's list

const PROFILES = {
  // The code backlog's phone profile (perf-measure.js).
  phone: {
    context: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
    cpu: 4,
    network: { offline: false, latency: 150, downloadThroughput: 200_000, uploadThroughput: 93_750 },
  },
  desktop: {
    context: { viewport: { width: 1440, height: 900 } },
    cpu: 1,
    network: { offline: false, latency: 40, downloadThroughput: 1_250_000, uploadThroughput: 250_000 },
  },
};

// Byte sizes near the medians of Steam's own (five games, 2026-11-29: full 250–990 KB, thumbnail 46–163 KB).
const IMAGES = {
  full: { w: 1920, h: 1080, bytes: 350_000 },
  thumb: { w: 600, h: 338, bytes: 75_000 },
  header: { w: 460, h: 215, bytes: 30_000 },
  capsule: { w: 231, h: 87, bytes: 10_000 },
};
const kindOf = (url) =>
  url.includes('.1920x1080.')
    ? 'full'
    : url.includes('.600x338.')
      ? 'thumb'
      : url.endsWith('/header.jpg')
        ? 'header'
        : url.includes('/capsule_')
          ? 'capsule'
          : null;

// Fast taps within a game, fast taps between games, a held key between games (keyboard repeat ~30/s).
const SCENARIOS = [
  { name: 'taps-x', key: 'ArrowRight', steps: 5, everyMs: 150 }, // s1 → s6, short of the Cover
  { name: 'taps-y', key: 'ArrowDown', steps: 8, everyMs: 250 },
  { name: 'held-y', key: 'ArrowDown', steps: 30, everyMs: 33, held: true },
];
const SETTLE_DEADLINE_MS = 20_000;
const SHARP_STABLE_MS = 500;

const METRICS = {
  shownPct: '% of steps showing their own picture (thumb or full) before the next step',
  meaningfulMs: 'median, step → its own picture first shown (steps that got one)',
  landMeaningfulMs: 'last step → its picture first shown',
  landSharpMs: 'last step → its full image shown',
  blankFrames: 'frames showing nothing (no layer at ≥ 50% opacity)',
  staleFrames: "frames showing another item's picture",
  dimFrames: 'frames whose layers cover under 90% of the black behind (a crossfade dipping, a fade restarting)',
  changesPerStep: 'changes of the picture seen, per step (1 is ideal; a thumb then full on landing adds one)',
  sizeJumps: 'thumb → full switches whose drawn box changed size (> 2 px)',
  droppedFrames: 'frames over 25 ms, counted in 16.7 ms frames missed',
  fullStarted: 'full images requested',
  fullCancelled: 'full images cancelled',
  imageKB: 'image KB received (finished or cut)',
};

// Self-signed, trusted through its key's hash (an untrusted certificate disables Chromium's HTTP cache).
function certificate() {
  fs.mkdirSync(CACHE, { recursive: true });
  const key = path.join(CACHE, 'key.pem');
  const cert = path.join(CACHE, 'cert.pem');
  if (!fs.existsSync(cert)) {
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'ec',
        '-pkeyopt',
        'ec_paramgen_curve:prime256v1',
        '-nodes',
        '-days',
        '3650',
        '-subj',
        `/CN=${CDN_HOSTS[0]}`,
        '-addext',
        `subjectAltName=${CDN_HOSTS.map((h) => `DNS:${h}`).join(',')}`,
        '-keyout',
        key,
        '-out',
        cert,
      ],
      { stdio: 'ignore' },
    );
  }
  const der = execFileSync('openssl', ['x509', '-in', cert, '-pubkey', '-noout']);
  const spkiDer = execFileSync('openssl', ['pkey', '-pubin', '-outform', 'der'], { input: der });
  const spki = require('node:crypto').createHash('sha256').update(spkiDer).digest('base64');
  return { key: fs.readFileSync(key), cert: fs.readFileSync(cert), spki };
}

// JPEGs of each kind, encoded by Chromium from noise over a gradient, the quality searched to land near the target size.
async function makeImages(browser) {
  const file = path.join(CACHE, 'images.json');
  if (fs.existsSync(file)) {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (Object.keys(IMAGES).every((k) => saved[k]))
      return Object.fromEntries(Object.entries(saved).map(([k, b64]) => [k, Buffer.from(b64, 'base64')]));
  }
  const page = await browser.newPage();
  const out = {};
  for (const [kind, { w, h, bytes }] of Object.entries(IMAGES)) {
    const b64 = await page.evaluate(
      async ({ w, h, bytes }) => {
        const c = new OffscreenCanvas(w, h);
        const g = c.getContext('2d');
        const grad = g.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, '#345');
        grad.addColorStop(1, '#c84');
        g.fillStyle = grad;
        g.fillRect(0, 0, w, h);
        const px = g.getImageData(0, 0, w, h);
        let seed = 1;
        for (let i = 0; i < px.data.length; i += 4) {
          seed = (seed * 16807) % 2147483647;
          const n = (seed % 48) - 24;
          px.data[i] += n;
          px.data[i + 1] += n;
          px.data[i + 2] += n;
        }
        g.putImageData(px, 0, 0);
        let lo = 0.05,
          hi = 1,
          best;
        for (let k = 0; k < 10; k++) {
          const q = (lo + hi) / 2;
          best = await c.convertToBlob({ type: 'image/jpeg', quality: q });
          if (best.size > bytes) hi = q;
          else lo = q;
        }
        const buf = new Uint8Array(await best.arrayBuffer());
        let s = '';
        for (const b of buf) s += String.fromCharCode(b);
        return btoa(s);
      },
      { w, h, bytes },
    );
    out[kind] = Buffer.from(b64, 'base64');
  }
  await page.close();
  fs.writeFileSync(
    file,
    JSON.stringify(Object.fromEntries(Object.entries(out).map(([k, b]) => [k, b.toString('base64')]))),
  );
  return out;
}

function startCdn(tls, images) {
  const server = http2.createSecureServer({ key: tls.key, cert: tls.cert, allowHTTP1: true }, (req, res) => {
    const kind = kindOf(req.url ?? '');
    if (!kind) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      'content-type': 'image/jpeg',
      'cache-control': 'public, max-age=31536000',
      'access-control-allow-origin': '*',
    });
    res.end(images[kind]);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// In the page: one sample per frame of what the viewer sees, and each step's key time.
function recorder() {
  const rec = { frames: [], keys: [], running: true };
  window.__lbRec = rec;
  addEventListener('keydown', () => rec.running && rec.keys.push(performance.now()), { capture: true });
  const lb = document.getElementById('screenshot-lightbox');
  const img = lb.querySelector('.lb-img');
  // An <img> whose new src isn't in yet keeps painting the old picture.
  let painted = img.complete && img.naturalWidth ? img.currentSrc : '';
  const frame = (t) => {
    if (!rec.running) return;
    if (img.complete && img.naturalWidth) painted = img.currentSrc;
    else if (!img.getAttribute('src')) painted = '';
    // Bottom to top, as painted: the picture and its ghosts are positioned siblings, stacked in document order.
    const layers = [];
    for (const el of lb.querySelectorAll('.lb-img, .lb-ghost')) {
      if (el === img) {
        if (getComputedStyle(img).display === 'none' || !painted) continue;
        const r = img.getBoundingClientRect();
        layers.push({ src: painted, op: Number(getComputedStyle(img).opacity), w: Math.round(r.width) });
      } else if (el.complete && el.naturalWidth) {
        layers.push({ src: el.currentSrc, op: Number(getComputedStyle(el).opacity), ghost: true });
      }
    }
    const q = new URLSearchParams(location.search);
    rec.frames.push({
      t,
      game: q.get('game'),
      shot: q.get('shot'),
      src: img.getAttribute('src'),
      cls: img.className,
      iop: img.style.opacity,
      layers,
    });
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

// What the viewer sees in one frame, against the item the URL names: the topmost layer at half opacity or more; `op`,
// how much of the picture covers the black behind (two layers at 50 % cover 75 %).
function classify(f) {
  const op = 1 - f.layers.reduce((through, l) => through * (1 - l.op), 1);
  const top = f.layers.findLast((l) => l.op >= 0.5);
  if (!top) return { cat: 'blank', key: 'blank', op };
  const own = f.shot === 'banner' ? `/apps/${f.game}/header.jpg` : `/apps/${f.game}/ss_${f.shot?.slice(1)}.`;
  const mine = top.src.includes(own);
  const sharp = mine && (f.shot === 'banner' || top.src.includes('.1920x1080.'));
  return { cat: !mine ? 'stale' : sharp ? 'full' : 'thumb', key: top.src, op, w: top.ghost ? null : top.w };
}

const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

function analyse(rec, net) {
  const { frames, keys } = rec;
  const first = keys[0];
  const fs_ = frames.filter((f) => f.t >= first).map((f) => ({ ...f, ...classify(f) }));
  const steps = keys.map((t, i) => {
    const end = keys[i + 1] ?? Infinity;
    // A frame stamped at t was produced after a key at t: from the next frame on.
    const within = fs_.filter((f) => f.t > t && f.t <= end);
    const shown = within.find((f) => f.cat === 'thumb' || f.cat === 'full');
    const sharp = within.find((f) => f.cat === 'full');
    return { shownMs: shown ? shown.t - t : null, sharpMs: sharp ? sharp.t - t : null };
  });
  const last = steps.at(-1);
  let changes = 0,
    sizeJumps = 0,
    dropped = 0,
    thumbW = null;
  for (let i = 1; i < fs_.length; i++) {
    const a = fs_[i - 1],
      b = fs_[i];
    if (a.key !== b.key) changes++;
    if (b.cat === 'thumb' && b.w) thumbW = b.w;
    if (a.cat === 'thumb' && b.cat === 'full' && thumbW && b.w && Math.abs(b.w - thumbW) > 2) sizeJumps++;
    const gap = b.t - a.t;
    if (gap > 25) dropped += Math.round(gap / 16.7) - 1;
  }
  const burst = steps.slice(0, -1);
  return {
    shownPct: burst.length ? (100 * burst.filter((s) => s.shownMs !== null).length) / burst.length : 100,
    meaningfulMs: median(steps.map((s) => s.shownMs).filter((x) => x !== null)),
    landMeaningfulMs: last.shownMs,
    landSharpMs: last.sharpMs,
    blankFrames: fs_.filter((f) => f.cat === 'blank').length,
    staleFrames: fs_.filter((f) => f.cat === 'stale').length,
    dimFrames: fs_.filter((f) => f.op < 0.9).length,
    changesPerStep: changes / keys.length,
    sizeJumps,
    droppedFrames: dropped,
    fullStarted: net.fullStarted,
    fullCancelled: net.fullCancelled,
    imageKB: net.bytes / 1024,
  };
}

// CDN image requests seen by the browser: started, cancelled, bytes received.
function watchNetwork(cdp) {
  const reqs = new Map();
  const net = { fullStarted: 0, fullCancelled: 0, bytes: 0 };
  const log = []; // LB_DUMP: each request's span, in CDP seconds
  cdp.on('Network.requestWillBeSent', (e) => {
    const url = e.request.url;
    if (!CDN_HOSTS.some((h) => url.includes(h))) return;
    const kind = kindOf(url);
    const r = {
      kind,
      received: 0,
      url: url.replace(/.*\/apps\//, ''),
      start: e.timestamp,
      prio: e.request.initialPriority,
      // Where it was asked for: the lightbox, the panel or the list behind (minified, so file:line:col).
      from: [e.initiator.type, e.initiator.url?.split('/').pop(), ...(e.initiator.stack?.callFrames ?? [])]
        .slice(0, 4)
        .map((f) => (typeof f === 'object' ? `${f.url.split('/').pop()}:${f.lineNumber}:${f.columnNumber}` : f))
        .join(' < '),
    };
    reqs.set(e.requestId, r);
    log.push(r);
    if (kind === 'full') net.fullStarted++;
  });
  cdp.on('Network.dataReceived', (e) => {
    const r = reqs.get(e.requestId);
    if (r) r.received += e.encodedDataLength || e.dataLength;
  });
  cdp.on('Network.loadingFinished', (e) => {
    const r = reqs.get(e.requestId);
    if (!r) return;
    net.bytes += Math.max(r.received, e.encodedDataLength);
    r.end = e.timestamp;
    reqs.delete(e.requestId);
  });
  cdp.on('Network.loadingFailed', (e) => {
    const r = reqs.get(e.requestId);
    if (!r) return;
    net.bytes += r.received;
    if (e.canceled && r.kind === 'full') net.fullCancelled++;
    r.end = e.timestamp;
    r.canceled = e.canceled;
    reqs.delete(e.requestId);
  });
  return {
    reset: () => (Object.assign(net, { fullStarted: 0, fullCancelled: 0, bytes: 0 }), (log.length = 0)),
    snapshot: () => ({ ...net }),
    log: () => [...log],
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Until the item the URL names shows its full image steadily, or the deadline.
async function settle(page) {
  await page.waitForFunction(
    (stable) => {
      const img = document.querySelector('#screenshot-lightbox .lb-img');
      const q = new URLSearchParams(location.search);
      const own =
        q.get('shot') === 'banner'
          ? `/apps/${q.get('game')}/header.jpg`
          : `/apps/${q.get('game')}/ss_${q.get('shot')?.slice(1)}.1920x1080.`;
      const ok =
        img.complete &&
        img.naturalWidth &&
        img.currentSrc.includes(own) &&
        Number(getComputedStyle(img).opacity) > 0.99 &&
        !document.querySelector('#screenshot-lightbox .lb-ghost');
      const s = (window.__settle ??= { since: 0 });
      if (!ok) s.since = 0;
      else if (!s.since) s.since = performance.now();
      return ok && performance.now() - s.since >= stable;
    },
    SHARP_STABLE_MS,
    { timeout: SETTLE_DEADLINE_MS, polling: 'raf' },
  );
  await page.evaluate(() => delete window.__settle);
}

async function runScenario(page, net, sc) {
  await page.evaluate(recorder);
  net.reset();
  if (sc.held) {
    for (let i = 0; i < sc.steps; i++) {
      await page.keyboard.down(sc.key); // repeated: `repeat` is set, as a held key's
      await sleep(sc.everyMs);
    }
    await page.keyboard.up(sc.key);
  } else {
    for (let i = 0; i < sc.steps; i++) {
      await page.keyboard.press(sc.key);
      if (i < sc.steps - 1) await sleep(sc.everyMs);
    }
  }
  await settle(page).catch(() => {}); // an unsettled landing reads as a null landSharpMs
  const rec = await page.evaluate(() => {
    window.__lbRec.running = false;
    return window.__lbRec;
  });
  if (process.env.LB_DUMP)
    fs.writeFileSync(`${process.env.LB_DUMP}-${sc.name}.json`, JSON.stringify({ ...rec, net: net.log() }));
  return analyse(rec, net.snapshot());
}

async function measureRun(browser, base, profile) {
  const p = PROFILES[profile];
  const context = await browser.newContext(p.context);
  try {
    await context.addCookies([{ name: 'mock', value: 'big-library,cdn-media', url: base }]);
    await context.addInitScript((prefs) => {
      if (!sessionStorage.getItem('lb-seeded')) {
        localStorage.setItem('steam.isonoe.net:prefs', prefs);
        sessionStorage.setItem('lb-seeded', '1');
      }
    }, alicePrefs());
    const page = await context.newPage();
    if (process.env.LB_DUMP) page.on('console', (m) => m.text().startsWith('LBDEBUG') && console.log(m.text()));
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', p.network);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: p.cpu });
    const net = watchNetwork(cdp);
    await page.goto(`${base}/lists/owned?game=${START_GAME}&shot=s1`);
    await page.waitForFunction(() => performance.getEntriesByName('list:done').length, null, { timeout: 120_000 });
    await settle(page);
    await page.locator('#screenshot-lightbox .lb-surface').focus();
    const out = {};
    for (const sc of SCENARIOS) out[sc.name] = await runScenario(page, net, sc);
    return out;
  } finally {
    await context.close();
  }
}

const fmt = (n) => (n == null ? '—' : Number.isInteger(n) || Math.abs(n) >= 10 ? String(Math.round(n)) : n.toFixed(2));

function summarize(runs) {
  return Object.fromEntries(
    SCENARIOS.map(({ name }) => [
      name,
      Object.fromEntries(
        Object.keys(METRICS).map((k) => {
          const vals = runs.map((r) => r[name][k]);
          const nums = vals.filter((v) => v !== null);
          return [k, { median: median(nums), unsettled: vals.length - nums.length }];
        }),
      ),
    ]),
  );
}

function report(stats, previous) {
  const names = SCENARIOS.map((s) => s.name);
  const head = `${'metric'.padEnd(17)}${names.map((n) => n.padStart(16)).join('')}`;
  const lines = Object.keys(METRICS).map((k) => {
    const cells = names.map((n) => {
      const now = stats[n][k];
      const before = previous?.stats?.[n]?.[k]?.median;
      const cell = `${fmt(now.median)}${now.unsettled ? `(${now.unsettled}✗)` : ''}${before !== undefined ? ` ←${fmt(before)}` : ''}`;
      return cell.padStart(16);
    });
    return `${k.padEnd(17)}${cells.join('')}`;
  });
  return [head, ...lines];
}

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();

async function main() {
  const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
  const runs = Number(arg('runs') ?? 3);
  const profiles = arg('profile') ? [arg('profile')] : Object.keys(PROFILES);
  if (!(runs >= 1) || profiles.some((p) => !PROFILES[p]))
    throw new Error('usage: [--runs=N] [--profile=phone|desktop]');
  const started = Date.now();
  let claimed, stopPreview, cdn;
  const rows = [];
  try {
    claimed = await claimPort(portOf('perf'), { fixed: Boolean(process.env.PERF_PORT) });
    const { port } = claimed;
    const outDir = path.join(ROOT, 'node_modules/.cache/perf-dist', String(port));
    if (!process.argv.includes('--no-build') || !fs.existsSync(outDir)) {
      console.log('Building…');
      execFileSync('npx', ['vite', 'build', '--outDir', outDir, '--emptyOutDir'], {
        cwd: ROOT,
        stdio: ['ignore', 'ignore', 'inherit'],
      });
    }
    stopPreview = await startPreview(outDir, port);
    const base = `http://localhost:${port}`;
    const tls = certificate();
    const { chromium } = require('@playwright/test');
    let browser = await chromium.launch();
    const images = await makeImages(browser);
    await browser.close();
    cdn = await startCdn(tls, images);
    browser = await chromium.launch({
      args: [
        `--host-resolver-rules=${CDN_HOSTS.map((h) => `MAP ${h} 127.0.0.1:${cdn.address().port}`).join(', ')}, MAP * ~NOTFOUND, EXCLUDE localhost`,
        `--ignore-certificate-errors-spki-list=${tls.spki}`,
      ],
    });
    try {
      for (const profile of profiles) {
        const results = [];
        for (let i = 1; i <= runs; i++) {
          console.log(`${profile} run ${i}/${runs}…`);
          results.push(await measureRun(browser, base, profile));
        }
        rows.push({ profile, runs, stats: summarize(results) });
      }
    } finally {
      await browser.close();
    }
    const commit = git('rev-parse', '--short', 'HEAD');
    const dirty = git('status', '--porcelain') !== '';
    const load = os.loadavg()[0];
    const past = history('lightbox');
    for (const row of rows) {
      const previous = past.filter((r) => r.profile === row.profile && r.outcome === 'ok').at(-1);
      console.log(
        `\n${row.profile}, ${row.runs} runs, load ${load.toFixed(1)} (← last: ${previous?.commit ?? 'none'})`,
      );
      console.log(report(row.stats, previous).join('\n'));
      record('lightbox', { ...row, commit, dirty, loadavg: load, outcome: 'ok', durationMs: Date.now() - started });
    }
    console.log(
      `\n${Object.entries(METRICS)
        .map(([k, d]) => `${k}: ${d}`)
        .join('\n')}`,
    );
  } catch (err) {
    record('lightbox', { outcome: 'failed', error: err.message, durationMs: Date.now() - started });
    throw err;
  } finally {
    stopPreview?.();
    cdn?.close();
    if (claimed) fs.rmSync(claimed.file, { force: true });
  }
}

main().catch((err) => {
  console.error(err.stack);
  process.exit(1);
});
