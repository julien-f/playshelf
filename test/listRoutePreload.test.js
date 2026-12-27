'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { listRoutePreload, listRoutePreloadPlugin } = require('../scripts/list-route-preload');

const chunk = (fileName, imports = [], extra = {}) => ({ type: 'chunk', fileName, imports, ...extra });
const bundleOf = (...chunks) => Object.fromEntries(chunks.map((c) => [c.fileName, c]));
const main = chunk('assets/main-1.js', ['assets/shared-1.js'], { isEntry: true, name: 'main' });
const route = chunk('assets/ListRoute-1.js', ['assets/shared-1.js', 'assets/table-1.js', 'assets/main-1.js'], {
  facadeModuleId: '/repo/public/ListRoute.tsx',
});
const bundle = bundleOf(
  main,
  route,
  chunk('assets/shared-1.js'),
  chunk('assets/table-1.js', ['assets/deep-1.js']),
  chunk('assets/deep-1.js', ['assets/table-1.js']),
  chunk('assets/SearchRoute-1.js'),
);

// What the script preloads on `pathname`.
function preloaded(pathname) {
  const links = [];
  const document = { createElement: () => ({}), head: { append: (link) => links.push(link) } };
  new Function('location', 'document', listRoutePreload(bundle))({ pathname }, document);
  return links;
}

test('list-route-preload: preloads what the route loads and main does not, transitively', () => {
  assert.deepEqual(
    preloaded('/lists/owned'),
    ['ListRoute', 'table', 'deep'].map((name) => ({
      rel: 'modulepreload',
      crossOrigin: '',
      href: `/assets/${name}-1.js`,
    })),
  );
});

test("list-route-preload: on ListRoute's paths in AppRoot.tsx, and no other", () => {
  const appRoot = fs.readFileSync(path.join(__dirname, '../public/AppRoot.tsx'), 'utf8');
  const routes = [...appRoot.matchAll(/<Route\s+path="([^"]+)"[^>]*?component=\{(\w+)\}/g)];
  assert.equal(routes.length, appRoot.match(/<Route\s/g).length, 'every route read');
  for (const [, pattern, component] of routes) {
    const url = pattern.replace(':bundleId', '12').replace(':listId', 'k3x-9').replace('*', 'nope');
    const urls = url.includes('/:appid?') ? [url.replace('/:appid?', ''), url.replace(':appid?', '620')] : [url];
    for (const u of urls) assert.equal(preloaded(u).length > 0, component === 'ListRoute', u);
  }
});

test('list-route-preload: fails the build when the route or main chunk is gone, and leaves present.html alone', () => {
  assert.throws(() => listRoutePreload(bundleOf(main)), /no ListRoute or main chunk/);
  assert.throws(() => listRoutePreload(bundleOf(route)), /no ListRoute or main chunk/);
  const { handler } = listRoutePreloadPlugin.transformIndexHtml;
  assert.deepEqual(handler('', { bundle, filename: '/repo/public/present.html' }), []);
});
