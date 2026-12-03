# `components/Home/Goals/` — Objectives & Goals

The Home **Goals** sub-tab in **Brain2**, on a milled fascia (CRT title, metal keys, period lamps, recessed lists). Furniture from `designrefs/`: an engraved compass rose on the fascia (0058), metal typewriter period keys (0087), steel file-drawer index tabs for the goal filter (0084/0085), chrome ball-bearing progress (0045/0097), a phosphor coverage dial (0041), and the 30 days as a string of pearls on CRT glass (0080/0105). Two distinct concepts:

- **Objectives** — your *all-time, aspirational life directions* (qualitative, no
  target or deadline; e.g. "Read a lot", "Be healthy"). An objective can be
  **prioritized** for a period (day/week/month/season/year), which carries a user-set
  **points multiplier** on contributing actions. Season is a calendar quarter
  (`YYYY-Qn`, up to 4 priorities).
- **Goals** — *quantifiable metrics* over a period that move you toward one or
  more objectives (no goal without an objective; e.g. "Read 20 books this year",
  "Surf once a week"). Tasks contribute to goals (incrementing their value) and to
  objectives (earning stacking point multipliers). The completion popup can
  **select or create** either one: **Add** writes a real objective, or a year-long
  count goal that serves the objectives selected in that popup.

**Season** on this tab is a calendar quarter (`lib/seasons.ts`): Q1 Spring,
Q2 Summer, Q3 Fall, Q4 Winter. Goals and objective priorities of kind `quarter`
use the key `YYYY-Qn` (26 Sep 2026 is `2026-Q3`, labeled Quarter 2026 Q3 (Fall)).
A Jung **life season** (a named stretch with no fixed length) is specified in
[`docs/JungBrain2.md`](../../../docs/JungBrain2.md) JG-9. That record type is not
built, and it is not this quarter.

## Public door

Other rooms may import:

- `GoalsTracker` from `goals-tracker.tsx` — Home lazy-loads the tab (`components/Home/home-dashboard.tsx`).
- `ObjectiveDetailDialog` from `ObjectiveDetailDialog.tsx` — Lists opens one objective (`components/Lists/objectives-list.tsx`).

This room writes **`lib/goals-store.ts`** (`useGoalsStore`: objectives, goals, priorities, reviews, progress). **Log** on a goal also writes a completed task (`lib/task-store.ts` `addTask`) and points (`lib/points-store.ts` `addPoints`).

Stay in this room: `ObjectivesPanel`, `GoalsContainer`, `DirectionReport`, `goals-ornaments.tsx`, and `goals-chrome.css`. Room buttons carry `data-no95` so the global win95 key skin does not paint over them. `GoalsTracker` composes those three panels on the desktop. At the phone query it mounts `GoalsPhone` instead.

## Phone

_Last mapped: 2026-10-27._

The phone tree is a separate mount. `useGoalsPhone` (`phone/use-goals-phone.ts`) reads `(max-width: 720px)`, the same query already used in `goals-chrome.css`. Above that, `GoalsTracker` returns the fascia exactly as before, including the desk photograph. The phone DOM is not in that tree, so wide layout rules are not retargeted.

The mill stays on the desktop. The phone leaves it: a grouped list, system type, progress rings, and bottom sheets. No slant. The desk jewel is omitted so the list can use the width. Vertical flick stays with the page (`touch-action: pan-y` on the period track). A horizontal drag past 56px moves the objective period; the ends rubber-band. Goal filters are their own horizontal scroller, still pinned with `homeGoalsFilter`, because Custom range and Aspirational are not objective periods. Objective period stays on `homeGoalsPeriod`.

The global dialog skin paints every `role="dialog"` and turns its transition off. The phone sheet opts out in `phone/goals-phone.css` so the grabber, the grouped fill, and the spring stay on the sheet. The grabber is the only drag-to-dismiss surface, and it moves the sheet on the node so a drag does not re-render the form. The sheet body scrolls on its own. Unsaved changes still use the house guard. Motion is the iOS sheet curve (`cubic-bezier(0.32, 0.72, 0, 1)`) on the track, the ring, and the sheet. `prefers-reduced-motion` drops those transitions. Targets are at least 44px. The bar sticks to the top of the viewport and picks up safe-area insets; the large title yields to the compact title once it scrolls under that bar.

## Folders

_Last mapped: 2026-10-27_

- `phone/` — the phone tree: list, sheets, ring, shared period labels, the 720px gate, phone CSS, and the phone test.

## Files

_Last mapped: 2026-10-27._

| File | Purpose |
|------|---------|
| `goals-tracker.tsx` | `GoalsTracker` (`data-ui-name="Goals"`). Desktop: milled fascia (CRT **Objectives & Goals**) composing objectives → goals → direction report, with an engraved status line. Under the window, the title jewel (`orbFor("home-goals")`, the cat in the bed) sits at photograph size (`.gol-desk-plate`). Phone (`max-width: 720px`): mounts `GoalsPhone` and skips that tree. |
| `phone/use-goals-phone.ts` | `useGoalsPhone` / `useGoalsReducedMotion`. Phone query is `(max-width: 720px)`. |
| `phone/goals-phone.tsx` | Phone list: sticky bar, large title, objective period track, goal rows, direction block. |
| `phone/goals-phone-sheets.tsx` | Bottom sheets for a new objective, a goal, and objective detail. |
| `phone/goals-phone-ring.tsx` | `ProgressRing` for goal rows and the coverage dial. |
| `phone/goals-phone-shared.ts` | Period labels shared by the phone list and the sheets. |
| `phone/goals-phone.css` | Phone materials only (`.gol-phone`, `.gol-phone-sheet`). |
| `phone/goals-phone.test.tsx` | Phone tree, +1, period control, swipe, sheets, reduced motion. |
| `goals-ornaments.tsx` | Inline SVG furniture: `GolStar` (eight-point star), `GolRose` (fascia compass rose), `GolDial` (coverage astrolabe). |
| `goals-chrome.css` | `.gol95` milled fascia + recessed wells + metal keys + typewriter tablist + `.gol-index` file tabs + ball-bearing `.gol-pip` + phosphor dial + pearl tape + `.gol95-dialog`. `.gol-desk-plate` is the title jewel at photograph height, centered on the desktop under the window (no frame). |
| `ObjectivesPanel.tsx` | Period keys (**Day/Week/Month/Season/Year/All**, persisted): **Prioritized** packed well, collapsible **All objectives** list with mill stars, **Add Objective** dialog (unsaved-changes guard). Rows open detail. |
| `ObjectiveDetailDialog.tsx` | Edit one objective (`data-ui-name="Objective detail"`): title/description, **prioritize per period** (with a custom multiplier, capped), its keeper (a friend card, `components/keeper-chip.tsx`, _2026-12-02_), linked goals + their progress, the **contributing completed actions** list, a per-period **review** (success analysis), and archive/delete. Dirty close uses the house unsaved-changes guard. |
| `GoalsContainer.tsx` | Packed goal rows, filterable by period kind (persists). 10-pip progress, linked chips, larger ±1 steppers, quieter **Log**, boolean-complete. CRT values via `formatCrtNumber`. _2026-12-02:_ an open goal's row has the keeper chip beside Edit (`components/keeper-chip.tsx`). Add/edit dialog requires ≥1 objective. Unsaved-changes guard. |
| `DirectionReport.tsx` | Direction well: phosphor coverage dial, 30-day string of pearls on CRT glass (served pearl / drift steel / idle socket), **drift dates** as tabbed file cards, packed neglected list. Same math as before. |
| `direction-dates.ts` | Task completion date and the `MMM d` drift label, shared with the phone direction block. |
| `direction-dates.test.ts` | Completion-date order and the drift-day label. |

## Logic (pure helpers)

`lib/objectives.ts` (+ `lib/objectives.test.ts`) holds the math:
`periodKeyFor`, `isObjectivePrioritized`/`prioritizedObjectives`,
`MAX_PRIORITIES_PER_PERIOD`, `goalProgressFraction`/`goalProgressPercent`, and the
direction-in-life coverage (`goalsNeedingAttention`, `dayCoverage`,
`directionReport`). Pure — no store access, coverage derived on read.

Multiplier math lives in `lib/goals-store.ts`: `objectiveMultiplierFor` (highest
active priority multiplier, or the `DEFAULT_OBJECTIVE_MULTIPLIER` of **1.5×**) and
`taskObjectiveMultiplier` (the product of each contributing objective's effective
multiplier — multipliers **stack**).

## Data

All objective **and** goal data persists in **`lib/goals-store.ts`**
(`brain2-goals-store` in localStorage; `objectives` + `goals` slices; persist v3).

Each `Objective` (`lib/types.ts`):
- `title`, `description?`, `icon?`, `color?`, `archived?`
- `priorities?: ObjectivePriority[]` — `{ period, periodKey, multiplier }`
- `reviews?: ObjectiveReview[]` — `{ id, period, periodKey, summary, completedAt }`

Each `Goal`:
- `title`, `description?`, `unit?`
- `type`: `count` | `boolean` | `numerical`, `target`, `current`
- `periodKind`: `day | week | month | year | custom | aspirational` (+ `periodLabel`,
  `startDate`/`endDate` for custom ranges like "while in South America")
- `objectiveIds: string[]` — **required**; the objectives this goal serves
- `points` — awarded via `lib/points-store.ts` when completed

26 default objectives (your life directions) and a few example goals are seeded on
first load. CRUD: `addObjective`/`updateObjective`/`deleteObjective`,
`setObjectivePriority`/`clearObjectivePriority`, `saveObjectiveReview`,
`addGoal`/`updateGoal`/`deleteGoal`/`setGoalProgress`.

## Points & completion

Completing a task that contributes to any objective is worth **1.5×** by default;
a prioritized objective uses its custom multiplier (default 2×, editable per
period). Multipliers **stack** across multiple contributing objectives. The
contribution is captured on every completion via the global **completion popup**
(`components/Completion/`), which records `Task.contributesToObjectiveIds` /
`contributesToGoalIds`, advances linked goals, and awards the bonus on top of the
base points. **Undo** on that popup reopens the task as still to-do.

## Prioritization caps & reviews

At most **3** objectives may be prioritized per day/week/month and **5** per year
(`MAX_PRIORITIES_PER_PERIOD`). Each objective can carry a written end-of-period
**review** (analysis of success in furthering it), authored in the detail dialog
and stored on `Objective.reviews`.

## Gaps vs. full spec

- Objective↔goal↔action links are read on demand from contribution fields; no
  penalty amounts on missed objectives yet.
- Goal progress is advanced manually or via "Log" / task contribution.
