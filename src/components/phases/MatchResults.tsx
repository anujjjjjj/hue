import { useEffect, useMemo, useRef, useState } from 'react';
import { useGameStore } from '../../store/gameStore';
import { Button } from '../ui/Button';
import { MonoLabel } from '../ui/MonoLabel';
import { hsbToHex, type HSB } from '../../lib/color';
import { MAX_RUN_SCORE, RUN_LENGTH } from '../../lib/run';
import {
  clipRunsToCapacity,
  createMatch,
  getMatch,
  getMatchRuns,
  updateMatchStatus,
  type MatchRow,
  type MatchRunRow,
} from '../../lib/db/matches';
import { fetchPlayerNickname, getPlayerId } from '../../lib/db/player';
import { shareUrlForMatch } from '../../lib/shareLink';
import { track } from '../../lib/analytics';
import { generateRun } from '../../lib/rng';
import { MatchShareButton } from '../share/MatchShareButton';
import { MatchLeaderboardShareButton } from '../share/MatchLeaderboardShareButton';
import { ordinalUpper, rankRuns as rankRunsCore } from '../../lib/leaderboard';

// MatchResults — the climax screen for multiplayer. Two states sharing one
// data fetch:
//   A. Waiting   — our run is in (or just submitted), opponent's isn't yet
//   B. Complete  — both runs available, full comparison + verdict
//
// We poll getMatchRuns with the §8.3 backoff. When the second run arrives
// we cross-fade (600ms) into the Complete view.

// Polling cadence (spec §8.3).
const POLL_FAST_MS = 3000;          // every 3s …
const POLL_FAST_COUNT = 30;         //   for the first 30 polls (~90s)
const POLL_MID_MS = 6000;           // then every 6s …
const POLL_SWITCH_TO_SLOW_MS = 5 * 60 * 1000; //   until 5min total
const POLL_SLOW_MS = 15000;         // then every 15s

const FADE_MS = 600;

export function MatchResults() {
  const matchId = useGameStore((s) => s.matchId);
  const localRun = useGameStore((s) => s.run);
  const goToIntro = useGameStore((s) => s.goToIntro);

  const [match, setMatch] = useState<MatchRow | null>(null);
  const [runs, setRuns] = useState<MatchRunRow[] | null>(null);
  const [offline, setOffline] = useState(false);
  const [opponentName, setOpponentName] = useState<string>('');

  // Crossfade State A → State B exactly once, when the opponent's run
  // arrives. We hold a delayed "complete view" trigger so the fade reads
  // as a deliberate beat rather than a snap.
  const [showComplete, setShowComplete] = useState(false);
  const everCompleteRef = useRef(false);

  // Once-only analytics fire on first full view.
  const completeViewedRef = useRef(false);

  // Poll runs AND match with backoff. The interval is recomputed each cycle
  // from the elapsed wall-clock and a poll-count, so there's no array of
  // timers to unwind on unmount — just one setTimeout we cancel.
  //
  // We re-fetch the match each tick (not just on mount) so the creator's
  // "Show results now" — which flips match.status to 'full' server-side —
  // propagates to every other client through the same polling loop instead
  // of requiring a separate channel.
  const startRef = useRef<number | null>(null);
  useEffect(() => {
    if (!matchId) return;
    if (startRef.current === null) startRef.current = Date.now();
    let pollCount = 0;
    let cancelled = false;
    let timer: number | null = null;
    // Hold a live copy across ticks so we can use the freshly-fetched
    // status/cap to decide when to stop. setMatch's React state lags one
    // render behind; the local copy doesn't.
    let liveMatch: MatchRow | null = null;

    const tick = async () => {
      if (cancelled || !matchId) return;
      try {
        const [freshMatch, rawRuns] = await Promise.all([
          getMatch(matchId),
          getMatchRuns(matchId),
        ]);
        if (cancelled) return;
        if (freshMatch) {
          liveMatch = freshMatch;
          setMatch(freshMatch);
        }
        // Clip to capacity so a defensive overflow (rare; RPC should
        // prevent it) doesn't break the leaderboard's "rank of N" math.
        const cap = liveMatch?.maxPlayers ?? 2;
        const next = clipRunsToCapacity(rawRuns, cap);
        setRuns(next);
        setOffline(false);
        // Stop polling once we're at capacity OR the match status has
        // flipped to 'full' (creator could have called "Show results now"
        // before everyone finished).
        const atCap = next.length >= cap;
        const closed = liveMatch?.status === 'full';
        if (atCap || closed) {
          if (liveMatch && liveMatch.status === 'open' && atCap) {
            void updateMatchStatus(matchId, 'full');
          }
          return;
        }
      } catch {
        setOffline(true);
      }
      pollCount += 1;
      const elapsed = Date.now() - (startRef.current ?? Date.now());
      const interval =
        pollCount < POLL_FAST_COUNT
          ? POLL_FAST_MS
          : elapsed < POLL_SWITCH_TO_SLOW_MS
            ? POLL_MID_MS
            : POLL_SLOW_MS;
      timer = window.setTimeout(tick, interval);
    };

    // Kick off immediately so State A has data on first paint, not after 3s.
    void tick();
    return () => {
      cancelled = true;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [matchId]);

  // Decide which player is "me". For 2-player matches we also pick "the
  // opponent" as "any run that isn't mine" — see the same-device testing
  // comment below. For 3+ matches we use the full participants list.
  const myId = getPlayerId();
  const myRun = runs?.find((r) => r.playerId === myId) ?? null;
  const oppRun = runs?.find((r) => r !== myRun) ?? null;
  const maxPlayers = match?.maxPlayers ?? 2;

  // The complete view trips when this match has either filled to capacity
  // OR been closed early by the creator's "Show results now" button (which
  // flips match.status to 'full' before we hit the cap). Either signal,
  // combined with our own run being in, is enough to transition.
  //
  // For 2-player matches both conditions reduce to the original behaviour
  // ("both runs in"), so the existing duel UX is preserved exactly.
  const atCapacity = !!runs && runs.length >= maxPlayers;
  const closedEarly = match?.status === 'full';
  const bothIn = !!myRun && (atCapacity || closedEarly);
  const isCreator = !!match && match.createdBy === myId;

  // Pre-load opponent nickname as soon as we have one.
  useEffect(() => {
    if (!oppRun) return;
    let cancelled = false;
    void fetchPlayerNickname(oppRun.playerId).then((n) => {
      if (!cancelled) setOpponentName(n);
    });
    return () => {
      cancelled = true;
    };
  }, [oppRun]);

  // Cross-fade trigger.
  useEffect(() => {
    if (bothIn && !everCompleteRef.current) {
      everCompleteRef.current = true;
      // A short beat so the State A pulsing dot doesn't yank into the grid.
      const t = window.setTimeout(() => setShowComplete(true), 120);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [bothIn]);

  // Fire the once-only "complete viewed" analytics event. Works for both
  // 2-player and 3+ player layouts — rank is computed via the same
  // rankRuns helper the leaderboard uses, so 2-player ties land on rank 1
  // for both players (is_winner = true for ties, mirroring the TIE
  // verdict). For duels we also keep the legacy `result` + `score_diff`
  // props so historical dashboards keep working.
  useEffect(() => {
    if (!showComplete || !myRun || !runs || completeViewedRef.current) return;
    completeViewedRef.current = true;
    const ranked = rankRuns(runs);
    const myRanked = ranked.find((r) => r.run.playerId === myId);
    const rank = myRanked?.rank ?? null;
    const participantCount = ranked.length;
    const isWinner = rank === 1;

    const props: Record<string, string | number | boolean | null> = {
      game_id: 'hue',
      participant_count: participantCount,
      player_rank: rank,
      is_winner: isWinner,
    };
    // Legacy 2-player props — preserved so existing dashboards keep working.
    if (maxPlayers === 2 && oppRun) {
      const diff = myRun.totalScore - oppRun.totalScore;
      props.result =
        Math.abs(diff) < 0.05 ? 'tied' : diff > 0 ? 'won' : 'lost';
      props.score_diff = Number(diff.toFixed(2));
    }
    track('match_complete_viewed', props);
  }, [showComplete, myRun, oppRun, runs, myId, maxPlayers]);

  if (!matchId) return null;

  const myScore = myRun ? myRun.totalScore : localRun.totalScore;
  // Until the opponent is identified, the spec asks for "your opponent".
  const oppName = opponentName || 'your opponent';
  const myName = 'You';

  return (
    <div className="relative flex h-full w-full flex-col items-center overflow-y-auto px-6 py-10 sm:py-14">
      <div
        className="absolute inset-0 transition-opacity ease-out"
        style={{
          opacity: showComplete ? 0 : 1,
          transitionDuration: `${FADE_MS}ms`,
          pointerEvents: showComplete ? 'none' : 'auto',
        }}
      >
        <WaitingState
          opponentName={oppName}
          myScore={myScore}
          offline={offline}
          matchId={matchId}
          finishedCount={runs?.length ?? (myRun ? 1 : 0)}
          totalPlayers={maxPlayers}
          isCreator={isCreator}
          onLeave={goToIntro}
          onCloseEarly={async () => {
            if (!matchId) return;
            track('match_closed_early', {
              game_id: 'hue',
              participant_count: runs?.length ?? 0,
              max_players: maxPlayers,
            });
            await updateMatchStatus(matchId, 'full');
            // The next poll will see status='full' and trip the complete
            // transition; we don't preemptively flip local state here so
            // there's a single path to "complete" (the polling loop).
          }}
        />
      </div>
      <div
        className="absolute inset-0 transition-opacity ease-out"
        style={{
          opacity: showComplete ? 1 : 0,
          transitionDuration: `${FADE_MS}ms`,
          pointerEvents: showComplete ? 'auto' : 'none',
        }}
      >
        {bothIn &&
          (maxPlayers === 2 ? (
            // 2-player duel — the existing layout, untouched (per CLAUDE.md
            // and spec §4: do not refactor, do not extract, leave it).
            <CompleteState
              matchId={matchId}
              myName={myName}
              oppName={oppName}
              myRun={myRun!}
              oppRun={oppRun!}
            />
          ) : (
            // 3+ players — the editorial leaderboard. Built as a sibling
            // rather than a unified abstraction (spec §9: mild duplication
            // beats premature unification).
            <LeaderboardState
              matchId={matchId}
              match={match}
              myId={myId}
              runs={runs ?? []}
            />
          ))}
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------------- */
/* State A — Waiting                                                       */
/* ----------------------------------------------------------------------- */

function WaitingState({
  opponentName,
  myScore,
  offline,
  matchId,
  finishedCount,
  totalPlayers,
  isCreator,
  onLeave,
  onCloseEarly,
}: {
  opponentName: string;
  myScore: number;
  offline: boolean;
  matchId: string;
  finishedCount: number;
  totalPlayers: number;
  isCreator: boolean;
  onLeave: () => void;
  onCloseEarly: () => Promise<void> | void;
}) {
  const [copied, setCopied] = useState(false);
  // Inline "Show results now" confirm. Modal would feel heavier than this
  // screen deserves — a small confirm panel slid into the CTA row reads
  // calmer and fits the editorial language.
  const [confirmingClose, setConfirmingClose] = useState(false);
  const [closing, setClosing] = useState(false);
  const url = shareUrlForMatch(matchId);

  const isDuel = totalPlayers === 2;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore
    }
  }

  async function handleConfirmClose() {
    if (closing) return;
    setClosing(true);
    try {
      await onCloseEarly();
    } finally {
      setClosing(false);
      setConfirmingClose(false);
    }
  }

  return (
    <div className="flex h-full flex-col items-center justify-center px-6 text-center">
      <MonoLabel className="text-dim" tracking={0.3}>
        Match in progress
      </MonoLabel>
      <h1 className="mt-6 max-w-[20ch] font-serif font-medium leading-[1.0] tracking-[-0.03em] text-[clamp(36px,7vw,68px)]">
        {isDuel ? (
          <>
            Waiting for{' '}
            <em className="italic text-dim">{opponentName}</em>…
          </>
        ) : (
          <>
            Waiting for <em className="italic text-dim">others</em>…
          </>
        )}
      </h1>

      <div className="mt-8 flex items-baseline gap-2">
        <MonoLabel className="text-dimmer" tracking={0.22}>
          Your score
        </MonoLabel>
        <span className="font-serif text-[28px] italic tracking-[-0.02em] text-dim">
          {myScore.toFixed(1)} / {MAX_RUN_SCORE}
        </span>
      </div>

      <div className="mt-10 flex items-center gap-3">
        <PulsingDot />
        <MonoLabel className="text-dim" tracking={0.28}>
          {finishedCount} OF {totalPlayers} FINISHED
        </MonoLabel>
      </div>

      <p className="mt-6 max-w-[44ch] font-sans text-[15px] leading-[1.55] text-dim">
        This page will update when {isDuel ? 'they finish' : 'they finish'}.
        You can leave and come back via the same link.
      </p>

      {offline && (
        <MonoLabel className="mt-4 text-warn" tracking={0.3}>
          · Offline · retrying ·
        </MonoLabel>
      )}

      <div className="mt-10 flex flex-wrap items-center justify-center gap-3">
        <Button variant="ghost" onClick={handleCopy}>
          {copied ? 'Copied' : 'Copy link again'}
        </Button>
        <Button variant="ghost" onClick={onLeave}>
          Play something else
        </Button>
      </div>

      {/* Creator-only early-close affordance. Hidden on 2-player matches —
          the dramatic duel wait is decided design (see CLAUDE.md). */}
      {!isDuel && isCreator && !confirmingClose && finishedCount >= 2 && (
        <div className="mt-6">
          <button
            onClick={() => setConfirmingClose(true)}
            className="font-mono text-[11px] uppercase tracking-[0.22em] text-dimmer transition-colors hover:text-dim"
          >
            Show results now ›
          </button>
        </div>
      )}

      {!isDuel && isCreator && confirmingClose && (
        <div className="mt-6 flex max-w-[420px] flex-col items-center gap-3 rounded-lg border border-line bg-bg-2 px-5 py-4">
          <MonoLabel className="text-dim" tracking={0.28}>
            Close the match?
          </MonoLabel>
          <p className="font-sans text-[14px] leading-[1.5] text-dim">
            Finalize the match with the {finishedCount} player
            {finishedCount === 1 ? '' : 's'} who finished?
          </p>
          <div className="flex items-center gap-3">
            <Button onClick={handleConfirmClose} disabled={closing}>
              {closing ? 'Closing…' : 'Yes, close now'}
            </Button>
            <Button
              variant="ghost"
              onClick={() => setConfirmingClose(false)}
              disabled={closing}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function PulsingDot({ className = '' }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={`relative inline-flex h-2.5 w-2.5 ${className}`}
    >
      <span className="absolute inset-0 rounded-full bg-fg opacity-50 [animation:pulseDot_2s_ease-in-out_infinite]" />
      <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-fg" />
      <style>{`
        @keyframes pulseDot {
          0%, 100% { transform: scale(1); opacity: 0.5; }
          50%      { transform: scale(2.6); opacity: 0; }
        }
      `}</style>
    </span>
  );
}

/* ----------------------------------------------------------------------- */
/* State B — Complete                                                      */
/* ----------------------------------------------------------------------- */

interface RoundPair {
  index: number;
  target: HSB;
  myGuess: HSB | null;
  oppGuess: HSB | null;
  myScore: number;
  oppScore: number;
}

function buildRoundPairs(
  myRun: MatchRunRow,
  oppRun: MatchRunRow,
  matchSeed: string,
): RoundPair[] {
  // Targets are derivable from the match seed — the same generateRun call
  // both players ran. Determinism is the whole point of the seed.
  return generateRun(matchSeed).map((target, i) => ({
    index: i,
    target,
    myGuess: extractGuess(myRun.gameData, i),
    oppGuess: extractGuess(oppRun.gameData, i),
    myScore: Number(myRun.roundScores[i] ?? 0),
    oppScore: Number(oppRun.roundScores[i] ?? 0),
  }));
}

function extractGuess(gameData: unknown, i: number): HSB | null {
  if (!gameData || typeof gameData !== 'object') return null;
  const g = (gameData as { guesses?: unknown }).guesses;
  if (!Array.isArray(g)) return null;
  const item = g[i];
  if (
    !item ||
    typeof item !== 'object' ||
    typeof (item as HSB).h !== 'number'
  )
    return null;
  return item as HSB;
}

function CompleteState({
  matchId,
  myName,
  oppName,
  myRun,
  oppRun,
}: {
  matchId: string;
  myName: string;
  oppName: string;
  myRun: MatchRunRow;
  oppRun: MatchRunRow;
}) {
  const goToIntro = useGameStore((s) => s.goToIntro);
  const goToLobby = useGameStore((s) => s.goToLobby);
  const [creatingRematch, setCreatingRematch] = useState(false);

  const [match, setMatch] = useState<MatchRow | null>(null);
  useEffect(() => {
    let cancelled = false;
    void getMatch(matchId).then((m) => {
      if (!cancelled) setMatch(m);
    });
    return () => {
      cancelled = true;
    };
  }, [matchId]);

  const pairs = useMemo(() => {
    if (!match) return [];
    return buildRoundPairs(myRun, oppRun, match.seed);
  }, [match, myRun, oppRun]);

  const diff = myRun.totalScore - oppRun.totalScore;
  const isTie = Math.abs(diff) < 0.05;
  const verdict = isTie ? 'TIE' : diff > 0 ? 'YOU WIN' : 'YOU LOST';

  async function handleNewMatch() {
    if (creatingRematch) return;
    track('match_new_match_clicked');
    setCreatingRematch(true);
    // Fresh RNG roll — never reuse the just-played seed; that defeats the
    // memory game. The opponent is NOT auto-invited (spec §8.3): the link
    // must be re-shared from the lobby.
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    const seed = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(
      '',
    );
    const fresh = await createMatch({
      gameId: 'hue',
      seed,
      createdByRunId: null,
      // Carry the prior match's size forward so a 4-player group rematching
      // doesn't accidentally collapse into a duel. The creator can change
      // size by going back to Intro instead.
      maxPlayers: match?.maxPlayers,
    });
    setCreatingRematch(false);
    if (!fresh) return;
    track('match_created', {
      entry: 'play_together',
      game_id: 'hue',
      max_players: fresh.maxPlayers,
    });
    goToLobby(fresh.id);
  }

  return (
    <div className="flex h-full w-full flex-col items-center overflow-y-auto px-6 py-10 sm:py-14">
      <MonoLabel className="text-dim" tracking={0.3}>
        Match complete
      </MonoLabel>

      <div className="mt-8 grid w-full max-w-[640px] grid-cols-2 gap-x-3 sm:gap-x-6">
        <ColumnHeader name={myName} score={myRun.totalScore} />
        <ColumnHeader name={oppName} score={oppRun.totalScore} />
      </div>

      <div className="mt-2 w-full max-w-[640px]">
        {pairs.length === RUN_LENGTH ? (
          pairs.map((p) => <PairRow key={p.index} pair={p} />)
        ) : (
          // Defensive: should never render with !pairs.length since `match`
          // resolves quickly, but a one-frame fallback beats a layout shift.
          <div className="h-24" />
        )}
      </div>

      <div className="mt-10 text-center">
        <h2 className="font-serif font-medium leading-none tracking-[-0.03em] text-[clamp(42px,8vw,80px)]">
          {verdict}
        </h2>
        <MonoLabel className="mt-3 inline-block text-dim" tracking={0.3}>
          {isTie
            ? `Tied · ${myRun.totalScore.toFixed(1)} · ${oppRun.totalScore.toFixed(1)}`
            : `${diff >= 0 ? '+' : ''}${diff.toFixed(1)}`}
        </MonoLabel>
      </div>

      <div className="mt-10 flex flex-wrap items-center justify-center gap-3">
        <Button onClick={handleNewMatch} disabled={creatingRematch}>
          {creatingRematch ? 'Creating…' : 'New match'}
        </Button>
        <Button variant="ghost" onClick={goToIntro}>
          Play again
        </Button>
        <MatchShareSlot
          myName={myName}
          oppName={oppName}
          myRun={myRun}
          oppRun={oppRun}
          pairs={pairs}
        />
      </div>
    </div>
  );
}

function ColumnHeader({ name, score }: { name: string; score: number }) {
  return (
    <div className="flex flex-col items-center border-b border-line py-3">
      <MonoLabel className="text-dim" tracking={0.22}>
        {name}
      </MonoLabel>
      <span className="mt-1 font-serif text-[36px] leading-none tracking-[-0.02em] text-fg">
        {score.toFixed(1)}
      </span>
    </div>
  );
}

function PairRow({ pair }: { pair: RoundPair }) {
  const meWon = pair.myScore > pair.oppScore + 0.0001;
  const oppWon = pair.oppScore > pair.myScore + 0.0001;
  const tied = !meWon && !oppWon;
  return (
    <div className="grid grid-cols-2 gap-x-3 sm:gap-x-6">
      <SideCell
        index={pair.index}
        guess={pair.myGuess}
        target={pair.target}
        score={pair.myScore}
        won={meWon}
        tied={tied}
      />
      <SideCell
        index={pair.index}
        guess={pair.oppGuess}
        target={pair.target}
        score={pair.oppScore}
        won={oppWon}
        tied={tied}
      />
    </div>
  );
}

function SideCell({
  index,
  guess,
  target,
  score,
  won,
  tied,
}: {
  index: number;
  guess: HSB | null;
  target: HSB;
  score: number;
  won: boolean;
  tied: boolean;
}) {
  return (
    <div className="flex items-center gap-2 border-b border-line py-3 sm:gap-3">
      <span className="w-5 shrink-0 font-mono text-[10.5px] tabular-nums tracking-[0.18em] text-dimmer">
        {String(index + 1).padStart(2, '0')}
      </span>
      <Swatch hsb={guess} label="guess" />
      <Swatch hsb={target} label="target" />
      <span className="ml-auto font-serif text-[20px] tabular-nums text-fg">
        {score.toFixed(1)}
      </span>
      <span className="w-3 shrink-0 text-center font-mono text-[12px] text-dimmer">
        {won ? (
          <span aria-label="won round" className="text-citron">
            ●
          </span>
        ) : tied ? (
          <span aria-label="tied round">=</span>
        ) : (
          ''
        )}
      </span>
    </div>
  );
}

function Swatch({ hsb, label }: { hsb: HSB | null; label: string }) {
  if (!hsb) {
    return (
      <div
        aria-label={`${label} missing`}
        className="h-9 w-9 rounded-md border border-dashed border-line-2 sm:h-10 sm:w-10"
      />
    );
  }
  return (
    <div
      aria-label={label}
      className="h-9 w-9 rounded-md border border-line-2 sm:h-10 sm:w-10"
      style={{ backgroundColor: hsbToHex(hsb.h, hsb.s, hsb.b) }}
    />
  );
}

/* ----------------------------------------------------------------------- */
/* Share slot — defers the actual modal to the multiplayer share card.     */
/* ----------------------------------------------------------------------- */

function MatchShareSlot(props: {
  myName: string;
  oppName: string;
  myRun: MatchRunRow;
  oppRun: MatchRunRow;
  pairs: RoundPair[];
}) {
  return <MatchShareButton {...props} />;
}

/* ----------------------------------------------------------------------- */
/* Leaderboard — 3+ player results layout                                  */
/* ----------------------------------------------------------------------- */

// Rank type — the file uses the shared rankRuns helper from lib/leaderboard;
// this local alias just narrows it to MatchRunRow so call sites read cleanly.
type RankedRun = { run: MatchRunRow; rank: number };
const rankRuns = (runs: MatchRunRow[]): RankedRun[] => rankRunsCore(runs);

function LeaderboardState({
  matchId,
  match,
  myId,
  runs,
}: {
  matchId: string;
  match: MatchRow | null;
  myId: string;
  runs: MatchRunRow[];
}) {
  const goToIntro = useGameStore((s) => s.goToIntro);
  const goToLobby = useGameStore((s) => s.goToLobby);
  const [creatingRematch, setCreatingRematch] = useState(false);

  // Fetch nicknames for all participants. Anonymous (empty nickname) is
  // accepted and rendered as "Anonymous" rather than blank — the player
  // probably hit Create match without setting a name first via the
  // NicknamePrompt gate, which is supposed to prevent this but doesn't on
  // the joiner path if the joiner never sets one.
  const [nicknames, setNicknames] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    void Promise.all(
      runs.map((r) =>
        fetchPlayerNickname(r.playerId).then((n) => [r.playerId, n] as const),
      ),
    ).then((pairs) => {
      if (cancelled) return;
      const map: Record<string, string> = {};
      for (const [id, n] of pairs) map[id] = n;
      setNicknames(map);
    });
    return () => {
      cancelled = true;
    };
  }, [runs]);

  const ranked = useMemo(() => rankRuns(runs), [runs]);

  // Find current player's rank for the verdict line. Tie-aware via rankRuns.
  const myRanked = ranked.find((r) => r.run.playerId === myId);
  const myRank = myRanked?.rank ?? null;
  const myScore = myRanked?.run.totalScore ?? 0;

  // Differential: rank 1 → gap to second; rank 2+ → gap to leader.
  // For ties at rank 1, both "leaders" tie at the top so the gap line
  // becomes "Tied at top" rather than +0.0 (which would read as wrong).
  const leaders = ranked.filter((r) => r.rank === 1);
  const sharedLeader = leaders.length > 1;
  const secondPlace = ranked.find((r) => r.rank !== 1);
  let diffLine: string | null = null;
  if (myRanked) {
    if (myRank === 1 && sharedLeader) {
      diffLine = `Tied at top`;
    } else if (myRank === 1 && secondPlace) {
      const gap = myScore - secondPlace.run.totalScore;
      diffLine = `+${gap.toFixed(1)} ahead`;
    } else if (myRank !== 1 && leaders[0]) {
      const gap = leaders[0].run.totalScore - myScore;
      diffLine = `−${gap.toFixed(1)} from leader`;
    }
  }

  async function handleNewMatch() {
    if (creatingRematch) return;
    track('match_new_match_clicked');
    setCreatingRematch(true);
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    const seed = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(
      '',
    );
    const fresh = await createMatch({
      gameId: 'hue',
      seed,
      createdByRunId: null,
      maxPlayers: match?.maxPlayers,
    });
    setCreatingRematch(false);
    if (!fresh) return;
    track('match_created', {
      entry: 'play_together',
      game_id: 'hue',
      max_players: fresh.maxPlayers,
    });
    goToLobby(fresh.id);
  }

  const totalParticipants = ranked.length;
  const expectedPlayers = match?.maxPlayers ?? totalParticipants;
  const closedShort = totalParticipants < expectedPlayers;

  return (
    <div className="flex h-full w-full flex-col items-center overflow-y-auto px-6 py-10 sm:py-14">
      <MonoLabel className="text-dim" tracking={0.3}>
        Match complete
      </MonoLabel>

      {closedShort && (
        <MonoLabel className="mt-3 text-dimmer" tracking={0.22}>
          Closed early · {totalParticipants} of {expectedPlayers} played
        </MonoLabel>
      )}

      {/* Column header (mono dim, single line). The actual rows put round
          scores below the name+total line, so the header reads as a hint
          rather than a strict 4-column lockup. */}
      <div className="mt-8 w-full max-w-[560px] border-b border-line px-3 pb-2 sm:px-4">
        <MonoLabel className="text-dimmer" tracking={0.26}>
          Rank · Player · Rounds · Total
        </MonoLabel>
      </div>

      <div className="w-full max-w-[560px]">
        {ranked.map(({ run, rank }) => (
          <LeaderboardRow
            key={run.id}
            rank={rank}
            run={run}
            name={nicknames[run.playerId] || 'Anonymous'}
            isMe={run.playerId === myId}
            isLeader={rank === 1}
          />
        ))}
      </div>

      {/* Placement verdict + differential — spec §4 (placement verdict line) */}
      {myRanked && (
        <div className="mt-10 text-center">
          <h2 className="font-serif font-medium leading-none tracking-[-0.03em] text-[clamp(40px,7.5vw,72px)]">
            {ordinalUpper(myRank!)}{' '}
            <span className="text-dim">OF</span> {totalParticipants}
          </h2>
          {diffLine && (
            <MonoLabel className="mt-3 inline-block text-dim" tracking={0.28}>
              {diffLine}
            </MonoLabel>
          )}
        </div>
      )}

      <div className="mt-10 flex flex-wrap items-center justify-center gap-3">
        <Button onClick={handleNewMatch} disabled={creatingRematch}>
          {creatingRematch ? 'Creating…' : 'New match'}
        </Button>
        <Button variant="ghost" onClick={goToIntro}>
          Play again
        </Button>
        <LeaderboardShareSlot
          matchId={matchId}
          match={match}
          ranked={ranked}
          nicknames={nicknames}
          myId={myId}
        />
      </div>
    </div>
  );
}

function LeaderboardRow({
  rank,
  run,
  name,
  isMe,
  isLeader,
}: {
  rank: number;
  run: MatchRunRow;
  name: string;
  isMe: boolean;
  isLeader: boolean;
}) {
  return (
    <div
      className={[
        'border-b border-line px-3 py-4 sm:px-4 sm:py-5',
        // Current player tint — slightly lighter than the page bg so the
        // row reads as "this is me" at a glance without competing with
        // the leader's citron dot.
        isMe ? 'bg-fg/[0.025]' : '',
      ].join(' ')}
    >
      {/* Main row: rank · name · total */}
      <div className="flex items-baseline gap-3">
        <span className="flex w-10 shrink-0 items-center gap-1.5">
          {isLeader && (
            <span
              aria-label="leader"
              className="h-2 w-2 rounded-full bg-citron"
            />
          )}
          <span className="font-serif text-[24px] leading-none tabular-nums text-fg">
            {rank}
          </span>
        </span>
        <span className="min-w-0 flex-1 truncate font-sans text-[15px] leading-tight text-fg">
          {name}
          {isMe && (
            <span className="ml-2 font-mono text-[10.5px] uppercase tracking-[0.22em] text-dimmer">
              · YOU
            </span>
          )}
        </span>
        <span
          className={[
            'shrink-0 font-serif text-[24px] leading-none tabular-nums',
            isLeader ? 'font-medium text-fg' : 'text-fg',
          ].join(' ')}
        >
          {run.totalScore.toFixed(1)}
        </span>
      </div>
      {/* Round breakdown — mono dim, indented to align with name. Wraps
          gracefully on narrow viewports because each cell carries its own
          min-width and the row uses flex-wrap. */}
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 pl-[52px] font-mono text-[11.5px] tabular-nums text-dim">
        {run.roundScores.map((s, i) => (
          <span key={i} className="min-w-[28px] text-left">
            {Number(s).toFixed(1)}
          </span>
        ))}
      </div>
    </div>
  );
}

function LeaderboardShareSlot({
  matchId,
  ranked,
  nicknames,
  myId,
}: {
  matchId: string;
  match: MatchRow | null;
  ranked: RankedRun[];
  nicknames: Record<string, string>;
  myId: string;
}) {
  return (
    <MatchLeaderboardShareButton
      matchId={matchId}
      ranked={ranked}
      nicknames={nicknames}
      myId={myId}
    />
  );
}
