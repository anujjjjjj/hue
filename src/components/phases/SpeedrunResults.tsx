import { useEffect, useRef, useState } from 'react';
import { Button } from '../ui/Button';
import { MonoLabel } from '../ui/MonoLabel';
import { hsbToHex } from '../../lib/color';
import { useGameStore } from '../../store/gameStore';
import {
  formatBudgetShort,
  speedrunStats,
  type SpeedrunRoundEntry,
} from '../../lib/speedrun';
import { track } from '../../lib/analytics';
import { SpeedrunShareButton } from '../share/SpeedrunShareButton';

const TOTAL_COUNT_UP_MS = 1200;
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

export function SpeedrunResults() {
  const rounds = useGameStore((s) => s.speedrunCompletedRounds);
  const budget = useGameStore((s) => s.speedrunTimeBudget);
  const startSpeedrun = useGameStore((s) => s.startSpeedrun);
  const goToIntro = useGameStore((s) => s.goToIntro);

  const stats = speedrunStats(rounds);

  // Total count-up — ~1.2s ease-out cubic, same treatment as the Free Play
  // summary.
  const [shownTotal, setShownTotal] = useState(0);
  const startRef = useRef<number | null>(null);
  useEffect(() => {
    let raf = 0;
    const tick = (now: number) => {
      if (startRef.current === null) startRef.current = now;
      const t = Math.min(1, (now - startRef.current) / TOTAL_COUNT_UP_MS);
      setShownTotal(stats.total * easeOutCubic(t));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [stats.total]);

  function handleSprintAgain() {
    track('speedrun_replay_clicked', { time_budget_sec: budget });
    startSpeedrun(budget);
  }

  return (
    <div className="flex h-full flex-col items-center overflow-y-auto px-6 py-10 sm:py-14">
      <MonoLabel className="text-dim" tracking={0.3}>
        Speedrun complete
      </MonoLabel>
      <MonoLabel className="mt-2 text-dimmer" tracking={0.22}>
        {formatBudgetShort(budget)} · sprint
      </MonoLabel>

      <div className="mt-4 flex items-baseline">
        <span className="font-serif font-medium leading-none tracking-[-0.03em] text-[clamp(60px,13vw,132px)]">
          {shownTotal.toFixed(1)}
        </span>
        <span className="ml-2 font-serif text-[clamp(18px,3vw,30px)] italic text-dim">
          pts
        </span>
      </div>

      {/* Summary stats row. */}
      <div className="mt-5 flex items-center gap-3 font-mono text-[12px] uppercase tracking-[0.18em] text-dim sm:text-[13px]">
        <span className="tabular-nums text-fg">{stats.count}</span>
        <span>rounds</span>
        <span className="text-dimmer">·</span>
        <span className="tabular-nums text-fg">{stats.avg.toFixed(1)}</span>
        <span>avg</span>
        <span className="text-dimmer">·</span>
        <span className="tabular-nums text-fg">{stats.best.toFixed(1)}</span>
        <span>/10 best</span>
      </div>

      {/* Rounds list — compact rows; scrolls inside its own box past ~10. */}
      <div className="mt-8 w-full max-w-[440px]">
        <div className="max-h-[44vh] overflow-y-auto pr-1">
          {rounds.map((entry, i) => (
            <RoundRow
              key={i}
              index={i}
              entry={entry}
              isBest={i === stats.bestIndex}
            />
          ))}
        </div>
      </div>

      <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
        <Button onClick={handleSprintAgain}>Sprint again</Button>
        <Button variant="ghost" onClick={goToIntro}>
          Change time
        </Button>
        <SpeedrunShareButton />
      </div>
    </div>
  );
}

function RoundRow({
  index,
  entry,
  isBest,
}: {
  index: number;
  entry: SpeedrunRoundEntry;
  isBest: boolean;
}) {
  return (
    <div className="flex items-center gap-3 border-b border-line py-2.5 last:border-b-0">
      <span className="w-6 shrink-0 font-mono text-[11px] tabular-nums tracking-[0.16em] text-dimmer">
        {(index + 1).toString().padStart(2, '0')}
      </span>
      <div className="flex shrink-0 items-center gap-1.5">
        <Swatch hsb={entry.guess} label="Your guess" />
        <Swatch hsb={entry.target} label="Target" />
      </div>
      {isBest && (
        <span
          aria-label="Best round"
          className="h-1.5 w-1.5 shrink-0 rounded-full bg-citron"
        />
      )}
      <span className="ml-auto font-serif text-[18px] tabular-nums text-fg">
        {entry.score.toFixed(1)}
      </span>
    </div>
  );
}

function Swatch({ hsb, label }: { hsb: { h: number; s: number; b: number }; label: string }) {
  return (
    <div
      aria-label={label}
      className="h-7 w-7 rounded border border-line-2"
      style={{ backgroundColor: hsbToHex(hsb.h, hsb.s, hsb.b) }}
    />
  );
}
