// Speedrun-layer constants and helpers. Speedrun is a solo, time-boxed mode:
// the player gets unbounded rounds within a budget and maximizes total score.
// All tunables live here so the pace can be retuned without hunting through
// components (same discipline as run.ts / shrink.ts).

import type { HSB } from './color';

/** The three time budgets, in seconds, offered on Intro. */
export const SPEEDRUN_TIME_TIERS = [60, 180, 300] as const;
export type SpeedrunTimeBudget = (typeof SPEEDRUN_TIME_TIERS)[number];

/** Default tier — the shortest, tensest sprint. */
export const DEFAULT_SPEEDRUN_BUDGET: SpeedrunTimeBudget = 60;

/** Memorize-shrink duration for Speedrun, in seconds. Deliberately shorter
 *  than the standard 7s so the loop feels like a sprint. Other modes read
 *  settings.shrinkDuration and are unaffected. */
export const SPEEDRUN_MEMORIZE_SEC = 3;

/** Inside this many seconds remaining, the clock switches to the danger token
 *  and tightens emphasis — the only "loud" beat in the run. */
export const SPEEDRUN_DANGER_SEC = 10;

/** Per-step duration of the 3·2·1·GO pre-start countdown, in ms. */
export const SPEEDRUN_COUNTDOWN_STEP_MS = 600;

/** A committed Speedrun round — guess vs target and its score. The list is
 *  unbounded (a fast player on 300s might play 30+). */
export interface SpeedrunRoundEntry {
  guess: HSB;
  target: HSB;
  score: number; // 0..10
  deltaE: number;
}

/** "60s" / "3m" / "5m" — the short tier label used on cards and the share
 *  card meta line. Whole minutes only ever land on these three tiers. */
export function formatBudgetShort(sec: number): string {
  return sec % 60 === 0 && sec >= 120 ? `${sec / 60}m` : `${sec}s`;
}

/** Glanceable countdown. Default `m:ss` (whole seconds, rounded up so it reads
 *  as time-remaining and hits 0:00 exactly at expiry) — calm by design. Pass
 *  decimals=1 for the danger-zone readout (`0:09.3`), where a ticking tenth
 *  earns its keep on tension. */
export function formatClock(remainingSec: number, decimals = 0): string {
  const clamped = Math.max(0, remainingSec);
  if (decimals > 0) {
    const m = Math.floor(clamped / 60);
    const rem = clamped - m * 60;
    // pad to 2 integer digits + '.' + decimals, e.g. 9.3 -> "09.3"
    return `${m}:${rem.toFixed(decimals).padStart(decimals + 3, '0')}`;
  }
  const s = Math.ceil(clamped);
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}

export interface SpeedrunStats {
  count: number;
  total: number;
  avg: number;
  best: number;
  /** Index into the rounds array of the single best round (first on a tie),
   *  or -1 when there were no rounds. */
  bestIndex: number;
}

/** Roll up a finished sprint: count, total, average, best, and which round
 *  was best (for the citron dot on the results list). */
export function speedrunStats(rounds: SpeedrunRoundEntry[]): SpeedrunStats {
  const count = rounds.length;
  if (count === 0) {
    return { count: 0, total: 0, avg: 0, best: 0, bestIndex: -1 };
  }
  let total = 0;
  let best = -Infinity;
  let bestIndex = 0;
  rounds.forEach((r, i) => {
    total += r.score;
    if (r.score > best) {
      best = r.score;
      bestIndex = i;
    }
  });
  return { count, total, avg: total / count, best, bestIndex };
}
