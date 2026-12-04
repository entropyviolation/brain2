<!-- Part of `components/Home/Tracking/README.md`. Its Sections list names every part. -->

## `actual-day-view.tsx` behavior

Day Log answers "how did the plan compare to what I tracked?", not "list the blocks again."

- **Day \| Week** on the Day Log sheet (`.daylog-week-switch`, short keycaps; the current key is the CRT). Default **Day**; local React state only — not persisted, not the Time Grid `gridSpan`.
- Navigation shares the dashboard date. **Day** mode: previous / next day, full weekday label. **Week** mode: `subWeeks` / `addWeeks`, centered label `MMM d – MMM d, yyyy`, Previous week / Next week / Today. Time Grid on this tab uses the same date, so switching Tracking views cannot leave you on two different days.
- **Day agenda.** Ghost (dashed) items are scheduled tasks and events from Plan — click one to **confirm** it happened (`day-log/confirm-planned-dialog.tsx`): paint a tracked block, optionally correct times and notes. If the plan was a task, `completeTask` marks it done for the day and unlocks dependents. Solid pen-colored blocks are painted `TimeEntry` intervals from `trackedAgendaBlocks` (the same list Plan's day agenda outlines on past hours). A stretch that covers several hours is **one continuous slab** (`AgendaGrid` `.agenda-span`: position + height spanning the hour grid, title once) while remaining clickable in every hour it occupies. Agenda cards sit to the right of the time labels. Amber blocks are `task.timeLogs`. Sheet / paint / caption type is black on gunmetal; the agenda stays white. Untimed planned tasks and **Time logged onto tasks** sit below in sunken wells (mill keys, amber pad — no Lucide check).
- **Week agenda** (`day-log/daylog-week.tsx`). Seven compact columns for the week containing `currentDate` — same plan-vs-tracked vocabulary (painted solids, dashed plan, amber timeLogs, untimed chips in-column). The today column follows the wall clock. **Not** Time Grid `grids/week-grid.tsx` (no paint drag, no range fill). Click a column **date heading** to set that date and return to day mode. Tracked click opens the entry dialog; dashed plan confirms for that column's day. Click an empty hour to create an event, the same dialog Plan day opens.
- Paint strip (`.trk-daylog-paint`) and Screen Time empty hint still follow the **selected day**, not a week rollup.
- **Discrete log ticks.** The same one-minute slabs instants already use also include every tracking-log instant (`discrete-log-instants.ts`): intake, events, notes, keyword logs, and switches. A switch that names a view stays on that view’s grid and still appears here. A painted interval stays a block. Nothing in the vault is rewritten.
- **No nested Activity Log.** An inner Agenda / Activity Log tab pair used to sit here. That tab is gone.
- Occupancy strip and per-pen totals come from `lib/tracking-summary.ts`, same module as the other two views. The shared mode bar under the pen tray switches which dimension is overlaid — Day Log does not keep its own view tabs.
- Date keys are **local** (`formatLocalDateKey`). A UTC ISO key showed a different, often empty, day after evening in a negative-offset zone — which is why this view could disagree with the Activity Log about the same paint.
- Task time logs stay a separate model from painted intervals — "how long did this task take" vs. "what was I doing at 3:15" — and both are visible on the same agenda rather than pretending to be each other.

## Day summary

`tracking-day-notes.tsx` is a **metal well** (`#trk-day-notes.trk-notes`) for the retrospective summary of what actually happened. It replaced the append log (List / Bulk / Latest, Submit note, stamped history). A summary is one editable text: where you went, who you were with, how the period went. It is not the Plan text and not the painted blocks.

It sits at the bottom of `TrkChromeStack` **under** `.trk-desktop` (Time Grid / Activity Log / Day Log / Tracking log), so switching views does not hide what you just wrote. `.trk-now-module` sits under the fascia **before** the chrome stack.

Collapsed shows only the **Day summary** legend and Expand. Expand (`notesWellExpanded` on `brain2-tracking-view-prefs`) opens the editor and a period switcher: **Day, Week, Month, Season, Year**.

- **Day** — full textarea for the calendar day on screen.
- **Week** — a truncated day summary under each day (click opens that day’s full summary) and a week summary beneath them. Time Grid week and Day Log week show this same nest under their columns (`WeekSummaryNest` in `day-summary/tracking-summaries.tsx`), so you do not have to leave the board.
- **Month** — truncated week summaries (open one for that week’s summary and its days) and a month summary beneath them.
- **Season** — truncated month summaries and a season summary. A season is a calendar quarter.
- **Year** — truncated season summaries and a year summary.

Tracking’s grids are day and week only. Month, season, and year summaries are edited in this well because those boards do not exist. Infinite scroll is a continuous strip, not a month or year board, so it does not repeat a summary under every row.

Storage stays `brain2-tracking-day-notes` (`lib/day-notes-persist.ts`). Day keys are still `YYYY-MM-DD`. An old append-log envelope flattens to prose (every entry’s text, then any draft) the first time it is shown or a new paragraph is added, so existing notes become the summary instead of being dropped. Week, month, season, and year use the same map with prefixes `week:`, `month:`, `quarter:`, and `year:` (`lib/tracking-summaries.ts`). Those keys follow Plan’s period shape and stay out of `dayPlan-` / `weekPlan-` / `monthPlan-` / `quarterPlan-`. A `day:` text line appends a paragraph onto that day’s summary.

Plain text: this profile’s copy wins over a hub seed. An envelope on either side keeps every paragraph. Empty text drops the key. The timegrid blob mirrors the string in memory and is not rewritten on every keystroke. If the dedicated key’s last write failed, the well says the summary is only in memory (`.trk-notes-unsaved`).

The header Now popup shows today’s day summary already open. Expand on this desk is unchanged.

## Default action format

A pen can carry `actionFormats` — templates that log a Done-today row when a block is painted (`lib/pen-action-format.ts`, `lib/pen-action-sync.ts`). Separate from habit tag links. Example: Walking → "Went for a walk"; a 15m block 1:00–1:15 appears in Home → To Do → Done. The most specific template whose placeholders all have values wins (`{minutes}` / `{x}`, `{hours}`, `{duration}`, `{name}`, `{pen}`, `{start}`, `{end}` always; `{location}` and `{project}` / `{project name}` only when present). The user can rename the Done row afterwards; if they leave the generated name, changing duration, location, project, or display name updates it. Sleep-derived blocks keep their own Done row and are skipped.

## Not on this tab

Data → Time → Tracking has its own **Find blocks**, day and week color strips, and tag bars. The tracker **Find** field stays on the Time Grid bezel and the Activity Log. Life-context slices (home versus away, alone versus with someone) are specified in [`docs/time-context-vision.md`](../../../../docs/time-context-vision.md) and are not built.

## Related

_Last mapped: 2026-10-27._ **Working on this now** (an operation) and **Working on right now** (a pen, optionally a task and subtask) are open work sessions: play, then stop, and the log keeps that sitting. A To Do **Session** is a planned work session (a name, a length, Bare minimum / Goal / Exceptional). Play inside it starts the pen work session for that task or subtask. The two clocks on this desk stay separate from each other. See [`components/Home/ToDo/README.md`](../../ToDo/README.md#open-work-sessions-and-planned-work-sessions).

- Data **Tracking** tab (`components/Analytics/time/TrackingAnalytics.tsx`) aggregates these entries into percentages, headline stats, and the variant and tag drill-downs.
- Data **Sleep** tab (`components/Analytics/time/SleepAnalytics.tsx`) reads the nightly log (`lib/sleep-store.ts`) *and* sleep painted directly on the grid, reconciled by `lib/sleep-inference.ts`.
- Plan panel (`Home/Plan/`) supplies the scheduled view that Day Log compares against.
- Habits (`Home/Habits/`) consumes tagged time through each habit's `trackingLink`.
- Operations (`components/Operations/`) can carry the same tags. **Working on this now**
  (`working-now-strip.tsx`, also on the operation workspace) paints an Activity
  block for the live session; stop stamps To Do Done + `timeLogs`. The painted
  block stays editable here like any other. See `lib/operation-work-session.ts`.
  **Working on right now** (`pen-color-now-strip.tsx`, Home Tracking only) is the
  same kind of clock for a pen you search: it starts at the current second and
  paints that color until you stop or pause. Pause and Stop are the shared `DvdTransportKey` discs on the live row (swatch, name, elapsed, Objectives popup, then the two keys — bars, and a square; Resume is a play triangle). **Objectives for right now** (`now-objectives-list.tsx`, `lib/now-objective.ts`) are a free-form checklist on that live block (and on Operations Working on this now); they mirror onto `TimeEntry.nowObjectives` and stay editable in the block editor. Not Home Goals, not the Objective pen. **A task on the clock** (2026-10-15): a To Do ▶, a step ▶, Just Start, or the focus bar can put a task and step on this same clock (`lib/task-clock.ts`). The live row and the header then read `Task › step · pen`. Each objective row gets a step menu (free, an open step, or **+ new step**). A line that names an open step is tied to it automatically, and `NOW 847 …` backdates the objective. Ticking a tied objective ticks the step with its own span. Stop logs the span on the task. The block's notes, and that log, say `added from Working On Now, task: {name} subtasks completed: {list} objectives completed: {list}` (`workingOnNowNote`). A note you rewrote on the block is left alone. The same block is what the item Time tab lists for the task and for a step the sitting finished or is on. A plain pen clock is unchanged. It does not write a Done row and does not
  stop the Operations session. See `lib/pen-color-session.ts`.

## Pinned nav stack

_Last mapped: 2026-10-27_ App tabs, Home tabs, and the Tracking fascia (`.trk-fascia`) pin as three layers. The four Tracking keys are latching keycaps (same cap as the Home row, green on-light on the selected key) and share the Home tab strip's edges and 36px key height. `.trk-fascia` is `position: sticky` under the Home tabs. `home-dashboard.tsx` publishes `--home-tabs-top`, `--home-tabs-height`, and `--home-tabs-width` for it. Tracking itself bleeds wider than the page column (`--trk-bleed`), so the fascia insets back to `--home-tabs-width`. It is one compact row: orb mark, four keys, gear.

## Spending dialog

_Last mapped: 2026-10-28_ The **Spent** heading on the Tracking log opens `tracking-log/spending-dialog.tsx`, titled **Money**. The book is `tracking-log/money-book.tsx`, and the Money widget (kind id `budget`) opens that same book. One line at the top (`lib/money-parse.ts`) stores `earned $970 cash`, `spent $12 coffee`, `owe Carl $40`, `bill rent $1400 monthly`, `budget groceries $400`, `plan $80 dinner`, or `gig mix $500`. The shelf keys are the tracking keycaps, one scrolling row. Shelves: Day (the spend list and its range), Month (`budget-panel.tsx`), Accounts, Debts, Bills, Budget, Ahead, Gigs, Statement. Accounts are cash, bank, or card. Debts are people and are not accounts. A budget is a monthly cap. Ahead is an expected line and stays out of received spent. A gig's pay counts until it is marked paid. A CSV or text statement is kept in `brain2-budget` and previewed before import. A PDF is read in the browser and not kept. Spending imports to the Tracking log; earnings go to the book. **Planned:** posting each bill as a line ahead of its date, and deduping a statement by an import id. See [`docs/BUDGET_REDESIGN.md`](../../../../docs/BUDGET_REDESIGN.md).

The month shelf is one month across sources: net and a mood piggy, an earned-vs-spent bar, source chips that hide or show a source, sort by date, amount, source or name, and inline edit. Edits to spending rows write back to the Tracking log entry. Earnings and hand-added lines edit in the budget store. Demo data for both is deliberately aspirational (`lib/demo-day-fill.ts`). Budget lines can be **expected** (telescope icon, dashed; sure / likely / maybe; ✓ moves them to received), carry notes and an account, and attach to a task item by title (⋯ on a row). Ahead money never enters Earned/Spent.

## Suggested transit tiles (Location view)

_Last mapped: 2026-10-20_ In the Location view only, two neighbouring blocks whose pens both have a picked address (`TrackPen.place` lat/lng) and a gap between them get a hatched, tentative "Transit from A to B?" tile (`precision: "estimated"`, on the `loc-transit` pen). Candidates and the sense check are `lib/transit-suggest.ts`; travel time is `lib/transit-time.ts` (Google Routes API, transit then drive, asked for the same weekday and clock time in the coming week because Google only prices future departures; cached in `localStorage`). `grids/use-transit-suggestions.ts` feeds `time-grid.tsx`, which draws them through `shownMap` only. They are never stored, never counted in totals, and vanish when the gap is painted. Needs `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` with the Routes API enabled; without it nothing is suggested. The Day and Week grids both draw them. Click a tile (no pen in hand, or the Transit pen) to accept it: it is written as a definite block titled without the "?" (`acceptSuggestion`). With any other pen, a click paints as usual. **Planned:** Infinite view.

The month shelf also has a six-month strip (click a month), spent-by-category and earned-by-source bars, a per-line category, and a clear message when an amount is too large to add. Pure readings live in `lib/budget-math.ts`. The month net is also the **Money** widget (`home-budget-tile.tsx`, kind id `budget`).

## Block ends in the entry dialog
_Last mapped: 2026-10-27_

`entry-dialog/entry-dialog-form.tsx` uses `block-editor/entry-edges.tsx` through `entry-dialog/edge-anchors-section.tsx` (logic in `lib/entry-edges.ts`):

- **Per-end certainty.** `TimeEntry.startCertainty` / `endCertainty` (exact / estimated / unknown, omitted = exact). `clockCertainty` and `precision` are stored as the worse of the two, so hatching and Data are unchanged. Older blocks with only `clockCertainty` read as both ends.
- **Anchors (start and end).** `EdgeAnchor` ties an edge to a logged instant (`startEventId` / `endEventId`) or to the neighbouring block's edge in the same view (`startJoinId` / `endJoinId`, a seam stored on both blocks; an edge holds one anchor). The surer side wins (exact > estimated > unknown): linking snaps this edge to it, or the partner follows on save. Equal certainty at different times shows a Use / Keep choice. `settleAnchors` runs on save (and when an instant is saved, so blocks that name it follow); at the same minute both take the surer label. An optional box also sets `endEventId`/`endMin` on other-view blocks that ended at the old end. Merge-detail keys include the join ids so a seam is not merged away.
- **Next timeblock.** Next recorded block in the same view, with the gap; click opens it in the same dialog.
- **Transit (Location only).** Prices the trip to the next addressed block with `lib/transit-time.ts` for the block's end time, widens the arrival to a range when the end is uncertain, and adds a transit block with `transitFrom` / `transitTo` / `transitMin`, joined at both ends (origin end ↔ transit start, transit end ↔ destination start). Saving a block refits transit blocks hanging off it (`refitTransit`), then Google reprices the length.
- **Planned:** joins across views; drawing seams on the Day/Week grid; grid edge caps for uncertain ends; same sections in the Infinite view's dialog path.

## Transit blocks

_Last mapped: 2026-10-27_

A Location transit block anchored between two blocks with addresses refits to the **drive** time on save (`repriceTransit` in `entry-dialog/transit-actions.ts`; `lib/transit-time.ts` asks DRIVE first). _Last mapped: 2026-10-20_ Pricing is OSRM driving time (free, no key, empty road) scaled by `trafficFactor(day, minute)` in `lib/transit-time.ts` for the weekday and departure time: ~1.15 quiet, up to ~1.6 weekday rush (8 AM, ~5 PM), ~1.3 weekend afternoon, none at night. It is an estimate, not live traffic. The free-flow answer is cached per address pair (`o2:` keys) and the factor is applied on read. With `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` it asks Google traffic-aware DRIVE first, then transit. **Calculate** leaves the block editable: change Start, End, or **Duration** after it. A saved length that differs from the priced one sets `transitManual` and `transitMin` to that length, so a refit or neighbour move no longer overwrites it. The result line says `About N min leaving HH:MM`. If the gap between the neighbours is shorter than the drive, the block is cut to the gap and the line says `only M min fit between the blocks`. **Planned:** raise that same warning in Plan, when a planned move leaves less time than the drive between two addressed items (see [`docs/archive/TRACKING_TIMEGRID_REDESIGN.md`](../../../../docs/archive/TRACKING_TIMEGRID_REDESIGN.md)). A hand-edited length sets `transitManual` and stops the refit. The dialog's **Calculate driving commute** button (`DriveCommuteSection`) prices the drive, sets the length, clears `transitManual`, and paints the empty Activity minutes in that window as a `Driving` pen (created if missing), as one undo step.
