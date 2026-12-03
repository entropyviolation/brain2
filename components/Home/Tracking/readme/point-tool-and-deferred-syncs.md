<!-- Part of `components/Home/Tracking/README.md`. Its Sections list names every part. -->

## Point tool and deferred syncs
_Last mapped: 2026-10-20_

- Paint tools are Draw / Erase / Scissors / **Point** (`POINTER` in `cabinet/tracking-tool-mode.ts`). Point never paints: a click opens the block under it, a drag does nothing. Grids test `noPaint(selectedPenId)` (null or Point).
- Grid strokes call `paintMinutes` inside `deferSyncs` (`lib/defer-sync.ts`). Habit, keyword, coverage, tagged-count and pen-action syncs go through `runSync`, so they run after the next paint instead of blocking the erase/paint frame. Outside a stroke `runSync` runs at once.

## Day tubes popup

_Last mapped: 2026-10-22_

Time Grid → Display → **Day tubes** opens `grids/day-tubes-dialog.tsx`: an iframe of `public/day-tubes/index.html`, built by `docs/mockups/slants/time-grid-lab/build-app.sh`. The dialog posts the real Monday-first week from `useTimeTrackingStore` (every view, pens at the shown depth, instants skipped). Stepping past the week edge posts back a date and the grid's date follows. Only Day and Week scopes are live. **Planned:** real Weeks and Month feeds, a test for the dialog.

## Objectives for right now: links and times
_Last mapped: 2026-10-27._ Open objectives are **Now** or **Next** (`lane` on `NowObjective`). `addedAt` is when it joined the list. `stintStartedAt` runs only in Now, and stays after complete as the last time it entered Now. `workedMs` is the closed Now stints, not the open one, and not time spent in Next. `formatObjectiveWhen` is the one line: Now says `added … working on since …`, and `past Nm` when minutes are already banked; Next never says working on since; a done row is `{added} → {stint} · {total}m` from `objectiveWorkedMs`. A logged-already-done row stays `completed {time} · start unknown`. An older open row with no lane is Now if a stint is still open, otherwise Next. A parked row comes back in Next, with its banked minutes and no new stint. A refresh of a sitting that is still running does not clear lanes.

`now-objectives-list.tsx` is the popup (up to 440px). Each objective is a growing textarea. The step link is `StepSearchPicker` (inline, searchable, no floating menu). It is the same keycap as **Delete** and **Attach to task**, it reads **tie to step** until tied, and it shows only after that row is opened. The mode pair is two buttons, both visible, only after a step or a task is tied. The selected one stays raised. The other is grey and sunken. With a step: **counts toward** / **finishes step**. With a task and no step: **just a line** / **finishes task**. Picking an existing step still defaults to counts toward; a step made from the objective finishes. The entry dialog lists them under "Live tracked from Brain 2, objectives:" only when this block is the sitting Working on right now is painting, or the block already carries objectives. Adding one is only offered on that live sitting. The task card's Spent popover (`ToDo/SpentBlocks.tsx`) uses the same when-line when a segment is one objective, and still lets old ones be re-tied. The task's Time tab (`ItemTimeLedger`) keeps its clocks and uses that same line for the badge. A step's total counts a Now stint and banked `workedMs`. Time in Next does not count. **Planned:** finishing a task from an objective skips the completion popup and points.
