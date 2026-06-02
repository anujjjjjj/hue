import {
  DEFAULT_MAX_PLAYERS,
  MAX_MAX_PLAYERS,
  MIN_MAX_PLAYERS,
} from '../../lib/db/matches';
import { MonoLabel } from './MonoLabel';

// Editorial player-count selector for the two match-creation entry points.
// Restrained: a single row of numeric chips for 2..8. The default (4) is
// highlighted on first paint and stays highlighted unless the user selects
// another. Disabled while a parent action is in flight (busy).

export function PlayerCountPicker({
  value,
  onChange,
  disabled,
  label = 'Players',
}: {
  value: number;
  onChange: (next: number) => void;
  disabled?: boolean;
  label?: string;
}) {
  const options: number[] = [];
  for (let n = MIN_MAX_PLAYERS; n <= MAX_MAX_PLAYERS; n++) options.push(n);

  return (
    <div className="flex w-full max-w-[360px] flex-col items-center gap-3">
      <MonoLabel className="text-dimmer" tracking={0.28}>
        {label}
      </MonoLabel>
      <div
        role="radiogroup"
        aria-label="Number of players"
        className="flex flex-wrap items-center justify-center gap-1.5"
      >
        {options.map((n) => {
          const selected = n === value;
          const isDefault = n === DEFAULT_MAX_PLAYERS;
          return (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={disabled}
              onClick={() => onChange(n)}
              className={[
                'h-9 w-9 rounded-full border font-mono text-[13px] tabular-nums transition-colors',
                selected
                  ? 'border-line-2 bg-fg text-bg'
                  : isDefault
                    ? 'border-line-2 bg-bg-2 text-fg hover:border-fg/40'
                    : 'border-line bg-bg-2 text-dim hover:border-line-2 hover:text-fg',
                'disabled:cursor-not-allowed disabled:opacity-50',
              ].join(' ')}
            >
              {n}
            </button>
          );
        })}
      </div>
    </div>
  );
}
