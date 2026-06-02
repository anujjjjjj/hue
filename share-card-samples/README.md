# Share-card samples

Eyeball-regression aid for the canvas share-card renderer (`src/lib/shareCard.ts`).
These are rendered from fixed fake inputs so a future change can be sanity-checked
by re-rendering the same inputs and comparing against these baselines. This is a
deliberately low-tech check — there is no automated pixel-diff harness.

## Files

- `2p-duel-BEFORE-overlap-bug.png` — the original bug: both players' per-round
  scores were drawn in the narrow centre gap between the two swatch pairs, so the
  numbers collided into illegible glyphs. Kept as a record of what we fixed.
- `2p-duel-normal.png` — fixed duel card, mixed scores.
- `2p-duel-perfect-scores.png` — three-digit `10.0` scores on both sides.
- `2p-duel-1char-names-low-scores.png` — single-character names, low scores.
- `2p-duel-tied.png` — every round tied (both scores dim — no winner highlight).
- `2p-duel-blowout.png` — large differential.
- `4p-leaderboard.png` — the 3+ player leaderboard variant (incl. a 16-char name
  that exercises the name-truncation path). This variant did **not** have the
  overlap bug; included for completeness.
- `speedrun-*.png` — the Speedrun variant across run lengths (3 / 8 / 14 / 30
  rounds, mixed tiers). The per-round guess strip scales from legible squares
  (short runs) to a dense band (long runs); these baselines cover both ends.

## How these were rendered

`shareCard.ts` is a browser canvas renderer, so it can't run under plain Node.
The samples were produced with a throwaway harness (not committed — it needs
`node-canvas` and the Google font files, neither of which is a project dep):

1. Bundle the renderer for Node:
   `esbuild src/lib/shareCard.ts --bundle --format=esm --platform=node --outfile=shareCard.mjs`
   (the only runtime imports are `color.ts`, `daily.ts`, `run.ts`; the
   `gameStore` import is type-only and erased.)
2. Register `Fraunces` (500), `JetBrains Mono` (500), `Inter Tight` (500) via
   `registerFont`, then shim `globalThis.document.createElement('canvas')` to a
   `node-canvas` canvas whose `toBlob` wraps `toBuffer('image/png')`.
3. Call `renderMatchShareCard` / `renderLeaderboardShareCard` with the fake
   inputs (two distinct names, distinct scores, all five rounds filled) and write
   the buffer to disk.

To regenerate after a renderer change, repeat with the same inputs and eyeball
the diff against these files.
