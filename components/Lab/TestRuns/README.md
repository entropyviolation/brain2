# `components/Lab/TestRuns/` — Tests

_Last mapped: 2026-12-01_

The **Tests** page at `/lab/tests` (`app/lab/tests/page.tsx`). Every test Brain2 has run, kept, from 2026-10-30
on: each case by its exact wording, each neuron inside it. The Agents desk (**All tests**) and the Agent bench
link here. It reads `/api/test-runs` and writes nothing. The store is `lib/test-runs/`.

## What it shows

- **Find** (rail 01): words narrow the runs. **Search every case** looks inside every stored case (wording,
  answer, expected, note) across every source.
- **Source** (02): a key per source with its run count. Code-test runs of a few files (other sessions running one
  test while they edit) are hidden until the switch under the keys is on or Code tests is picked; whole-suite runs
  always show. Checked in the browser on 2026-12-01: they were 99 of 283 runs.
- **Narrow** (03): agent, model, tag, has fails or not, and a date range.
- **Sets** (04): each set's pass rate over its runs as a line, and its last rate, the sets with the most runs first. A click keeps only that set and
  draws the big line on the main side.
- **Plate**: runs, cases, neurons and the pass rate over what is shown.
- **Runs**: newest first, with source, variant, models, cases, a pass meter and the neuron count.
- **By model**: runs, cases and pass rate per model over what is shown.
- **A run** (click a row): the plate, its chips and summary numbers, **This set over time** (click a dot to open
  that run), **Compare with** (the run before it by default) with the flip counts and every case that was gained,
  lost or changed, and the cases: lamp, exact wording, expected → got, time, neuron count, flip.
- **A case** (click one): the exact wording, expected and came back side by side, note and tags, the neurons as
  a tree in time order with a bar per step (click a step to read its data), and **the same line in every other
  run** that ever had that exact wording.

Esc closes a case, then a run, then a search, then leaves for `/lab/agents`. `?run=` and `?case=` in the address
open one directly.

## Files

| File | Role |
|---|---|
| `TestRunsLab.tsx` | The page: filters, sets, runs, the run view, the case search |
| `TestRunsParts.tsx` | Status lamp, meter, pass-rate line, neuron timeline, line history, case sheet |
| `test-runs.css` | What `../lab-frame.css` does not already give |
| `TestRunsLab.test.tsx` | Opens a run, sees the lost case, opens it, reads a ballot neuron |

**Planned:** start a run from the page; a per-neuron table across a run (as `../BimTests/` has for BIM chat);
labels edited on a case and saved back to a set.
