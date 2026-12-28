// Steam features that say who a game can be played with and how, in the order the panel shows them.
export const PLAY_MODE_FEATURES = [
  'Single-player',
  'Online Co-op',
  'LAN Co-op',
  'Shared/Split Screen Co-op',
  'Online PvP',
  'LAN PvP',
  'Shared/Split Screen PvP',
  'Shared/Split Screen',
  'Remote Play Together',
  'Full controller support',
] as const;

export type PlayModeFeature = (typeof PLAY_MODE_FEATURES)[number];

const PLAY_MODE_SET: ReadonlySet<string> = new Set(PLAY_MODE_FEATURES);

export const isPlayModeFeature = (category: string): category is PlayModeFeature => PLAY_MODE_SET.has(category);

export function playModes(categories: readonly string[] | undefined): PlayModeFeature[] {
  const present = new Set(categories ?? []);
  return PLAY_MODE_FEATURES.filter((f) => present.has(f));
}
