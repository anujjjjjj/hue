import { useEffect, useState } from 'react';
import { useGameStore } from '../../store/gameStore';
import { Button } from '../ui/Button';
import { MonoLabel } from '../ui/MonoLabel';
import {
  getMatch,
  getMatchRuns,
  type MatchRow,
} from '../../lib/db/matches';
import { fetchPlayerNickname } from '../../lib/db/player';

// "Match Full" — shown to anyone who opens a ?m= link for a match that's
// already at capacity (and isn't a participant themselves), or to the loser
// of the last-slot race when their submission was rejected by the
// submit_match_run RPC. One tap of acknowledgement before they see results,
// so they understand what they're looking at: this match closed; here's
// how it went.

export function MatchFull() {
  const matchId = useGameStore((s) => s.matchId);
  const goToMatchResults = useGameStore((s) => s.goToMatchResults);
  const goToIntro = useGameStore((s) => s.goToIntro);

  const [match, setMatch] = useState<MatchRow | null>(null);
  const [creatorName, setCreatorName] = useState<string>('');
  const [participants, setParticipants] = useState<number>(0);

  useEffect(() => {
    if (!matchId) return;
    let cancelled = false;
    void (async () => {
      const [m, runs] = await Promise.all([
        getMatch(matchId),
        getMatchRuns(matchId),
      ]);
      if (cancelled) return;
      setMatch(m);
      setParticipants(runs.length);
      if (m) {
        const nick = await fetchPlayerNickname(m.createdBy);
        if (!cancelled) setCreatorName(nick);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [matchId]);

  if (!matchId) return null;

  const creator = creatorName || 'The creator';
  // Number of other players from the late joiner's POV — N - 1 if creator
  // counted in participants; we can't always be sure attach succeeded, so
  // we lean conservative and just report total participants directly.
  const othersText =
    participants > 1
      ? `${participants - 1} other${participants - 1 === 1 ? '' : 's'}`
      : 'others';

  function handlePlayOwn() {
    // Drop the matchId by routing through goToIntro, then start Free Play
    // is one tap away. We intentionally don't auto-route into a fresh run
    // here — the user just got told they missed a match, give them the
    // choice of what's next.
    goToIntro();
  }

  return (
    <div className="flex h-full flex-col items-center justify-center px-6 text-center">
      <MonoLabel className="text-dim" tracking={0.3}>
        Match full
      </MonoLabel>
      <h1 className="mt-6 max-w-[18ch] font-serif font-medium leading-[1.05] tracking-[-0.03em] text-[clamp(34px,6.5vw,64px)]">
        This match has <em className="italic">already closed</em>.
      </h1>
      <p className="mt-6 max-w-[44ch] font-sans text-[15px] leading-[1.55] text-dim">
        {match
          ? `${creator} played with ${othersText}. Want to see how it went?`
          : 'You arrived a moment after the last slot was taken.'}
      </p>

      <div className="mt-10 flex flex-wrap items-center justify-center gap-3">
        <Button onClick={() => goToMatchResults(matchId)} disabled={!match}>
          View results
        </Button>
        <Button variant="ghost" onClick={handlePlayOwn}>
          Play your own
        </Button>
      </div>
    </div>
  );
}
