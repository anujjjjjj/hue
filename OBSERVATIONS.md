# Observations

Notes on things spotted while working, but deliberately **not** changed (out of
scope for the task at hand). Recorded per the working agreement.

## Blob: `onCollapseComplete` must be a stable reference

`Blob`'s collapse-completion effect lists `onCollapseComplete` in its dependency
array:

```ts
useEffect(() => { ... const done = setTimeout(() => onCollapseComplete?.(), ...) ...
  return () => clearTimeout(done);
}, [collapsing, onCollapseComplete]);
```

If a caller passes a callback whose identity changes on every render *and* that
caller re-renders during the ~500ms collapse window, the `done` timeout is
cleared and re-armed each render and **never fires** — `onCollapseComplete`
silently never runs. `Memorize` is immune because it passes the stable module
function `advanceToRecall`. Speedrun originally hit this (a per-frame clock tick
re-rendered the phase, churning the callback identity); fixed on the Speedrun
side by memoizing the callback + throttling the clock.

Not a bug today, but a sharp edge: a future caller could trip on it. A robust
fix would be to have `Blob` hold the latest `onCollapseComplete` in a ref and
keep it out of the effect deps, so any caller is safe regardless of callback
identity. Left alone here — the "decided, do not redesign" Blob is out of scope,
and §9 of the Speedrun spec explicitly says not to modify it.
