'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PUBLIC = path.join(__dirname, '../public');
const sheets = [
  'style.css',
  'presentation.css',
  ...fs
    .readdirSync(path.join(PUBLIC, 'styles'), { recursive: true })
    .filter((f) => f.endsWith('.css'))
    .map((f) => path.join('styles', f)),
].map((file) => ({ file, css: fs.readFileSync(path.join(PUBLIC, file), 'utf8') }));
const matches = (re) =>
  sheets.flatMap(({ file, css }) =>
    [...css.matchAll(re)].map((m) => ({ m, at: `${file}:${css.slice(0, m.index).split('\n').length}` })),
  );

test('styles: text sizes come from the --fs-* scale (px only for icon glyphs, 22px and up)', () => {
  const stray = matches(/font-size:\s*([\d.]+)px/g)
    .filter(({ m }) => Number(m[1]) < 22)
    .map(({ m, at }) => `${at}: ${m[1]}px`);
  assert.deepEqual(stray, []);
});

test('styles: weights are 400 or 600', () => {
  const stray = matches(/font-weight:\s*([^;]+);/g)
    .filter(({ m }) => !['400', '600', 'inherit'].includes(m[1].trim()))
    .map(({ m, at }) => `${at}: ${m[1]}`);
  assert.deepEqual(stray, []);
});

test('styles: keyframes move only opacity and transform (ui-guidelines.md, Motion)', () => {
  const MOVING = new Set(['opacity', 'transform', 'translate', 'scale', 'rotate']);
  const stray = matches(/@keyframes\s+([\w-]+)\s*{/g).flatMap(({ m, at }) => {
    const css = sheets.find(({ file }) => at.startsWith(`${file}:`)).css;
    let depth = 1;
    let i = m.index + m[0].length;
    for (; depth && i < css.length; i++) depth += css[i] === '{' ? 1 : css[i] === '}' ? -1 : 0;
    const body = css.slice(m.index + m[0].length, i);
    return [...body.matchAll(/([\w-]+)\s*:/g)].filter((p) => !MOVING.has(p[1])).map((p) => `${at} ${m[1]}: ${p[1]}`);
  });
  assert.deepEqual(stray, []);
});

// Colours come from tokens.css; presentation.css may override a token for the TV. A mask's alpha is not a colour.
const COLOUR =
  /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\((?!from )|(?<![\w-])(?:white|black|red|green|blue|gray|grey|silver|gold|orange|yellow|purple|pink)\b/gi;
const uncomment = (css) => css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));

test('styles: colours come from tokens.css (presentation.css may override a token)', () => {
  const stray = sheets
    .filter(({ file }) => file !== path.join('styles', 'tokens.css'))
    .flatMap(({ file, css }) =>
      [...uncomment(css).matchAll(/([\w-]+)\s*:([^;{}]*)[;}]/g)]
        .filter(([, prop]) => !/^(-webkit-)?mask(-image)?$/.test(prop))
        .filter(([, prop]) => !(file === 'presentation.css' && prop.startsWith('--')))
        // The shop chip's hashed hue. Remove once U177 gives shops token hues.
        .filter(([decl]) => !decl.includes('hsl(var(--shop-hue)'))
        .flatMap((m) =>
          [...m[2].matchAll(COLOUR)].map(
            (c) => `${file}:${css.slice(0, m.index).split('\n').length}: ${m[1]}: ${c[0]}`,
          ),
        ),
    );
  assert.deepEqual(stray, []);
});

// The spacing and radius scales (tokens.css); 0 and 1–3px strokes are exempt, a deliberate
// exception ends its line with `/* off-scale: <why> */`. The TV (presentation.css) keeps its own em scale.
const SPACING = new Set([0, 1, 2, 3, 4, 6, 8, 12, 16, 20, 24, 32, 40]);
const RADII = new Set([0, 1, 2, 3, 4, 8, 12, 999]);
const offScale = (sheet, propRe, allowed) => {
  const lines = sheet.css.split('\n');
  const lineAt = (index) => sheet.css.slice(0, index).split('\n').length;
  return [...uncomment(sheet.css).matchAll(propRe)]
    .filter((m) => !/\/\*\s*off-scale:\s*\S/.test(lines[lineAt(m.index + m[0].length) - 1]))
    .flatMap((m) =>
      [...m[2].matchAll(/(-?\d*\.?\d+)px\b/g)]
        .filter(([, n]) => !allowed.has(Math.abs(Number(n))))
        .map(([px]) => `${sheet.file}:${lineAt(m.index + m[0].indexOf(m[1]))}: ${m[1]}: ${px}`),
    );
};
const SPACING_PROP =
  /(?:^|[;{\s])((?:padding|margin|inset)(?:-[a-z-]+)?|(?:row-|column-)?gap|top|left|right|bottom)\s*:([^;{}]*)/g;
const RADIUS_PROP = /(?:^|[;{\s])(border(?:-[a-z]+)*-radius)\s*:([^;{}]*)/g;
const appSheets = (list) =>
  list.filter(({ file }) => file !== 'presentation.css' && file !== path.join('styles', 'vendor-data-table.css'));

test('styles: spacing and radii stay on their scales (off-scale: needs a trailing comment)', () => {
  const stray = appSheets(sheets).flatMap((s) => [
    ...offScale(s, SPACING_PROP, SPACING),
    ...offScale(s, RADIUS_PROP, RADII),
  ]);
  assert.deepEqual(stray, []);
});

test('styles: the spacing and radius rule passes auto, %, calc(-1 * var()), strokes and an off-scale comment', () => {
  const check = (css) => [
    ...offScale({ file: 't.css', css }, SPACING_PROP, SPACING),
    ...offScale({ file: 't.css', css }, RADIUS_PROP, RADII),
  ];
  assert.deepEqual(
    check('.a { margin: 0 auto; padding: 3px 8px; top: 50%; left: calc(-1 * var(--space-4)); border-radius: 50%; }'),
    [],
  );
  assert.deepEqual(check('.a { gap: 5px; border-radius: 6px; }'), ['t.css:1: gap: 5px', 't.css:1: border-radius: 6px']);
  assert.deepEqual(check('.a { border-top: 5px solid; }'), []);
  assert.deepEqual(check('.a {\n  bottom: 60px; /* off-scale: clears the fixed bar */\n}'), []);
  assert.deepEqual(check('.a {\n  padding: max(\n    4px,\n    14px\n  );\n}'), ['t.css:2: padding: 14px']);
});

test('styles: every --space-*/--radius-* used is defined in tokens.css', () => {
  const tokens = sheets.find(({ file }) => file === path.join('styles', 'tokens.css')).css;
  const stray = matches(/var\((--(?:space|radius)-[\w-]+)/g)
    .filter(({ m }) => !new RegExp(`${m[1]}\\s*:`).test(tokens))
    .map(({ m, at }) => `${at}: ${m[1]}`);
  assert.deepEqual(stray, []);
});

test('presentation.css overrides only custom properties tokens.css defines', () => {
  const tokens = sheets.find(({ file }) => file === path.join('styles', 'tokens.css')).css;
  const pres = sheets.find(({ file }) => file === 'presentation.css').css;
  const stray = [...uncomment(pres).matchAll(/(?:^|[;{\s])(--[\w-]+)\s*:/g)]
    .map((m) => m[1])
    .filter((name) => !new RegExp(`(?:^|[;{\\s])${name}\\s*:`).test(uncomment(tokens)));
  assert.deepEqual(stray, []);
});

// A colour computed from data (artTint.ts's oklch(${…})) is not a literal.
test('scripts: no colour literal in a string (tokens via CSS or var())', () => {
  const files = fs
    .readdirSync(PUBLIC, { recursive: true })
    .filter((f) => /\.tsx?$/.test(f) && !f.startsWith('vendor'))
    .map((f) => ({ file: f, src: fs.readFileSync(path.join(PUBLIC, f), 'utf8') }));
  const stray = files.flatMap(({ file, src }) =>
    [...src.matchAll(/(['"`])((?:(?!\1)[^\\\n]|\\.)*)\1/g)].flatMap((s) =>
      [...s[2].matchAll(/#[0-9a-f]{3,8}(?![\w-])|\b(?:rgba?|hsla?|oklch)\((?!\$\{)/gi)].map(
        (c) => `${file}:${src.slice(0, s.index).split('\n').length}: ${c[0]}`,
      ),
    ),
  );
  assert.deepEqual(stray, []);
});
