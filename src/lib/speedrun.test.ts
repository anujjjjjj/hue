import { describe, it, expect } from 'vitest';
import { makeColorStream } from './rng';
import {
  formatBudgetShort,
  formatClock,
  speedrunStats,
  type SpeedrunRoundEntry,
} from './speedrun';

describe('makeColorStream', () => {
  it('same seed -> identical sequence, indefinitely', () => {
    const a = makeColorStream('sprint-1');
    const b = makeColorStream('sprint-1');
    for (let i = 0; i < 500; i++) {
      expect(a()).toEqual(b());
    }
  });

  it('different seeds diverge', () => {
    const a = makeColorStream(1);
    const b = makeColorStream(2);
    expect(a()).not.toEqual(b());
  });

  it('every drawn color stays in the gameable range', () => {
    const next = makeColorStream('range-check');
    for (let i = 0; i < 1000; i++) {
      const c = next();
      expect(c.h).toBeGreaterThanOrEqual(0);
      expect(c.h).toBeLessThan(360);
      expect(c.s).toBeGreaterThanOrEqual(45);
      expect(c.s).toBeLessThanOrEqual(95);
      expect(c.b).toBeGreaterThanOrEqual(55);
      expect(c.b).toBeLessThanOrEqual(95);
    }
  });

  it('a resumed stream from the same seed matches a continuous one', () => {
    // Reproducibility guarantee a future shareable-sprint would lean on:
    // the Nth color is a pure function of (seed, N).
    const continuous = makeColorStream(42);
    const first10 = Array.from({ length: 10 }, () => continuous());
    const replay = makeColorStream(42);
    const replay10 = Array.from({ length: 10 }, () => replay());
    expect(replay10).toEqual(first10);
  });
});

describe('formatBudgetShort', () => {
  it('formats the three tiers', () => {
    expect(formatBudgetShort(60)).toBe('60s');
    expect(formatBudgetShort(180)).toBe('3m');
    expect(formatBudgetShort(300)).toBe('5m');
  });
});

describe('formatClock', () => {
  it('rounds up to whole seconds and pads', () => {
    expect(formatClock(60)).toBe('1:00');
    expect(formatClock(48.3)).toBe('0:49');
    expect(formatClock(9.1)).toBe('0:10');
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(125.4)).toBe('2:06');
  });

  it('never goes negative', () => {
    expect(formatClock(-3)).toBe('0:00');
    expect(formatClock(-3, 1)).toBe('0:00.0');
  });

  it('shows one decimal in the danger zone', () => {
    expect(formatClock(9.34, 1)).toBe('0:09.3');
    expect(formatClock(3.0, 1)).toBe('0:03.0');
    expect(formatClock(10.0, 1)).toBe('0:10.0');
  });
});

describe('speedrunStats', () => {
  const mk = (score: number): SpeedrunRoundEntry => ({
    guess: { h: 0, s: 0, b: 0 },
    target: { h: 0, s: 0, b: 0 },
    score,
    deltaE: 0,
  });

  it('handles the empty run', () => {
    expect(speedrunStats([])).toEqual({
      count: 0,
      total: 0,
      avg: 0,
      best: 0,
      bestIndex: -1,
    });
  });

  it('computes count, total, avg, best and bestIndex', () => {
    const s = speedrunStats([mk(7.8), mk(6.4), mk(9.1), mk(5.0)]);
    expect(s.count).toBe(4);
    expect(s.total).toBeCloseTo(28.3, 5);
    expect(s.avg).toBeCloseTo(7.075, 5);
    expect(s.best).toBe(9.1);
    expect(s.bestIndex).toBe(2);
  });

  it('picks the first round on a best-score tie', () => {
    const s = speedrunStats([mk(9.1), mk(9.1), mk(4.0)]);
    expect(s.bestIndex).toBe(0);
  });
});
