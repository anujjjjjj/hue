import { useState } from 'react';
import { Button } from '../ui/Button';
import { ShareModal } from './ShareModal';
import type { MatchRunRow } from '../../lib/db/matches';
import {
  renderLeaderboardShareCard,
  type LeaderboardShareRow,
} from '../../lib/shareCard';
import {
  buildLeaderboardShareCaption,
  shareUrlForMatch,
} from '../../lib/shareLink';
import { track } from '../../lib/analytics';
import { ordinalUpper } from '../../lib/leaderboard';

interface RankedRun {
  run: MatchRunRow;
  rank: number;
}

// Share button for the 3+ player leaderboard results. Mirrors the
// MatchShareButton (duel variant) wiring: render the card, prefer
// navigator.share with a file payload, fall back to the modal.
export function MatchLeaderboardShareButton({
  matchId,
  ranked,
  nicknames,
  myId,
}: {
  matchId: string;
  ranked: RankedRun[];
  nicknames: Record<string, string>;
  myId: string;
}) {
  const [busy, setBusy] = useState(false);
  const [modalState, setModalState] = useState<{
    blob: Blob;
    url: string;
    caption: string;
  } | null>(null);

  const myRanked = ranked.find((r) => r.run.playerId === myId);
  const myRank = myRanked?.rank ?? null;
  const participantCount = ranked.length;

  async function handleClick() {
    if (busy || !matchId || !myRanked) return;
    setBusy(true);
    track('match_share_clicked');
    try {
      const rows: LeaderboardShareRow[] = ranked.map((r) => ({
        rank: r.rank,
        name: nicknames[r.run.playerId] || 'Anonymous',
        total: r.run.totalScore,
        isMe: r.run.playerId === myId,
        isLeader: r.rank === 1,
      }));
      const placement = `${ordinalUpper(myRank!)} OF ${participantCount}`;
      const blob = await renderLeaderboardShareCard({
        rows,
        placement,
        participantCount,
      });
      if (!blob) {
        setBusy(false);
        return;
      }
      const url = shareUrlForMatch(matchId);
      const caption = buildLeaderboardShareCaption(myRank!, participantCount);
      const file = new File([blob], `hue-match-${matchId}.png`, {
        type: 'image/png',
      });
      const canWebShare =
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [file] });
      if (canWebShare) {
        try {
          await navigator.share({ files: [file], text: caption, url });
          track('share_method', { method: 'webshare' });
        } catch (err) {
          if (!(err instanceof Error) || err.name !== 'AbortError') {
            setModalState({ blob, url, caption });
          }
        }
      } else {
        setModalState({ blob, url, caption });
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button variant="ghost" onClick={handleClick} disabled={busy}>
        {busy ? 'Preparing…' : 'Share result'}
      </Button>
      {modalState && (
        <ShareModal
          blob={modalState.blob}
          url={modalState.url}
          caption={modalState.caption}
          onClose={() => setModalState(null)}
        />
      )}
    </>
  );
}

