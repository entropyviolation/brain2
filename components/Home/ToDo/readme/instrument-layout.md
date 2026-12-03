<!-- Part of `components/Home/ToDo/README.md`. Its Sections list names every part. -->

## Instrument layout

_Last mapped: 2026-10-21_

Redesign 2026-10-21: the header is a held machine, a screen above and a key field below. Mockup: `docs/mockups/todo-redesign.html` (published at https://claude.ai/artifact/AhZ7M3tfBx1ahrGzTG4xH6). Styles are the "Redesign 2026-10-21" blocks at the end of `todo-chrome.css`.

- **Screen** (`is-screen`). _Last mapped: 2026-12-01._ One dark CRT glass (`.todo-screen`) with a faint green dot-matrix and a green hairline. Left: the live title from `todoTitle()` (`.todo-mark h2`), the open count (`.todo-mark-count`), and the one-line load readout (`working hours left · estimate · fits`, including the in-progress lamp) share Silkscreen at the title's weight and tracking. The count keeps its LED frame. Right, in the same glass: a needle, a metal-rose lamp when in progress passes the cap, and ▾. The ▾ toggles `loadOpen` in `todo-prefs.ts` (default closed) and shows the load instrument (`TodoLoadPanel.tsx`) at the top of the sheet. Outside the glass: the settings key, which is the globe photo `public/todo/settings-globe.jpg` with no key face (`TodoSettingsDialog.tsx`).
- **Key field** (`is-keys`): the period nameplate (‹ date › Today), or the range picker on Other. The span keys: Day, Week, Month, Season, Year and Other as Tek time-base keys under a SPAN legend, each with a lamp and the span it covers (`spanSubLabel` in `desk/todo-desk-constants.ts`). Then **+ Add task ▾** (the one primary key), Session · Sessions, **Show** (lamp and a count of active filters) and the sort key (`TodoSortKeys` in `todo-filters.tsx`). Show and sort hide on Season, Year and Other.
- **Show tray** (`.todo-fascia-tray`): `TodoFilters` (Available now, All tasks, Tier, Hide locked, Show next only, Status, Formula) and **Open list**. Open or closed is `showTrayOpen` in `todo-prefs.ts`. The tray stays in the DOM while closed (`hidden`).
- **Add task** (`AddTodoDialog.tsx`): the name and tier as before, plus **From lists**, a search over open tasks that are not on this period (Next Actions items included). Picking one schedules that task here (`pickExistingTask`, `scheduleTaskForPeriod`). **Pick list…** opens the Session planner's flat list, which used to be its own fascia key.
- **Keycaps.** _Last mapped: 2026-10-24._ the owner likes this shape and wants more of the silver ones. Word keys use `.todo-cap`: pale silver by default, darker grey on `.is-mod`, a navy legend and lamp on `.is-primary`. `.is-seafoam` and `.is-cornflower` are the only other plastics; they reuse the four cap locals and add no tokens. Working on Now word keys reuse the same cap (scoped to `.b2-now` in `components/shell-chrome.css`, because those strips are not inside `.todo95`). Play, pause, and stop on that clock stay the transport disc. See [`docs/DESIGN_STYLE.md` → Keycaps](../../../../docs/DESIGN_STYLE.md#keycaps).
- **Phone.** _Last mapped: 2026-10-27._ A separate page, not a restyle of this fascia. See [Phone](instrument-layout.md#phone).

### Phone

_Last mapped: 2026-10-30._

The phone list stays in `.todo-ios` and does not widen the document. The header is a CRT glass (title, open count, load line) with pale silver keycaps, the same skirt as the Electron fascia. Day, Week, Month, Season, Year, and Other latch; the selected key is the CRT. Add and Done are the navy cap. Sheets scroll inside the pane (`92dvh`, safe-area). Text fields on that screen are 16px. The task card and the session planner, opened from this page, become sheets under `max-width: 767px` and start below the status bar so their close stays tappable. They scroll inside themselves; their fields are 16px there too. Those two editors stay their own UI. From 768px up they keep the desktop window.

Decided: the phone To Do is a separate module, the way an iOS screen is separate from a desktop screen. `TodoPanel` only chooses. At `max-width: 767px` it mounts `todo-phone-page.tsx`. From 768px up it mounts the fascia (`TodoDeskPanel` in `desk/todo-desk-panel.tsx`) and does not mount the phone page. The two pages are never on screen together. They share stores and task writes. They do not share a layout. The older `max-width: 720px` rules in `todo-chrome.css` restyle the fascia; they are not this page, and they do not paint while the phone page is the one mounted. Nothing at `min-width: 768px` changed.

Leftover from the desk split: the unfinished-stop dialog stays the first child of `.todo95` in `desk/todo-desk-panel.tsx`. The overlays fragment starts after the dove plate, so putting that dialog in the fragment would move it. `todo-phone-page.tsx` still says the fascia lives in `todo-panel.tsx`. That comment stays with the phone file.

`todo-phone-page.tsx` is the door. The reads, the lists, the verbs, the load line, and the overlays live in `phone/`. `phone/phone-screen.tsx` renders `TodoMobile` with the same props. Behavior is the same.

`phone/phone-desk-remnant.tsx` is the old desk sheet, left uncalled. The page builds those closures so the module still holds them, then discards the result. Mounting `renderTab` or `renderSeasonRow` is out of bounds.

**Phone type, wells and header.** _Last mapped: 2026-11-03._ **Desk Undone well.** _Last mapped: 2026-12-01._ The desk Undone well drops the dotted lace for the same brushed-silver plate as the phone. The title is engraved on the plate, not a boxed key. Each row is a sunken card: a cornflower lamp, the name (two lines), a small plate saying where the task lives now, and a push meter with its count. A task finished later gets a seafoam lamp and plate and no keys. Assimilate, Push and Discard are three equal keycaps. Each shows its verb and, under it, where the task goes: `into week` / `into month` / `into year`, the Push destination, or `will not do`. Push is the cornflower cap, Discard the quiet cap. Under 760px the keys drop under the name. Why: the old keys were boxed Win95 buttons that did not say where a task would go. The phone keeps its one-line keys. Styles live at "Undone well 2026-12-01" in `todo-chrome.css`, scoped away from `.todo-ios-wells`.

The phone To Do used the Apple system face. It now uses DotGothic16, the same face as phone Habits, everywhere except the CRT title, which keeps w95fa. Every weight is 400 (`docs/MOBILE_STYLE.md` rule 11). Task names wrap to two lines instead of cutting off at one. The desk wells keep their desk components, restyled under `.todo-ios .todo-ios-wells`. The Undone well drops the dotted lace and gets the brushed-silver plate of the Electron fascia. Undone rows are a grid: the lamp and the full-width name, then Assimilate, Push and Discard as three 44pt keys on their own line. Before, those three keys sat beside the name and squeezed it to one letter. The status line (`N undone · N open`) sits under the date in the nameplate. It moves back under the period keys when the nameplate is hidden (compact, Other). The composer stays on one line. **Planned:** the Home shell scrolls the document, so on the phone the sub-tab strip can cover the top of this header. The fix belongs to the shell, not this page.

`todo-mobile.tsx` and `todo-mobile.css` are the phone screen (rows, swipe, composer, sheets). The dove plate is left off there so the composer sits on the thumb. It stays under the desktop window.

What you can do on the desktop is still here. Day, Week, Month, Season, Year, and Other are latching keycaps. ‹ › and Today are keycaps and move the period, and a sideways drag on the date or the gaps between rows does too. A drag that is more vertical than horizontal stays a list scroll (`touch-action: pan-y`). Rows are tall. The circle marks Done. A left swipe shows Push and Missed. Rites open the walk. Morning priorities, Required and Assigned, the prioritized and required jewels, the load line, Show / Sort, pace inside Settings, the formula, Open list, Session and Sessions, Add Task, the composer, and Log done stay. Done, Missed, and Undone keep their sections, including assumed times. B/G/E sections and the score show when that mode is on. The waiting line still counts what Hide locked and the sun rule hold back.

The sheet is the drawer, not a second task card and not item detail. It holds the verbs (Done, Done at B/G, Start, Just 25, Push, Missed, Needs…, View, Card, the clock, Delete), the flags, the tier, the estimate, and the step tree (`TodoBreakdown`). View opens item detail. Card opens the task card. Those three editors stay separate.

Targets are at least 44px. Nothing is hover-only. The bar and the composer use `env(safe-area-inset-*)`. Sheets and row swipes use a spring curve, and `prefers-reduced-motion: reduce` drops the slide, the sheet animation, and the flock delay.

### Load instrument

_Last mapped: 2026-12-01_

`TodoLoadPanel.tsx`, opened from the ▾ in the header glass. One milled bezel, three wells:

- **Time:** an engraved scale. On Day it runs 8 to 23 with past hours hatched, a violet now tick, hours left in green and the estimate in blue; a warm red tail marks an estimate that runs past the day. On longer lenses it counts working days left. Under it an LCD row: working hours left, estimate (and task count), and time already spent on these open tasks. Days left shows on week, month and season. The unestimated count still opens the first bare task.
- **Comfort:** a black CRT dial in a chrome bezel with a silver shoulder. Pixel LED segments light up to the ratio (green to 1.0, ice blue to 10, violet past it), a pearl marks it, and the ratio sits in the middle (`comfortDialT`). Beside it, a `fits · Xh spare` or `needs Xh more` LCD and the band legend.
- **Scope:** three pearl toggles for what counts toward load, pixel pips for in progress against the cap (metal rose past it), and Required / Assigned hours in two small LCDs. The now tick on the Day scale stays violet.

### Empty bands

_Last mapped: 2026-10-21_

A well with nothing in it is not drawn: Done, Missed and Undone. A row turns Required in place the moment its Required gem is lit. **Log done** also sits on the Assigned composer, so it stays reachable while Done is hidden.

### Global settings (the gear)

_Last mapped: 2026-12-01_

`TodoSettingsDialog.tsx` holds what applies to every view. All of it writes `todo-prefs.ts`. The sheet is a milled two-pane instrument (CRT title, house bays left, formula + math right) so the math is not buried under titles.

- **Title**: the title word (`titleBase`, default "To do") and an optional full title per view (`titleByView`), in a two-column grid.
- **Sun rites** (`ritesFollowSun`). This left the strip.
- **Pace**: in-progress cap, default estimate, your pace and pace ghosts (`todo-pace.tsx`).
- **Tiers** (`bgeTiers`, default off): lamp **B/G/E tiers**. See [B/G/E tiers](instrument-layout.md#bge-tiers).
- **Priority formula**: the same `PriorityFormulaPanel` the strip's Formula key opens, and "Math by default" (`showMath`). The five weight wells sit in one row; the score, simplex, stacks, φ spreads, unlock curve, and Spearman ρ stay on graph paper and use the full formula pane.

### B/G/E tiers

_Last mapped: 2026-10-22_

Off by default (`bgeTiers` in `todo-prefs.ts`, switched in the gear → Tiers). Not the same as the A+…D nixie (urgency × importance) or the step tiers inside a task (`Subtask.tier`).

- **Per list.** A task's tier lives on its mark for that list: `TodoPeriodMark.tier` (`min` / `goal` / `exceptional`, `lib/types.ts`), next to Required and Prioritized. The same task can be Bare minimum on the week and Goal on one day. No mark, or a mark with no tier, reads **Goal** (`todoMarkTier`, `lib/todo-commitment.ts`). A push carries the tier with the other marks (`carryTodoMarksPatch`).
- **Meaning.** Bare minimum is what you assign yourself as the least that day (or week, or month) must hold. Goal is what you aim for. Exceptional is above and beyond.
- **Sections.** With the mode on, the Assigned band holds three sub-bands (Bare minimum, Goal, Exceptional) in place of one table (`splitByTier`). The separate Required band is not drawn in this mode; those rows sit in their tier and keep the Required gem. Order inside a tier is the usual sort, Prioritized first. Move a row with the **B · G · E** keys on the lid's Flags line (`bgeTierOf` / `onBgeTierChange` on `TodoTable`). Derived rite rows have no task and always sit in Goal.
- **Score** (`lib/bge-score.ts`, strip above the ledger, `data-ui-name="B/G/E score"`). Bare minimum is worth 70, Goal 30. Each is the share of that tier finished. Every finished Exceptional adds one Goal task's worth (30 ÷ Goal count) on top, so the score can pass 100: 5 Goal tasks, 2 done, 2 Exceptional done = 12 + 12 = 24 of the 30. A tier with nothing in it counts as met. With no Goal tasks, Exceptional adds nothing (no rate to pay it at). It counts every real task on the list: open, done and missed. Plain done / total sits beside it; the other completion figures are unchanged.
- **Planned:** a Sort mode and a tier key on the closed row; the same score on the Home day lamp (`home-day-lamp.tsx`) and Data; Season lens sections.

### Other: custom ranges

_Last mapped: 2026-10-20_

The Other view lists work due before a named day, like "before Carl gets back". Code: `todo-ranges.ts` and `TodoRangeSheet.tsx`.

- Each range is a real List in Lists, in the folder "To do ranges" (`todo-ranges`, under Next Actions). List ids start `todo-range-`. The name lives on the List, so a rename in Lists shows here.
- `todo-prefs.ranges` keeps `{ id, end, start? }`. `end` is the done-before day. `activeRangeId` is the loaded range. A range whose List is gone is skipped.
- Membership is `task.lists`. A task added on either side shows on both.
- A task on the list with no deadline gets the end day as `deadline` (`syncRangeDeadlines`, run by the sheet). Moving the end moves deadlines that still match the old end. An earlier deadline is kept and shown as "by …".
- Range settings: name, start, done before, delete. Delete removes the List; tasks and deadlines stay.

### Priority formula and the math

_Last mapped: 2026-10-20_

`PriorityFormulaPanel.tsx`. The weights stay in the task store (`priorityWeights`), which the sort reads.

- **Saved formulas** (`todo-prefs.formulas`): name and save the current weights, click a chip to switch, × to delete. "Default" is always there. Saving an existing name overwrites it.
- Each weight has a slider and a number, plus its share of Σw.
- **The math** (optional, off by default): the score typeset as S(t) = Σ wⱼφⱼ(t) with live weights, and each φ defined. Also the weight simplex (ŵⱼ = wⱼ/Σw), the top tasks as stacks of wⱼφⱼ, the spread of each φ over open tasks, the unlock curve 1 − 1/(1+k) with your tasks on it, and Spearman ρ against the default order. All plain SVG.

**Design intent.** Write this tab for someone with a mathematician's eye. Show the real math and draw it: formulas typeset, quantities plotted, data dense, in the spirit of 3Blue1Brown. Keep it optional. It opens from global settings or from the list's own Formula key, and never crowds the daily view. Use graph-paper ground and diagram grammar, not decoration (`docs/DESIGN_STYLE.md`). **Planned**: the same treatment for the load panel (comfort ratio, hours left) and pace (the ratio distribution behind ×1.0).

The page scrolls. Fascia, load strip, ledger, Done/Missed/Undone, and the dove desk plate are one document under the fixed app shell — there is no sticky `100dvh` trap and no right-hand dove well. The ledger is a cool silver well (`#c8ccd0`). Each task is a short rounded card (`#e6e8eb`, 8px) with a small gap; the open card lightens to `#eef0f3`. Task names sit inset from the row start. Accents are ice, metal rose, and rose — tier nixie, in-progress lamp, over-cap lamp, missed verb — on the same cool metal (_Last mapped: 2026-12-01_). The load strip wraps equal-height cells when the full-word lamps will not fit one line (scope faces read **All assigned** / **Required** / **Required + prioritized**). The day lens omits **Days left**; week, month, and season keep it. Clock hours stay in the working-hours tooltip. Closed rows pad the task name and keep the verb keys **Done / Start / Just 25 / Push / Delete** (_Last mapped: 2026-10-16_, Just 25 from slice H2). The open lid has one name (the header field), then Flags / Time / Steps, each collapsible. One clamshell lid open at a time (season too). The dove (`.todo-desk-plate`) is centered under the list and capped at 40rem wide (2026-10-21; it was near window width). Still `object-fit: contain`, still on the page scroll.

## Open work sessions and planned work sessions

_Last mapped: 2026-10-27._

Both are work sessions. The screen still says **Working on now** and **Session**.

An **open work session** is Working on now: the clock in the header, the Now popup, and the Tracking pen strip. Play on a pen (a short job such as "updating data", or "doing yoga") and the timer runs until you stop. That sitting is the duration log for the pen. Play on a task, or on one of its subtasks, is the same clock with a richer record on the task: every sitting, the step you were on, and any objectives you finished and how long they took. With a task attached, that step's estimate can connect to the sitting and update from it. Stop can open the reflection for that sitting. The task stays open.

A **planned work session** is what the **Session** key opens. You name a block and set its length (30 minutes, an hour, two hours), then assign tasks and subtasks to Bare minimum, Goal, and Exceptional. One countdown runs for the block. Play on a line or a step in that window starts the open work session for that task or subtask, so the header clock, objectives, pause, and stop are Working on now. The countdown stays the plan.

"Named" and "timed" do not separate them. A pen and a task already have names, and Working on now is already a timer. The plan is the difference: length chosen first, a roster, and three tiers, wrapped around the open work session.
