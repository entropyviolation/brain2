# Brain2 screenshots

PNG captures of app surfaces, usually with a matching `.txt` write-up (view
path, source files, and the on-screen controls). Sidecars are generated from
`scripts/screenshot-manifest.mjs`. Freshness, file dates, and gaps are the
status table below — this folder is an inventory, not a finished set. The
product is meant to feel like a vintage machine that is also a painting —
motif (brain, light bulb, and graph-node connections used as much as
possible), luminous contents, and room for one impossible motion. Rooms can
keep arriving. The global header is a pinned full-width mill title bar:
navy **BRAIN2** caption, today’s-friend jewel (click for a Stardew Next Action bubble; Esc / × / outside to close), Friend / Review / System / Capture groupboxes. The **Now** word key sits in Capture with Inbox and Quick Add. The **now** well lives in Capture only while a Working session is live (name, elapsed, Stop, Pause↔Resume; idle → hidden). **Names** is the System question mark and latches in place; tooltip **Names help mode** while on. While Names is on, **CODE DOCUMENTATION** appears beside it and opens this `docs/` folder in the app.

Gallery refresh is a doc sync (`.cursor/rules/doc-sync.mdc`), not part of every code change. Use `BRAIN2_ONLY` for the views whose source changed (`npm run screenshot-targets` reads the manifest). A full 97-shot recapture is a gallery day.

**Re-capture:** start the dev server with the login gate off, then capture:

```bash
NEXT_PUBLIC_BRAIN2_SKIP_LOGIN=1 npm run dev
npm run capture-screenshots
```

`components/Auth/AuthGate.tsx` skips the login screen when
`NEXT_PUBLIC_BRAIN2_SKIP_LOGIN=1`. Without it the capture browser lands on the
login plate and the script stops with an error. Next compiles `NEXT_PUBLIC_*`
into the client bundle, so restart the server after changing the flag, and
clear `.next` if the old value sticks. The capture waits for the shell, not
network idle, because the open app polls `/api/persist/health`.

Set `BRAIN2_ONLY=…` / `BRAIN2_FRESH=0` / `BRAIN2_URL=…` to limit files, keep localStorage, or point at another origin. A `COGS_` name for the same setting still works.
Set `BRAIN2_URL=http://localhost:3000` if the dev server uses a different port.

The capture browser is a fresh headless Chrome context. It does not read the
Electron vault. Before the app boots, init scripts write throwaway Zustand
blobs: a fortnight of tracking (`seedTracking`, including the zoo and Hugh’s
examples), sleep, and a vault seed (`brain2-task-storage`,
`brain2-modules-store`, `brain2-goals-store`, `brain2-habits-store`, plus
day/week/season plan logs). That seed is what fills Operations, Docs, Lists,
Scheduler, Goals, and Habits. `POST /api/persist` stays blocked, so a capture
run never publishes that data to the dev persist hub.

Implementation: `scripts/capture-screenshots.mjs` (Playwright) +
`scripts/screenshot-manifest.mjs` (metadata). Older frames are kept by
`scripts/screenshot-archive.mjs` — see Evolution reel.

## Evolution reel

Before a capture overwrites a PNG, `archiveShot` copies that file to
`history/<basename>/<YYYY-MM-DDTHH-mm-ss>.png` (local time; colons in the
clock written as hyphens). The live PNG stays where it is and is the newest
frame. If that archive name already exists, the copy uses `-2`, `-3`, and so
on. History can be empty until the next capture; the current PNG is still a
frame. Dated frames of one screen share one feature record.

```bash
npm run screenshot-reel
```

That refreshes `reel.js`, fills any missing fields in `feature-notes.json`
(including a `features` list when that array is absent), and serves this
folder. Open the printed URL. A `file://` page can still show the pictures,
but it cannot save notes.

Pick a screen. `<` / `>` and the left and right arrow keys step through older
and newer pictures of that view. Home and End jump to the ends. The page does
not play by itself. The sidecar `.txt` sits under the picture when the browser
can read it. History frames of one live PNG share one record.

The right side is that screen’s record. The screenshot keeps a name, an
overview description, an overview style note, and a documentation path
(`docPath`). The path is shown as text; **Change** is what edits it. Each
visible region is its own feature: name, description, style suggestions,
improvement suggestions, and an optional box. Click a feature to edit it and
to show its box. Drag on the picture while that feature is selected and has
no box yet; **Redraw box** replaces one. Boxes are fractions of the image,
so they stay put when the window or the history frame changes. **Whole
screenshot** holds global notes. Open a note to edit its text and, with
Circle, Rectangle, or Stroke, to draw markup on a clear overlay. Ink defaults
to bright red. While one of those tools is active, a color picker beside them
sets the color of the next circle, rectangle, or stroke, and that color is
saved on the mark. Close the note and the ink hides. It is not written into
the PNG. Save, or leave a
field, and the edit is written to `docs/screenshots/feature-notes.json`.
Switching frames does not clear the record. A saved name, description, style
note, doc path, or feature list is not replaced the next time the index is
built. Seeding reads the sidecar (global chrome as one row, then
view-specific sentences), then the manifest description, then the overview
description.

**Show documentation** opens a GitHub-flavored preview in its own column
(headings, tables, lists, code, and repo images). **Hide** closes it.
Switching shots starts with the preview closed. The preview scrolls on its
own when a table is wide.

---

## Status

_Last mapped: 2026-12-04_

Inventory written **Friday 9 October 2026**, recaptured **Friday 4 December 2026**. Earlier frames stay in `history/<shot>/`. This table is the only freshness
record for the folder. A row count is not a finished product: rooms can keep
arriving, and the surfaces listed at the bottom still have no file.

**Dates.** The date column is the PNG’s file modification time (local calendar
day). No sidecar records a capture date, so modification time is the date this
table uses.

**How a row was marked.**

- **fresh** — written by `npm run capture-screenshots` on 4 December 2026 against the throwaway seed (headless Chrome, not a personal vault). Bulk Add is the **Bulk** checkbox in Quick Add, default off. Plain is the other checkbox there, default off. The Tracking week frame has the **Fill** tool key pressed, so the range-fill row (Mon–Fri armed) shows in the desk bay. Metrics opens from Now → Current moment. Screen Time is the empty ActivityWatch state (no watcher on the capture machine).
- **stale** — none.
- **unknown** — `habits-noble-gas-rail.png` is a Habits control-panel crop from 20 September 2026. It has no sidecar and was not part of this capture. The Daily Habits frame shows the updated control panel.
- **missing** — none. Screen Time and Docs both have PNGs.

**Counts (4 December 2026).** 97 PNG files. 96 `.txt` sidecars. 96 PNGs have a sidecar. 1 PNG has no sidecar (`habits-noble-gas-rail.png`). 0 sidecars without a PNG. Rows: 96 fresh, 0 stale, 1 unknown, 0 missing.

**Reading note.** These frames show the throwaway seed, not a personal vault. Tracking still includes the zoo and Hugh’s examples. Screen Time shows ActivityWatch only when a watcher is already running on the capture machine; the script does not invent that data.

| File | Date | Status | View |
|------|------|--------|------|
| `01-home-daily-habits.png` | 2026-12-04 | fresh | Home → Habits → Daily |
| `01-home-habits-monthly.png` | 2026-12-04 | fresh | Home → Habits → Monthly |
| `01-home-habits-weekly.png` | 2026-12-04 | fresh | Home → Habits → Weekly |
| `02-home-plan-day.png` | 2026-12-04 | fresh | Home → Plan → Day |
| `02-home-plan-season.png` | 2026-12-04 | fresh | Home → Plan → Season |
| `02-home-plan-week.png` | 2026-12-04 | fresh | Home → Plan → Week |
| `02-home-plan.png` | 2026-12-04 | fresh | Home → Plan → Month |
| `03-home-todo-just-start.png` | 2026-12-04 | fresh | To Do → Start (Just Start) |
| `03-home-todo-month.png` | 2026-12-04 | fresh | Home → To Do → Month |
| `03-home-todo-week.png` | 2026-12-04 | fresh | Home → To Do → Week |
| `03-home-todo.png` | 2026-12-04 | fresh | Home → To Do → Day |
| `04-home-goals.png` | 2026-12-04 | fresh | Home → Goals |
| `05-lists-cards.png` | 2026-12-04 | fresh | Lists → Home folder → Cards |
| `05-lists-content-checklist.png` | 2026-12-04 | fresh | Lists → Example List → Checklist |
| `05-lists-content-default.png` | 2026-12-04 | fresh | Lists → Example List → Default |
| `05-lists-content-spreadsheet.png` | 2026-12-04 | fresh | Lists → Example List → Spreadsheet |
| `05-lists-details.png` | 2026-12-04 | fresh | Lists → Home folder → Details |
| `05-lists-list.png` | 2026-12-04 | fresh | Lists → Home folder → List |
| `05-lists.png` | 2026-12-04 | fresh | Lists → Home folder → Icons |
| `06-scheduler-day.png` | 2026-12-04 | fresh | Scheduler → Funnel → Day |
| `06-scheduler-dependencies.png` | 2026-12-04 | fresh | Scheduler → Dependencies |
| `06-scheduler-gantt.png` | 2026-12-04 | fresh | Scheduler → Gantt |
| `06-scheduler.png` | 2026-12-04 | fresh | Scheduler → Funnel → Always |
| `07-analytics-attributes.png` | 2026-12-04 | fresh | Data → Attributes |
| `07-analytics-calibration.png` | 2026-12-04 | fresh | Data → Calibration |
| `07-analytics-circadian.png` | 2026-12-04 | fresh | Data → Circadian |
| `07-analytics-context-switch.png` | 2026-12-04 | fresh | Data → Context switch |
| `07-analytics-correlation.png` | 2026-12-04 | fresh | Data → Correlation |
| `07-analytics-cross-section.png` | 2026-12-04 | fresh | Data → Cross-section |
| `07-analytics-cycle.png` | 2026-12-04 | fresh | Data → Cycle |
| `07-analytics-diversity.png` | 2026-12-04 | fresh | Data → Diversity |
| `07-analytics-goals.png` | 2026-12-04 | fresh | Data → Goals |
| `07-analytics-item-types.png` | 2026-12-04 | fresh | Data → Item Types |
| `07-analytics-lists-areas.png` | 2026-12-04 | fresh | Data → Lists & areas |
| `07-analytics-metrics.png` | 2026-12-04 | fresh | Data → Metrics |
| `07-analytics-mood-field.png` | 2026-12-04 | fresh | Data → Mood field |
| `07-analytics-observatory.png` | 2026-12-04 | fresh | Data → Observatory |
| `07-analytics-operations.png` | 2026-12-04 | fresh | Data → Operations |
| `07-analytics-overcommit.png` | 2026-12-04 | fresh | Data → Overcommit |
| `07-analytics-places.png` | 2026-12-04 | fresh | Data → Places |
| `07-analytics-plan-vs-reality.png` | 2026-12-04 | fresh | Data → Plan vs Reality |
| `07-analytics-points.png` | 2026-12-04 | fresh | Data → Points |
| `07-analytics-reflection.png` | 2026-12-04 | fresh | Data → Reflection |
| `07-analytics-regret.png` | 2026-12-04 | fresh | Data → Regret |
| `07-analytics-reviews.png` | 2026-12-04 | fresh | Data → Reviews |
| `07-analytics-screentime.png` | 2026-12-04 | fresh | Data → Screen Time |
| `07-analytics-sleep.png` | 2026-12-04 | fresh | Data → Sleep |
| `07-analytics-spectrum.png` | 2026-12-04 | fresh | Data → Spectrum |
| `07-analytics-stages.png` | 2026-12-04 | fresh | Data → Stages |
| `07-analytics-streaks.png` | 2026-12-04 | fresh | Data → Streaks |
| `07-analytics-tags.png` | 2026-12-04 | fresh | Data → Tags |
| `07-analytics-tracking-breakdown.png` | 2026-12-04 | fresh | Data → Tracking pen drill-down |
| `07-analytics-tracking-tag.png` | 2026-12-04 | fresh | Data → Tracking tag drill-down |
| `07-analytics-tracking.png` | 2026-12-04 | fresh | Data → Tracking |
| `07-analytics-transitions.png` | 2026-12-04 | fresh | Data → Transitions |
| `07-analytics-velocity.png` | 2026-12-04 | fresh | Data → Velocity |
| `07-analytics-weight.png` | 2026-12-04 | fresh | Data → Weight |
| `07-analytics.png` | 2026-12-04 | fresh | Data → Habits |
| `08-home-tracking-activity.png` | 2026-12-04 | fresh | Home → Tracking → Activity Log |
| `08-home-tracking-block.png` | 2026-12-04 | fresh | Home → Tracking → block editor |
| `08-home-tracking-daylog.png` | 2026-12-04 | fresh | Home → Tracking → Day Log |
| `08-home-tracking-week.png` | 2026-12-04 | fresh | Home → Tracking → week span |
| `08-home-tracking.png` | 2026-12-04 | fresh | Home → Tracking → Time Grid |
| `08-home-tracking-log.txt` | 2026-10-09 | sidecar | Home → Tracking → Tracking log (Spent: amount, what, source). PNG not recaptured this pass. |
| `09-modules-workspace.png` | 2026-12-04 | fresh | Modules → Itinerary Creator workspace |
| `09-modules.png` | 2026-12-04 | fresh | Modules → dashboard |
| `10-operations-locations.png` | 2026-12-04 | fresh | Operations → Locations |
| `10-operations-log.png` | 2026-12-04 | fresh | Operations → Log |
| `10-operations-parts.png` | 2026-12-04 | fresh | Operations → Parts |
| `10-operations-phases.png` | 2026-12-04 | fresh | Operations → Phases |
| `10-operations-plan.png` | 2026-12-04 | fresh | Operations → Plan |
| `10-operations-postmortem.png` | 2026-12-04 | fresh | Operations → After-action report |
| `10-operations-resources.png` | 2026-12-04 | fresh | Operations → Resources |
| `10-operations-settings.png` | 2026-12-04 | fresh | Operations → Settings |
| `10-operations-timeline.png` | 2026-12-04 | fresh | Operations → Timeline |
| `10-operations-todo.png` | 2026-12-04 | fresh | Operations → To do |
| `10-operations-workspace.png` | 2026-12-04 | fresh | Operations → Home panel |
| `10-operations.png` | 2026-12-04 | fresh | Operations → home board |
| `12-docs-reading.png` | 2026-12-04 | fresh | Docs → open document |
| `12-docs.png` | 2026-12-04 | fresh | Docs → folder homepage |
| `20-dialog-bulk-add.png` | 2026-12-04 | fresh | Header → Quick Add → Bulk |
| `20-dialog-completion.png` | 2026-12-04 | fresh | Completion dialog |
| `20-dialog-global-search.png` | 2026-12-04 | fresh | Global search dialog |
| `20-dialog-inbox.png` | 2026-12-04 | fresh | Inbox dialog |
| `20-dialog-metrics.png` | 2026-12-04 | fresh | Metrics dialog |
| `20-dialog-morning-review.png` | 2026-12-04 | fresh | Morning review dialog |
| `20-dialog-quick-add.png` | 2026-12-04 | fresh | Quick Add dialog |
| `20-dialog-reviews.png` | 2026-12-04 | fresh | Day review dialog |
| `20-dialog-settings.png` | 2026-12-04 | fresh | Settings dialog |
| `20-dialog-time-tracking.png` | 2026-12-04 | fresh | Header Now dialog (Recent now / Upcoming now) |
| `21-item-detail-analysis.png` | 2026-12-04 | fresh | Item detail → Analysis |
| `21-item-detail-body.png` | 2026-12-04 | fresh | Item detail → Body |
| `21-item-detail-dependencies.png` | 2026-12-04 | fresh | Item detail → Dependencies |
| `21-item-detail-popup.png` | 2026-12-04 | fresh | Item detail → Details. Save lamp beside Save Changes. Gear, Minimize, and Close sit in the title row beside the CRT. A task's rail leads with Open task card. |
| `21-item-detail-scheduling.png` | 2026-12-04 | fresh | Item detail → Scheduling |
| `21-item-detail-subtasks.png` | 2026-12-04 | fresh | Item detail → Subtasks |
| `21-item-detail-time.png` | 2026-12-04 | fresh | Item detail → Time. Each block is a plate (when, step, label, notes, then objectives). A step total counts only blocks tagged to that step. |
| `habits-noble-gas-rail.png` | 2026-09-20 | unknown | Habits control-panel crop; no sidecar |

---

## Global chrome (every screen)

Rendered by `app/page.tsx`:

| Control | Component | Purpose |
|---------|-----------|---------|
| Nav | `components/header-nav-buttons.tsx` | Back / Forward through in-app screens (tabs, Lists folders, full-page item detail). Disabled at stack edges. |
| Today's friend | `components/baby-animal-nest.tsx` | Photograph in a chrome + black-mirror jewel on the pin bar. Persists until Monday or a manual change (`brain2-friend-worn`; reads prefer `brain2-*`). Returning friends may say Hi again. Click the photograph for details. The chat button above Gallery asks for a Stardew line (daily habit / today's To Do / Next Action, species bias). Click the **line** (no bevel) for the mission sheet: the task opens item detail on top; Accept until the end of the day; Decline asks for smaller tasks, then a first step, then a reason. **Escape**, ×, or a click outside closes the bubble. **Gallery** holds the preapproved `animalsrcs/` pack (unnamed until you name them) — the only picture sources are that pack and your own uploads. Name field, equal cards, confirm-before-delete (dismissed stay gone); **navy** text-field focus (never orange). Pictures in IndexedDB `idb:friend_<id>` (gallery JSON holds `friend:<id>`) or `/friend-pack/`. Plan: [`docs/FRIEND_COMPANION.md`](../FRIEND_COMPANION.md). |
| Names | `components/AppHeader.tsx` | System-group latch. Caption stays **Names**; sunken + `aria-pressed` while on (tooltip **Stop naming**). |
| now | `components/header-now-box.tsx` | Optional groupbox inside Capture. Live open work sessions (Operations Working on this now, or the pen Working on right now) (name, tabular elapsed, Objectives, **Card** when a task is on the pen clock, **Task** when the clock is still waiting for one, Stop, Pause↔Resume). **Card** opens that task's To Do card. The pen clock's name opens that task when one is on it. Absent when idle. |
| Review (badge) | `components/Reviews/reviews.tsx` | Rituals menu (day sun/moon; week–year Start / Review) |
| Morning | `components/Reviews/MorningReview.tsx` | Day morning ritual (wake, dream, intentions, affirmations, postpone) |
| Settings | `components/Settings/SettingsDialog.tsx` | Home city, assumed finish time, backup, sync, **message ingest** (grocery pin, always-on hub, shortcuts, iPhone Notes / Screen Time / Call / Text Shortcut AirDrop), **Screen Time** (ActivityWatch), item types, Second Brain |
| Now | `components/cognitive-state.tsx` | Header popup: Current moment (operation Working on, activity-pen clock, Events, Notes, Thought process, Update state) above Tracking / Plan; day grid or day plan |
| Inbox | `components/inbox.tsx` | Unclarified captures |
| Ingest | `components/ingest-log-dialog.tsx` | Phone-message ingest log. GPS tracking points hidden unless **Show GPS** |
| Metrics | `components/Tracking/MetricLogger.tsx` | Wellbeing datapoint logger. Opens from Now → Current moment (both panes), not the header Capture cluster. |
| Bulk Add | `components/quick-add.tsx` | Header Quick Add with **Bulk** checked (taller box, `list:` / `folder: list:` / `folder: all:` headers). **Plain** is the checkbox beside it. Inbox Bulk edit and the mobile shell still open `enhanced-bulk-add.tsx`. |
| From Notes | `components/notes-ingest.tsx` | Apple Notes ingest (this Mac: Electron or localhost `/api/notes`; iCloud / iPhone + On My Mac); bulk-add takes `list:` / `folder: list:` headers |
| Phone Notes | `components/iphone-notes-store.tsx` | On My iPhone notes dumped via Telegram Shortcut → iPhone Notes Store / Parked; same bulk-add headers |
| Quick Add | `components/quick-add.tsx` | Colon paths (a name may end in a number, `brain2`), live chips (new list), Plain / `-p`, optional skip Inbox |

**Top-level tabs (7):** milled fascia — brushed bay, raised silver keys, the active key a CRT with a round power lamp ([`DESIGN_STYLE.md`](../DESIGN_STYLE.md#milled-fascia)). Home · Lists · Docs · Scheduler · Operations · Modules · Data. The Home date plate uses the same language: weekday in a CRT, calendar date on a nameplate, Widgets as a raised key.

**Shortcuts:** Cmd/Ctrl+K → global search · quick-capture hotkey → Quick Add

---

## Screenshot index

### Home dashboard (`components/Home/`)

| File | View |
|------|------|
| `01-home-daily-habits.png` | Habits → Daily week grid |
| `01-home-habits-weekly.png` | Habits → Weekly 7-week grid + scores |
| `01-home-habits-monthly.png` | Habits → Monthly sheet (year so far through this month) + span grade |
| `02-home-plan.png` | Plan → Month |
| `02-home-plan-week.png` | Plan → Week |
| `02-home-plan-day.png` | Plan → Day |
| `02-home-plan-season.png` | Plan → Season (quarter) |
| `03-home-todo.png` | To Do → Day |
| `03-home-todo-week.png` | To Do → Week |
| `03-home-todo-month.png` | To Do → Month |
| `03-home-todo-just-start.png` | To Do drawer → Start (Just Start focus mode) |
| `04-home-goals.png` | Goals → objectives & direction report |
| `08-home-tracking.png` | Tracking → Time Grid in a Win95 window (plain steel pen well, Sort Recent / A–Z / Tree / Expand↔Conceal, + New pen under the beads, occupancy). Fascia keys include Tracking log. |
| `08-home-tracking-log.txt` | Tracking → Tracking log. Composer Event, Switch, Intake, Spent, Note, Thought process. Spent records amount, what, and source, and the shelf totals the day. |
| `08-home-tracking-week.png` | Tracking → Time Grid, week span |
| `08-home-tracking-activity.png` | Tracking → Activity Log (Log activity with search-or-create pen, gaps, Done this day) |
| `08-home-tracking-block.png` | Block editor with **Also happening** — what the other scopes say about the same minutes, the usual-pairing suggestion, one-click attach, and "Make it always" |
| `08-home-tracking-daylog.png` | Tracking → Day Log (Day \| Week plan vs painted Tracking time; day summary under the agenda; week nests day summaries) |

Also visible on Home shots: `NeedsAttention`, review banner, points stats, today's progress.

### Lists (`components/Lists/`)

Gold-standard cabinet (velvet + orbs; the frame is a quoted file-manager motif): see
[`docs/DESIGN_STYLE.md`](../DESIGN_STYLE.md). `05-lists.png` is the reference
folder Icons / velvet capture.

| File | View |
|------|------|
| `05-lists.png` | Home folder → Icons |
| `05-lists-list.png` | Home folder → List |
| `05-lists-details.png` | Home folder → Details |
| `05-lists-cards.png` | Home folder → Cards |
| `05-lists-content-default.png` | Example List → Default display |
| `05-lists-content-checklist.png` | Example List → Checklist |
| `05-lists-content-spreadsheet.png` | Example List → Spreadsheet |

### Scheduler (`components/Scheduler/`)

| File | View |
|------|------|
| `06-scheduler.png` | Funnel → Always |
| `06-scheduler-day.png` | Funnel → Day |
| `06-scheduler-gantt.png` | Gantt timeline |
| `06-scheduler-dependencies.png` | Dependency graph |

### Operations (`components/Operations/`)

| File | View |
|------|------|
| `10-operations.png` | Operations home board — seeded operation cards (Coast weekend, October class handout), plus name, Shape preset, New Operation |
| `10-operations-workspace.png` | Operation Home panel — mission, stage, notes, logged time |
| `10-operations-todo.png` | To do |
| `10-operations-phases.png` | Phases |
| `10-operations-parts.png` | Parts |
| `10-operations-timeline.png` | Timeline |
| `10-operations-locations.png` | Locations |
| `10-operations-plan.png` | Plan |
| `10-operations-resources.png` | Resources |
| `10-operations-log.png` | Log |
| `10-operations-settings.png` | Settings dialog |
| `10-operations-postmortem.png` | After-action report dialog |

### Capture mechanics

Sidecars are rewritten from `scripts/screenshot-manifest.mjs` on every run
(`BRAIN2_ONLY` limits that to listed files). A rewritten sidecar is not a new
PNG — file dates and freshness stay in the status table. Plan capture clicks
`.plan95` **Month / Week / Day** tabs (not the old “Month View” labels).

The capture script opens **Goals** before the header Settings dialog so it does
not collide with Tracking’s selected-pen Settings or Habits Settings.

### Modules (`components/Modules/`)

| File | View |
|------|------|
| `09-modules.png` | Modules dashboard |
| `09-modules-workspace.png` | Itinerary Creator workspace |

### Docs (`components/Docs/`)

| File | View |
|------|------|
| `12-docs.png` | Docs homepage — folders and recent documents |
| `12-docs-reading.png` | An open document (Coast weekend plan) |

### Data (`components/Analytics/`)

**Heart of the app** — collection, presentation, and analysis of the vault.
Light instrument studio with Lists title bar + status bar. Groups on a left
index (Behavior / Time / Accuracy / Meta / Library); views of the selected
group beneath (`role="tab"`). One shared date range. The capture seed fills
Tracking and Habits; Screen Time still depends on a local ActivityWatch watcher.

| File | View |
|------|------|
| `07-analytics.png` | Habits density calendar, grades, Good days, climb |
| `07-analytics-points.png` | Points source split + cumulative |
| `07-analytics-velocity.png` | Velocity / cycle time |
| `07-analytics-tracking.png` | Tracking mosaic + hour × day |
| `07-analytics-tracking-breakdown.png` | Pen drill-down |
| `07-analytics-tracking-tag.png` | Tag drill-down |
| `07-analytics-sleep.png` | Sleep — 6pm→noon strip (`~` / **est.**) |
| `07-analytics-screentime.png` | Screen Time — ActivityWatch active vs untracked, when a watcher is already running |
| `07-analytics-circadian.png` | Circadian hour × day |
| `07-analytics-places.png` | Places (Location mosaic) |
| `07-analytics-mood-field.png` | Mood field: any painted name, How to read this, Same word / The water / Marks |
| `07-analytics-diversity.png` | Diversity |
| `07-analytics-transitions.png` | Transitions |
| `07-analytics-spectrum.png` | Spectrum |
| `07-analytics-plan-vs-reality.png` | Plan vs Reality ribbon + capacity |
| `07-analytics-calibration.png` | Duration calibration |
| `07-analytics-cycle.png` | Cycle / stall |
| `07-analytics-streaks.png` | Streaks |
| `07-analytics-reflection.png` | Reflection trajectories |
| `07-analytics-reviews.png` | Reviews + blocked-reason mosaic |
| `07-analytics-overcommit.png` | Overcommit |
| `07-analytics-observatory.png` | Observatory findings + Cross-section |
| `07-analytics-metrics.png` | Metrics small-multiples |
| `07-analytics-correlation.png` | Correlation matrix |
| `07-analytics-context-switch.png` | Context-switch density |
| `07-analytics-regret.png` | Regret ledger |
| `07-analytics-goals.png` | Goals |
| `07-analytics-operations.png` | Operations mosaic |
| `07-analytics-cross-section.png` | Cross-section density |
| `07-analytics-item-types.png` | Item Types library |
| `07-analytics-lists-areas.png` | Lists & areas |
| `07-analytics-attributes.png` | Attributes |
| `07-analytics-tags.png` | Tags |
| `07-analytics-stages.png` | Stages |
| `07-analytics-weight.png` | Weight |

### Global dialogs & detail

| File | View |
|------|------|
| `20-dialog-reviews.png` | Day review dialog |
| `20-dialog-morning-review.png` | Morning review dialog |
| `20-dialog-settings.png` | Settings |
| `20-dialog-inbox.png` | Inbox |
| `20-dialog-bulk-add.png` | Quick Add with Bulk checked |
| `20-dialog-quick-add.png` | Quick Add |
| `20-dialog-global-search.png` | Cmd/Ctrl+K search |
| `20-dialog-time-tracking.png` | Header Now dialog |
| `20-dialog-metrics.png` | Now → Current moment → Metrics |
| `20-dialog-completion.png` | Completion dialog (Undo reopens the task so the run can continue) |
| `21-item-detail-popup.png` | Item detail → Details (save lamp; gear, Minimize, and Close in the title row; Open task card on the rail) |
| `21-item-detail-scheduling.png` | Item detail → Scheduling |
| `21-item-detail-dependencies.png` | Item detail → Dependencies |
| `21-item-detail-subtasks.png` | Item detail → Subtasks |
| `21-item-detail-analysis.png` | Item detail → Analysis |
| `21-item-detail-time.png` | Item detail → Time (block plates, objectives under each block) |
| `21-item-detail-body.png` | Item detail → Body |

---

## Surfaces without their own file

Whether a file is fresh, stale, unknown, or missing is only in the status
table above.

### Not separately screenshotted

| Area | Why / how to reach |
|------|-------------------|
| Full-screen item detail (`ItemDetailPage`) | Same editor as the popup tabs (`21-item-detail-*`); opened from Lists and the other desks that call the shell's `onTaskSelect`. Operations opens `TaskDetailPopup` over the operation instead. |
| List/folder dialogs (New List, Settings, CSV import, Orb picker) | Open from Lists toolbar — same chrome as `05-lists.png`. Completed / Missed Opportunities are lists under Next Actions, not toolbar dialogs. |
| Module builder chooser | Momentary step before `09-modules-workspace.png` |
| Module/widget config dialogs | Open from Modules dashboard |
| Plan Paste Events dialog | Open from Home → Plan → Paste Events |
| Sheet pop-out (`/popout/?sheet=…`) | Separate Electron/window route |
| Module pop-out (`/popout/?module=…`) | Separate Electron/window route |
| Affirmations sub-dialog | Inside Morning review |
| Item Types editor (full) | Settings → Manage Item Types, or Data → Library → Item Types → Edit type. Catalog types persist; system Task/Item/Note/Operation are locked. |
| From Notes dialog | Header **From Notes** — this Mac + Notes.app (Electron or localhost `/api/notes`); Playwright without macOS Notes will not list live notes |
| Phone Notes dialog | Header **Phone Notes** — queue of Telegram Shortcut dumps and unmatched texts on **iPhone Notes Store** / **Parked**; empty state is AirDrop `Dump iPhone Notes to Brain2.shortcut` |

---

## Naming convention

`NN-area-feature.png` — numeric prefix groups related views; `.txt` sidecar
matches the PNG basename. Legacy names (`01-home-daily-habits`, `02-home-plan`,
`03-home-todo`, `05-lists`, `06-scheduler`, `07-analytics`, `08-home-tracking`,
`09-modules`) are preserved for existing doc links. Older frames of that same
basename live in `history/<basename>/<YYYY-MM-DDTHH-mm-ss>.png`. They are not
new shots. See Evolution reel.
