import { getSupabase } from './client';
import { getPlayerId } from './player';

export type RunMode = 'daily' | 'free' | 'match' | 'speedrun';

export interface SubmitRunInput {
  gameId: string;
  mode: RunMode;
  seed: string;
  /** 'YYYY-MM-DD' UTC for Daily; omitted otherwise. */
  dateKey?: string;
  /** Set for runs that participate in a match (joiner path). */
  matchId?: string;
  roundScores: number[];
  totalScore: number;
  /** Free-form per-game payload — Hue stores `{ guesses: HSB[] }`. */
  gameData?: unknown;
}

/** Result envelope for submitRun. The 'match_full' status is the signal the
 *  caller uses to route the late arrival to the Match Full screen — distinct
 *  from a generic null/error so we don't swallow a real backend failure as a
 *  capacity event (and vice versa). */
export type SubmitRunResult =
  | { status: 'ok'; runId: string }
  | { status: 'match_full' }
  | { status: 'error' }
  | { status: 'no_backend' };

/** Insert a completed run. Returns a result envelope.
 *
 *  For match runs we go through the submit_match_run RPC, which takes a
 *  per-match advisory lock and atomically rejects late submissions once
 *  max_players is reached. Non-match runs (Daily, Free Play) keep the
 *  direct insert — no capacity to enforce.
 *
 *  Never throws; the caller treats { status: 'error' } as "skip the
 *  leaderboard, the local UX is still authoritative" (per BACKEND.md). */
export async function submitRun(
  input: SubmitRunInput,
): Promise<SubmitRunResult> {
  const supabase = getSupabase();
  if (!supabase) return { status: 'no_backend' };

  if (input.matchId) {
    try {
      const { data, error } = await supabase.rpc('submit_match_run', {
        p_game_id: input.gameId,
        p_player_id: getPlayerId(),
        p_seed: input.seed,
        p_match_id: input.matchId,
        p_round_scores: input.roundScores,
        p_total_score: input.totalScore,
        p_game_data: input.gameData ?? null,
      });
      if (error) {
        console.warn('[hue] submitRun (match) failed (non-fatal)', error);
        return { status: 'error' };
      }
      // The RPC returns NULL on capacity/expired/missing. Treat that as
      // the late-arrival signal — the caller will route to Match Full.
      if (data === null || data === undefined) {
        return { status: 'match_full' };
      }
      return { status: 'ok', runId: data as string };
    } catch (err) {
      console.warn('[hue] submitRun (match) threw (non-fatal)', err);
      return { status: 'error' };
    }
  }

  try {
    const row = {
      game_id: input.gameId,
      player_id: getPlayerId(),
      mode: input.mode,
      seed: input.seed,
      date_key: input.dateKey ?? null,
      match_id: null,
      round_scores: input.roundScores,
      total_score: input.totalScore,
      game_data: input.gameData ?? null,
    };
    const { data, error } = await supabase
      .from('runs')
      .insert(row)
      .select('id')
      .single();
    if (error || !data) {
      console.warn('[hue] submitRun failed (non-fatal)', error);
      return { status: 'error' };
    }
    return { status: 'ok', runId: data.id as string };
  } catch (err) {
    console.warn('[hue] submitRun threw (non-fatal)', err);
    return { status: 'error' };
  }
}

/** Attach an existing run (originally inserted with match_id = null) to a
 *  newly-created match. Used by the "Challenge after I played" flow.
 *  Best-effort; returns true on success. */
export async function attachRunToMatch(
  runId: string,
  matchId: string,
): Promise<boolean> {
  const supabase = getSupabase();
  if (!supabase) return false;
  try {
    const { error } = await supabase
      .from('runs')
      .update({ match_id: matchId })
      .eq('id', runId);
    if (error) {
      console.warn('[hue] attachRunToMatch failed (non-fatal)', error);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('[hue] attachRunToMatch threw (non-fatal)', err);
    return false;
  }
}
