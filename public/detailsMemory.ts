// Each game's details as last loaded into a list, so that a list opened again streams only the games missing here.
import { unwrap } from 'solid-js/store';
import { applyDetailsEvent, type DetailsEvent } from './detailsEvent.ts';
import { isClientCacheFresh } from './utils.ts';
import type { Game } from './types.ts';

const MAX_GAMES = 5000; // STREAM_MAX_GAMES: a list never evicts its own games; about 4 KB of heap each
const remembered = new Map<number, { event: DetailsEvent; at: number }>(); // oldest first

// Only an answer worth reusing: a source that failed, was refused or is still pending is asked again.
export function rememberDetails(row: Readonly<Game>): void {
  const { appid, details, detailsFetchedAts, pendingSources, failedSources, refusedSources } = unwrap(row as Game);
  remembered.delete(appid);
  if (!details || pendingSources?.length || failedSources?.length || refusedSources?.length) return;
  if (details.protondb?.pending) return;
  remembered.set(appid, {
    event: { appid, ...details, fetchedAts: detailsFetchedAts ?? undefined },
    at: Date.now(),
  });
  if (remembered.size > MAX_GAMES) remembered.delete(remembered.keys().next().value!);
}

// A ↻ on any page: its answer replaced the one held here.
export const forgetDetails = (appid: number): void => void remembered.delete(appid);

// Fills a row not in a store yet; false if its details have to be streamed.
export function recallDetails(row: Game): boolean {
  const known = remembered.get(row.appid);
  if (!known) return false;
  if (!isClientCacheFresh(known.at)) return remembered.delete(row.appid) && false;
  applyDetailsEvent(row, known.event);
  return true;
}
