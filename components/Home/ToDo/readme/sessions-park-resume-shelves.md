<!-- Part of `components/Home/ToDo/README.md`. Its Sections list names every part. -->

## Sessions: park, resume, shelves

_Last mapped: 2026-10-27._ Slice H of [`docs/archive/TODO_REDESIGN.md`](../../../../docs/archive/TODO_REDESIGN.md) (Phase 4, Keep, park and resume). Built. A Session here is a planned work session, above.

- **Store.** `lib/session-plan-store.ts` holds `open` (every draft and parked session, plus at most one running or in review), `focusId` (the one the popup shows), `history` (closed, append-only) and `kept`. `put` goes through `admitSession`, so a session going live parks the one that was. `focus` drops an empty draft it leaves behind. Persist `version: 2`; `migrateSessionBlob` moves a v0 or v1 `current` into `open` and renames `excellent` → `exceptional`. Backups carry the same key. `lib/vault-guard.js` counts `open` and `history` (slice H2); only `history` must keep growing on the hub (`logArrays`).
- **End of sitting.** _Last mapped: 2026-10-16._ **End** in the run view first pauses the session and shows `SittingEnd` (`components/Focus/`): "Sat 52m. Left it here:" with the next leaf of the current line's task. Keep saves it as that step's `context`; Keep or Skip then ends into the review (Phase 15 A).
- **Park.** The run view has **Park** next to +15. Closing the popup (× or Esc) while a session runs shows a strip: **Park** or **Keep running**. Parking stops the clock and remembers `activeLineId`; a painting session also stops the Tracking pen clock (`stopTaskClock`, time so far written as on Stop). This is `putSession` in `session-planner/drafts.ts`, which also covers sessions parked to make room. The door still calls it.
- **Parked view.** Time left, the line it was on, and the lines as they are now. A line whose task or step was deleted reads **Deleted task**, struck through, with **Remove**. **Resume** restarts the clock where it stopped; the time away is not counted. Parked over a day (`parkedLong`) asks **Resume as was** or **Fresh clock, same lines**. If the remembered line got done meanwhile, the next open line is current.
- **Shelves.** **Sessions** in the popup caption, or the fascia **Sessions** key (`startOn="shelves"`), opens three shelves, newest first and searchable by title, note or line: **Drafts** (Open, Delete), **Parked** (Open; the running one shows here too), **Done** (Open read-only with its review, **Run again**). Run again is a new draft with the same lines and tiers (`runAgain`).
- **Fascia key.** The **Session** key carries the running clock, and a dim `⏸n` when sessions are parked.
- **Data.** The fit gauge reads your own pace (`useTodoTime` → `paceFor`, `lib/estimate-pace.ts`): finished steps plus closed lines from `history`, or your override. Drafts and parked sessions never skew it. The note reads "You usually run ×N your estimates". Finishing a line or step in a session settles spent like the ledger does.
- **Park in the focus bar** and **Save as template**: built in slice H2, below.

## Sessions: parking lot view modes

_Last mapped: 2026-10-25._ The parked popup has five view keys above the detail: **Classic**, **Cartridge rack**, **Scrying well**, **Garage** and **Night garage**. The choice is `parkingLotMode` in `todo-prefs.ts` (default `classic`).

- **Where.** `parking-lot/ParkingLot.tsx` holds the keys (`ParkingLotModeKeys`) and the stage (`ParkingLotStage`). It lazy-loads three.js and one scene, so Classic loads nothing. The scenes are `scene-rack.ts`, `scene-well.ts`, `scene-sanctuary.ts` (mode `garage`, cars in `sanctuary-cars.ts`) and `scene-garage.ts` (mode `night`, cars in `garage-cars.ts`). Saved prefs that said `garage` now open the Sanctuary. The contract is `parking-lot/types.ts` (`MountLot`, `LotScene`, `LotCar`).
- **What it shows.** Every parked session is an object: a cartridge, a crystal or a car. Clicking one focuses that session (`focus(id)`), and the house detail and Resume keys sit under the stage, skinned per mode (`parking-lot.css`).
- **Resume.** With a scene up, Resume plays the scene's motion first (`playResume`), then resumes. Classic resumes at once. Reduced motion skips the motion.
- **Cars.** Night garage builds nine cars in code (Oldsmobile, Volvo 240, Mercedes SL, Jeep Cherokee, Bronco, Vanagon, Panda, R5, Samurai), assigned by index. Textures are canvas-generated; no model files.
- **Garage (Solarpunk Sanctuary).** _Last mapped: 2026-10-25._ The default garage look, ported from `docs/mockups/solarpunk-sanctuary/`. Terraced white concrete, arches, planters, water, forest and a dome. Day and night follow the local clock. Zoom keys 1–4 (car, structure, forest, dome) sit bottom right, and the wheel or a pinch also zooms. Pills show name and time left; a click calls `onPick`. Bloom (`three/examples/jsm` postprocessing) is off on phone-width hosts. The resume drive is about 4s, but `playResume` resolves by about 2.2s and never later than 3s (a timer covers slow GPUs and hidden tabs). The concept cars only; the retro cars stayed in the mockup.
- Mockups: `docs/mockups/parking-lot/` (open `index.html`) and `docs/mockups/solarpunk-sanctuary/`.

## Sessions: the draft

_Last mapped: 2026-10-27._ Redesigned after the owner's mockup: a cuter head, one container for the fit, and lines as tiles. Kept from before: the pick list with its Min / Goal / Exc push keys, folds and filters.

- **Head.** Three groupboxes with Silkscreen legends: **Session** (name), **Time**, **Start from** (template). Time has latching caps (30m, 1h, 2h, 3h; 10m, 25m, 50m on a timebox), the Timebox check, Breaks, and `TimeTube`: a Dash tube with `SegDigits` and a typed field over them. It takes `90`, `1:30`, `1h30`, `1.5h`, `2h` (`parseLength`, exported). Enter or leaving sets it; Esc drops the typing.
- **Fit.** `FitGlass` is one bar for the whole session, not one gauge per tier. The bar is the length less breaks. B, G and E fill it in turn at padded minutes (`minutes × pace`). Past the length the scale grows, a white wall marks the length, and the spill is hatched warm red. The Hofstadter tick sits at the total doubled (▸ when it runs off the end). Foot: B, G, E minutes, "free" or "over", and Hofstadter %. The head reads `paddedLabel` and "you run ~N% long", or "raw estimates". `sessionFit` is unchanged; it was already cumulative.
- **Tiers.** Wells with a lit lamp in the tier ink, the band word ("tight with padding" when your pace is above ×1), and the tier's minutes. Lines are tiles: grip, name (opens the breakdown), needs on their own row, %, `step` tag, minutes or the estimate field. ▲ ▼, the tier select, ✎ and × are still there, shown on hover or focus (always on touch).
- **Drag.** A tile drags within or across tiers (`moveLine` with an index; a navy line shows where it lands). A pick-list task or step row drags in as a new line (`addLine`, then `moveLine` to the drop point). Payloads are `LINE_MIME` and `REF_MIME` in `session-planner/drag.ts`.
- **Pick list.** A column head (`{period} · N open`, `Est · add to`). Steps keep their depth (18px a level, with a corner guide). The task name is `data-no95` so the Win95 skin does not box it.
- **Tier keys latch.** Min / Goal / Exc are small silver caps that drop and squash on press and land lit with a short bounce (`ses-latch`). Pressing the lit one again takes the line out (`toggle` in `DraftView`). The **Add** keys (floor suggestion, a missing prerequisite) use the same cap (`.todo-session-tierkey.is-add`).
- **No Order by needs key.** Removed 2026-10-22. `orderByPrereqs` stays in `lib/session-plan.ts`; drafts are not reordered by hand any more.
- **Footer.** House keycaps (`.todo-session .todo-session-draft button.ses-key`; it needs that weight to beat `.todo95-dialog .todo-dialog-actions button` in `todo-chrome.css`); **▶ Start** is the primary cap.
- **Caption keys.** **Sessions** is a small silver modifier cap (`.ses-caption-key`) with a lamp that lights while the shelves are open, and a violet `⏸ n` pill when sessions are parked. × is `KeycapClose`, the same keycap as every other captioned dialog.
- **Inks.** On glass: B `#5cf2d6`, G `#8fd3ff`, E `#b39cff`, overrun `#ff8a9c`. No amber.

## Sessions: the run view

_Last mapped: 2026-10-22._ Redesigned after Tidy's **Working the plan** (`TidyView.tsx`, `plan-run`).

- **Top.** A big clock with Time left / Paused / Over time, a ⏸ / ▶ disc for the whole session, then **+15**, **Park**, **End**. Under it: planned minutes, worked time, lines done, and the three tier lamps.
- **Now.** The line you are on: its path, the next step as a heading, **Est** vs **Actual** with a hairline bar (rose past the estimate), ⏸ ▶ ■, **Step done**, **Task done**, **Just start**, **Paint on Tracking**. With nothing current it reads "Pick what's next."
- **Tiers.** Bare minimum, Goal and Exceptional as wells, each head showing est, actual and done. Every line shows Est, Actual (live on the current one) and "3m under" / "+5m over" once there is something to compare. ▶ on any line makes it current (`playLine`); ■ lets go of it, keeps its time, and the session clock keeps going (`stopLine`); **Done** ticks a line without moving you off the current one (`finishLine` only moves on when the current line finishes).
- **Suggestions.** **Random task** (`randomLine`) and **Next shortest task** (`shortestLine`, fewest open minutes, unestimated last) offer one open, unblocked line other than the current one. **Another** gives a different one until they run out. Nothing starts until you press **▶ Start this**.
- **Keys.** Word keys are house keycaps at 40px with wide padding (`.ses-key` in `session-planner.css`); ▶ ⏸ ■ are `DvdTransportKey` discs sized to 38px (52px on the clock). Every `todo-verb` and `todo-btn` in the popup also got more padding.

- **Follow-ups.** _Last mapped: 2026-10-22._ The session name is set in **Settings** (first field), not on the clock face; the caption shows it. ▶ ⏸ ■ and **Done** sit on a line's top row beside its name (`align-items: flex-start`, name row 38px tall), also on steps. Click any Est to change it: a leaf writes the task or step estimate, a line with steps keeps its own session estimate (`setLineEstimate`). A line with steps has ▸ to show them, each with ▶ / ⏸ / ■, Est, Actual and Done. ▶ on a step makes it the line's `focusStepId`, and its time goes to `stepSec` (`playStep`, `stepSeconds`). ▶ on a line starts on Just Start's pick, so that step is timed too. The popup caption has no **Pick list** key now (Add task → **Pick list…** still opens it). The park note reads "Note to you later".
- **Settings.** **Settings** on the clock face: the session name, timer colour (any colour, default Plan's opal mint `#8cd4a5`; paused dims it instead of turning violet), Hide finished tasks, Estimate bars. Kept per device in localStorage (`brain2.sessionView`).

- **Pen clock link.** _Last mapped: 2026-10-27._ Play on a line or step starts the open work session (Working on now) for that task or subtask. The countdown on this screen is the planned block. A painting session and the Tracking pen clock move together (`linkSessionAndPen` in `lib/session-pen.ts`, started by `FocusBarDock`). Pause or resume either and the other follows. _Last mapped: 2026-10-27._ Pausing while the pen clock is running asks what the gap is for; cancel leaves both clocks running. Parking and the end-of-sitting hold freeze the pen without that question. Stopping the pen lets go of the session's line. ■ on a line, End, and a session bumped by another still stop the pen. The focus bar stays clickable over the Session popup.

## Sessions: ways in, templates, timebox (slice H2)

_Last mapped: 2026-10-27._ Slice H2 of [`docs/archive/TODO_REDESIGN.md`](../../../../docs/archive/TODO_REDESIGN.md) (Phase 4: ways in, templates, timebox). Built. The redesign is resolved.

- **Ways in.** Outside To Do, a way in sets a request on `lib/session-open-store.ts` (tiny, not persisted). `SessionDock.tsx` reads it and shows the planner over today's open tasks. The header Now box (`components/header-now-box.tsx`) hosts the dock and loads it only once a request is set. The ways in:
  - **Focus bar:** **Session** and **Just 25** on the task on the clock, or **Park session** while one runs.
  - **Plan day view:** a free block made by dragging across empty time offers **Session in this time**. The block is removed, and a draft of that length (and title, if typed) opens. The session writes its own block when saved.
  - **Header Now box:** a **Session** chip while one runs or is in review, **Sessions ⏸n** when some are parked.
  - The task card has **Session with this** and **Session with these** (Phase 12). Each open row also has **Just 25** after **Start** (`TodoTable.tsx`), as do the flat list and the focus bar.
- **Flat list.** The fascia **Pick list** key (`PickListKey`, `startOn="list"`), or **Pick list** in the popup caption, shows every open lowest-level step and step-less task in one flat list, with minutes and `waits`. Nothing is made until **Session** (new draft, line in Bare minimum) or **Just 25** is pressed.
- **Break down in place.** Clicking a tier line's name (or ✎) opens that task's steps editor in the draft.
- **Fit gauge.** Each tier's gauge has a thin Hofstadter mark at minutes × 2 ÷ time (`TierFit.padded`, `HOFSTADTER_PADDING` from `lib/todo-commitment.ts`), with a line "With Hofstadter ×2: N% of the time". The bar and band use the pace from **Padded for you** (1 when off). Break minutes are set aside before the ratio.
- **Breaks.** **Breaks** in the draft: none, or 5m every 25 / 50 / 90 minutes (`breakEvery`, `breakMin`). None falls at the very end. In the run, a strip says **Break · 5m**: **Take it** lets go of the current line while the clock keeps going (**Back to work** picks the next line), **Skip** counts it (`settleBreak`, `breaksTaken`).
- **Templates.** **Template** in the draft starts from a built-in (`BUILT_IN_TEMPLATES`: Just 25, Morning 90m, Evening 3h) or a saved one. **Save as template** keeps the length, shape, breaks and lines as pointers (`templateFromSession`). A saved title replaces one with the same name. Lines whose task is gone or done are dropped on use (`sessionFromTemplate`). Saved ones are `templates` in the store; old blobs load with none.
- **Just 25 (FN-3).** `shape: "timebox"` (absent means `"lines"`). The draft has a **Timebox** check and lengths 10 / 25 / 50. Start needs only a length. Bare minimum is reached when the clock runs out with you on it, whatever got done (`tierReached(plan, tasks, now)`); ending early reaches none. Seed lines go in Goal; every Bare-minimum and Goal line done reaches Goal, then Exceptional.
- **Note to tomorrow-you (FN-1).** Park (the run's Park key, the close strip, the focus bar) and the review ask for one optional line, stored as `futureNote: { text, at }`. It is shown first in the parked view, in a draft, and in a done session. **Run again** carries it with its date ("From Fri, Oct 16: …"). A blank line clears it.
- **Floor (FN-4).** A draft with no Bare-minimum lines shows "Smallest step that counts: *…*" in the empty well, with **Add**. It is Just Start's pick (`pickStartStep`) across the draft's tasks, or the lens when the draft is empty, smallest first (`floorSuggestion`). Locked steps and waiting tasks are never offered. Nothing is added unasked. The pick is `pickStartStep`. `rankStartSteps` is Just Start's list of choices (`lib/next-step.ts`); the floor uses the single pick.
- **Padded for you (FN-2).** A **Padded for you** check under the gauges, remembered as the To Do pref `sessionPadded` (default on). On, the pace is `sessionPaceFactor` (`lib/estimate-pace.ts`: each line at its own task's pen or list pace, weighted by minutes) and the check reads `paddedLabel` ("padded for you ×1.6"). Off, the pace is 1 and it reads "raw estimates". The check is in `session-planner/draft-view.tsx`, still reached through `SessionPlanner.tsx`.

## Data

All tasks come from **`lib/task-store.ts`**. The panel derives display rows from scheduling fields:

| Tab | Filter |
|-----|--------|
| Day | `taskScheduledOnDay` on Home’s selected day, plus that day's rites (`lib/ritual-todo.ts`) |
| Week | `taskScheduledInWeek` for the local week, or the week that contains the selected day until that nameplate is used |
| Month | `taskScheduledInMonth` for the local month, or the month that contains the selected day until that nameplate is used |
| Season | Open tasks (active or partial) whose day, week, or month falls in the quarter (`taskTouchesQuarter`). Missed, cancelled, deferred, and done stay off the list and out of the season estimate. |
| Year | Open tasks with `scheduledYear`, or a day, week, month, or deadline in the year (`taskScheduledInYear`). Same exclusions as Season. |
