// Owned's and Wishlist's request, sent as main.js runs rather than once the table's chunks are in.
import { fetchAccountOverview, fetchAccountWishlist } from './accountData.ts';
import { getEffectiveCurrentAccount } from './accountsStore.ts';
import { parseAccountParam, type Address } from './urlState.ts';

let early: { kind: 'owned' | 'wishlist'; accountId: string; answer: Promise<unknown> } | undefined;

// Not for a `?u=` account, whose library its resolve already fetches (accountOverride.ts).
export function startEarlyList({ pathname, search }: Address): void {
  const kind = pathname === '/lists/owned' ? 'owned' : pathname === '/lists/wishlist' ? 'wishlist' : null;
  const account = getEffectiveCurrentAccount();
  if (!kind || !account || parseAccountParam(search).identifiers.length) return;
  const answer = (kind === 'owned' ? fetchAccountOverview : fetchAccountWishlist)(account.members);
  answer.catch(() => {}); // told by the list
  early = { kind, accountId: account.id, answer };
}

// The page was left before its list loaded: a failure would show there however much later.
export const dropEarlyList = (): void => void (early = undefined);

// Once, for the page's first list: rejects if its early request failed, which asking again would only repeat (a private
// library, a 429). Its value comes from accountData.ts, like any other's.
export async function settleEarlyList(kind: 'owned' | 'wishlist', accountId: string): Promise<void> {
  const mine = early;
  early = undefined;
  if (mine?.kind === kind && mine.accountId === accountId) await mine.answer;
}
