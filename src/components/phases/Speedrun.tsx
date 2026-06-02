import { useCallback, useEffect, useRef, useState } from 'react';
import { Blob } from '../blob/Blob';
import { ColorPicker } from '../picker/ColorPicker';
import { Button } from '../ui/Button';
import { MonoLabel } from '../ui/MonoLabel';
import { useGameStore } from '../../store/gameStore';
import {
  SPEEDRUN_COUNTDOWN_STEP_MS,
  SPEEDRUN_DANGER_SEC,
  SPEEDRUN_MEMORIZE_SEC,
  formatClock,
} from '../../lib/speedrun';

// The pre-start beats. Fraunces numerals, mono "GO" — the one gamey moment in
// Hue, kept short and dry so the player can settle before the clock starts.
const COUNTDOWN_STEPS = ['3', '2', '1', 'GO'] as const;

// End-of-run light bloom — the same soft white flash the blob uses on collapse.
const END_BLOOM_MS = 420;

type Sub = 'countdown' | 'memorize' | 'recall' | 'ending';

export function Speedrun() {
  const target = useGameStore((s) => s.speedrunTarget);
  const guess = useGameStore((s) => s.guess);
  const setGuess = useGameStore((s) => s.setGuess);
  const budget = useGameStore((s) => s.speedrunTimeBudget);
  const startedAt = useGameStore((s) => s.speedrunStartedAt);
  const rounds = useGameStore((s) => s.speedrunCompletedRounds);
  const shrinkStyle = useGameStore((s) => s.settings.shrinkStyle);
  const beginSpeedrunClock = useGameStore((s) => s.beginSpeedrunClock);
  const commitSpeedrunRound = useGameStore((s) => s.commitSpeedrunRound);
  const endSpeedrun = useGameStore((s) => s.endSpeedrun);

  const [sub, setSub] = useState<Sub>('countdown');
  const [countIdx, setCountIdx] = useState(0);
  const [progress, setProgress] = useState(0);
  // Bumped each round so the memorize Blob remounts fresh — its collapse state
  // is internal and must reset for the next shrink to fire.
  const [roundKey, setRoundKey] = useState(0);
  const [remaining, setRemaining] = useState<number>(budget);
  const [bloom, setBloom] = useState(false);

  // sub-phase mirror for the timer effect (which must not re-subscribe each
  // transition) and a one-shot guard so the timeout fires exactly once.
  const subRef = useRef<Sub>('countdown');
  subRef.current = sub;
  const endedRef = useRef(false);

  // --- Pre-start countdown: 3 · 2 · 1 · GO, then start the clock + first
  // memorize. ---
  useEffect(() => {
    if (sub !== 'countdown') return;
    if (countIdx >= COUNTDOWN_STEPS.length) {
      beginSpeedrunClock();
      setProgress(0);
      setRoundKey((k) => k + 1);
      setSub('memorize');
      return;
    }
    const id = setTimeout(
      () => setCountIdx((i) => i + 1),
      SPEEDRUN_COUNTDOWN_STEP_MS,
    );
    return () => clearTimeout(id);
  }, [sub, countIdx, beginSpeedrunClock]);

  // --- Memorize shrink: drive progress 0..1 over SPEEDRUN_MEMORIZE_SEC. The
  // Blob fires onCollapseComplete once it reaches the end + collapses. ---
  useEffect(() => {
    if (sub !== 'memorize') return;
    let raf = 0;
    let start: number | null = null;
    const tick = (now: number) => {
      if (start === null) start = now;
      const p = Math.min(1, (now - start) / 1000 / SPEEDRUN_MEMORIZE_SEC);
      setProgress(p);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [sub, roundKey]);

  // --- Global clock. One rAF loop tied to startedAt; fires the end-of-run
  // when it crosses zero. We only setState when the displayed (whole) second
  // changes — a per-frame setState would re-render the whole phase 60×/sec
  // (wasteful, and it churns child callback identities). ---
  const lastSecRef = useRef<number | null>(null);
  useEffect(() => {
    if (startedAt === null) return;
    let raf = 0;
    const tick = () => {
      const left = budget - (Date.now() - startedAt) / 1000;
      // Inside the danger zone the readout shows tenths, so update ~10×/sec;
      // otherwise once per whole second (calm, and cheap to re-render).
      const key =
        left <= SPEEDRUN_DANGER_SEC
          ? Math.floor(Math.max(0, left) * 10)
          : Math.ceil(left);
      if (key !== lastSecRef.current) {
        lastSecRef.current = key;
        setRemaining(left);
      }
      if (left <= 0 && !endedRef.current) {
        endedRef.current = true;
        triggerEnd();
        return; // stop ticking; we're ending
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // triggerEnd is stable for the life of this mounted phase.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startedAt, budget]);

  // Time's up. Mid-recall locks in the current guess (auto-commit); mid-memorize
  // doesn't count the round. Either way: a brief bloom, then results.
  function triggerEnd() {
    const wasRecall = subRef.current === 'recall';
    if (wasRecall) {
      // Commit the live picker state as-is.
      commitSpeedrunRound(useGameStore.getState().guess);
    }
    setSub('ending');
    setBloom(true);
    setTimeout(() => endSpeedrun(wasRecall), END_BLOOM_MS);
  }

  // Stable identity: the Blob keys its collapse-completion timer off this
  // callback's reference, so it MUST NOT change between renders or the timer
  // resets and recall never arrives. (Mirrors how Memorize passes the stable
  // module fn advanceToRecall.)
  const handleCollapseComplete = useCallback(() => {
    if (subRef.current === 'memorize') setSub('recall');
  }, []);

  function handleLockIn() {
    if (sub !== 'recall') return;
    commitSpeedrunRound(guess);
    setProgress(0);
    setRoundKey((k) => k + 1);
    setSub('memorize');
  }

  const total = rounds.reduce((sum, r) => sum + r.score, 0);
  const danger = remaining <= SPEEDRUN_DANGER_SEC;
  // Round currently in play (1-based). During 'ending' we've stopped playing.
  const roundNumber = rounds.length + 1;

  return (
    <div className="relative flex h-full flex-col items-center justify-center px-6">
      <Hud
        remaining={remaining}
        total={total}
        roundNumber={roundNumber}
        danger={danger}
        hidden={sub === 'countdown'}
      />

      {sub === 'countdown' && <Countdown idx={countIdx} />}

      {sub === 'memorize' && target && (
        <div
          key={`mem-${roundKey}`}
          style={{ width: 'min(70vw, 70vh)', height: 'min(70vw, 70vh)' }}
        >
          <Blob
            color={target}
            shrink={{ progress, style: shrinkStyle }}
            onCollapseComplete={handleCollapseComplete}
            className="h-full w-full"
          />
        </div>
      )}

      {sub === 'recall' && (
        <div className="flex w-full flex-col items-center gap-7">
          <div
            key={`rec-${roundKey}`}
            style={{ width: 'min(34vh, 44vw)', height: 'min(34vh, 44vw)' }}
          >
            <Blob color={guess} className="h-full w-full" />
          </div>
          <ColorPicker value={guess} onChange={setGuess} />
          <Button onClick={handleLockIn}>Lock it in</Button>
        </div>
      )}

      {/* End-of-run bloom — reuse of the blob's soft collapse flash. */}
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-1/2 h-1/2 w-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full"
        style={{
          background:
            'radial-gradient(circle, rgba(255,255,255,0.9) 0%, rgba(255,255,255,0.4) 30%, transparent 70%)',
          opacity: bloom ? 0.5 : 0,
          transform: `translate(-50%, -50%) scale(${bloom ? 1.8 : 0.2})`,
          transition: bloom
            ? `opacity ${END_BLOOM_MS}ms ease-out, transform ${END_BLOOM_MS}ms ease-out`
            : 'opacity 120ms ease-out',
        }}
      />
    </div>
  );
}

function Hud({
  remaining,
  total,
  roundNumber,
  danger,
  hidden,
}: {
  remaining: number;
  total: number;
  roundNumber: number;
  danger: boolean;
  hidden: boolean;
}) {
  return (
    <div
      className="pointer-events-none absolute inset-x-0 top-3 z-10 flex items-start justify-between px-6 transition-opacity duration-300 sm:px-10"
      style={{ opacity: hidden ? 0 : 1 }}
    >
      {/* Score — quiet, left. */}
      <div className="flex flex-col">
        <span className="font-serif text-[22px] leading-none tabular-nums text-fg sm:text-[26px]">
          {total.toFixed(1)}
        </span>
        <MonoLabel className="mt-1 text-dimmer" tracking={0.22}>
          pts
        </MonoLabel>
      </div>

      {/* Timer — the hero of the HUD, centered. */}
      <div className="flex flex-col items-center">
        <span
          className={`font-mono tabular-nums leading-none transition-all duration-300 ${
            danger
              ? 'text-danger text-[34px] sm:text-[40px]'
              : 'text-fg text-[30px] sm:text-[36px]'
          }`}
          style={{ letterSpacing: '0.04em' }}
        >
          {formatClock(remaining, danger ? 1 : 0)}
        </span>
      </div>

      {/* Round counter — quiet, right. */}
      <div className="flex flex-col items-end">
        <span className="font-serif text-[22px] leading-none tabular-nums text-dim sm:text-[26px]">
          R{roundNumber}
        </span>
        <MonoLabel className="mt-1 text-dimmer" tracking={0.22}>
          round
        </MonoLabel>
      </div>
    </div>
  );
}

function Countdown({ idx }: { idx: number }) {
  const step = COUNTDOWN_STEPS[Math.min(idx, COUNTDOWN_STEPS.length - 1)];
  const isGo = step === 'GO';
  return (
    <div className="flex flex-col items-center gap-6">
      <MonoLabel className="text-dim" tracking={0.3}>
        Sprint
      </MonoLabel>
      <span
        key={idx}
        className={
          isGo
            ? 'font-mono text-[clamp(56px,14vw,120px)] uppercase tracking-[0.1em] text-fg'
            : 'font-serif font-medium leading-none tracking-[-0.03em] text-[clamp(80px,20vw,200px)] text-fg'
        }
        style={{ animation: 'speedrunCountIn 360ms ease-out both' }}
      >
        {step}
      </span>
      <style>{`
        @keyframes speedrunCountIn {
          from { opacity: 0; transform: scale(0.82); }
          to   { opacity: 1; transform: scale(1); }
        }
      `}</style>
    </div>
  );
}
