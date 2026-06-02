-- Speedrun: a new solo, time-boxed run mode. Studio-shaped by design — the
-- runs table is game- and mode-agnostic: `mode` is free text with no CHECK
-- constraint, so 'speedrun' rows already insert cleanly. This migration only
-- refreshes the column documentation so the recognized values stay
-- discoverable; there is intentionally no schema change.
--
-- Speedrun's extra shape rides entirely in the existing flexible game_data
-- JSON ({ ...guesses, targets, timeBudgetSec, roundsCompleted,
-- timedOutMidRecall }), and round_scores is already variable-length, so an
-- unbounded round count needs nothing new. runs.ts / matches.ts stay
-- Hue-agnostic — they see 'speedrun' as just another string.

comment on column runs.mode is
  'run origin: ''daily'' | ''free'' | ''match'' | ''speedrun''. Free text by design — the table serves any game and any mode (studio-shaped).';
