'use strict';

// A Vite plugin (vite.config.js): on a page of the table's route, index.html preloads that route's chunks beside main.js,
// which would otherwise ask for them only once run (docs/dev/architecture.md). Inline, so `vite preview` serves it too.
// First in the head: a stylesheet still loading blocks the scripts after it.

const LIST_ROUTE = /\/public\/ListRoute\.tsx$/;
// AppRoot.tsx's paths for ListRoute (the test checks they agree): neither /lists/compare nor /lists/:listId/rank.
const LIST_PATHS = /^\/(?:lists\/(?!compare\/?$)(?:bundle\/)?[^/]+|game(?:\/\d+)?)\/?$/i;

// The files `entry` loads statically, itself included.
function staticFiles(bundle, entry) {
  const files = new Set();
  const add = (file) => {
    if (files.has(file) || !bundle[file]) return;
    files.add(file);
    bundle[file].imports.forEach(add);
  };
  add(entry.fileName);
  return files;
}

function listRoutePreload(bundle) {
  const chunks = Object.values(bundle).filter((c) => c.type === 'chunk');
  const route = chunks.find((c) => LIST_ROUTE.test(c.facadeModuleId?.replaceAll('\\', '/') ?? ''));
  const main = chunks.find((c) => c.isEntry && c.name === 'main');
  if (!route || !main) throw new Error('list-route-preload: no ListRoute or main chunk in the build');
  const already = staticFiles(bundle, main);
  const hrefs = [...staticFiles(bundle, route)].filter((file) => !already.has(file)).map((file) => `/${file}`);
  return `if(${LIST_PATHS}.test(location.pathname))for(const h of ${JSON.stringify(hrefs)}){const l=document.createElement('link');l.rel='modulepreload';l.crossOrigin='';l.href=h;document.head.append(l)}`;
}

const listRoutePreloadPlugin = {
  name: 'list-route-preload',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler: (html, { bundle, filename }) =>
      filename.endsWith('index.html')
        ? [{ tag: 'script', children: listRoutePreload(bundle), injectTo: 'head-prepend' }]
        : [],
  },
};

module.exports = { listRoutePreload, listRoutePreloadPlugin };
