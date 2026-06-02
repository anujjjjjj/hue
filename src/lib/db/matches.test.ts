import { describe, expect, it } from 'vitest';
import {
  clipRunsToCapacity,
  isMatchExpired,
  isMatchFull,
  normalizeMatchId,
  type MatchRow,
  type MatchRunRow,
} from './matches';

// Pure-function guards around the match flow. The RPC and the network
// layer aren't covered here — those are exercised live against Supabase.

const makeMatch = (overrides: Partial<MatchRow> = {}): MatchRow => ({
  id: 'AB23CD',
  gameId: 'hue',
  seed: 'seed',
  createdBy: '00000000-0000-0000-0000-000000000001',
  createdByRunId: null,
  status: 'open',
  maxPlayers: 4,
  createdAt: '2026-05-30T00:00:00Z',
  expiresAt: '2026-06-30T00:00:00Z',
  ...overrides,
});

const makeRun = (id: string, createdAt: string): MatchRunRow => ({
  id,
  playerId: 'p',
  matchId: 'm',
  totalScore: 30,
  roundScores: [6, 6, 6, 6, 6],
  gameData: null,
  createdAt,
});

describe('normalizeMatchId', () => {
  it('uppercases and accepts valid ids', () => {
    expect(normalizeMatchId('ab23cd')).toBe('AB23CD');
    expect(normalizeMatchId('  XYZ234 ')).toBe('XYZ234');
  });
  it('rejects too-short or too-long ids', () => {
    expect(normalizeMatchId('ABC')).toBeNull();
    expect(normalizeMatchId('ABCDEFG')).toBeNull();
  });
  it('rejects ambiguous characters (0 O 1 I L)', () => {
    expect(normalizeMatchId('0BCDEF')).toBeNull();
    expect(normalizeMatchId('OBCDEF')).toBeNull();
    expect(normalizeMatchId('1BCDEF')).toBeNull();
    expect(normalizeMatchId('IBCDEF')).toBeNull();
    expect(normalizeMatchId('LBCDEF')).toBeNull();
  });
});

describe('isMatchExpired', () => {
  it('true for explicit expired status', () => {
    expect(isMatchExpired(makeMatch({ status: 'expired' }))).toBe(true);
  });
  it('true if expires_at is in the past', () => {
    expect(
      isMatchExpired(
        makeMatch({ expiresAt: '2020-01-01T00:00:00Z' }),
      ),
    ).toBe(true);
  });
  it('false for an open match with future expiry', () => {
    expect(
      isMatchExpired(makeMatch({ expiresAt: '2099-01-01T00:00:00Z' })),
    ).toBe(false);
  });
  it('false with null expires_at (would mean no expiry was set)', () => {
    expect(isMatchExpired(makeMatch({ expiresAt: null }))).toBe(false);
  });
});

describe('isMatchFull', () => {
  it('true when match status is full', () => {
    expect(isMatchFull(makeMatch({ status: 'full' }), 0)).toBe(true);
  });
  it('true when run count meets capacity even if status still open', () => {
    expect(isMatchFull(makeMatch({ maxPlayers: 4 }), 4)).toBe(true);
    expect(isMatchFull(makeMatch({ maxPlayers: 4 }), 5)).toBe(true);
  });
  it('false when below capacity and not yet flipped', () => {
    expect(isMatchFull(makeMatch({ maxPlayers: 4 }), 3)).toBe(false);
  });
});

describe('clipRunsToCapacity', () => {
  it('is a no-op when at or below cap', () => {
    const runs = [
      makeRun('a', '2026-05-30T00:00:00Z'),
      makeRun('b', '2026-05-30T00:00:01Z'),
    ];
    expect(clipRunsToCapacity(runs, 4)).toEqual(runs);
  });
  it('keeps the earliest N by createdAt when overflowing', () => {
    const runs = [
      makeRun('c', '2026-05-30T00:00:02Z'),
      makeRun('a', '2026-05-30T00:00:00Z'),
      makeRun('d', '2026-05-30T00:00:03Z'),
      makeRun('b', '2026-05-30T00:00:01Z'),
    ];
    const out = clipRunsToCapacity(runs, 2);
    expect(out.map((r) => r.id)).toEqual(['a', 'b']);
  });
  it('breaks ties on createdAt deterministically using id', () => {
    const same = '2026-05-30T00:00:00Z';
    const runs = [
      makeRun('zzz', same),
      makeRun('aaa', same),
      makeRun('mmm', same),
    ];
    const out = clipRunsToCapacity(runs, 2);
    expect(out.map((r) => r.id)).toEqual(['aaa', 'mmm']);
  });
});
