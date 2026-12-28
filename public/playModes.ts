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
