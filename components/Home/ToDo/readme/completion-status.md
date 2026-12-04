<!-- Part of `components/Home/ToDo/README.md`. Its Sections list names every part. -->

## Completion status (Feature 9)

Each row has an **active lamp** (`toggleTodoActiveLamp`). It toggles **active** ↔ **partial**. Both stay on the default **Open** list, so turning the lamp off and on again does not hide the row. Deferred, cancelled, missed, and done are not on that click — a row already in one of those statuses returns to active. Set the rest from item detail. **Done** and **Missed** stay engraved verb keys (and keyboard D / M). The header **Status** filter (Show bay) narrows the lists by lens — `Open` (active+partial, the default), `Active & available` (open and dependency-unblocked), a single status, or `All`.

_Last mapped: 2026-10-25._ The closed-row tube is σ (`splitPercent` in `lib/tree-math.ts`), the same average the task card prints beside Progress. No steps reads **0%**. It is not the estimate as a fraction of an 8-hour day (30 minutes used to read 6%), and it is not the weighted step percent. Minutes stay a separate `Nm` label.

## Available now (#253)

**Show → Available now** (default **off**, persisted in `brain2-todo-prefs`, legacy alias `cogs-todo-prefs`) hides rows with unmet `dependencies`. The predicate is `lib/available-tasks.ts` — same as Scheduler: a dep blocks only when that task exists and is still open work (not done, not missed). Ghost ids do not hide the row. This is independent of the Status lens.

## WIP warning (#19)

_Last mapped: 2026-10-25._ **In progress** = `status === "partial"` (started, not done). Soft cap defaults to **3**, still editable in To Do settings (`wipLimit`). The lace sentence `N in progress (cap M) — warning only, not a block` is hidden. It used to sit between the fascia and the list, and that section is not drawn. The cap stays in the model. `formatWipWarning` still builds the sentence. The header glass still names the count when it is over the cap, and the load instrument still shows `N of cap M` and warms its POWER lamp. No hard stop, no auto-reschedule.

## Neutral words, the notice dot, attention given (Phase 15 B)

_Last mapped: 2026-10-25._ Built. House rule: [No "should"](../../../../docs/DESIGN_STYLE.md#no-should). Plan: [`docs/archive/TODO_REDESIGN.md`](../../../../docs/archive/TODO_REDESIGN.md) Phase 15 B.
- **Words.** The lid reads "Waiting since Tue" (a date past a week), from `waitingSinceLabel` in `TodoTable.tsx`. The push tube's title reads "Pushed ×3". Required reads "you marked this one", not "must be done". The comfort band `behind` reads "more than fits" (the key stays). Missed keeps its word, key and record; its tooltip reads "the window for it passed".
- **Ink.** The Missed key, the Missed well and its lamp, and the comfort `behind` arc are neutral ink, not red (`todo-chrome.css`). Warm red stays on estimate overruns only (`.is-over`).
- **Notice dot.** A row pushed 3+ times across day, week and month (`needsNotice`, `lib/notice-dot.ts`) shows a small ink dot after its name. Clicking it opens one line: "I'd like to understand what's going on with this one…". Enter saves a dated `noteLog` entry with `tag: "notice"` and `pushCount` (`withNoticeAnswer`). The dot stays quiet until the next push. It shows in item detail → Notes with the other entries, and on the task card (Phase 12).
- **Attention given.** The Done well has a quieter second line, "3 sittings · 2h10 of attention given" (`attention-given.ts`). It reads the Done tasks' `timeLogs` and Tracking blocks dated inside the period, deduped by `trackedTimeForItems`. A sitting is one counted block, or one log that names no counted block. A timed log with no `entryIds` over a painted block counts its minutes once but its sitting twice. Done rows show the level as lit `B G E`; unreached levels read `—` (Phase 10, [Steps](rituals-on-this-day.md#step-tiers-and-weighted-progress)).

## Overdue and the priority date

An open row shows "Waiting since Tue" (formerly `waiting Nd`) from the **priority date**: the earlier of the live scheduled day and the start of the earliest Undone period (`priorityDateOf` in `lib/scheduling.ts`), or an earlier deadline when one exists. Pushing the task onto a later day does not wipe how long it has already been waiting. The same date fills the row’s week and month overdue counts. Regret uses a deadline or `mustBeDoneBefore` first; with neither, it uses this priority date. The Priority sort itself is the urgency / importance / quick-win / entropy formula, plus `unlocks` when something waits on the row (below).

## Actions per row

| Action | Effect |
|--------|--------|
| Required | Toggles `todoMarks` for this period (lid jewel / keyboard R). On: the row moves to **Required**. Lives in the open lid, not on the closed row. |
| Prioritized | Toggles the prioritized mark (lid jewel). The row stays on **Assigned** unless it is also required. On a day that already has a morning review, this also updates `priorityTaskIds`. Lives in the open lid. |
| Done | Marks task done in store (same `complete` path as before; label **Done**); short flock then it leaves this list and appears under Done / Lists **Completed**. On the closed row. |
| Missed opportunity | Marks the task too late; it leaves this list and appears under Missed opportunities / Lists **Missed Opportunities**. No points. In the lid (with View). |
| Push | `pushTaskOnePeriod()` — next period on the To Do list, and the period being left stays Undone. On the closed row. |
| Start | Opens Just Start for the task. On the closed row. |
| View | Opens `TaskDetailPopup`. In the lid. |
| Delete | Deletes the task (confirms first). On the closed row. |
| Click name / Enter | Opens the clamshell lid (one at a time) |

Wave 13 (GS-9) keeps goal-complete and grade so partial work is credited.
[`docs/ScienceandSanityBrain2.md`](../../../../docs/ScienceandSanityBrain2.md).

## Deliberately skipped (this redesign)

| Idea | Reason |
|------|--------|
| Drag row onto Required / Assigned nameplates | Skip until accessible; jewels + **R** ship |
| Lift / Tuck promote-demote | No promote/demote step API without data loss |
| Side pad Note / Place / After / Goal | No existing fields; would need schema |
| Week/month day glasses | Would fork period cursor / filter state; period nameplate already moves the period |
| Sony day tape under comfort | Correctness risk on estimate writes / display order; meter ships without the tape |
| Extra fascia CRTs for Open / In progress / Still to confirm | Duplicate of load instruments |

## Options

- **Show / Sort** — _Last mapped: 2026-10-21._ On the fascia: Available now, Show all tasks, Status, Sort + direction, Formula. Rites follow the sun, the in-progress cap and Pace are in the gear. All tasks, Status, Sort and direction persist in `todo-prefs.ts` like Available now. Changing lens clears the Assigned search and closes Formula.
- **Show all tasks** — includes unscheduled tasks when enabled.
- Collapse long lists after 8 rows with "Show more".

## Panel fixes (2026-10-21)

_Last mapped: 2026-10-21._
- The ledger rows are a `useMemo` over the task store, not a copy in state, so the first paint is not empty.
- The task card's Required and Prioritized follow the lens. On Season they flip season marks, the same as the season lid, and the card plate reads **This season**. On Year they flip year marks and the plate reads **This year**. Push counts still read the month.
- Morning priorities skip tasks that no longer exist and dim done ones.
- The Other lens counts open the same way as the others (`isOpen`, not cleared from work).
- Done ignores a second click during the 380ms flock; flock and fold timers clear on unmount.
- Split and polish are planned in the project research note, not built.

## Related

- Lists smart lists (Daily/Weekly/Monthly To Do) read the same `task-store` scheduling fields.
- Next Actions also auto-manages **Completed** and **Missed Opportunities** lists (`na-smart-completed` / `na-smart-missed`) as real lists in that folder (open them from the tree).
- Scheduler funnel assigns the underlying schedule; this panel is the execution view.
