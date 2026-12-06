'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '../public/styles', file), 'utf8');
const base = read('base.css');
const vendor = read('vendor-data-table.css');

const tokensCss = read('tokens.css');
const rootBlock = tokensCss.match(/:root\s*{([^}]*)}/)[1];
const tokens = Object.fromEntries([...rootBlock.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/gi)].map((m) => [m[1], m[2]]));
// A token naming another (`--ring-color: var(--text)`).
const aliasOf = (name) => rootBlock.match(new RegExp(`--${name}:\\s*var\\(--([\\w-]+)\\);`))?.[1];
for (const [, name, to] of rootBlock.matchAll(/--([\w-]+):\s*var\(--([\w-]+)\);/g))
  if (tokens[to]) tokens[name] = tokens[to];

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
// color-mix(in srgb, a p%, b): a per-channel blend of the gamma-encoded values.
const mix = (a, p, b) => rgb(a).map((v, i) => Math.round((v * p + rgb(b)[i] * (100 - p)) / 100));
const luminance = (c) =>
  c
    .map((v) => v / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const asRgb = (c) => (typeof c === 'string' ? rgb(c) : c);

// The current row's tint, as vendor-data-table.css mixes it.
const currentPct = Number(
  vendor.match(/--color-background-info: color-mix\(in srgb, var\(--accent\) (\d+)%, var\(--bg\)\)/)[1],
);
const grounds = {
  bg: tokens.bg,
  surface: tokens.surface,
  'surface-2': tokens['surface-2'],
  'current row': mix(tokens.accent, currentPct, tokens.bg),
  // .dt-tr--selected's background.
  'selected row': tokens.line,
};

const below = (names, min) =>
  names.flatMap((name) =>
    Object.entries(grounds)
      .map(([ground, c]) => [name, ground, ratio(rgb(tokens[name]), asRgb(c))])
      .filter(([, , r]) => r < min)
      .map(([n, g, r]) => `--${n} on ${g}: ${r.toFixed(2)}`),
  );

test('palette: every token is a 6-digit hex in tokens.css', () => {
  for (const name of [
    'bg',
    'surface',
    'surface-2',
    'line',
    'line-control',
    'text',
    'text-body',
    'muted',
    'accent',
    'good',
    'warn',
    'bad',
  ])
    assert.match(tokens[name] ?? '', /^#[0-9a-f]{6}$/i, `--${name}`);
});

test('palette: text colours reach 4.5:1 on every ground', () => {
  assert.deepEqual(below(['text', 'text-body', 'muted', 'accent', 'good', 'warn', 'bad'], 4.5), []);
});

test("palette: a control's edge and the focus ring reach 3:1 on every ground", () => {
  assert.deepEqual(below(['line-control', 'ring-color'], 3), []);
});

test('palette: the primary button keeps --bg text at 4.5:1, hovered too', () => {
  assert.match(base, /\.btn-primary:hover[^{]*{[^}]*background: var\(--accent-hover\);/);
  assert.match(tokensCss, /--accent-hover: color-mix\(in srgb, var\(--accent\) 85%, #fff\);/);
  assert.ok(ratio(rgb(tokens.bg), rgb(tokens.accent)) >= 4.5);
  assert.ok(ratio(rgb(tokens.bg), mix(tokens.accent, 85, '#ffffff')) >= 4.5);
});

test("palette: the panel's tag-kind dots reach 3:1 on every ground", () => {
  assert.deepEqual(below(['kind-tag', 'kind-genre', 'kind-category', 'kind-devpub'], 3), []);
});

test('palette: each ProtonDB tier keeps white badge text at 4.5:1', () => {
  const tiers = ['borked', 'bronze', 'silver', 'gold', 'platinum', 'native'];
  const low = tiers.filter((t) => !(ratio(rgb(tokens[`tier-${t}`]), rgb(tokens['on-tier'])) >= 4.5));
  assert.deepEqual(low, []);
});

// A black scrim of alpha a over a ground, as the browser composites it.
const alphaOf = (name, css = tokensCss) => Number(css.match(new RegExp(`--${name}: rgb\\(0 0 0 / ([\\d.]+)\\)`))[1]);
const over = (a, ground) => rgb(ground).map((v) => Math.round(v * (1 - a)));

test("palette: text on glass reaches 4.5:1 over a pure-white picture, the TV's glass too", () => {
  const tv = alphaOf('glass-bg', fs.readFileSync(path.join(__dirname, '../public/presentation.css'), 'utf8'));
  for (const a of [alphaOf('glass-bg'), tv])
    assert.ok(ratio(rgb(tokens['on-media']), over(a, '#ffffff')) >= 4.5, `alpha ${a}`);
});

test("palette: the lightbox's focus ring reaches 3:1 on its halo over a white picture", () => {
  assert.ok(ratio(rgb(tokens['ring-on-media']), over(alphaOf(aliasOf('ring-halo')), '#ffffff')) >= 3);
});

test('palette: a hovered link reaches 4.5:1 on every ground', () => {
  assert.deepEqual(below(['text-strong'], 4.5), []);
});

// A tint over each ground: color-mix(in srgb, <colour> p%, transparent) composites as a p% blend.
const tintPct = (name) =>
  Number(tokensCss.match(new RegExp(`--${name}: color-mix\\(in srgb, var\\(--accent\\) (\\d+)%, transparent\\);`))[1]);
const onTint = (fg, tint, pct, min) =>
  Object.entries(grounds)
    .map(([ground, c]) => {
      const g = asRgb(c);
      const t = rgb(tokens[tint]).map((v, i) => Math.round((v * pct + g[i] * (100 - pct)) / 100));
      return [ground, ratio(rgb(tokens[fg]), t)];
    })
    .filter(([, r]) => r < min)
    .map(([g, r]) => `--${fg} on ${pct}% --${tint} over ${g}: ${r.toFixed(2)}`);

test("palette: a pressed filter's text and accent edge read on its tint, hovered too", () => {
  for (const name of ['pressed-tint', 'pressed-tint-hover']) {
    assert.deepEqual(onTint('text', 'accent', tintPct(name), 4.5), [], name);
    assert.deepEqual(onTint('accent', 'accent', tintPct(name), 3), [], name);
  }
});

test("palette: a status chip's text reads on its own 12% tint", () => {
  assert.match(
    read('components/chip.css'),
    /\.chip--status-owner,\s*\.chip--status-tier {[^}]*color-mix\(in srgb, currentColor 12%, transparent\)/,
  );
  for (const name of ['owned', 'wishlisted', 'accent']) assert.deepEqual(onTint(name, name, 12, 4.5), []);
});

test("palette: a label chip's text reads on its --line ground", () => {
  assert.match(
    read('components/chip.css'),
    /\.chip--label {[^}]*background: var\(--line\);[^}]*color: var\(--text-body\);/,
  );
  assert.ok(ratio(rgb(tokens['text-body']), rgb(tokens.line)) >= 4.5);
});

const presentationCss = fs.readFileSync(path.join(__dirname, '../public/presentation.css'), 'utf8');

test("palette: the on-media ring's halo is the lightbox's, the panel's and the TV's", () => {
  for (const [file, css] of [
    ['lightbox.css', read('components/lightbox.css')],
    ['icon-button.css', read('components/icon-button.css')],
    ['presentation.css', presentationCss],
  ])
    assert.match(css, /box-shadow: var\(--ring-halo-shadow\);/, file);
});

test('presentation.css sets only custom properties tokens.css defines', () => {
  const defined = new Set([...rootBlock.matchAll(/(--[\w-]+):/g)].map((m) => m[1]));
  const set = [...presentationCss.matchAll(/(?:^|[;{])\s*(--[\w-]+)\s*:/gm)].map((m) => m[1]);
  assert.ok(set.length > 0);
  assert.deepEqual(
    set.filter((p) => !defined.has(p)),
    [],
  );
});
