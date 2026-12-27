// Shared document.title management. Two independent layers, composed here rather than by
// whichever caller happens to run last:
//
// - `setBaseTitle(label)` — the current route's own context (an account's Owned games, a bundle's
//   title, a user list's name, …). Called by each route (HomeRoute/ListRoute/BundlesBrowseRoute/
//   AboutRoute) as its own data resolves, and with `null` on unmount.
// - `setGameTitle(label)` — whether the shared side panel has a game open, and its name. Called
//   only from panel.tsx, the one place that already tracks this across every route.
//
// A game, when one is open, takes over the title entirely, else the loaded context, else the bare app name.
import { createEffect, onCleanup } from 'solid-js';

const APP_NAME = 'Playshelf';

let baseTitle: string | null = null;
let gameTitle: string | null = null;

function apply(): void {
  const label = gameTitle ?? baseTitle;
  document.title = label ? `${label} — ${APP_NAME}` : APP_NAME;
}

export function setBaseTitle(label: string | null): void {
  baseTitle = label;
  apply();
}

// A route's base title for as long as it's mounted.
export function useBaseTitle(label: () => string | null): void {
  createEffect(() => setBaseTitle(label()));
  onCleanup(() => setBaseTitle(null));
}

export function setGameTitle(label: string | null): void {
  gameTitle = label;
  apply();
}
