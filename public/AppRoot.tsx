// SPA entry point — mounts @solidjs/router's <Router> (with AppShell as its persistent `root`,
// see AppShell.tsx) into #app (see docs/dev/frontend.md).
//
// Route order matters: /lists/owned, /lists/wishlist, /lists/compare, /lists/shared and
// /lists/bundle/:bundleId are registered before the generic /lists/:listId — @solidjs/router
// ranks routes by segment specificity (a
// static segment always outranks a dynamic `:param` at the same position) regardless of
// declaration order, so this isn't strictly load-bearing the way a first-match-wins router would
// need it to be, but the explicit ordering documents the intent and costs nothing to keep.
// Their names aren't user list ids (FIXED_LISTS): a new one goes there and in server.js's copy.
//
// /game/:appid? (note the optional param) is the "Recently Looked Up" system list's own
// address, not a separate standalone-lookup page: ListRoute renders it as kind 'recent' the same way
// it renders /lists/owned etc., just with `params.appid` acting as an initial focus rather than
// nothing. `/game` bare (no id) is the plain "browse recents" entry point Home links to.
import { lazy } from 'solid-js';
import { render } from 'solid-js/web';
import { Router, Route } from '@solidjs/router';
import { AppShell } from './AppShell.tsx';
import HomeRoute from './HomeRoute.tsx';
import CompareRoute from './CompareRoute.tsx';
import AboutRoute from './AboutRoute.tsx';
import NotFoundRoute from './NotFoundRoute.tsx';
import { startEarlyList } from './earlyList.ts';
import { currentAddress } from './urlState.ts';

// The table routes carry the data-table library and the column definitions, about half the app:
// loaded on first use, so Home and About don't wait for them.
const RankRoute = lazy(() => import('./RankRoute.tsx'));
// Ready with the list it opens from: a key pressed while it loaded (Esc, an answer) would be lost.
const ListRoute = lazy(async () => {
  const [route] = await Promise.all([import('./ListRoute.tsx'), RankRoute.preload()]);
  return route;
});
const BundlesBrowseRoute = lazy(() => import('./BundlesBrowseRoute.tsx'));
const SearchRoute = lazy(() => import('./SearchRoute.tsx'));

// A malformed id or a fixed list's name falls through to Page not found; params keep their typed case.
const FIXED_LISTS = [
  'owned',
  'wishlist',
  'compare',
  'shared',
  'developer',
  'publisher',
  'game-pass',
  'notes',
  'bundle',
];
const numericId = /^\d+$/;
const listIdFilter = { listId: (id: string) => !FIXED_LISTS.includes(id.toLowerCase()) };

startEarlyList(currentAddress());

render(
  () => (
    <Router root={AppShell}>
      <Route path="/" component={HomeRoute} />
      <Route path="/lists/owned" component={ListRoute} info={{ kind: 'owned' }} />
      <Route path="/lists/wishlist" component={ListRoute} info={{ kind: 'wishlist' }} />
      <Route path="/lists/compare" component={CompareRoute} />
      <Route path="/lists/shared" component={ListRoute} info={{ kind: 'shared' }} />
      <Route path="/lists/developer" component={ListRoute} info={{ kind: 'creator', role: 'developer' }} />
      <Route path="/lists/publisher" component={ListRoute} info={{ kind: 'creator', role: 'publisher' }} />
      <Route path="/lists/game-pass" component={ListRoute} info={{ kind: 'game-pass' }} />
      <Route path="/lists/notes" component={ListRoute} info={{ kind: 'notes' }} />
      <Route
        path="/lists/bundle/:bundleId"
        matchFilters={{ bundleId: numericId }}
        component={ListRoute}
        info={{ kind: 'bundle' }}
      />
      <Route path="/lists/:listId" matchFilters={listIdFilter} component={ListRoute} info={{ kind: 'user' }} />
      <Route path="/lists/:listId/rank" matchFilters={listIdFilter} component={RankRoute} />
      <Route path="/bundles" component={BundlesBrowseRoute} />
      <Route path="/search" component={SearchRoute} />
      <Route path="/game/:appid?" matchFilters={{ appid: numericId }} component={ListRoute} info={{ kind: 'recent' }} />
      <Route path="/about" component={AboutRoute} />
      <Route path="*" component={NotFoundRoute} />
    </Router>
  ),
  document.getElementById('app')!,
);
