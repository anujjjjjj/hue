// Leaderboard helpers used by the 3+ player Match Results screen and the
// leaderboard share card. Pure functions, tested in leaderboard.test.ts.

export interface RankableRun {
  /** Stable identifier — only used so the caller can pair the result back
   *  to their richer row type. We don't read it. */
  id: string;
  /** 0–50 total. */
  totalScore: number;
}

export interface RankedRow<T extends RankableRun> {
  run: T;
  rank: number;
}

/** Rank a list of runs by totalScore descending, assigning shared ranks to
 *  ties and skipping the next rank afterwards (1, 2, 2, 4). The 0.05
 *  epsilon matches the tie threshold used elsewhere in the match
 *  comparison code so the verdict line and the rank stay in sync.
 *
 *  The input order is not preserved — output is sorted high-to-low. */
export function rankRuns<T extends RankableRun>(runs: T[]): RankedRow<T>[] {
  const sorted = [...runs].sort((a, b) => b.totalScore - a.totalScore);
  const result: RankedRow<T>[] = [];
  let lastScore = Number.POSITIVE_INFINITY;
  let lastRank = 0;
  sorted.forEach((run, i) => {
    const sameAsPrev = Math.abs(run.totalScore - lastScore) < 0.05;
    const rank = sameAsPrev ? lastRank : i + 1;
    result.push({ run, rank });
    lastScore = run.totalScore;
    lastRank = rank;
  });
  return result;
}

/** "1ST", "2ND", "3RD", "4TH"… uppercase mono ordinals for the placement
 *  verdict line. Handles the 11/12/13 special case. */
export function ordinalUpper(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}TH`;
  const mod10 = n % 10;
  if (mod10 === 1) return `${n}ST`;
  if (mod10 === 2) return `${n}ND`;
  if (mod10 === 3) return `${n}RD`;
  return `${n}TH`;
}

/** Lowercase variant for Web Share captions (e.g. "Came 2nd of 4"). */
export function ordinalLower(n: number): string {
  return ordinalUpper(n).toLowerCase();
}
