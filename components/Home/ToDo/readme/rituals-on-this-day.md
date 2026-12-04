<!-- Part of `components/Home/ToDo/README.md`. Its Sections list names every part. -->

## Rituals on this day

The day lens lists each calendar-anchored rite on the day it belongs to. The rows are derived (`lib/ritual-todo.ts`). They are not stored tasks, so they stay off the week, month, and season lenses, off **Open list**, and off Push, Delete, and Missed. **Open** (or the name) opens the same walk as Header → Rituals (`RitualWalkDialog`). **Open** is a silver `.todo-cap`. Submitting the rite moves the row to **Done** for that day. A draft stays on the open list.

They sit at the top of **Assigned**, after any prioritized tasks, in this order: Morning, Night, then the period anchors, then Star Lord. The week is Monday–Sunday, the same week `getWeekString` already uses.

| Rite | Day |
|------|-----|
| Morning ritual | Every calendar day |
| Night ritual | Every calendar day |
| Start of week ritual | Monday |
| End of week ritual | Sunday |
| Start of month ritual | The 1st |
| End of month ritual | The last civil day (28, 29, 30, or 31) |
| Start of season ritual | 1 Jan, 1 Apr, 1 Jul, 1 Oct |
| End of season ritual | 31 Mar, 30 Jun, 30 Sep, 31 Dec |
| Start of year ritual | 1 January |
| End of year ritual | 31 December |
| Star Lord ritual · New moon | The local day that contains the new moon |
| Star Lord ritual · Full moon | The local day that contains the full moon (the mid-month rite; not the civil 15th) |
| Star Lord ritual · Birthday | The birthday in Settings. A Feb 29 birthday falls on 1 March in a common year |

### Rites follow the sun

_Last mapped: 2026-10-27._ With **Rites follow the sun** on (Show bay, day lens; default on), today's open list hides **Night ritual** until sunset and an unstarted **Morning ritual** from sunset on. A started (`partial`) or done rite is never hidden, nor is any rite on another day. The rule is `ritualHiddenAt` in `lib/ritual-todo.ts`; `ritualBoardFollowingSun` drops those rows from the open list only, so Done, lookups and walks keep the whole board (`openRitualBoard` in `desk/use-todo-desk-board.ts`). Header → Rituals and the Rituals menu never hide a rite. Off restores the old list exactly. Tests: `lib/ritual-todo-sun.test.ts`.

A day can carry more than one. 1 January is morning, night, start of month, start of season, and start of year. A birthday on a moon day is two Star Lord rows. There is no separate weekday schedule beyond Monday and Sunday, and no civil mid-month rite.

The Rituals menu is a different list. It keeps the current period's start available all period, the just-ended review after the period closes, and one extra day for yesterday's night and an undone Star Lord report. To Do does not repeat a rite on those later days.

## Inbox over 100

When the revisit Inbox holds more than 100 open ideas (Monkey brain does not count), the app adds one To Do for today named **process inbox information** (`lib/inbox-process-todo.ts`, mounted from `app/page.tsx` after the day rollover). Auto-push is on, so an unfinished copy moves to the next day instead of rolling up to the week. One open copy is enough, including a renamed system row or a task you already named that. Marking it done keeps the next copy off until the next local day, and only if the pile is still over 100. Deleting it, or marking it missed, puts a copy back on today while the pile is still over 100. At 100 or fewer, a copy already on the list stays.

## Required, prioritized, assigned

Every open row on a period is **assigned** — that is the schedule. Two extra marks live on `Task.todoMarks` (`lib/todo-commitment.ts`), one period at a time:

| Mark | List |
|------|------|
| Required | Leads the one list. The row carries the small Required gem before its name and a slightly lighter face; an engraved hairline (`.todo-req-rule`) closes the run. Absolutely must be done. |
| Prioritized | Follows the Required rows, with the Prioritized jewel lit (same jewel morning-review priorities use). Always pinned ahead of the selected sort. |
| Neither | The rest of the list, unmarked metal. |

_Last mapped: 2026-12-01._ Required and Assigned used to be two bands, each with its own title and count, and search sat on the Assigned bar only. That split read as two lists and cost a header row, so they are one **Tasks** region now. The bar above it holds the search and one readout, `9 open · 3 required`. Required rows do not count toward the 8-row fold (`COLLAPSE_THRESHOLD` in `ledger/TodoTable.tsx`). The phone keeps its own layout.

A row can be both. Marks are per period: required this week is not required today. Day priorities from the morning ritual (`priorityTaskIds`) also read as prioritized for that day. Set the marks from the lid jewels (**Required** / **Prioritized**), keyboard **R**, item detail **Required and prioritized** (Scheduling), the morning ritual, or the start ritual. Done and Missed stay the lists they already were.

**Marks follow a push** (2026-10-15). Every same-grain push copies the leaving period's Required / Prioritized onto the destination period, merged with any mark already there. The old mark stays as history. The helper is `carryTodoMarksPatch` (`lib/todo-commitment.ts`), called from:
- `pushTaskOnePeriod` (manual Push, and review push);
- `pushUndoneFields` (Undone Push, Scheduler card, ritual push);
- `autoPushOneStep` (auto-push, hop by hop);
- `pushYearUndoneFields`.

A morning-ritual priority (`priorityTaskIds`) pushed off its day becomes a real Prioritized mark on the new day. Roll-up to a coarser grain (day → week) does not carry. Tests: `lib/todo-marks-carry.test.ts`.

## Period load

Under the period title, a strip (`TodoLoadPanel`) shows equal-height cells:

| Cell | Meaning |
|------|---------|
| Days left | Hidden on the **day** lens. On week, month, and season: calendar days from today through the end of the period, including today. Week and month read `2 days left in week`. A season reads `N days left in season`, a year `N days left in year`. |
| Working hours left | Future days × 10 hours, plus hours left today before 11pm. Clock hours (24h days) sit as a Casio sub-read and in the comfort tooltip — comfort still uses working hours. |
| Est hours of work remaining | Sum of the minutes that count on each open row, filtered by scope latch lamps (**All assigned** / **Required** / **Required + prioritized**). Via-channel shows estimate hours against working hours. Tasks with no estimate are named; the count opens those lids. |
| Comfort | Analog needle: estimated hours × 2 (Hofstadter) ÷ **working** hours. Under 1 is green **manageable**. From 1 through 10 is violet **overfilled**. Above 10 is red **behind**. Hub shows the ratio in CRT green `#74c695`. |
| Scope | Latching lamps that re-aim the same estimate data (not pastel pills). |
| In progress | Tek POWER lamp dim under the soft cap, rose when over. Sentence stays `N in progress (cap M)`. |

The one list has a Casio search at the very top (**Search all tasks**). It matches the task name and any step name, including steps inside steps, on every row, Required included.

## Steps

_Last mapped: 2026-10-16._ Steps live in the open lid's **Steps** fold (default open), drawn by the shared `StepTree` (`components/steps/README.md`). One row per step: fold chevron and count, tick, dot, name, then Needs…, ▶ (every open step), minutes, spent, counts and delete. Hairline guides show depth. No blank line waits: an empty tree shows **Add the first step**, each open branch ends in one quiet **+ step**, and each row has a hover **+** for a child. In the composer, Enter commits and goes a level deeper, empty Enter steps out, Shift+Enter stays, and a multi-line paste makes several steps. Folds are remembered per step.

Move steps like files: click selects (click again to rename), Shift-click a range, Cmd/Ctrl-click toggles. Drag the dot to move the selection: a row's edge drops before or after it, its middle nests. With focus on a step row, Alt+↑/↓ reorders, Tab nests, Shift+Tab lifts, ↑/↓ move focus. Keys pressed in the tree stay there, so D / M / P / R act only once focus leaves it. **Esc** clears a step selection first, and the next Esc closes the lid. A move is one undo.

**Time** is one segmented control: +15, −5, and 5/15/30/60 write the typed estimate; the minutes field sits beside that control. **counts Nm** and the step readout (`0/2` and the weighted bar, or the level gauge) sit beside it. The nested sum still wins when heavier. Checking a step does not check its parent. `hiddenFromTodo` is unchanged for tasks already hidden; the row no longer offers Hide.

**Hide locked** (Show bay, default off) hides steps waiting on an open prerequisite (with inherited waits) and, on the ledger, rows with unmet `dependencies` (the rows Available now hides). Only prerequisites lock (`lib/prereqs.ts`); an unfinished step or task is never hidden. **Show next only** (Show bay, default off) shows a branch's next step and a dim **+ N more**; one click opens it. Whenever Hide locked, Show next only or the sun rule hides anything, one calm line closes the lid or the Assigned list: "Everything else is waiting, not forgotten. · 3 hidden". The count peeks at them without turning the switch off (`peekHidden` in `desk/use-todo-desk.ts`). The Tier filter's hidden steps join the lid's count.

### Step tiers and weighted progress

_Last mapped: 2026-10-16._ Phase 10 (slice N) of [`docs/archive/TODO_REDESIGN.md`](../../../../docs/archive/TODO_REDESIGN.md#phase-10-tiers-inside-a-task-and-weighted-progress).
- Each lid step has a `B · G · E` tag (click cycles B → G → E → inherit) and a spark mark (`StepTierMarks`, `components/steps/`). No tier inherits; a top-level step with none is Goal.
- **Step tier** in the Show bay (`todo-filters.tsx` `TierKeys`; All / B / G / E; `todo-prefs` `tierView`, default All) filters every lid to that level's view, containers greyed. The readout then says "counts 45m for Goal" (`tierMinutes`).
- Counts stay counts. _Last mapped: 2026-10-25._ The closed row's Done cell is the habits glass tube (`PercentLedBar`), filled to σ (`splitPercent` in `lib/tree-math.ts`). That is the average of each top-level part's done ends over its ends, rounded the same way as the task card Progress subtitle (`ends · ρ … · σ …`). Three B / G / E percents were the wrong figure for this cell; the card already shows the one average. `todoCompletionPercent` (each child an equal share of its parent) stays in the model and in the step-chip title. On an uneven tree it is not σ, so the tube does not use it. The lid readout still shows the level gauge (`LevelGauge`) when the task has step tiers, and one weighted bar when it does not. The task card and item detail keep Begin / Grow / End. The Done column stays `minmax(9rem, max-content)` so the tube has a track of its own and does not paint over Tier, State, or Time.
- **Done at a level.** _Last mapped: 2026-10-16._ The row shows **Done at B** / **Done at G** beside **Done** once that level is reached and it is not the top level (`TodoTable.tsx`). It calls `completeTask(id, { level })`. Plain Done on a tiered task stamps the top non-empty level (`updateTask` in `lib/task-store.ts`); reopening clears `Task.tierReached`. With no list Points rule (and no override), the level pays the house tier amount (`resolveCompletionPoints`). Done rows show the level as lit `B G E`; unreached levels read `—` (`DoneTodoSection.tsx`). Tests: `lib/done-at-level.test.ts`, `todo-panel.test.tsx`.

**Flags**, **Time**, and **Steps** each collapse. The choice is shared across rows and stored in `lidCollapsed` (`todo-prefs`). Default is all open. The header already shows the name, and when the lid is open that header is the edit field — the body does not repeat it.

**Undone** appears only when the focused day, week, or month is already over. Today, this week, and this month stay the open To Do list. A task can be Undone for any number of periods at once, and those periods do not cancel each other. Miss Monday, push it to Tuesday, miss Tuesday: Monday's Undone list and Tuesday's Undone list both still contain it. Finishing it on Wednesday puts it on Done for Wednesday and leaves Monday and Tuesday as Undone (`Finished later`, no action keys). Finishing it on the same day it was scheduled puts it on Done for that day, not Undone.

**Scheduled** here means the To Do period fields: `scheduledDate`, `scheduledWeek`, `scheduledMonth`, `scheduledYear`. That is the open list for that day, week, or month. A trip itinerary with dates is scheduled in that same sense and has nothing to do with the Scheduler tab. The **Scheduler** is the funnel that sorts to-do lists into periods, and it only includes an item when **Send to Scheduler** (`scheduleable`) is on. Undone and Auto-push do not turn that on.

Each open row says where the task lives now (`Now on this week`, a later date, or `Unscheduled`).

| Action | Effect |
|--------|--------|
| Assimilate | If it is still sitting on this past period, roll it onto the coarser To Do list (day → that week → that month → that year). The period stays Undone. |
| Push | Schedule it on the next day / week / month that is still open (a stale next step lands on today / this week / this month) and increment that period's push count once. The period you pushed from stays Undone. |
| Discard | Cancel it (`status: "cancelled"`) and clear the live schedule. That placement is `resolved: "discarded"` and leaves Undone. Other periods' history stays. |

A push from anywhere else records the period being left the same way, so it shows up here:

| Push | What it writes |
|------|----------------|
| Open-list **Push** | `pushTaskOnePeriod` — next day, week, or month from the live period, plus that period on `schedulePlacements`. An optional why can sit on that placement as `missReason`. Skip still pushes |
| Undone **Push** | Next period of that grain that is still open. Same optional why. Assimilate and Discard do not ask |
| Review carry-over / review **Push** | `pushFieldsForReviewPeriod` (day / week / month go through `pushTaskOnePeriod`) |
| Message ingest ritual push | `pushTaskOnePeriod` |
| **Auto-push** | When the period ends, if item detail **Auto-push** is on (default off). Same grain: week 1 unfinished becomes Undone for week 1 and scheduled (`scheduledWeek`) for week 2. Each missed day or week on the way is recorded, and the push counter increments. Off: the unfinished period rolls to the coarser list instead, still Undone for the period that ended, and the push counter does not increment. |

Missed, cancelled, hidden, and discarded placements stay out of Undone. The status bar adds `N undone` on a past period. Those rows are not repeated in that period's open table.

**Add Task** creates a real task via `createScheduledTodoTask()` + `addTask()`. The id is `todo-<time>-<counter>` so several lines in one turn each land. It is scheduled to the active tab at the currently-focused date: day → `scheduledDate` (the focused day), week → `scheduledWeek`, month → `scheduledMonth` (local `YYYY-MM` via `getMonthKey`, the same key the month filter uses). Week/month tasks are assigned to that period's list only — no specific day is pinned. The chosen **tier** maps to `urgency`/`importance` via `tierToUrgencyImportance`. Plan's day sidebar uses the same factory, so items added there show up here unchanged. The Assigned foot composer writes the same path; matching an existing name offers that row instead of a duplicate.

The header **today's friend** does **not** only read this day's To Do slice. Species that lean To Do (puppy, foal, kitten, …) prefer it; others still can pick it when that pool is what is open. Hedgehogs lean daily habits; crows lean the whole **Next Actions** folder tree (`lib/friend-suggestion.ts`). Completed **and missed-opportunity** rows stay out. Click the friend again for a different suggestion; Escape, the bubble ×, or a click outside closes it. Plan: [`docs/FRIEND_COMPANION.md`](../../../../docs/FRIEND_COMPANION.md).

**Done** (`buildDoneTodoItems`) lists completions that `countsInDone`: Tasks **or** implied-action / habit logs (`type: "action"` / `loggedAction`). Increasing a Book’s pages read can appear here without the book itself being a daily Task. Completing a daily (or weekly/monthly) habit in the Habits grid writes the same kind of Done row (`lib/habit-done-log.ts`) for that calendar day, so it shows under Done today / this week / this month. Stopping **Working on this now** on an Operation writes `worked on {name}` the same way (`lib/operation-work-session.ts`), with the observed clock window from the live session.

**Painting the Tracking grid can write Done rows too.** A pen carrying a **default action format** turns each painted block into a row here — paint 1:00–1:15 of *Walking* and "Went for a walk" appears under Done today, named from the pen's template and filled in from the block (duration, clock, location, project). The rows are ordinary completed logged actions with deterministic ids (`pen-action-<entry or span id>`), so `lib/pen-action-sync.ts` upserts rather than duplicates them: retime or delete the block and the row follows. **Renaming the row here is permanent** — the sync only rewrites a title it still recognises as its own, so an edited name survives every later change to the block. See [`docs/PEN_ACTION_FORMATS.md`](../../../../docs/PEN_ACTION_FORMATS.md). A Tracking pen with a **default action format** logs a painted block the same way (`lib/pen-action-sync.ts`) — "Went for a walk" from a Walking block — and `todo-panel` mounts `usePenActionSync` so Done today stays in step even if Tracking is not open.
