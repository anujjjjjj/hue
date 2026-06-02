// Helpers for the share link. The ?d=YYYY-MM-DD deep link bakes the Daily
// date into a URL so a recipient lands directly in that Daily on their own
// device — same colors, same puzzle. Build Spec 04 (Versus) will piggyback
// on this same pattern with a ?seed= variant.

import { ordinalLower } from './leaderboard';

export function shareUrlForDaily(date: string, origin?: string): string {
  const o =
    origin ?? (typeof window !== 'undefined' ? window.location.origin : '');
  return `${o}/?d=${date}`;
}

export function shareUrlForFreePlay(origin?: string): string {
  const o =
    origin ?? (typeof window !== 'undefined' ? window.location.origin : '');
  return o || '/';
}

export function buildShareCaption(
  mode: 'daily' | 'free',
  totalScore: number,
): string {
  // Editorial voice — no emoji, no exclamation marks. The image carries
  // the visual; text is meta.
  const label = mode === 'daily' ? 'My Hue daily' : 'My Hue run';
  return `${label} · ${totalScore.toFixed(1)} / 50`;
}

/** Shareable URL for a multiplayer match. The ?m= param routes the recipient
 *  through the join flow on app boot. */
export function shareUrlForMatch(matchId: string, origin?: string): string {
  const o =
    origin ?? (typeof window !== 'undefined' ? window.location.origin : '');
  return `${o}/?m=${matchId}`;
}

/** Caption variants for the multiplayer share card — see spec §9. */
export function buildMatchShareCaption(
  outcome: 'won' | 'lost' | 'tied',
  opponentName: string,
  myScore: number,
  oppScore: number,
): string {
  const opp = opponentName || 'opponent';
  const me = myScore.toFixed(1);
  const them = oppScore.toFixed(1);
  if (outcome === 'won') return `Beat ${opp} in Hue · ${me} to ${them}`;
  if (outcome === 'lost') return `Almost beat ${opp} in Hue · ${me} to ${them}`;
  return `Tied ${opp} in Hue · ${me}`;
}

/** Speedrun caption — Web Share text only; the image carries the run. Voice
 *  matches the others: no emoji, no exclamation. Time is the raw budget in
 *  seconds, per spec §6 ("in [time]s"). */
export function buildSpeedrunShareCaption(
  total: number,
  timeBudgetSec: number,
  roundCount: number,
): string {
  return `Sprinted ${total.toFixed(1)} in ${timeBudgetSec}s on Hue · ${roundCount} rounds`;
}

/** N-player (3+) caption — Web Share text only; the image carries the
 *  leaderboard itself. Mirrors the duel-card voice: no exclamations, no
 *  emoji, just the placement. */
export function buildLeaderboardShareCaption(
  rank: number,
  participantCount: number,
): string {
  const ord = ordinalLower(rank);
  if (rank === 1) return `Won my Hue match · 1st of ${participantCount}`;
  return `Came ${ord} of ${participantCount} in Hue`;
}
