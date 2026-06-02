import { useState } from 'react';
import { Button } from '../ui/Button';
import { ShareModal } from './ShareModal';
import { renderSpeedrunShareCard } from '../../lib/shareCard';
import {
  buildSpeedrunShareCaption,
  shareUrlForFreePlay,
} from '../../lib/shareLink';
import { track } from '../../lib/analytics';
import { useGameStore } from '../../store/gameStore';
import { speedrunStats } from '../../lib/speedrun';

// Renders the Speedrun share card on click and routes to the system share
// sheet (mobile) or the fallback modal (desktop). Reuses the existing share
// pipeline — only the card layout differs.
export function SpeedrunShareButton() {
  const rounds = useGameStore((s) => s.speedrunCompletedRounds);
  const budget = useGameStore((s) => s.speedrunTimeBudget);

  const [busy, setBusy] = useState(false);
  const [modalState, setModalState] = useState<{
    blob: Blob;
    url: string;
    caption: string;
  } | null>(null);

  const stats = speedrunStats(rounds);

  async function handleClick() {
    if (busy || rounds.length === 0) return;
    setBusy(true);
    track('speedrun_share_clicked', {
      time_budget_sec: budget,
      total_score: Number(stats.total.toFixed(2)),
    });
    try {
      const blob = await renderSpeedrunShareCard({
        total: stats.total,
        roundCount: stats.count,
        best: stats.best,
        timeBudgetSec: budget,
        guesses: rounds.map((r) => r.guess),
      });
      if (!blob) {
        setBusy(false);
        return;
      }
      const url = shareUrlForFreePlay();
      const caption = buildSpeedrunShareCaption(
        stats.total,
        budget,
        stats.count,
      );
      const file = new File([blob], 'hue-speedrun.png', { type: 'image/png' });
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
          // AbortError = user dismissed the sheet.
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
        {busy ? 'Preparing…' : 'Share'}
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
