/**
 * Metadata for docs/screenshots/*.png — used by capture-screenshots.mjs and
 * generate-screenshot-docs.mjs.
 */
export const GLOBAL_HEADER = `
Pinned full-width mill title bar (\`AppHeader\`, sticky top, z-40): navy BRAIN2 caption with Tek POWER lamp + today's-friend jewel (64px chrome + black-mirror well; click for a Stardew Next Action bubble; Esc / × / outside to close) and Friend / Rituals / System / Capture as Win95 groupboxes of pale silver keycaps. System holds Settings, Names, Search, and Reminders. Names is the question mark and latches (sunk keycap, aria-pressed); tooltip Names help mode while on; while on, CODE DOCUMENTATION appears beside it. Phosphor counts on Rituals and Inbox. Capture is Now, Inbox, BIM, and Quick Add (Quick Add is the primary cap); Bulk is a checkbox inside Quick Add. Metrics opens from Now → Current moment. Ingest, From Notes, and Phone Notes live in Settings.
Tabs: Go well, pale silver keycaps at rest. The current tab and a focused key are the black CRT with a green legend, sunk 1px. A press is the old milled sink. Home · Lists · Docs · Scheduler · Operations · Modules · Inventory · Data · Agents.
Shortcuts: Cmd/Ctrl+K search · Cmd/Ctrl+Shift+A Quick Add.
`.trim()

export const HOME_CHROME = `
Home window: milled date plate (weekday CRT, calendar nameplate, Widgets key); Review due banner (Start review / Dismiss); All Time / Today / Week / Month points; Today's Progress (To Do + Habits remaining/done); Needs Attention (Overdue / Blocked / Unclarified — click opens detail). Sub-tabs: Habits · Plan · To Do · Goals · Tracking.
`.trim()

export const ANALYTICS_CHROME = `
Data window: navy **title bar** and **status bar** stay Lists furniture. Interior is a light instrument studio (Karla only, ink on beige nested wells, phosphor traces — not cream-on-cream, not dark CRT), range chips (7 / 14 / 30 / 90 or Custom inclusive from–to, labeled as the dates) labeled once, left studio index Behavior / Time / Accuracy / Meta / Texts / Library / Sources with views of the selected group (\`role="tab"\`). Views include Observatory, Circadian, **Screen Time**, Places, Mood field, Diversity, Transitions, Spectrum, Velocity, Cycle, Goals, Operations, Lists & areas (size by items + HHI), Tags, Stages, Weight, Attributes, Item Types, Cross-section, Overcommit, To-do pulse, Seasons, People, Text events, Text spans, Log, Wardrobe, Cycle phase, Summary, Produce research report, Texts Report, Graph, Atlas, Instagram, Browser, Health. Tracking shows a **pie** plus mosaic; the drill lists blocks and opens the Tracking editor. Empty charts keep the frame and one sentence; interpretive views show n and watermark a thin sample. Hover **?** and native titles for instructions. Status: last N days or custom dates · current view.
`.trim()

/** @typedef {{ file: string, view: string, sources: string[], description: string, area: string }} ShotMeta */

/** @type {ShotMeta[]} */
export const SHOTS = [
  // ── Home ──────────────────────────────────────────────────────────────────
  {
    file: "01-home-daily-habits.png",
    area: "Home → Habits",
    view: "Home tab → Habits sub-tab → Daily frequency",
    sources: [
      "app/page.tsx",
      "components/Home/home-dashboard.tsx",
      "components/Home/Habits/habit-tracker.tsx",
      "components/Home/Habits/tracker/habits-desktop-page.tsx",
      "components/Home/Habits/sheet/task-grid.tsx",
      "components/Home/Habits/habit-chrome.css",
      "components/Home/Habits/cockpit-switch.tsx",
      "components/Home/Habits/panel/habits-control-panel.tsx",
      "components/Home/Habits/panel/willpower-gems.tsx",
      "components/Home/Habits/dialogs/good-days-dialog.tsx",
      "components/Home/points-stats.tsx",
      "components/Home/daily-progress-quickview.tsx",
      "components/Home/needs-attention/NeedsAttention.tsx",
      "lib/habits-store.ts",
      "lib/habit-tracking.ts",
    ],
    description: `Home window: milled date plate (weekday CRT, calendar nameplate, Widgets key); shared overview squares (Review due, All Time / Today / Week / Month, Today's Progress; Widgets adds Affirmation / Weather) in one equal-height row. Wells stay narrow and share one metal/CRT face (no extra-dark All Time); CRT values are centered in \`--hab-crt-green\`; Weather uses a sun/cloud/rain glyph; Widgets catalog is an overlay. Fill bars use Habits Percent LED + grade-tube colors. Same strip on Plan / To Do / Goals / Tracking. Needs Attention (Overdue / Blocked / Unclarified — click opens detail). Sub-tabs: Habits · Plan · To Do · Goals · Tracking.
Habits Daily sits in a contained gunmetal console (\`.hab95\`) — teal desktop gutters by default (photograph plates stay opt-in). Header is one textured row: Habits | week nav | Settings. Daily / Weekly / Monthly inset keys sit above the sheet (no green glow). Today is a sunken state, not a larger control. Right Habits Tab Control Panel: Week grade + Perfect output tubes; Good day streak + Good days in the last month; Sort Habits plate; Heatmap View / Day View / Hide Completed Today / Loading Bar / Small LEDs rockers; New habit; Willpower gems photoreal chrome + black-mirror oval button (press to stir — a short whirl; grab a gem to throw it, which must not also click-stir the plate; crystal is a solid — gems do not clip through; gems visible past the rim; plate centered in the well; compact column; Physics opens a popup lab with a mapped twin plate, CRT equation/graph wells, and live sliders). Current-day column is a single solid mint fill. Heatmap View is a light metal month-of-cells mosaic (same well as the checklist). Grid: gem/edit | wrapping Task name | Mon–Sun cells (day columns grow with leftover width) | %. Yes/No cells are recessed square-plate panel lamps (on-color is Percent LED tint, dim/warm, not blast-white). Goal/climb cells share one number slot plus \`/goal\` suffix. Clock glyph + blue border = Tracking auto-fill. Daily Completion % row uses a quiet 10-pip milled channel + % text (Loading Bar; numeric LED optional). New habit = Add Habit (frequency, type, Target, Time estimate, Auto-fill from Tracking).`,
  },
  {
    file: "01-home-habits-weekly.png",
    area: "Home → Habits → Weekly",
    view: "Home tab → Habits → Weekly frequency",
    sources: [
      "components/Home/Habits/habit-tracker.tsx",
      "components/Home/Habits/tracker/habits-desktop-page.tsx",
      "components/Home/Habits/period-habit-list.tsx",
      "components/Home/Habits/panel/habits-control-panel.tsx",
      "components/Home/Habits/panel/willpower-gems.tsx",
    ],
    description: `Home window: milled date plate (weekday CRT, calendar nameplate, Widgets key); shared overview squares (Review due, All Time / Today / Week / Month, Today's Progress; Widgets) in one equal-height CRT row. Needs Attention (Overdue / Blocked / Unclarified — click opens detail). Sub-tabs: Habits · Plan · To Do · Goals · Tracking.
Habits: week navigation in the console header (Today + 7-week window); Daily / Weekly / Monthly inset keys above the sheet; Habits Tab Control Panel with Span grade + Perfect output tubes, Sort plate, Hide Completed This Week, Loading Bar, Small LEDs, New habit, Willpower gems. Compact grid: weekly habits × 7 weeks + row % + weekly-completion footer (same chrome as Daily, gem Edit/Delete). Fresh seed includes Weekly review, Deep work hours (Tracking Work tag), Get one workout in (Exercise auto-fill), and One lesson from this week (text). Type-matched cells (checkbox / count / text / climb), Tracking clock marks when auto-filled. Same store as Lists → Weekly Habits.`,
  },
  {
    file: "01-home-habits-monthly.png",
    area: "Home → Habits → Monthly",
    view: "Home tab → Habits → Monthly frequency",
    sources: [
      "components/Home/Habits/habit-tracker.tsx",
      "components/Home/Habits/tracker/habits-desktop-page.tsx",
      "components/Home/Habits/period-habit-list.tsx",
      "components/Home/Habits/panel/habits-control-panel.tsx",
      "components/Home/Habits/panel/willpower-gems.tsx",
    ],
    description: `Home window: milled date plate (weekday CRT, calendar nameplate, Widgets key); shared overview squares (Review due, All Time / Today / Week / Month, Today's Progress; Widgets) in one equal-height CRT row. Needs Attention (Overdue / Blocked / Unclarified — click opens detail). Sub-tabs: Habits · Plan · To Do · Goals · Tracking.
Habits: month navigation in the console header (This month + 7-month window); Daily / Weekly / Monthly inset keys above the sheet; Habits Tab Control Panel with Span grade + Perfect output tubes, Sort plate, Hide Completed This Month, Loading Bar, Small LEDs, New habit, Willpower gems. Compact grid: monthly habits × 7 months + row % + monthly-completion footer (same chrome as Weekly, gem Edit/Delete). Fresh seed includes Pay recurring bills, Finish 1 book this month, Chore hours (Tracking Cleaning tag), and This month's theme (text). Completions feed Data heatmap/points. Goal / Yes-No can Auto-fill from Tracking (month sum).`,
  },
  {
    file: "02-home-plan.png",
    area: "Home → Plan → Month",
    view: "Home tab → Plan sub-tab → Month view",
    sources: [
      "components/Home/Plan/plan-panel.tsx",
      "components/Home/Plan/views/month-view.tsx",
      "components/Home/Plan/plan-text-log.tsx",
      "components/Home/Plan/rail/planned-tasks-sidebar.tsx",
      "components/Home/Plan/plan-chrome.css",
      "components/Home/Plan/event-dialog.tsx",
      "lib/event-store.ts",
    ],
    description: `Home window: milled date plate (weekday CRT, calendar nameplate, Widgets key); shared overview squares (Review due, All Time / Today / Week / Month, Today's Progress; Widgets) in one equal-height CRT row. Needs Attention (Overdue / Blocked / Unclarified — click opens detail). Sub-tabs: Habits · Plan · To Do · Goals · Tracking.
Plan: Win95 window (Plan — Calendar). Settings; Paste Events (Parse → Import); Add Event is a bounded Win95 dialog (navy caption, ~30.5rem, not a stretched sheet; dirty close prompts Save / Cancel / Exit without saving); Add Plan opens the same-sized planned-action dialog, which writes a dashed linen chip instead of an event. Toolbar tabs Month / Week / Day; optional Dark latch (Plan-only). Sidebar Planned This Month: packed list well (not raised buttons), search + sort, To Do / Habits filters, incomplete monthly habit gems, 10-pip capacity channel + sentence (drag onto days / drop here to unschedule / click → detail; add a month to-do; empty rail stays). Nested metal rail + desktop wells. Period toolbar (< / centered label / > / padded Today). Compact day squares with FR4 hairlines; today is a mint dashed cell; opalescent event chips (time range + wrap + +N more with a tiny orb; left stripe + glass wash; user color, default mint); planned actions sit beside them as dashed linen chips. Month Plan log (Submit plan stamps writing time; List / Bulk / Latest). Status bar: view · date · event count.`,
  },
  {
    file: "02-home-plan-week.png",
    area: "Home → Plan → Week",
    view: "Home tab → Plan → Week view",
    sources: [
      "components/Home/Plan/views/week-view.tsx",
      "components/Home/Plan/rail/planned-tasks-sidebar.tsx",
      "components/Home/Plan/plan-text-log.tsx",
      "components/Home/Plan/plan-chrome.css",
    ],
    description: `Home window: milled date plate (weekday CRT, calendar nameplate, Widgets key); shared overview squares (Review due, All Time / Today / Week / Month, Today's Progress; Widgets) in one equal-height CRT row. Needs Attention (Overdue / Blocked / Unclarified — click opens detail). Sub-tabs: Habits · Plan · To Do · Goals · Tracking.
Plan Week: Win95 window (Plan — Calendar). Settings / Paste Events / Add Event / Add Plan (bounded Win95 dialogs; dirty close prompts). Toolbar Month / Week / Day + Dark latch. Sidebar Planned This Week: packed list well + 10-pip capacity, search/sort, To Do / Habits filters, incomplete weekly habit gems, add a week to-do (same records as Home → To Do); drag onto hours / drop here to unschedule / click → detail. Nested metal wells. Period toolbar + padded Today. Time × Mon–Sun slots with FR4 hairlines; today’s column can wash mint; timed events are one spanning opal block (not reprinted each hour). Planned actions ride the same grid as dashed linen chips; click one to edit it. Click slot/event to create/edit. Week Plan log (Submit plan stamps writing time; List / Bulk / Latest). Status bar: view · date · event count.`,
  },
  {
    file: "02-home-plan-day.png",
    area: "Home → Plan → Day",
    view: "Home tab → Plan → Day view",
    sources: [
      "components/Home/Plan/views/day-view.tsx",
      "components/Home/Plan/agenda-grid.tsx",
      "components/Home/Plan/plan-text-log.tsx",
      "components/Home/Plan/rail/planned-tasks-sidebar.tsx",
      "components/Home/Plan/plan-chrome.css",
    ],
    description: `Home window: milled date plate (weekday CRT, calendar nameplate, Widgets key); shared overview squares (Review due, All Time / Today / Week / Month, Today's Progress; Widgets) in one equal-height CRT row. Needs Attention (Overdue / Blocked / Unclarified — click opens detail). Sub-tabs: Habits · Plan · To Do · Goals · Tracking.
Plan Day: Win95 window (Plan — Calendar). Settings / Paste Events / Add Event / Add Plan (bounded Win95 dialogs; dirty close prompts). Add Plan writes a planned action — a dashed linen chip, not an event — on the selected day. Toolbar Season / Month / Week / Day + Dark latch. Sidebar Planned Today: packed nested wells, 10-pip capacity, search/sort, To Do / Habits / Next actions filters, habit gems on incomplete daily habits, Add a to-do; drop here to unschedule. Period toolbar: roomy chevrons, centered date, padded Today. Fieldset legends are navy labels (not links). All-day banners (opal chip + crystal-ball mark) + a tall agenda with 152px hour rows that lands on now (today, red now-line) or waking hour (other days); FR4 hairlines; opalescent events; sunrise/sunset. Drag sidebar rows onto hours to plan them (native drag plus a pointer fallback, so a host that strips DataTransfer still drops); the new placement opens the planned-action dialog for duration and notes. Click event → detail. Day Plan log: Submit plan stamps writing time; List / Bulk / Latest; copy-only history, newest first (composer capped so the agenda stays the large surface). Status bar: view · date · event count.`,
  },
  {
    file: "02-home-plan-season.png",
    area: "Home → Plan → Season",
    view: "Home tab → Plan → Season view",
    sources: [
      "components/Home/Plan/plan-panel.tsx",
      "components/Home/Plan/views/season-view.tsx",
      "components/Home/Plan/plan-text-log.tsx",
      "components/Home/Plan/views/plan-period-nav.tsx",
    ],
    description: `${HOME_CHROME}
Plan Season: three months of the calendar quarter, named as a season (Q4 is Winter). Previous / next season, This season. Click a day for Day view, or a month name for Month view. Written season plan below the months (Submit plan stamps an entry).`,
  },
  {
    file: "03-home-todo.png",
    area: "Home → To Do → Day",
    view: "Home tab → To Do sub-tab → Day period",
    sources: [
      "components/Home/ToDo/todo-panel.tsx",
      "components/Home/ToDo/ledger/TodoTable.tsx",
      "components/Home/ToDo/todo-utils.ts",
      "components/Home/ToDo/ledger/DoneTodoSection.tsx",
      "components/Home/ToDo/ledger/CompletionTimeLine.tsx",
      "components/Focus/JustStartMode.tsx",
    ],
    description: `${HOME_CHROME}
To Do: Sort (Tier / Priority / Name / Date created / Date added / Days pushed) + asc/desc + formula (Urgency / Importance / Quick win / Entropy, Reset); Status (Open / Active / Partial / Deferred / Cancelled / All); Show All Tasks; Add Task (description + tier). Tabs Day / Week / Month / Season. Load strip: days left, estimated time (All assigned / Required / Required + prioritized), hours left, working hours left, comfort (manageable / overfilled / behind). Required list, then Assigned (search box, Prioritized tag). Row keys include Required and Prioritized. Each row has a minutes box and + for nested steps. Today's Tasks: date nav; cols Task / Status / Tier (A+…D) / Days (pushed) / Actions (complete, Just Start, push, details, delete). Show N more. Done Today (n, N est.) + Log done. Done rows: clock window · duration · ~est. (Looks right / Finished / Took). Just Start overlay: timer, Done with this step.`,
  },
  {
    file: "03-home-todo-week.png",
    area: "Home → To Do → Week",
    view: "Home tab → To Do → Week period",
    sources: ["components/Home/ToDo/todo-panel.tsx", "components/Home/ToDo/fascia/TodoPeriodNav.tsx"],
    description: `${HOME_CHROME}
To Do Week: same Sort / formula / Status / Show All / Add Task. Load strip includes "N days left in week", hours left, and working hours left. Required, then Assigned with search. This Week's Tasks: week nav; cols Task / Status / Tier / Weeks (pushed) / Actions (delete). Minutes box and nested steps on each row. Done this week + Log done. Done rows dated, with duration and est. chip.`,
  },
  {
    file: "03-home-todo-month.png",
    area: "Home → To Do → Month",
    view: "Home tab → To Do → Month period",
    sources: ["components/Home/ToDo/todo-panel.tsx"],
    description: `${HOME_CHROME}
To Do Month: same toolbar. Load strip includes "N days left in month", hours left, and working hours left. Required, then Assigned with search. This Month's Tasks: month nav; table Task / Status / Tier / Months (pushed) / Actions (delete). Minutes box and nested steps on each row. Done this month + Log done. Done rows dated, with duration and est. chip.`,
  },
  {
    file: "03-home-todo-just-start.png",
    area: "Home → To Do → Just Start",
    view: "To Do row → Start (Just Start focus mode)",
    sources: ["components/Focus/JustStartMode.tsx", "components/Home/ToDo/ledger/TodoTable.tsx", "lib/molecular.ts"],
    description: `Just Start overlay from a To Do row (Start). Dark full-screen focus: the smallest next molecular step, a 2-minute countdown, Done with this step, Exit focus mode. Escape closes it.`,
  },
  {
    file: "04-home-goals.png",
    area: "Home → Goals",
    view: "Home tab → Goals sub-tab",
    sources: [
      "components/Home/Goals/goals-tracker.tsx",
      "components/Home/Goals/ObjectivesPanel.tsx",
      "components/Home/Goals/DirectionReport.tsx",
      "lib/goals-store.ts",
    ],
    description: `${HOME_CHROME}
Objectives: Add Objective; period Day / Week / Month / Year / All; Prioritized (star); All objectives accordion (click → detail: periods, linked goals, Archive, Delete). Goals: Add Goal; filters All / Day / Week / Month / Year / Custom range / Aspirational; cards: period, edit, progress, linked chips, −1 / +1, Log, Mark complete. Direction in Life: coverage strip, Drift days, Neglected goals.`,
  },
  {
    file: "08-home-tracking.png",
    area: "Home → Tracking → Time Grid",
    view: "Home tab → Tracking → Time Grid",
    sources: [
      "components/Home/Tracking/time-grid.tsx",
      "components/Home/Tracking/grids/cell-size-keys.tsx",
      "components/Home/Tracking/grids/week-grid.tsx",
      "components/Home/Tracking/grids/infinite-strip.tsx",
      "components/Home/Tracking/pen-palette.tsx",
      "components/Home/Tracking/cabinet/pen-swatches.tsx",
      "components/Home/Tracking/tracking-chrome.css",
      "components/Home/Tracking/settings/tracking-view-settings-dialog.tsx",
      "components/Home/Tracking/log-activity-dialog.tsx",
      "lib/pen-sort.ts",
      "components/Home/Tracking/entry-dialog.tsx",
      "components/Home/Tracking/variant-chips.tsx",
      "components/Home/Tracking/pen-settings/pen-settings-dialog.tsx",
      "components/Home/Tracking/tags/tracking-tags-panel.tsx",
      "components/Home/Tracking/working-now-strip.tsx",
      "components/Home/Tracking/pen-color-now-strip.tsx",
      "lib/pen-color-session.ts",
      "components/Home/Tracking/tracking-day-notes.tsx",
      "components/cognitive-state.tsx",
      "lib/time-entries.ts",
      "lib/time-tracking-store.ts",
      "lib/tracking-summary.ts",
      "lib/tracked-time.ts",
      "lib/sleep-sync.ts",
    ],
    description: `${HOME_CHROME}
Tracking in a Win95 window (navy title + orb). Toolbar tabs: Time Grid · Activity Log · Day Log. Working now (if ops), then **Working on right now** (search a pen color; timer from this second). No Sleep this day form — sleep is painted on the grid. Logged nights still paint onto the grid when the tab mounts. Pen palette (panel, not a nested window): views on one toolbar row (Activity / Location / Mood / Company / **Screen Time** / **iPhone Screen Time** / **iPhone Calls** / **iPhone Texts** / … — Activity is the painted one on launch; Screen Time is ActivityWatch meaning, not a steal of the active view); Show as + **Sort Recent / A–Z / Tree** + Erase / Scissors / Hide / View / Tags + **Log activity** on the next. Selected pen is a large swatch + name + **Settings** for that pen (View settings is a separate dialog: infinite day/week, hidden pens). **1m / 5m / 10m / 15m / 30m** cell size on the grid chrome; the live step is navy inset with a phosphor cap. Velvet well of pen beads (recently painted first; optional image on the bead); search; New pen (beveled color swatch). Detail variants. Status: N pens · sorted recent. Time Grid in the white field (dark ink, gray hour labels): day / week; optional infinite scroll (time L→R, days stacked); occupancy; if this view is empty a banner offers **Show Activity (Nh)**; drag to paint (assumed hatched; pen image tiles as a mosaic); scissors splits at the minute; click a block including Sleep → Entry dialog (display name, primary + secondary pens; sleep says Fell asleep / Woke up). Day notes under the grid. Pen settings: searchable Counts as, color chain, default action format, optional image.`,
  },
  {
    file: "08-home-tracking-week.png",
    area: "Home → Tracking → Time Grid → week",
    view: "Home tab → Tracking → Time Grid → week",
    sources: [
      "components/Home/Tracking/grids/week-grid.tsx",
      "components/Home/Tracking/pen-palette.tsx",
      "components/Home/Tracking/cabinet/pen-swatches.tsx",
      "components/Home/Tracking/tracking-chrome.css",
      "lib/pen-sort.ts",
      "components/Home/Tracking/time-grid.tsx",
      "components/Home/Tracking/tracking-day-notes.tsx",
      "lib/time-entries.ts",
      "lib/tracking-summary.ts",
    ],
    description: `${HOME_CHROME}
Time Grid with the span switch on week. Tracking Win95 window; palette Sort Recent / A–Z / Tree; Erase / Scissors / Hide / View; velvet pen well. Seven columns, Monday first, each heading a clickable date (weekday + day) that drops back into the day view on that date, with the day's occupancy under it (overlapping blocks count once). Optional infinite week (View settings) stacks week bands with time running left to right. Header: week nav (‹ · This week · ›), the date range, tracked total · % of the week · N of 7 days logged — occupancy of the week, so coverage cannot exceed 100%. Tools: cell size 15m / 30m / 60m; From / To; an On row of seven day toggles plus Mon–Fri and All 7; Fill N days with {pen}. Drag down a column to paint that day; scissors splits at the minute; click a painted cell for the Entry dialog. Pen images tile as a mosaic. Below: per-day chips with a × to clear one day in this scope, then per-pen minutes and % and By tag (all scopes) totals. Day notes under the week.`,
  },
  {
    file: "08-home-tracking-activity.png",
    area: "Home → Tracking → Activity Log",
    view: "Home tab → Tracking → Activity Log",
    sources: [
      "components/Home/Tracking/tracking-activity-log.tsx",
      "components/Home/Tracking/log-activity-dialog.tsx",
      "components/Home/Tracking/cabinet/pen-swatches.tsx",
      "components/Home/Tracking/tracking-day-notes.tsx",
      "components/Home/Tracking/entry-dialog.tsx",
      "lib/time-entries.ts",
      "lib/tracking-summary.ts",
    ],
    description: `${HOME_CHROME}
Tracking → Activity Log inside the Tracking window. Palette Sort Recent / A–Z / Tree; velvet pen well; **Log activity** on the shared palette. Day nav + block count · occupancy; one row per block (display name, assumed badge when reconstructed, secondary pens as +name, discrete events as a single clock) and untracked gaps with a **+** in line with the pencil (opens Log activity for that window) plus an optional personal note. **Log activity** types optional name, start / end (or one time for a discrete event), pen, notes; a discrete event can start or end a state block. Mark as assumed. **Done this day** lists To Do items finished on this calendar day (hints, not auto-painted; pen action-format rows appear here too). Footer per-pen and By tag totals. Day notes under the list.`,
  },
  {
    file: "08-home-tracking-block.png",
    area: "Home → Tracking → block editor",
    view: "Home tab → Tracking → Activity Log → click a block",
    sources: [
      "components/Home/Tracking/entry-dialog.tsx",
      "components/Home/Tracking/cabinet/pen-swatches.tsx",
      "components/Home/Tracking/block-editor/companion-section.tsx",
      "components/Home/Tracking/variant-chips.tsx",
      "lib/entry-links.ts",
      "lib/time-entries.ts",
    ],
    description: `${HOME_CHROME}
Entry dialog — one block, opened from the grid or an Activity Log row. Header: display name · clock span, duration + scope. Start / End (Sleep: **Fell asleep** / **Woke up**; discrete events: a single **When**); **Split at** a chosen minute; **Assumed / reconstructed** (default certain). Display name (defaults to the pen). Searchable pen picker with New pen (name + beveled color swatch, or Create from a search miss); secondary pens; Detail (variant chips); Also counts as (block tags). Also happening. Split (scissors seam so halves do not merge back), Delete, Save. Sleep invites dream notes.`,
  },
  {
    file: "08-home-tracking-daylog.png",
    area: "Home → Tracking → Day Log",
    view: "Home tab → Tracking → Day Log",
    sources: [
      "components/Home/Tracking/actual-day-view.tsx",
      "components/Home/Tracking/day-log/confirm-planned-dialog.tsx",
      "components/Home/Tracking/tracking-day-notes.tsx",
      "components/Home/Plan/agenda-grid.tsx",
      "lib/tracking-summary.ts",
      "lib/services/completion-service.ts",
    ],
    description: `${HOME_CHROME}
Tracking → Day Log inside the Tracking window (no nested Agenda / Activity Log). Shared palette includes **Log activity**. Day nav; Planned Xm estimated · Task logs Xm. Painted occupancy strip. One hour grid with more room per hour: solid = tracked (display-depth color; ≈ if assumed); dashed = planned (click to confirm it happened — paint, optional notes; tasks completeTask and unlock dependents); amber = task timeLogs. Sleep and long blocks are sliced so every occupied hour is clickable. Click a painted block → Entry dialog. Day notes under every Tracking view.`,
  },

  // ── Lists ─────────────────────────────────────────────────────────────────
  {
    file: "05-lists.png",
    area: "Lists → Home → Icons",
    view: "Lists tab → Home folder → Icons view",
    sources: [
      "components/Lists/enhanced-list-view.tsx",
      "components/Lists/views/FolderViewIcons.tsx",
      "components/Lists/filemanager98.css",
      "lib/lists-ui-store.ts",
    ],
    description: `File Manager (_ □ ×). Two toolbar bays: Up / New List / New Folder / Import spreadsheet / Settings / Select + Search; then VIEW mode deck (LED keys: Icons / List / Details / Cards; short↔full labels) + Auto-organize on Icons. Address bar. Sidebar Quick Access: Home, All, folder tree (each folder is a photographed cut-out plus its color swatch), + New Folder. Velvet Icons: lists and smart lists are orbs; folders are photographed folder cut-outs assigned like orbs (stable per id; a custom icon still wins) — Daily/Weekly/Monthly Habits, Objectives, Daily/Weekly/Monthly To Do. Double-click opens; ★ pin, ✎ change icon. Status: This folder / Tree counts + Smart lists checkbox. Select + search results support Move to destination for folders/lists/items.`,
  },
  {
    file: "05-lists-list.png",
    area: "Lists → Home → List",
    view: "Lists tab → Home → List folder view",
    sources: ["components/Lists/views/FolderViewList.tsx"],
    description: `Same Lists chrome (two-bay toolbar + VIEW mode deck). List view: Search lists…; named rows with type icons — click/dblclick opens. Select-mode checkboxes when Select is on.`,
  },
  {
    file: "05-lists-details.png",
    area: "Lists → Home → Details",
    view: "Lists tab → Home → Details folder view",
    sources: ["components/Lists/views/FolderViewDetails.tsx"],
    description: `Same Lists chrome (VIEW mode deck). Folder Details table: columns for name / type / counts — dblclick opens. (List content Details is separate: no complete/missed ticks.)`,
  },
  {
    file: "05-lists-cards.png",
    area: "Lists → Home → Cards",
    view: "Lists tab → Home → Cards folder view",
    sources: ["components/Lists/views/FolderViewCards.tsx"],
    description: `Same Lists chrome (VIEW mode deck). Cards: title, description, counts; + add, settings, delete; Eye opens list. Smart to-do cards show due empty copy.`,
  },
  {
    file: "05-lists-content-default.png",
    area: "Lists → list → Default",
    view: "Lists tab → Example List → Default display",
    sources: ["components/Lists/list-content/ListContentDefault.tsx", "components/Lists/list-content/ListContentPanel.tsx"],
    description: `Open-list chrome: actions bay (Up / New / Import / Settings / Select + Search) + DISPLAY mode deck (LED keys: Default / Checklist / Icons / Details / Spreadsheet). Address. Sidebar. Inner caption = Default. Reading rows (pip + name; no complete ticks). Right inspector: Add / Bulk add / List Settings / Change Icon / Pin — Delete only in List Settings. Status + Smart lists.`,
  },
  {
    file: "05-lists-content-checklist.png",
    area: "Lists → list → Checklist",
    view: "Lists tab → Example List → Checklist display",
    sources: ["components/Lists/list-content/ListContentChecklist.tsx"],
    description: `Same open-list chrome + DISPLAY mode deck. Checklist: Completed ticks (optional Missed); Select overlays selection ticks. Click name → detail.`,
  },
  {
    file: "05-lists-content-spreadsheet.png",
    area: "Lists → list → Spreadsheet",
    view: "Lists tab → Example List → Spreadsheet display",
    sources: ["components/Lists/list-content/ListContentSpreadsheet.tsx"],
    description: `Same open-list chrome + DISPLAY mode deck (Spreadsheet active). Spreadsheet: formula bar, Filter…, lean default columns (list schema / displayedAttributes; Name-only when unset on empty-schema lists such as All Items — extras via Add column / view settings), sort, Add column, Add Item… + Add row. Cell edit / fill handle / Open to edit. Pop-out fullscreen supported.`,
  },

  // ── Scheduler ─────────────────────────────────────────────────────────────
  {
    file: "06-scheduler.png",
    area: "Scheduler → Always",
    view: "Scheduler tab → Funnel → Always period",
    sources: [
      "components/Scheduler/enhanced-scheduler.tsx",
      "components/Scheduler/funnel/AlwaysTab.tsx",
      "components/Scheduler/SchedulerFilters.tsx",
    ],
    description: `Scheduler — Funnel. Views: Funnel / Gantt / Dependencies. Periods: Always / Year / Month / Week / Day. Available Tasks + Filters & Sort. Task rows drag onto two columns of cards: This Year, This Month, Next Month, This Week, Next Week, Today (real local date), Tomorrow (real local date), Eventually / Later (Next Actions list eventually, no period). Empty cards say Empty. An unfinished past period rolls up one level (day→week→month→year→unscheduled) unless it was pushed; prior placements stay visible in gray past cells.`,
  },
  {
    file: "06-scheduler-day.png",
    area: "Scheduler → Day",
    view: "Scheduler tab → Funnel → Day period",
    sources: ["components/Scheduler/funnel/DayTab.tsx", "components/Scheduler/funnel/DayAgenda.tsx"],
    description: `Funnel → Day. Date nav (< / date / > / Today). Period tabs Always / Year / Month / Week / Day. Sidebar Today's Tasks (drag onto hours). Daily Agenda 00:00–23:00: drop to hour, click opens item, X clears time.`,
  },
  {
    file: "06-scheduler-gantt.png",
    area: "Scheduler → Gantt",
    view: "Scheduler tab → Gantt view",
    sources: ["components/Scheduler/GanttView.tsx"],
    description: `Gantt view. Gantt & Critical Path: project length; legend Critical path / Has slack. Named task rows (click opens) + duration bars on a time axis.`,
  },
  {
    file: "06-scheduler-dependencies.png",
    area: "Scheduler → Dependencies",
    view: "Scheduler tab → Dependencies graph",
    sources: ["components/Scheduler/DependencyGraph.tsx"],
    description: `Dependencies view. Dependency Graph: task count + Critical count. Nodes (click opens item); edges show blockers before downstream work.`,
  },

  // ── Operations ────────────────────────────────────────────────────────────
  {
    file: "10-operations.png",
    area: "Operations list",
    view: "Operations tab → list landing",
    sources: ["components/Operations/OperationsView.tsx", "components/Operations/operation-actions.ts"],
    description: `Operations — Command Center. Name a new operation…; Shape preset (Standard / Blank / Trip / Project / Paid job); New Operation. When ops exist: Sort (Name / Stage / Target date / Newest), Group by category, Show archived (completed and inactive stay hidden until then), category + Uncategorized filters. Cards: name, stage, mission, category chips, panel count — click opens workspace. Empty copy + status counts (archived hidden called out).`,
  },
  {
    file: "10-operations-workspace.png",
    area: "Operations workspace",
    view: "Operations tab → Operation workspace",
    sources: [
      "components/Operations/OperationWorkspace.tsx",
      "components/Operations/panels/OperationHome.tsx",
      "components/Operations/dialogs/OperationSettingsDialog.tsx",
      "components/Operations/panels/PhasesPanel.tsx",
      "components/Operations/panels/PartsPanel.tsx",
      "components/Operations/panels/ResourcesPanel.tsx",
      "components/Operations/ToDoNextRail.tsx",
    ],
    description: `Back / Board; click title to rename; stage badge. Menubar: Settings (panels, categories, tracking tags, presets, Delete operation with Are you sure), After-action report, category chips, Working now. Tabs from Settings: Home / To do / Phases / Parts / Timeline / Locations / Plan / Resources / Log. Home: Mission, Stage, Notes, Work/neglect heatmap. To do next rail. Status: N panels on.`,
  },
  {
    file: "10-operations-todo.png",
    area: "Operations → To do",
    view: "Operation workspace → To do",
    sources: ["components/Operations/panels/OperationTasksPanel.tsx", "lib/operation-lists.ts"],
    description: `To do panel: the operation's backing list (same Lists content panel). Seeded coast-weekend tasks, including phase steps filed on that list.`,
  },
  {
    file: "10-operations-phases.png",
    area: "Operations → Phases",
    view: "Operation workspace → Phases",
    sources: ["components/Operations/panels/PhasesPanel.tsx", "lib/operations.ts"],
    description: `Phases linked has-phase / phase-of. Each phase expands to its steps (has-part). Pack the car and Drive Highway 1, with a completed step and an open one.`,
  },
  {
    file: "10-operations-parts.png",
    area: "Operations → Parts",
    view: "Operation workspace → Parts",
    sources: ["components/Operations/panels/PartsPanel.tsx", "lib/operation-parts.ts"],
    description: `Kinds (Day, nested Stop) from partFormulas, and instances (Saturday headlands, Point Reyes pull-off) from partInstances, including an idea. Glance meters and the new-kind form.`,
  },
  {
    file: "10-operations-timeline.png",
    area: "Operations → Timeline",
    view: "Operation workspace → Timeline",
    sources: ["components/Operations/panels/OperationFieldPlanPanels.tsx", "components/Modules/workspace/itinerary/ItineraryDocumentView.tsx"],
    description: `Timeline: day-by-day field plan for the coast weekend (Mendocino, Point Reyes) with timed plans and notes. Backed by the operation's itinerary module.`,
  },
  {
    file: "10-operations-locations.png",
    area: "Operations → Locations",
    view: "Operation workspace → Locations",
    sources: ["components/Operations/panels/OperationFieldPlanPanels.tsx", "components/Modules/workspace/itinerary/TripActivitiesView.tsx"],
    description: `Locations: places for the operation. Headlands Inn is a place on the backing list, with a map pin.`,
  },
  {
    file: "10-operations-plan.png",
    area: "Operations → Plan",
    view: "Operation workspace → Plan",
    sources: ["components/Operations/panels/OperationFieldPlanPanels.tsx", "components/Modules/workspace/itinerary/DocPlanView.tsx"],
    description: `Plan: the long-form coast weekend document (drive, walk, home before dark). Same note the Docs tab opens.`,
  },
  {
    file: "10-operations-resources.png",
    area: "Operations → Resources",
    view: "Operation workspace → Resources",
    sources: ["components/Operations/panels/ResourcesPanel.tsx"],
    description: `Resources linked has-resource. The AAA coast map is attached. Inline add-a-resource row.`,
  },
  {
    file: "10-operations-log.png",
    area: "Operations → Log",
    view: "Operation workspace → Log",
    sources: ["components/Operations/panels/OperationLogFeed.tsx"],
    description: `Chronological log (oldest first) for the operation and its task tree: a created line from the operation's createdAt, then time punches, plus the punch-in form. With no punches the created line stays beside "No time logged yet." Seeded minutes on the operation and on Reserve the Headlands Inn.`,
  },
  {
    file: "10-operations-settings.png",
    area: "Operations → Settings",
    view: "Operation workspace → Settings dialog",
    sources: ["components/Operations/dialogs/OperationSettingsDialog.tsx", "lib/operation-types.ts"],
    description: `Operation settings: name, mission, stage, categories, panel switches (Timeline, Locations, Plan, Resources included), tracking tags, presets, Delete operation.`,
  },
  {
    file: "10-operations-postmortem.png",
    area: "Operations → After-action report",
    view: "Operation workspace → After-action report dialog",
    sources: ["components/Operations/dialogs/OperationPostMortemDialog.tsx"],
    description: `After-action report dialog: summary, what worked, what failed, lessons, Execution / Planning / Morale ratings.`,
  },

  // ── Modules ───────────────────────────────────────────────────────────────
  {
    file: "09-modules.png",
    area: "Modules dashboard",
    view: "Modules tab → dashboard",
    sources: [
      "components/Modules/modules-panel.tsx",
      "components/Modules/module-bodies.tsx",
      "components/Modules/ModuleConfigDialog.tsx",
    ],
    description: `Modules. Build module (scratch / saved defs / templates: Itinerary, Cleaning, Budget, Book Tasting, Film DNA, Blank; or New widget). Workspaces cards (open, pop out). Dashboard widgets: gear config, × remove. Bodies e.g. Points this week; Writing Assignment Generator (New prompt); What should I do now? (Another / Mark done).`,
  },
  {
    file: "09-modules-workspace.png",
    area: "Modules workspace",
    view: "Modules tab → Itinerary Creator workspace",
    sources: [
      "components/Modules/workspace/ModuleWorkspace.tsx",
      "components/Modules/workspace/ModuleViewEditor.tsx",
      "lib/module-templates.ts",
    ],
    description: `Back; click title to rename; Print / Export; Workflows; Settings; Pop out; Add view. View tabs (Plan / Itinerary / Activities / Packing / Before Trip — per template). Per-view settings gear. Doc/grid body + editor toolbar. Status (word count).`,
  },

  // ── Docs ──────────────────────────────────────────────────────────────────
  {
    file: "12-docs.png",
    area: "Docs",
    view: "Docs tab → folder homepage",
    sources: ["components/Docs/DocsPanel.tsx", "components/Docs/DocsHome.tsx", "components/Docs/doc-actions.ts"],
    description: `Docs window: folder sidebar (All / Unfiled / named folders), search, blank and upload cards, document tiles. Seeded notes: Coast weekend plan (Trips) and Kiln wiring notes (Studio).`,
  },
  {
    file: "12-docs-reading.png",
    area: "Docs → reading",
    view: "Docs tab → open document",
    sources: ["components/Docs/DocsPanel.tsx", "components/Docs/DocumentEditor.tsx", "lib/doc-persist.ts"],
    description: `Open document: title, folder, font, editor body. Coast weekend plan — drive, headlands walk, home before dark.`,
  },

  // ── Data ─────────────────────────────────────────────────────────────
  {
    file: "07-analytics.png",
    area: "Data → Habits",
    view: "Data tab → Habits",
    sources: [
      "components/Analytics/enhanced-analytics.tsx",
      "components/Analytics/chrome/AnalyticsNav.tsx",
      "components/Analytics/chrome/analytics-range-store.ts",
      "components/Analytics/chrome/analytics-tabs.ts",
    ],
    description: `${ANALYTICS_CHROME}
Habits: Daily habit completion heatmap for the shared window (Less→More scale); Habit completion bars sorted by rate. Empty heatmap: one sentence in the frame.`,
  },
  {
    file: "07-analytics-points.png",
    area: "Data → Points",
    view: "Data tab → Points",
    sources: ["components/Analytics/enhanced-analytics.tsx", "lib/points-store.ts"],
    description: `${ANALYTICS_CHROME}
Points daily stacked by source (habit / bonus / task) + cumulative for the shared window; Top point earners jump to Lists. Empty: one sentence in the frame.`,
  },
  {
    file: "07-analytics-tracking.png",
    area: "Data → Tracking",
    view: "Data tab → Tracking",
    sources: [
      "components/Analytics/enhanced-analytics.tsx",
      "components/Analytics/time/TrackingAnalytics.tsx",
      "lib/time-tracking-store.ts",
      "lib/tracking-summary.ts",
    ],
    description: `${ANALYTICS_CHROME}
Time distribution for the shared Data range: scope picker; % of tracked / % of day; Show untracked; **Include assumed**; **Show as** depth. **Pie** (same slices as mosaic) + mosaic + hour × day heatmap; instants listed separately. Stats Tracked / Coverage / Average per day / Longest block. Click a pie slice, mosaic tile, or row to drill. Open in Lists when items have timeLogs in the window.`,
  },
  {
    file: "07-analytics-tracking-breakdown.png",
    area: "Data → Tracking → pen breakdown",
    view: "Data tab → Tracking → click a pen row",
    sources: ["components/Analytics/time/TrackingAnalytics.tsx", "lib/tracking-summary.ts"],
    description: `${ANALYTICS_CHROME}
Pen drill-down dialog (\`sm:max-w-3xl\`): pen name, total over the range, % of tracked. Nested pens show an **Inside {parent}** child list first. Split / Reach for variants on the exact pen. Pie + split bar with name · duration (not jammed). Click a slice to list its blocks; click a block to open Home Tracking \`entry-dialog.tsx\`.`,
  },
  {
    file: "07-analytics-tracking-tag.png",
    area: "Data → Tracking → tag breakdown",
    view: "Data tab → Tracking → click a tag in By tag",
    sources: ["components/Analytics/time/TrackingAnalytics.tsx", "lib/tracked-time.ts", "lib/tracking-summary.ts"],
    description: `${ANALYTICS_CHROME}
Tag drill-down dialog: the tag, its total over the range, and every pen that fed it — pen name, its scope, minutes and share. Because tags belong to time rather than to pens, a tag can be fed by a pen that does not carry it: the zoo afternoon was painted in Location and tagged Exercise on that block alone, so Exercise shows Location minutes next to the Activity ones. This is the number a habit linked to the tag receives, with minutes unioned across scopes so a doubly-tagged minute counts once.`,
  },
  {
    file: "07-analytics-sleep.png",
    area: "Data → Sleep",
    view: "Data tab → Sleep",
    sources: [
      "components/Analytics/enhanced-analytics.tsx",
      "components/Analytics/time/SleepAnalytics.tsx",
      "lib/sleep-log.ts",
      "lib/sleep-inference.ts",
      "lib/sleep-store.ts",
    ],
    description: `${ANALYTICS_CHROME}
Shared Data range (not a second 7d/30d/90d picker), then coverage — nights tracked, nights blank, how many were read off the Tracking grid rather than typed, and the % of ends marked estimated. Copy: same nights as Home → Tracking (no live night jump). Blank nights are excluded from every average rather than counted as zero. The tab reads the sleep log and Sleep-tagged blocks on the grid alike (lib/sleep-inference.ts), per end, so a stated time always wins and a painted one fills a gap.
Four cards: Average night (with median — the honest one when a single all-nighter skews the mean — and how many nights it rests on) · Usually asleep by (with spread, the standard deviation of bedtime) · Usually up at (with spread) · Debt against the target, plus how many nights hit it.
How far the ends swing: the earliest and latest bedtime and the earliest and latest wake time, each with its date, and the gap between them. Bedtimes are signed offsets from their own morning, so 10 PM sorts before 1 AM without a wrap-around case.
Night by night: one bar per night on a fixed 6 PM → noon axis, so irregular bedtimes are visible as ragged left edges rather than hidden by per-row scaling. Amber means under target; a trailing ~ means at least one end was estimated and **est.** means the night was reconstructed from painted time. Duration is printed at the right.
What changed: compares the two halves of the range — change in sleep length, in bedtime, and in wake time, plus which end of the night moves around more and the shortest/longest nights. Needs at least two nights in each half or it says so instead of reading one bad night as a trend.`,
  },
  {
    file: "07-analytics-screentime.png",
    area: "Data → Screen Time",
    view: "Data tab → Time → Screen Time",
    sources: [
      "components/Analytics/enhanced-analytics.tsx",
      "components/Analytics/time/ScreenTimeView.tsx",
      "lib/screentime/prefs.ts",
      "lib/tracking-summary.ts",
    ],
    description: `${ANALYTICS_CHROME}
ActivityWatch-painted Screen Time for the shared range: active vs untracked (AFK is untracked), top apps / categories from the same pens as Home → Tracking, last-sync from Settings prefs, alignment vs human Activity occupancy. Empty: one sentence (nothing painted / connect ActivityWatch). Does not dual-write onto Activity.`,
  },
  {
    file: "07-analytics-plan-vs-reality.png",
    area: "Data → Plan vs Reality",
    view: "Data tab → Plan vs Reality",
    sources: ["components/Analytics/accuracy/PlanVsReality.tsx"],
    description: `${ANALYTICS_CHROME}
Grain Day / Week / Month inside the shared Data window (not a second date range). Window ribbon of every period in the range (alignment height; hollow when nothing was planned). Planned vs actual as paired bars (not two lists). Thin sample watermarked. Intentions as one line of plan prose.`,
  },
  {
    file: "07-analytics-calibration.png",
    area: "Data → Calibration",
    view: "Data tab → Calibration",
    sources: ["components/Analytics/accuracy/CalibrationView.tsx"],
    description: `${ANALYTICS_CHROME}
Sentence + n + caveat. Scatter / histogram / trend only when n clears the sample floor; otherwise a watermark. Open in Lists.`,
  },
  {
    file: "07-analytics-streaks.png",
    area: "Data → Streaks",
    view: "Data tab → Streaks",
    sources: ["components/Analytics/behavior/StreaksWidget.tsx"],
    description: `${ANALYTICS_CHROME}
Current + longest habit and daily-review streaks — not clipped to the Data window (Home glance vs Data analysis stay split on purpose).`,
  },
  {
    file: "07-analytics-reflection.png",
    area: "Data → Reflection",
    view: "Data tab → Reflection",
    sources: ["components/Analytics/enhanced-analytics.tsx", "components/Reviews/PostMortemDialog.tsx"],
    description: `${ANALYTICS_CHROME}
Window averages as one sentence (not 0.0 KPI cards). Reflect on completed tasks. Prompt history (notes + 1–10 scores).`,
  },
  {
    file: "07-analytics-reviews.png",
    area: "Data → Reviews",
    view: "Data tab → Reviews",
    sources: ["components/Analytics/enhanced-analytics.tsx", "lib/reviews-store.ts"],
    description: `${ANALYTICS_CHROME}
Expandable saved reviews (period · key): Summary / Gratitude / Plans; resolved vs pushed counts. Empty: use header Review.`,
  },
  {
    file: "07-analytics-metrics.png",
    area: "Data → Metrics",
    view: "Data tab → Metrics",
    sources: ["components/Analytics/meta/MetricsTrends.tsx", "lib/metrics-store.ts"],
    description: `${ANALYTICS_CHROME}
Metric trend + picker for the shared window. **Log {name}** opens MetricLogger. n + direction + R² when there is a series; otherwise one sentence in the frame.`,
  },
  {
    file: "07-analytics-correlation.png",
    area: "Data → Correlation",
    view: "Data tab → Correlation",
    sources: ["components/Analytics/meta/CorrelationExplorer.tsx"],
    description: `${ANALYTICS_CHROME}
Pairwise Pearson matrix of metrics plus habit % / tracking / sleep / points. Click a cell for scatter + sentence. Thin overlap watermarked. Not a chart builder.`,
  },
  {
    file: "07-analytics-spectrum.png",
    area: "Data → Spectrum",
    view: "Data tab → Meta → Spectrum",
    sources: ["components/Analytics/meta/SpectrumView.tsx", "lib/metrics.ts"],
    description: `${ANALYTICS_CHROME}
Lag-1 / lag-7 autocorrelation of daily habit % and sleep duration, naive DFT periodogram of habit %, coefficient of variation of sleep. Phosphor traces. Not a forecast.`,
  },
  {
    file: "07-analytics-context-switch.png",
    area: "Data → Context Switch",
    view: "Data tab → Context Switch",
    sources: ["components/Analytics/time/ContextSwitchHeatmap.tsx"],
    description: `${ANALYTICS_CHROME}
Context switching (by day) for the shared window: n / avg / busiest / trend when the sample is thick enough. Legend: a switch is a pen change — one block ending and another beginning.`,
  },
  {
    file: "07-analytics-regret.png",
    area: "Data → Regret",
    view: "Data tab → Regret",
    sources: ["components/Analytics/accuracy/RegretView.tsx", "lib/regret-store.ts"],
    description: `${ANALYTICS_CHROME}
One line: regret is the accrued cost of important items sitting undone past their due date. n days with accrued regret in the shared window; bars + heaviest + by reason when the sample is thick enough. Open heaviest in Lists.`,
  },
  {
    file: "07-analytics-overcommit.png",
    area: "Data → Overcommit",
    view: "Data tab → Behavior → Overcommit",
    sources: [
      "components/Analytics/behavior/OvercommitmentView.tsx",
      "lib/overcommitment.ts",
    ],
    description: `${ANALYTICS_CHROME}
One sentence + n on reconstructed day-pushes and logged minutes over the shared range. Thin windows are watermarked, not findings. Does not reschedule.`,
  },
  {
    file: "07-analytics-cross-section.png",
    area: "Data → Cross-section",
    view: "Data tab → Meta → Cross-section",
    sources: [
      "components/Analytics/meta/CrossSection.tsx",
      "components/Analytics/meta/cross-section.ts",
    ],
    description: `${ANALYTICS_CHROME}
Linked density small-multiples over the shared range: Habits, Tracking, Sleep, Completed, Points, Operations, Regret, Mood, Joy, Switches, Places, Goals. Hover/pin a day to highlight the same column in every series. Missing nights stay blank; n is on every row. Empty canvas: one sentence in the frame.`,
  },
  {
    file: "07-analytics-observatory.png",
    area: "Data → Observatory",
    view: "Data tab → Meta → Observatory",
    sources: ["components/Analytics/meta/Observatory.tsx", "components/Analytics/meta/observatory-findings.ts"],
    description: `${ANALYTICS_CHROME}
Classical Pearson findings over aligned series (habit %, tracking, sleep, points, joy, switches). Thin overlap is watermarked. Linked Cross-section beneath.`,
  },
  {
    file: "07-analytics-velocity.png",
    area: "Data → Velocity",
    view: "Data tab → Behavior → Velocity",
    sources: ["components/Analytics/behavior/VelocityView.tsx"],
    description: `${ANALYTICS_CHROME}
Completions and points per day, median cycle time, optional reward vs actual minutes. Display only.`,
  },
  {
    file: "07-analytics-circadian.png",
    area: "Data → Circadian",
    view: "Data tab → Time → Circadian",
    sources: ["components/Analytics/time/CircadianView.tsx", "components/Analytics/hour-day.ts"],
    description: `${ANALYTICS_CHROME}
Hour × day occupancy atlas. Instants stay off the heat. Missing hours are empty, not occupancy.`,
  },
  {
    file: "07-analytics-places.png",
    area: "Data → Places",
    view: "Data tab → Time → Places",
    sources: ["components/Analytics/time/PlacesView.tsx"],
    description: `${ANALYTICS_CHROME}
Location scope as a time-at-pen mosaic (country → park via displayDepth). Repeated coordinates (a place seen more than once, within 80 m) can be named on this view; the next pin there is that Location pen. Not a geo map.`,
  },
  {
    file: "07-analytics-mood-field.png",
    area: "Data → Mood field",
    view: "Data tab → Time → Mood field",
    sources: ["components/Analytics/time/MoodFieldView.tsx"],
    description: `${ANALYTICS_CHROME}
Mood field: any painted name in the mosaic (Great, Good, Meh, and Low are starter pens, not the scale). Under the title, **How to read this**. Plates: **Same word** (one label, many dates), **The water** (vibe phrases and leanings, with n), **Marks** (means and tone counts, missing marks left out). A color with no card stays out of the averages. Logged wellbeing metrics remain a separate plate. Open a block from Tracking for the three-part reading.`,
  },
  {
    file: "07-analytics-diversity.png",
    area: "Data → Diversity",
    view: "Data tab → Time → Diversity",
    sources: ["components/Analytics/time/DiversityView.tsx", "components/Analytics/signal-stats.ts", "lib/metrics.ts"],
    description: `${ANALYTICS_CHROME}
Shannon entropy of Tracking pens per day (H = −Σ p log₂ p), Gini of the window's pen totals, weekday vs weekend occupancy. Phosphor trace. Thin windows watermarked.`,
  },
  {
    file: "07-analytics-transitions.png",
    area: "Data → Transitions",
    view: "Data tab → Time → Transitions",
    sources: ["components/Analytics/time/TransitionsView.tsx", "components/Analytics/signal-stats.ts"],
    description: `${ANALYTICS_CHROME}
Markov matrix of Tracking pen changes. P(to | from) among switches only; same-pen continuation omitted. Rows sum to 1.`,
  },
  {
    file: "07-analytics-operations.png",
    area: "Data → Operations",
    view: "Data tab → Time → Operations",
    sources: ["components/Analytics/time/OperationsAnalytics.tsx", "lib/operations.ts"],
    description: `${ANALYTICS_CHROME}
Operation stage/category mosaic and work vs neglect heatmap from timeLogs. Does not restyle the Operations module.`,
  },
  {
    file: "07-analytics-cycle.png",
    area: "Data → Cycle",
    view: "Data tab → Accuracy → Cycle",
    sources: ["components/Analytics/accuracy/CycleView.tsx"],
    description: `${ANALYTICS_CHROME}
daysPushed distribution, open important items, estimate confirmation rate.`,
  },
  {
    file: "07-analytics-goals.png",
    area: "Data → Goals",
    view: "Data tab → Accuracy → Goals",
    sources: ["components/Analytics/accuracy/GoalsAnalytics.tsx"],
    description: `${ANALYTICS_CHROME}
Goal progress, neglected goals, contributing completions in the window. Open those items in Lists.`,
  },
  {
    file: "07-analytics-lists-areas.png",
    area: "Data → Lists & areas",
    view: "Data tab → Library → Lists & areas",
    sources: ["components/Analytics/library/ListsAreasView.tsx"],
    description: `${ANALYTICS_CHROME}
Category performance. Default **Size by items** (area ∝ count). Completion rate is a toggle. Click a tile to open the list.`,
  },
  {
    file: "07-analytics-attributes.png",
    area: "Data → Attributes",
    view: "Data tab → Library → Attributes",
    sources: ["components/Analytics/library/AttributesView.tsx"],
    description: `${ANALYTICS_CHROME}
Fixed histograms of typed attributes (including catalog fields). Not a custom chart builder.`,
  },
  {
    file: "07-analytics-item-types.png",
    area: "Data → Item Types",
    view: "Data tab → Library → Item Types",
    sources: [
      "components/Analytics/library/ItemTypesLibrary.tsx",
      "components/ItemTypes/ItemTypeEditor.tsx",
    ],
    description: `${ANALYTICS_CHROME}
Item Types library: mosaic of types by item count, sortable list (name / count / kind), system/catalog/user filter, drill into items and Open in Lists. Settings still edits schemas. Edit type opens the existing editor.`,
  },
  {
    file: "07-analytics-tags.png",
    area: "Data → Tags",
    view: "Data tab → Library → Tags",
    sources: ["components/Analytics/library/LibraryCuts.tsx"],
    description: `${ANALYTICS_CHROME}
Free-form item tags as a treemap (area ∝ count). Click a tile to open those items.`,
  },
  {
    file: "07-analytics-stages.png",
    area: "Data → Stages",
    view: "Data tab → Library → Stages",
    sources: ["components/Analytics/library/LibraryCuts.tsx"],
    description: `${ANALYTICS_CHROME}
Task.stage buckets (inbox / clarified / scheduled / completed / list). Area ∝ count.`,
  },
  {
    file: "07-analytics-weight.png",
    area: "Data → Weight",
    view: "Data tab → Library → Weight",
    sources: ["components/Analytics/library/LibraryCuts.tsx"],
    description: `${ANALYTICS_CHROME}
Importance, cognitive load, and entropy already on items. Missing stays missing.`,
  },

  // ── Global dialogs & detail ─────────────────────────────────────────────────
  {
    file: "20-dialog-reviews.png",
    area: "Review dialog",
    view: "Header → Review → day review dialog",
    sources: ["components/Reviews/reviews.tsx", "components/Reviews/end/AssumedTimesSection.tsx", "components/Reviews/end/DayReviewTomorrowSection.tsx"],
    description: `Day Review. Unfinished scheduled items: Done / Push / Reflect / Why blocked? Assumed times (Looks right, Finished, Took, Confirm all as-is). Summary. Gratitude (+ Add). Your period plan. Reflection: What went well? / better? / learned? Day only: Tomorrow's plan + to-do search/New/tier/Add. Cancel / Save Review. PNG may omit Assumed times.`,
  },
  {
    file: "20-dialog-morning-review.png",
    area: "Morning review dialog",
    view: "Header → Morning dialog",
    sources: [
      "components/Reviews/MorningReview.tsx",
      "components/Reviews/AffirmationsDialog.tsx",
      "lib/sleep-store.ts",
      "lib/sleep-inference.ts",
    ],
    description: `Morning Review. Fell asleep / Wake time — a view onto the sleep log rather than a second copy, so saving paints the night on the Sleep pen, logs it in Done and feeds sleep habits; a blank field opens pre-filled from sleep painted on the grid. A line below reports the night's length. Dream journal. Intentions (+ Add). Affirmations (+ Add) + Affirmations spoken dialog (Start / meters / Next / Finish). Consciously postpone checkboxes. Cancel / Save Morning Review.`,
  },
  {
    file: "20-dialog-settings.png",
    area: "Settings dialog",
    view: "Header → Settings",
    sources: [
      "components/Settings/SettingsDialog.tsx",
      "components/Settings/appearance/ChromeFaceField.tsx",
      "components/Settings/appearance/BoubaKikiField.tsx",
      "components/Settings/appearance/DriftAxisControls.tsx",
      "components/Settings/appearance/panel-preview.ts",
      "components/Settings/you/HomeLocationField.tsx",
      "components/Settings/you/BirthdayField.tsx",
      "components/Settings/you/DayAnchorField.tsx",
      "components/Settings/BackupRestore.tsx",
      "components/Settings/imports/MessageIngestPanel.tsx",
      "components/Settings/imports/ScreenTimePanel.tsx",
    ],
    description: `Settings. Window gray and Bouba/Kiki share one stack: body copy with air under the nameplate, a label row with the “now” readout inset from the bay edge, the swatch (warmth) gapped from the track, pole labels under the track, and the center chip (Default) on its own row so it does not cover the thumb. Drift speed, pause, the manual-shift heading, and Instant / Timed radios are spaced apart. Timed shows duration, then Start. A timed shift previews only in this panel; when the interval ends the whole app takes the new state and drift resumes. Instant applies to the whole app immediately. Window gray walks the design-ref grays; Default restores the stored classic metal and pauses. Bouba/Kiki: corners from rounded to pointy; Default restores today’s radii and pauses. Desktop PCB. Home location (City). Birthday: the Star Lord Report opens on this day (new moon and full moon open on their own). Default time of day: what is assumed when work is ticked off after the day has ended and there is no tracked time to read a real finish from. Once a few nights are logged this reports that the sleep log is answering it instead — your usual bedtime, less half an hour — and the Assumed finish time field below it is the fallback for days with no sleep data at all. Full App Backup: Export Full Backup / Restore From Backup. Phone↔Desktop Live Sync: Check hub / Force push now / Force pull now. Message ingest: enable, Telegram token (desktop), pairing code, cheat-sheet, simulate a phrase. **Screen Time**: ActivityWatch URL, connection lamp, lookback, Sync now. Item Types → Manage Item Types. Second Brain seed. PNG frames Window gray and Bouba/Kiki; the rest needs scroll.`,
  },
  {
    file: "20-dialog-inbox.png",
    area: "Inbox dialog",
    view: "Header → Inbox",
    sources: [
      "components/inbox.tsx",
      "components/inbox/inbox-view.tsx",
      "components/inbox/chrome.tsx",
      "components/inbox/rows.tsx",
      "components/inbox/foot.tsx",
      "components/inbox/undo-banner.tsx",
      "components/inbox/time.ts",
    ],
    description: `Inbox — Clarify Your Ideas. Inbox and Monkey brain partitions. Search ideas is pinned at the top of the list; the list scrolls and the foot stays in view. Each row: check, title, time, age chip. Pencil and trash appear on hover and on the caret row. Foot: Select all, Select N, Select unsorted, Deselect, All/Dated/Bare, Apply list, Due, File, Monkey brain, Bulk edit, Delete, Merge, Walk or Walk selected. Day plates. Undo banner.`,
  },
  {
    file: "20-dialog-bulk-add.png",
    area: "Bulk Add dialog",
    view: "Header → Quick Add → Bulk",
    sources: ["components/quick-add.tsx", "components/enhanced-bulk-add.tsx", "lib/smart-parse.ts", "lib/capture-target.ts"],
    description: `Quick Add with Bulk checked. Taller Tasks and Lists box (one item/line; headers list: or folder: list:; before 9/12: stamps a due day). Placeholder lines only. Send to Inbox checkbox. Shorthand & where items go. Ready count. Add Tasks. ×. Inbox Bulk edit and the mobile shell still open the separate Bulk Add dialog.`,
  },
  {
    file: "20-dialog-quick-add.png",
    area: "Quick Add dialog",
    view: "Header → Quick Add",
    sources: ["components/quick-add.tsx", "lib/smart-parse.ts", "lib/capture-target.ts"],
    description: `Add Idea. Single-line Idea (colon paths folder: list: item). Send to Inbox checkbox. Shorthand help. Live destination chips. Add to Inbox (or Add if skip Inbox). ×.`,
  },
  {
    file: "20-dialog-global-search.png",
    area: "Global search",
    view: "Cmd/Ctrl+K search palette",
    sources: ["components/Search/GlobalSearch.tsx", "lib/search.ts"],
    description: `Search folders, lists, tasks, tags, notes…. Advanced: Folders / Lists / Items, Title only, Include hidden items. Ranked results (item/list/folder). ↑↓ navigate · ↵ open · esc close.`,
  },
  {
    file: "20-dialog-time-tracking.png",
    area: "Now dialog (Recent now / Upcoming now)",
    view: "Header → Now",
    sources: [
      "components/cognitive-state.tsx",
      "components/header-tracking/",
      "components/Home/Tracking/time-grid.tsx",
    ],
    description: `Now dialog — wide header popup, not the Home Tracking desk. Caption is Recent now on Tracking and Upcoming now on Plan. Current moment (Activity, Location, Mood, Company, and when each was last true) sits on both panes. Tracking: now or a recent sequence (est. wears ~ and a dashed chip), the real day grid, Events, Thought process, and the day notes log. Plan: a short sequence, the agenda, the day plan log, and a return to Tracking to mark followed, skipped, or an unplanned insert.`,
  },
  {
    file: "20-dialog-metrics.png",
    area: "Metrics dialog",
    view: "Header → Now → Metrics",
    sources: ["components/Tracking/MetricLogger.tsx", "lib/metrics-store.ts"],
    description: `Wellbeing metrics. Log a datapoint: Joy / Suffering / Alignment / Self satisfaction / Situational satisfaction (/100 + color). When, Context, Details. Log datapoint. Recent datapoints (+ delete).`,
  },
  {
    file: "20-dialog-completion.png",
    area: "Completion dialog",
    view: "To Do → Done → completion popup",
    sources: ["components/Completion/CompletionDialog.tsx", "components/Completion/CompletionPopupHost.tsx"],
    description: `Task completed. Optional quick reflection: Exact / Est. / Unknown length, start time, optional 1–10 scores, notes, live points line. Footer: Undo (reopen as still to-do), Skip, Save.`,
  },
  {
    file: "21-item-detail-popup.png",
    area: "Item detail popup",
    view: "Item detail popup (from Lists)",
    sources: [
      "components/ItemDetail/ItemDetailPopup.tsx",
      "components/ItemDetail/chrome/ItemSaveFlag.tsx",
      "components/ItemDetail/draft/useItemDetailDraft.ts",
      "components/ItemDetail/attributes/ItemAttributesSection.tsx",
      "components/ItemDetail/chrome/ItemSettingsKey.tsx",
    ],
    description: `Item detail, Details tab. Title Photograph the headlands. Delete / Complete / save lamp (Saved green, or Unsaved changes pink) / Save Changes. Gear, Minimize, and Close sit in the title row beside the CRT. The right rail leads with Open task card, then Lists and Tags. Other tabs: Scheduling, Dependencies, Subtasks, Analysis, Time, Body.`,
  },
  {
    file: "21-item-detail-scheduling.png",
    area: "Item detail → Scheduling",
    view: "Item detail popup → Scheduling",
    sources: ["components/ItemDetail/ItemDetailPopup.tsx", "components/ItemDetail/tabs/scheduling/ItemScheduleFlags.tsx"],
    description: `Scheduling: scheduled date and time, deadline, flexible scheduling, constraints. The headlands photo is dated and has a deadline.`,
  },
  {
    file: "21-item-detail-dependencies.png",
    area: "Item detail → Dependencies",
    view: "Item detail popup → Dependencies",
    sources: ["components/ItemDetail/ItemDetailPopup.tsx"],
    description: `Dependencies: Photograph the headlands waits on Buy a roll of black-and-white film.`,
  },
  {
    file: "21-item-detail-subtasks.png",
    area: "Item detail → Subtasks",
    view: "Item detail popup → Subtasks",
    sources: ["components/ItemDetail/ItemDetailPopup.tsx", "lib/molecular.ts"],
    description: `Subtasks: Pack the small tripod (done) and One frame of the inn roof (open, molecular).`,
  },
  {
    file: "21-item-detail-analysis.png",
    area: "Item detail → Analysis",
    view: "Item detail popup → Analysis",
    sources: ["components/ItemDetail/ItemDetailPopup.tsx"],
    description: `Analysis: why, what happens if you don't, additional notes. All three filled for the headlands photo.`,
  },
  {
    file: "21-item-detail-time.png",
    area: "Item detail → Time",
    view: "Item detail popup → Time",
    sources: [
      "components/ItemDetail/ItemDetailPopup.tsx",
      "components/ItemDetail/tabs/time/ItemPenTime.tsx",
      "components/ItemDetail/tabs/time/ItemTimeLedger.tsx",
    ],
    description: `Time: estimated 90 and actual 40, linked pens, and the task ledger. Each block is a plate (when, step, label, notes, then objectives). Scouted the overlook is a 40m log with no painted block. A step total counts blocks tagged to that step.`,
  },
  {
    file: "21-item-detail-body.png",
    area: "Item detail → Body",
    view: "Item detail popup → Body",
    sources: ["components/ItemDetail/tabs/body/BodyPanel.tsx", "components/ItemDetail/ItemDetailPopup.tsx"],
    description: `Body: the note about standing on the north trail until the fog lifts. The Example List adds the Body panel.`,
  },
]

export const COVERAGE_AREAS = [
  { area: "App shell & global header", shots: ["20-dialog-*", "Global chrome visible in all full-page shots"] },
  { area: "Home → Habits", shots: ["01-home-daily-habits.png", "01-home-habits-weekly.png", "01-home-habits-monthly.png"] },
  { area: "Home → Plan", shots: ["02-home-plan.png", "02-home-plan-week.png", "02-home-plan-day.png", "02-home-plan-season.png"] },
  { area: "Home → To Do", shots: ["03-home-todo.png", "03-home-todo-week.png", "03-home-todo-month.png", "03-home-todo-just-start.png"] },
  { area: "Home → Goals", shots: ["04-home-goals.png"] },
  {
    area: "Home → Tracking",
    shots: [
      "08-home-tracking.png",
      "08-home-tracking-week.png",
      "08-home-tracking-activity.png",
      "08-home-tracking-daylog.png",
    ],
  },
  { area: "Lists folder views", shots: ["05-lists.png", "05-lists-list.png", "05-lists-details.png", "05-lists-cards.png"] },
  { area: "Lists content displays", shots: ["05-lists-content-*.png"] },
  { area: "Scheduler", shots: ["06-scheduler.png", "06-scheduler-day.png", "06-scheduler-gantt.png", "06-scheduler-dependencies.png"] },
  { area: "Operations", shots: ["10-operations.png", "10-operations-workspace.png", "10-operations-todo.png", "10-operations-phases.png", "10-operations-parts.png", "10-operations-timeline.png", "10-operations-locations.png", "10-operations-plan.png", "10-operations-resources.png", "10-operations-log.png", "10-operations-settings.png", "10-operations-postmortem.png"] },
  { area: "Modules", shots: ["09-modules.png", "09-modules-workspace.png"] },
  { area: "Docs", shots: ["12-docs.png", "12-docs-reading.png"] },
  { area: "Data (all tabs)", shots: ["07-analytics*.png"] },
  { area: "Item detail popup", shots: ["21-item-detail-popup.png", "21-item-detail-scheduling.png", "21-item-detail-dependencies.png", "21-item-detail-subtasks.png", "21-item-detail-analysis.png", "21-item-detail-time.png", "21-item-detail-body.png"] },
  { area: "Completion dialog", shots: ["20-dialog-completion.png"] },
]
