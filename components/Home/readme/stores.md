<!-- Part of `components/Home/README.md`. Its Sections list names every part. -->

## Stores

| Sub-view | Primary store(s) |
|----------|------------------|
| Visual dashboard | _Last mapped: 2026-10-20_ `lib/widgets/dashboard-store.ts` (`brain2-home-dashboard`: installed copies, style, Dash and Milled layouts; one blob for every Home tab), mirrored into `lib/home-widgets-store.ts` (`brain2-home-widgets`: order, hidden, Follow the clock); weather pin `lib/home-weather-store.ts` (`brain2-home-weather`); Countdown marks `lib/home-days-until-store.ts` (`brain2-home-days-until`) + optional Plan link `lib/home-days-until-event.ts`; Moon chart view width and time rate `lib/sky-motion-store.ts` (`brain2-sky-motion`); Language study words, levels, today's shuffle, and favorites `lib/vocab-store.ts` (`brain2-home-vocab`) |
| Habits | `lib/habits-store.ts` (+ `lib/time-tracking-store.ts` for auto-fill tags) |
| Plan | `lib/task-store.ts`, `lib/event-store.ts`, `lib/planned-action-store.ts` (`brain2-planned-actions`), append log via `lib/plan-text.ts` (`dayPlan-*` / `weekPlan-*` / `monthPlan-*`, hub-synced; draft survives refresh) |
| To Do | `lib/task-store.ts`, `components/Home/ToDo/todo-prefs.ts` (`cogs-todo-prefs`) |
| Goals | `lib/goals-store.ts` |
| Tracking | `lib/time-tracking-store.ts` (incl. per-day `dayNotes` append-log mirror with hub overlay so they survive reload, `untrackedNotes`, hidden pens, infinite scroll flags), `lib/sleep-store.ts`, `lib/task-store.ts`, `lib/event-store.ts`, `lib/work-session-store.ts`, `lib/pen-color-session-store.ts` |

The header **Needs Attention** card reads from `lib/task-store.ts` (via `lib/data/task-repository.ts`) and `lib/goals-store.ts`, and derives its rows with the pure selector in `lib/needs-attention.ts` (+ `lib/needs-attention.test.ts`). The gem count stays at 0 until both persist snapshots have hydrated, so a refresh does not paint the empty server tree against the vault. The card omits `stale` and `unclarified` (Inbox keeps that pile). `neglected` reuses `goalsNeedingAttention` and operation tree logs; `zombie` uses `daysPushed` / `weeksPushed` / entropy. The visible reason will become a dated count (GS-3: "pushed 9 times since Jul 3"); the id `zombie` may stay. Queue actions (kill / split) write through the repository when the user clicks them. Plan's rail will show the latest review handoff (GS-6). Both are Wave 13 in [`docs/ScienceandSanityBrain2.md`](../../../docs/ScienceandSanityBrain2.md).

See each subfolder's `README.md` for file-level detail.
