# `components/Home/ToDo/` — To-Do Panel

The Home **To Do** sub-tab in **Brain2**. Day / week / month scoped task lists, plus **Season** and **Year** lenses, under a milled fascia (CRT title, period nameplate, Day/Week/Month/Season/Year keys, **Open list** on day/week/month, Show / Sort bays — Habits brushed metal, CRT glass, milled keys with room to breathe) and a readable instrument strip.

The **day** lens is Home’s selected day (`currentDate` / `setCurrentDate` from the dashboard). Previous day, next day, and Today on that nameplate call `setCurrentDate`, so the overview, Plan, and Tracking move with it. Week, month, season, and year nameplates keep a **lens offset** inside To Do — local state that pages the sheet, not a second shell day. Previous, next, and Today on those nameplates do not call `setCurrentDate` and do not move Plan or Tracking. Until a coarse nameplate is used, that lens shows the period that contains the shared Home day (`lib/use-current-date.ts`). Leaving To Do forgets a paged week, month, season, or year; the shared day stays with Home.

**Open list** opens that period's To do list in Lists (`To do 8/31`, `To do 8/31-9/6`, `To do September 2026`). Season lists open tasks (active or partial) whose day, week, or month already falls in the quarter (`lib/seasons.ts`); missed, cancelled, deferred, and done stay off that list. Adding a task there schedules this month while the season is current, else the season's first month (`spanPlacement` in `span-lens.ts`). There is no quarter placement on the period ledger.

**Year** (_Last mapped: 2026-12-01_) is the same lens over a calendar year: open tasks with `scheduledYear`, or a day, week, month, or deadline in that year (`taskScheduledInYear`). It reuses the season sheet, row, load panel, and Required / Prioritized jewels, with year marks (`todoMarks` period `year`, key `YYYY`). Adding a task there writes `scheduledYear`. Logged done work lands on this month, or January of a past or future year. ‹ › pages a year. It was added because a new account showed no Year anywhere on To Do, and year-only tasks were only visible in Lists. `span-lens.ts` holds the shared season/year helpers for the desk and the phone page. The same folder also holds **Done** and, once the period has ended, **Undone** — the same rows as this panel. **To do** here is the period ledger’s narrow **prospective** set (`tasksProspectiveForPeriod` — open scheduled work); **Done** is retrospective completion during the period ([`docs/TEMPORAL_POLARITY.md`](../../../docs/TEMPORAL_POLARITY.md)). Default sort is **priority**; prioritized Assigned rows always lead. Language: [`docs/DESIGN_STYLE.md`](../../../docs/DESIGN_STYLE.md#milled-fascia).

## Public door

Home mounts **`TodoPanel`** from `todo-panel.tsx` (`components/Home/home-dashboard.tsx`).

Other rooms already import these helpers from `todo-utils.ts`:

| Export | Already imported by |
|--------|---------------------|
| `createScheduledTodoTask` | Plan day sidebar (`planned-tasks-sidebar.tsx`), morning review, ingest (`lib/ingest/apply-todos.ts`, `lib/ingest/apply-morning-gm.ts`) |
| `getTierFromTask` | Morning review, `lib/morning-todo-walk.ts`, Data `TodoPulseView` |
| `tierToUrgencyImportance` | `lib/morning-todo-walk.ts`, day-review tomorrow |
| `buildTodoItems`, `filterAndSortTodos` | `lib/friend-suggestion.ts`, day-review tomorrow |
| `getTierColor` | Day-review tomorrow |
| `taskCompletedOnDay`, `taskCompletedInWeek`, `taskCompletedInMonth` | Assumed-times review |
| `buildDoneTodoItems` | Tracking activity log |

Outside tests import those same helpers, and Home’s dashboard test mocks `TodoPanel`. They do not add further exports.

This room writes items on **`lib/task-store.ts`** (`addTask`, `updateTask`, `deleteTask`, `updatePriorityWeights`). Done and missed go through `completeTask` and `markMissedOpportunity`. Push goes through `pushTask` in `lib/services/scheduling-service.ts` (not `task-store`), which calls `pushTaskOnePeriod` (`lib/item-utils.ts`). Undone Push uses `pushUndoneFields`, and auto-push uses `autoPushOneStep` (both in `lib/scheduling.ts`). _Last mapped: 2026-10-15._ Confirming an assumed Done time goes through `confirmTaskTimes`. **Log done** also calls `usePointsStore.addPoints`. A day **Prioritized** mark, when that day’s morning review already exists, saves `priorityTaskIds` with `useReviewsStore.saveMorningReview`. Show, pace, and lid prefs stay in `todo-prefs.ts`. The live persist key is `brain2-todo-prefs` (`persistKey("todo-prefs")`). `cogs-todo-prefs` is the legacy alias.

These stay inside the room. Nothing outside this folder imports them: `TodoTable`, `TodoBreakdown` (`TodoLidSection`, `TodoDeleteButton`), `TodoLoadPanel`, `TodoPeriodNav`, `todo-filters`, `DoneTodoSection`, `MissedTodoSection`, `UndoneTodoSection`, `AddTodoDialog`, `AddDoneDialog`, `CompletionTimeLine`, `todo-prefs.ts`, `todo-chrome.css`, and every other export of `todo-utils.ts`.

## Sections

_Split 2026-12-02 to save agent tokens._ This README is an index. The rest lives in `readme/` beside it, one part per line below. Open only the part you need, or grep `readme/` for a file name. After a code change, edit the part that covers it and keep this index short.

- [`readme/overview.md`](readme/overview.md) (9 KB): Overview · Three ways to edit a task stay separate
- [`readme/files.md`](readme/files.md) (17 KB): Files
- [`readme/instrument-layout.md`](readme/instrument-layout.md) (18 KB): Instrument layout · Open work sessions and planned work sessions
- [`readme/sessions-park-resume-shelves.md`](readme/sessions-park-resume-shelves.md) (17 KB): Sessions: park, resume, shelves · Sessions: parking lot view modes · Sessions: the draft · Sessions: the run view · Sessions: ways in, templates, timebox (slice H2) · Data
- [`readme/rituals-on-this-day.md`](readme/rituals-on-this-day.md) (18 KB): Rituals on this day · Inbox over 100 · Required, prioritized, assigned · Period load · Steps
- [`readme/time-spent-and-your-pace.md`](readme/time-spent-and-your-pace.md) (9 KB): Time spent and your pace · Done rows carry a real time, and say when it was assumed · Tier system & sorting
- [`readme/task-card.md`](readme/task-card.md) (20 KB): Task card
- [`readme/completion-status.md`](readme/completion-status.md) (8 KB): Completion status (Feature 9) · Available now (#253) · WIP warning (#19) · Neutral words, the notice dot, attention given (Phase 15 B) · Overdue and the priority date · Actions per row · Deliberately skipped (this redesign) · Options · Panel fixes (2026-10-21) · Related
- [`readme/task-card-estimates-sub-cards-pen-time.md`](readme/task-card-estimates-sub-cards-pen-time.md) (14 KB): Task card: estimates, sub-cards, pen time · Detail-panel pass: Dash stats, This day, node notes
