import { isSoftware } from './tagTaste.ts';
import type { GameMeta } from './types.ts';

// Steam features that say who a game can be played with and how, in the order the panel shows them.
export const PLAY_MODE_FEATURES = [
  'Single-player',
  'Multi-player',
  'MMO',
  'Co-op',
  'Online Co-op',
  'LAN Co-op',
  'Shared/Split Screen Co-op',
  'PvP',
  'Online PvP',
  'LAN PvP',
  'Shared/Split Screen PvP',
  'Shared/Split Screen',
  'Cross-Platform Multiplayer',
  'Remote Play Together',
  'Full controller support',
  'Partial Controller Support',
] as const;

export type PlayModeFeature = (typeof PLAY_MODE_FEATURES)[number];

const COOP: PlayModeFeature[] = ['Online Co-op', 'LAN Co-op', 'Shared/Split Screen Co-op'];
const PVP: PlayModeFeature[] = ['Online PvP', 'LAN PvP', 'Shared/Split Screen PvP'];

// Steam lists a generic mode beside its specific ones, which say more: it shows only without them.
const SAID_BY: Partial<Record<PlayModeFeature, PlayModeFeature[]>> = {
  'Co-op': COOP,
  PvP: PVP,
  'Shared/Split Screen': ['Shared/Split Screen Co-op', 'Shared/Split Screen PvP'],
  'Multi-player': ['MMO', 'Co-op', ...COOP, 'PvP', ...PVP, 'Shared/Split Screen', 'Cross-Platform Multiplayer'],
};

export function playModes(categories: readonly string[] | undefined): PlayModeFeature[] {
  const present = new Set(categories ?? []);
  return PLAY_MODE_FEATURES.filter((f) => present.has(f) && !SAID_BY[f]?.some((s) => present.has(s)));
}

type StoreMeta = Pick<GameMeta, 'categories' | 'genres' | 'type' | 'isFree' | 'comingSoon'>;

export type MissingFeature = 'No single-player' | 'No controller support' | 'No Steam Cloud' | 'No Family Sharing';

// What a released game's Steam page leaves out that most games have. Nothing when the page lists no
// feature at all: an incomplete page, not a game without any.
export function missingFeatures(meta: StoreMeta | null | undefined): MissingFeature[] {
  if (!meta || meta.type !== 'game' || meta.comingSoon || !meta.categories.length) return [];
  const has = new Set(meta.categories);
  const missing: MissingFeature[] = [];
  if (!isSoftware(meta)) {
    // Controller support alone says nothing about who plays: the page left its modes out.
    const hasModes = playModes(meta.categories).some((m) => !/controller/i.test(m));
    if (!has.has('Single-player') && hasModes) missing.push('No single-player');
    // "DualSense Controller Support" or "Gamepad Recommended" alone still says a controller works.
    if (!meta.categories.some((c) => /controller|gamepad|steam input/i.test(c))) missing.push('No controller support');
    if (!has.has('Steam Cloud')) missing.push('No Steam Cloud');
  }
  // Anyone can install a free game: nothing to share.
  if (!meta.isFree && !has.has('Family Sharing')) missing.push('No Family Sharing');
  return missing;
}
