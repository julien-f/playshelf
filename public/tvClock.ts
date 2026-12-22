// The TV's playhead between its reports, once a second, for each remote drawing it (the nav chip, the lightbox).
import type { Playback } from './presentationProtocol.ts';

// `at`: when the report came in (`performance.now()`), from which the time runs on.
export type TimedPlayback = Playback & { at: number };
export interface TvClock {
  t: number;
  dur: number;
  at: number;
  playing: boolean;
}

export const NO_CLOCK: TvClock = { t: 0, dur: 0, at: 0, playing: false };

export function tvClock(pb: TimedPlayback | null): TvClock {
  if (!pb) return NO_CLOCK;
  return { t: pb.t, dur: pb.dur, at: pb.at, playing: !pb.paused && !pb.ended && !pb.buffering };
}

export function tvTime({ t, dur, at, playing }: TvClock, now = performance.now()): number {
  const time = playing ? t + (now - at) / 1000 : t;
  return dur ? Math.min(time, dur) : time;
}
