// "Is this game owned/wishlisted by whichever account is currently loaded" — used by panel.tsx
// (the ownership badge under a game's title, which links back to /lists/owned or
// /lists/wishlist) and gameSearch.ts (a small owned/wishlisted marker on each dropdown result),
// so both show the same status regardless of which route/list opened the game (see
// docs/dev/lists-and-accounts.md — this was one of the "genuine follow-up polish" items left
// open when the redesign first went functionally complete).
//
// Keyed off `currentAccount` (accountsStore.ts), not `myAccount` — this used to be the other way
// around (a badge answering "do *I* own this" no matter which account's list was on screen), but
// that made the panel's own "In library"/"On wishlist" badge unlinkable to anything: `myAccount`
// and `currentAccount` can be two different accounts entirely (e.g. checking a friend's
// wishlist), so a badge based on `myAccount` had no single correct `/lists/owned`/
// `/lists/wishlist` destination to send a click to. `currentAccount` is exactly "whichever
// account's list is actually on screen" — the same account those two routes themselves read —
// so a status based on it always has one unambiguous place to link to, and it's shown at all
// only when it's actually true for what's currently loaded, matching the plain (no "your"/"my")
// wording those routes and this badge already use. `myAccount`/"★ star as mine" (accountsStore.ts
// /HomeRoute.tsx) is no longer read by this file — left in place unused rather than removed,
// in case it's wanted for something else later.
//
// Read via getEffectiveCurrentAccount(), so a `?u=` link being explored is what these badges
// answer for (see accountsStore.ts's own `?u=` section) — "whichever account's list is on
// screen" is exactly what that override changes — and the badges' own /lists/owned and
// /lists/wishlist links carry the param along (panel.tsx) so clicking one stays on that account.
// Returns `null` throughout when no account is loaded at all — same as the legacy page's
// own "no badge at all" behavior.
import { createMemo, getListener, untrack } from 'solid-js';
import { getEffectiveCurrentAccount } from './accountsStore.ts';
import {
  accountData,
  accountDataSettled,
  accountDataVersion,
  fetchAccountOverview,
  fetchAccountWishlist,
  isSettled,
  membersFromAccountId,
  type GameOwner,
} from './accountData.ts';
import { fmtLastPlayed, hoursFromMinutes } from './utils.ts';

// `null` for a half whose fetch failed: unknown, never "not owned".
export interface OwnershipStatus {
  inLibrary: boolean | null;
  onWishlist: boolean | null;
}

// Same shape as an Owned list row's own playtime/lastPlayed (hours; bare ISO date, '' = never).
export interface MyPlaytime {
  playtime: number;
  lastPlayed: string;
}

export interface MyOwnershipPeek {
  // `null` for "no account" or "still loading": a tracked reader re-runs once it lands.
  status(appid: number): OwnershipStatus | null;
  // Summed across a Family's members, latest play date wins (as the Owned list computes it).
  // `undefined` while loading, with no account or after a failed fetch; `null` for a game not owned.
  playtime(appid: number): MyPlaytime | null | undefined;
}

// Holds no account data: every answer is read from accountData.ts's cache. A factory so each test gets a clean instance.
export function createMyOwnershipCache() {
  let askedAccountId: string | null = null;

  // The effective account's members, asking for its library and wishlist only when the account changes: a failing
  // source isn't asked again by each peek. Untracked, as peeks subscribe through trackMyOwnership.
  function loadMembers(): string[] | null {
    return untrack(() => {
      const account = getEffectiveCurrentAccount();
      const id = account?.id ?? null;
      const members = id === null ? null : membersFromAccountId(id);
      if (id !== askedAccountId) {
        askedAccountId = id;
        if (members) {
          fetchAccountOverview(members).catch(() => {});
          fetchAccountWishlist(members).catch(() => {});
        }
      }
      return members;
    });
  }

  const bothSettled = (members: string[]): boolean =>
    isSettled(accountData('owned', members)) && isSettled(accountData('wishlist', members));

  const versions = (members: string[]): string =>
    `${accountDataVersion('owned', members)}:${accountDataVersion('wishlist', members)}`;

  function statusOf(members: string[], appid: number): OwnershipStatus | null {
    if (!bothSettled(members)) return null;
    return {
      inLibrary: accountData('owned', members).value?.gamesById.has(appid) ?? null,
      onWishlist: accountData('wishlist', members).value?.appids.has(appid) ?? null,
    };
  }

  // Waits for both halves; `null` with no account loaded. One failing leaves its half unknown.
  async function getMyOwnershipStatus(appid: number): Promise<OwnershipStatus | null> {
    const members = loadMembers();
    if (!members) return null;
    await Promise.all([accountDataSettled('owned', members), accountDataSettled('wishlist', members)]);
    return statusOf(members, appid);
  }

  // Sync and tracked; a lookup starts loading. One peek per list of rows: reading the account parses the whole prefs blob.
  // Meant for one run; subscribes at creation, so a tracked scope with no lookups still follows the account.
  function peekMyOwnership(): MyOwnershipPeek {
    trackMyOwnership();
    // On the first lookup, so an empty list or search starts no fetch.
    let members: string[] | null | undefined;
    const loaded = () => (members === undefined ? (members = loadMembers()) : members);
    return {
      status: (appid) => untrack(() => (loaded() ? statusOf(members!, appid) : null)),
      playtime: (appid) => {
        const games = untrack(() => (loaded() ? accountData('owned', members!).value?.gamesById : undefined));
        if (!games) return undefined;
        const game = games.get(appid);
        if (!game) return null;
        return { playtime: hoursFromMinutes(game.playtimeMinutes), lastPlayed: fmtLastPlayed(game.lastPlayedUnix) };
      },
    };
  }

  // One row's status, for a reader rendering a single cell.
  function peekMyOwnershipStatus(appid: number): OwnershipStatus | null {
    return peekMyOwnership().status(appid);
  }

  // Who among the current account's members owns this game, and how much each played it. `[]` for a game nobody in
  // the account owns, or with no account loaded; `null` once the owned fetch failed: unknown, as statusOf.
  async function getOwnersFor(appid: number): Promise<GameOwner[] | null> {
    const members = loadMembers();
    if (!members) return [];
    await accountDataSettled('owned', members);
    const { value } = accountData('owned', members);
    return value ? (value.owners.get(appid) ?? []) : null;
  }

  // Each member's display name, once the owned games landed (the panel's Owned by names who lacks a game).
  function peekMemberNames(): string[] {
    trackMyOwnership();
    const members = loadMembers();
    return (members && untrack(() => accountData('owned', members).value?.players.map((p) => p.name))) ?? [];
  }

  // Subscribes a reader to what the peeks depend on, before it has anything to peek; starts no fetch.
  // In a memo so the reader re-runs once both halves settled or one was replaced, not at each landing.
  function trackMyOwnership(): void {
    if (!getListener()) return;
    const shown = createMemo(() => {
      const account = getEffectiveCurrentAccount();
      if (!account) return '';
      const members = membersFromAccountId(account.id);
      return `${account.id}:${versions(members)}:${bothSettled(members)}`;
    });
    // eslint-disable-next-line solid/reactivity -- read only to subscribe the caller's own tracked scope
    shown();
  }

  // Tracked; changes with the account or when a ↻ replaces its data, for a resource source to key on.
  function myOwnershipVersion(): string {
    const account = getEffectiveCurrentAccount();
    return account ? `${account.id}:${versions(membersFromAccountId(account.id))}` : '';
  }

  return {
    getMyOwnershipStatus,
    peekMyOwnership,
    peekMyOwnershipStatus,
    getOwnersFor,
    peekMemberNames,
    trackMyOwnership,
    myOwnershipVersion,
  };
}

const defaultCache = createMyOwnershipCache();
export const getMyOwnershipStatus = defaultCache.getMyOwnershipStatus;
export const peekMyOwnership = defaultCache.peekMyOwnership;
export const peekMyOwnershipStatus = defaultCache.peekMyOwnershipStatus;
export const getOwnersFor = defaultCache.getOwnersFor;
export const peekMemberNames = defaultCache.peekMemberNames;
export const trackMyOwnership = defaultCache.trackMyOwnership;
export const myOwnershipVersion = defaultCache.myOwnershipVersion;
