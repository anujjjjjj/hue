import { describe, expect, it } from 'vitest';
import { ordinalLower, ordinalUpper, rankRuns } from './leaderboard';

// rankRuns and the ordinal formatters are the load-bearing math for the
// 3+ player Match Results screen. The leaderboard layout, the placement
// verdict, the differential, the share card — all rely on the ranks being
// correct, especially around ties. Cover the boundaries.

const make = (id: string, totalScore: number) => ({ id, totalScore });

describe('rankRuns', () => {
  it('assigns 1..N for distinct scores', () => {
    const out = rankRuns([
      make('a', 30),
      make('b', 40),
      make('c', 20),
      make('d', 10),
    ]);
    expect(out.map((r) => [r.run.id, r.rank])).toEqual([
      ['b', 1],
      ['a', 2],
      ['c', 3],
      ['d', 4],
    ]);
  });

  it('shares rank and skips for ties in the middle (1, 2, 2, 4 style)', () => {
    const out = rankRuns([
      make('a', 38),
      make('b', 32),
      make('c', 32),
      make('d', 25),
    ]);
    expect(out.map((r) => r.rank)).toEqual([1, 2, 2, 4]);
  });

  it('shares rank 1 for top ties (both get rank 1, then rank 3)', () => {
    const out = rankRuns([
      make('a', 40),
      make('b', 40),
      make('c', 28),
      make('d', 20),
    ]);
    expect(out.map((r) => r.rank)).toEqual([1, 1, 3, 4]);
  });

  it('three-way tie shares the same rank', () => {
    const out = rankRuns([
      make('a', 30),
      make('b', 30),
      make('c', 30),
      make('d', 18),
    ]);
    expect(out.map((r) => r.rank)).toEqual([1, 1, 1, 4]);
  });

  it('treats scores within 0.05 as tied (matches the duel tie threshold)', () => {
    const out = rankRuns([make('a', 30.02), make('b', 30.0), make('c', 29.9)]);
    expect(out.map((r) => r.rank)).toEqual([1, 1, 3]);
  });

  it('treats a >0.05 gap as a true rank break', () => {
    const out = rankRuns([make('a', 30.1), make('b', 30.0), make('c', 29.9)]);
    expect(out.map((r) => r.rank)).toEqual([1, 2, 3]);
  });

  it('handles the empty list without exploding', () => {
    expect(rankRuns([])).toEqual([]);
  });

  it('preserves the input row payload on the way out', () => {
    const out = rankRuns([
      make('a', 20),
      make('b', 30),
    ]);
    expect(out[0].run).toEqual({ id: 'b', totalScore: 30 });
    expect(out[1].run).toEqual({ id: 'a', totalScore: 20 });
  });
});

describe('ordinalUpper / ordinalLower', () => {
  it('handles the basic cases', () => {
    expect(ordinalUpper(1)).toBe('1ST');
    expect(ordinalUpper(2)).toBe('2ND');
    expect(ordinalUpper(3)).toBe('3RD');
    expect(ordinalUpper(4)).toBe('4TH');
    expect(ordinalUpper(5)).toBe('5TH');
    expect(ordinalUpper(8)).toBe('8TH');
  });

  it('handles 11/12/13 as the teen exceptions', () => {
    expect(ordinalUpper(11)).toBe('11TH');
    expect(ordinalUpper(12)).toBe('12TH');
    expect(ordinalUpper(13)).toBe('13TH');
  });

  it('handles 21, 22, 23 as normal endings', () => {
    expect(ordinalUpper(21)).toBe('21ST');
    expect(ordinalUpper(22)).toBe('22ND');
    expect(ordinalUpper(23)).toBe('23RD');
  });

  it('lower mirrors upper', () => {
    expect(ordinalLower(1)).toBe('1st');
    expect(ordinalLower(2)).toBe('2nd');
    expect(ordinalLower(3)).toBe('3rd');
    expect(ordinalLower(11)).toBe('11th');
  });
});
