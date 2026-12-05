# Brain2 screenshots

PNG captures of app surfaces, usually with a matching `.txt` write-up (view
path, source files, and the on-screen controls). Sidecars are generated from
`scripts/screenshot-manifest.mjs`. Freshness, file dates, and gaps are the
status table below — this folder is an inventory, not a finished set. The
product is meant to feel like a vintage machine that is also a painting —
motif (brain, light bulb, and graph-node connections used as much as
possible), luminous contents, and room for one impossible motion. Rooms can
keep arriving. The global header is a pinned full-width mill title bar:
navy **BRAIN2** caption, today’s-friend jewel (click for a Stardew Next Action bubble; Esc / × / outside to close), Friend / Rituals / System / Capture groupboxes. **Rituals** holds the day and period reviews; **System** holds Settings, Names, Search, and Reminders; **Capture** holds Now, Inbox, BIM, and Quick Add. The **now** well lives in Capture only while a Working session is live (name, elapsed, Stop, Pause↔Resume; idle → hidden). **Names** is the System question mark and latches in place; tooltip **Names help mode** while on. While Names is on, **CODE DOCUMENTATION** appears beside it and opens this `docs/` folder in the app.

Gallery refresh is a doc sync (`.cursor/rules/doc-sync.mdc`), not part of every code change. Use `BRAIN2_ONLY` for the views whose source changed (`npm run screenshot-targets` reads the manifest). A full gallery recapture is a gallery day.

This folder is an inventory, not a finished set. The audited list of surfaces still without a frame is [`GAPS.md`](GAPS.md). The rules for saving a capture you already took, including the caption and the appearance note, are in [`CAPTURE_POLICY.md`](CAPTURE_POLICY.md); every saved note is appended to [`APPEARANCE.md`](APPEARANCE.md).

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
Scheduler, Goals, and Habits. It does not seed the wardrobe, kitchen, pharmacy,
bookshelf list, or shopping bindings, so the six Inventory frames are empty
states. `POST /api/persist` stays blocked, so a capture run never publishes
that data to the dev persist hub.

Implementation: `scripts/capture-screenshots.mjs` (Playwright) +
`scripts/screenshot-manifest.mjs` (metadata). Older frames are kept by
`scripts/screenshot-archive.mjs` — see Evolution reel.

## Saving a capture you already took

An agent that took a screenshot in `/tmp`, a simulator, or a test run should
save it now. One command copies it in, archives the frame it replaces, writes
the sidecar, logs what changed, and rebuilds the reel:

```bash
npm run screenshot:add -- /tmp/shot.png \
  --view "Inventory → Closet" \
  --caption "Closet with the coat rail and packing rows." \
  --area "Inventory" \
  --appearance "Coat rail is now a cutout board." \
  --source components/Inventory/closet-scene.tsx \
  --doc components/Inventory/README.md
```

Use the same `--name` to add an evolution frame instead of a second surface.
The full flag list and naming table are in [`CAPTURE_POLICY.md`](CAPTURE_POLICY.md).
A saved frame is sidecar-only: it is not in `scripts/screenshot-manifest.mjs`,
so `capture-screenshots` will not overwrite it.

## Evolution reel

Before a capture overwrites a PNG, `archiveShot` copies that file to
`history/<basename>/<YYYY-MM-DDTHH-mm-ss>.png` (local time; colons in the
clock written as hyphens). The live PNG stays where it is and is the newest
frame. `npm run screenshot:add` archives the same way when it replaces a
saved frame. If that archive name already exists, the copy uses `-2`, `-3`,
and so on. History can be empty until the next capture or save; the current
PNG is still a frame. Dated frames of one screen share one feature record.

```bash
npm run screenshot-reel
```

That refreshes `reel.js`, fills any missing fields in `feature-notes.json`
(including a `features` list when that array is absent), and serves this
folder. Open the printed URL. A `file://` page can still show the pictures,
but it cannot save notes. Saved sidecars also carry an `APPEARANCE:` line;
the reel shows it as "What changed", and
[`APPEARANCE.md`](APPEARANCE.md) keeps the dated log.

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

_Last mapped: 2026-12-05_

Inventory written **Friday 9 October 2026**, recaptured **Friday 4 December 2026**, saved frames added **Saturday 5 December 2026**. Earlier frames stay in `history/<shot>/`. This table is the only freshness
record for the pipeline frames. A row count is not a finished product: rooms can keep
arriving, and the surfaces listed in [`GAPS.md`](GAPS.md) still have no file.

**Dates.** The date column is the PNG’s file modification time (local calendar
day). No sidecar records a capture date, so modification time is the date this
table uses.

**How a row was marked.**

- **fresh** — written by `npm run capture-screenshots` on 4 December 2026 against the throwaway seed (headless Chrome, not a personal vault). Bulk Add is the **Bulk** checkbox in Quick Add, default off. Plain is the other checkbox there, default off. The Tracking week frame has the **Fill** tool key pressed, so the range-fill row (Mon–Fri armed) shows in the desk bay. Metrics opens from Now → Current moment. Screen Time is the empty ActivityWatch state (no watcher on the capture machine).
- **stale** — none.
- **saved** — added by `npm run screenshot:add`, not by the capture pipeline. The PNG is current as of its save date; the sidecar and `APPEARANCE.md` carry what changed.
- **unknown** — `habits-noble-gas-rail.png` is a Habits control-panel crop from 20 September 2026. It has no sidecar and was not part of this capture. The Daily Habits frame shows the updated control panel.
- **missing** — none of the 96 manifest rows. Whole views still missing are listed in [`GAPS.md`](GAPS.md).

**Counts (5 December 2026).** 150 PNG files: 97 pipeline frames (96 manifest rows plus `habits-noble-gas-rail.png`) and 53 saved frames (26 iPhone, 6 Inventory, 16 Data, 3 Home, 1 Agents, 1 login). 149 `.txt` sidecars. 149 PNGs have a sidecar. 1 PNG has no sidecar (`habits-noble-gas-rail.png`). 0 sidecars without a PNG. Pipeline rows: 96 fresh, 0 stale, 1 unknown, 0 missing.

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
| `08-home-tracking-log.png` | 2026-12-05 | saved | Home → Tracking → Tracking log (previously a sidecar with no PNG) |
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

### Saved frames (5 December 2026)

These 53 PNGs are not `SHOTS` rows. They were saved with
`npm run screenshot:add` from captures an agent already had, or captured
against the testpilot account. Their sidecars carry the view, the caption, and
an appearance note in [`APPEARANCE.md`](APPEARANCE.md). A saved frame is not a
pipeline-fresh row; it records what was on screen when it was saved.

| File | View |
|------|------|
| `01-home-habits-season.png` | Home → Habits → Season |
| `03-home-todo-season.png` | Home → To Do → Season |
| `07-analytics-atlas.png` | Data → Atlas |
| `07-analytics-browser.png` | Data → Sources → Browser |
| `07-analytics-cycle-phase.png` | Data → Cycle phase |
| `07-analytics-graph.png` | Data → Graph |
| `07-analytics-health.png` | Data → Sources → Health |
| `07-analytics-instagram.png` | Data → Sources → Instagram |
| `07-analytics-log.png` | Data → Log |
| `07-analytics-people.png` | Data → People |
| `07-analytics-research-report.png` | Data → Produce research report |
| `07-analytics-seasons.png` | Data → Seasons |
| `07-analytics-summary.png` | Data → Summary |
| `07-analytics-text-events.png` | Data → Text events |
| `07-analytics-text-spans.png` | Data → Text spans |
| `07-analytics-texts-report.png` | Data → Texts → Report |
| `07-analytics-todo-pulse.png` | Data → To-do pulse |
| `07-analytics-wardrobe.png` | Data → Wardrobe |
| `08-home-tracking-log.png` | Home → Tracking → Tracking log |
| `13-inventory-bookshelf.png` | Inventory → Bookshelf (empty list state) |
| `13-inventory-closet.png` | Inventory → Closet |
| `13-inventory-gems.png` | Inventory → Gems and Trinkets |
| `13-inventory-kitchen.png` | Inventory → Kitchen |
| `13-inventory-pharmacy.png` | Inventory → Pharmacy |
| `13-inventory-shopping.png` | Inventory → Shopping |
| `14-agents-desk.png` | Agents → Agent lab |
| `15-login.png` | Login plate |
| `30-ios-bim.png` | iPhone → BIM Chat |
| `30-ios-bulk-add.png` | iPhone → Bulk Add |
| `30-ios-desk.png` | iPhone → desk (app start page) |
| `30-ios-from-notes.png` | iPhone → From Notes |
| `30-ios-home-goals.png` | iPhone → Home → Goals |
| `30-ios-home-habits-daily.png` | iPhone → Home → Habits → Daily |
| `30-ios-home-habits-monthly.png` | iPhone → Home → Habits → Monthly |
| `30-ios-home-habits-weekly.png` | iPhone → Home → Habits → Weekly |
| `30-ios-home-plan-day.png` | iPhone → Home → Plan → Day |
| `30-ios-home-plan.png` | iPhone → Home → Plan → Month |
| `30-ios-home-todo-week.png` | iPhone → Home → To Do → Week |
| `30-ios-home-todo.png` | iPhone → Home → To Do → Day |
| `30-ios-home-tracking-activity.png` | iPhone → Home → Tracking → Activity Log |
| `30-ios-home-tracking.png` | iPhone → Home → Tracking → Time Grid |
| `30-ios-home.png` | iPhone → Home |
| `30-ios-hub.png` | iPhone → Hub |
| `30-ios-inbox.png` | iPhone → Inbox |
| `30-ios-inventory.png` | iPhone → Inventory |
| `30-ios-item.png` | iPhone → To Do → task detail |
| `30-ios-lists.png` | iPhone → Lists |
| `30-ios-login.png` | iPhone → Log in |
| `30-ios-nfc.png` | iPhone → NFC hub |
| `30-ios-phone-notes.png` | iPhone → Phone Notes |
| `30-ios-plan.png` | iPhone → Plan |
| `30-ios-quick-add.png` | iPhone → Quick Add |
| `30-ios-read.png` | iPhone → Speed read |

---

## Global chrome (every screen)

Rendered by `app/page.tsx`:

| Control | Component | Purpose |
|---------|-----------|---------|
| Nav | `components/header-nav-buttons.tsx` | Back / Forward through in-app screens (tabs, Lists folders, full-page item detail). Disabled at stack edges. |
| Today's friend | `components/baby-animal-nest.tsx` | Photograph in a chrome + black-mirror jewel on the pin bar. Persists until Monday or a manual change (`brain2-friend-worn`; reads prefer `brain2-*`). Returning friends may say Hi again. Click the photograph for details. The chat button above Gallery asks for a Stardew line (daily habit / today's To Do / Next Action, species bias). Click the **line** (no bevel) for the mission sheet: the task opens item detail on top; Accept until the end of the day; Decline asks for smaller tasks, then a first step, then a reason. **Escape**, ×, or a click outside closes the bubble. **Gallery** holds the preapproved `animalsrcs/` pack (unnamed until you name them) — the only picture sources are that pack and your own uploads. Name field, equal cards, confirm-before-delete (dismissed stay gone); **navy** text-field focus (never orange). Pictures in IndexedDB `idb:friend_<id>` (gallery JSON holds `friend:<id>`) or `/friend-pack/`. Plan: [`docs/FRIEND_COMPANION.md`](../FRIEND_COMPANION.md). |
| Names | `components/AppHeader.tsx` | System-group latch. Caption stays **Names**; sunken + `aria-pressed` while on (tooltip **Stop naming**). |
| now | `components/header-now-box.tsx` | Optional groupbox inside Capture. Live open work sessions (Operations Working on this now, or the pen Working on right now) (name, tabular elapsed, Objectives, **Card** when a task is on the pen clock, **Task** when the clock is still waiting for one, Stop, Pause↔Resume). **Card** opens that task's To Do card. The pen clock's name opens that task when one is on it. Absent when idle. |
| Rituals (badge) | `components/Reviews/reviews.tsx` | Rituals menu (day sun/moon; week–year Start / Review) |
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

**Top-level tabs (9):** milled fascia — brushed bay, raised silver keys, the active key a CRT with a round power lamp ([`DESIGN_STYLE.md`](../DESIGN_STYLE.md#milled-fascia)). Home · Lists · Docs · Scheduler · Operations · Modules · Inventory · Data · Agents. The Home date plate uses the same language: weekday in a CRT, calendar date on a nameplate, Widgets as a raised key.

**Shortcuts:** Cmd/Ctrl+K → global search · quick-capture hotkey → Quick Add

---

## Screenshot index

### Home dashboard (`components/Home/`)

| File | View |
|------|------|
| `01-home-daily-habits.png` | Habits → Daily week grid |
| `01-home-habits-weekly.png` | Habits → Weekly 7-week grid + scores |
| `01-home-habits-monthly.png` | Habits → Monthly sheet (year so far through this month) + span grade |
| `01-home-habits-season.png` | Habits → Season (quarter) |
| `02-home-plan.png` | Plan → Month |
| `02-home-plan-week.png` | Plan → Week |
| `02-home-plan-day.png` | Plan → Day |
| `02-home-plan-season.png` | Plan → Season (quarter) |
| `03-home-todo.png` | To Do → Day |
| `03-home-todo-week.png` | To Do → Week |
| `03-home-todo-month.png` | To Do → Month |
| `03-home-todo-season.png` | To Do → Season span |
| `03-home-todo-just-start.png` | To Do drawer → Start (Just Start focus mode) |
| `04-home-goals.png` | Goals → objectives & direction report |
| `08-home-tracking.png` | Tracking → Time Grid in a Win95 window (plain steel pen well, Sort Recent / A–Z / Tree / Expand↔Conceal, + New pen under the beads, occupancy). Fascia keys include Tracking log. |
| `08-home-tracking-log.png` | Tracking → Tracking log. Day / Week switch, Spent / Intake / Events / Notes / Thoughts counters, composer Event, Switch, Intake, Spent, Note, Thought process, and the Spent / Food / Drink / Drugs / Events / Notes / Outfits / Telegram shelves. |
| `08-home-tracking-week.png` | Tracking → Time Grid, week span |
| `08-home-tracking-activity.png` | Tracking → Activity Log (Log activity with search-or-create pen, gaps, Done this day) |
| `08-home-tracking-block.png` | Block editor with **Also happening** — what the other scopes say about the same minutes, the usual-pairing suggestion, one-click attach, and "Make it always" |
| `08-home-tracking-daylog.png` | Tracking → Day Log (Day \| Week plan vs painted Tracking time; day summary under the agenda; week nests day summaries) |

Also visible on Home shots: the visual dashboard / widget strip, `NeedsAttention`, review banner, points stats, today's progress.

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

### Inventory (`components/Inventory/`)

The Go tab. Six scenes switched in the room; the saved frames are the desk
layout against the testpilot demo vault, so five show their empty state.

| File | View |
|------|------|
| `13-inventory-bookshelf.png` | Bookshelf (no list chosen) |
| `13-inventory-closet.png` | Closet (Pieces / Wears / Board / Packing / Lookbooks / Calendar) |
| `13-inventory-kitchen.png` | Kitchen (add form, Pantry / Fridge / Freezer / Spice cabinet, 3D store) |
| `13-inventory-shopping.png` | Shopping (Grocery / Shopping / Wish list / Wanted) |
| `13-inventory-gems.png` | Gems and Trinkets (finished daily habits and tasks) |
| `13-inventory-pharmacy.png` | Pharmacy (3D shelf and add form) |

### Agents (`components/Lab/Agents/`)

| File | View |
|------|------|
| `14-agents-desk.png` | Agent lab — agent rail, Blueprint detail, pipelines, lab keys |

### Account

| File | View |
|------|------|
| `15-login.png` | Desktop login plate over the ocean lobby |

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
index (Behavior / Time / Accuracy / Meta / Texts / Library / Sources); views of
the selected group beneath (`role="tab"`). One shared date range. The capture
seed fills Tracking and Habits; Screen Time still depends on a local
ActivityWatch watcher. The 16 saved views at the bottom of this table were
captured against the testpilot account, so several show an empty or
desktop-only state.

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
| `07-analytics-todo-pulse.png` | To-do pulse |
| `07-analytics-seasons.png` | Seasons |
| `07-analytics-people.png` | People |
| `07-analytics-text-events.png` | Text events |
| `07-analytics-text-spans.png` | Text spans |
| `07-analytics-log.png` | Log |
| `07-analytics-wardrobe.png` | Wardrobe |
| `07-analytics-cycle-phase.png` | Cycle phase |
| `07-analytics-summary.png` | Summary |
| `07-analytics-research-report.png` | Produce research report |
| `07-analytics-texts-report.png` | Texts → Report |
| `07-analytics-graph.png` | Graph |
| `07-analytics-atlas.png` | Atlas |
| `07-analytics-instagram.png` | Sources → Instagram |
| `07-analytics-browser.png` | Sources → Browser |
| `07-analytics-health.png` | Sources → Health |

### iPhone (`components/Mobile/`)

The phone shell follows [`MOBILE_STYLE.md`](../MOBILE_STYLE.md), not the
desktop style. These 26 frames were saved from the running iOS build and from
`/tmp` captures; they are sidecar-only and not part of the desktop capture
pipeline.

| File | View |
|------|------|
| `30-ios-login.png` | Log in |
| `30-ios-home.png` | Home |
| `30-ios-home-habits-daily.png` | Home → Habits → Daily |
| `30-ios-home-habits-weekly.png` | Home → Habits → Weekly |
| `30-ios-home-habits-monthly.png` | Home → Habits → Monthly |
| `30-ios-home-goals.png` | Home → Goals |
| `30-ios-home-plan.png` | Home → Plan → Month |
| `30-ios-home-plan-day.png` | Home → Plan → Day |
| `30-ios-home-todo.png` | Home → To Do → Day |
| `30-ios-home-todo-week.png` | Home → To Do → Week |
| `30-ios-home-tracking.png` | Home → Tracking → Time Grid |
| `30-ios-home-tracking-activity.png` | Home → Tracking → Activity Log |
| `30-ios-lists.png` | Lists |
| `30-ios-inventory.png` | Inventory |
| `30-ios-inbox.png` | Inbox |
| `30-ios-quick-add.png` | Quick Add |
| `30-ios-bulk-add.png` | Bulk Add |
| `30-ios-from-notes.png` | From Notes |
| `30-ios-phone-notes.png` | Phone Notes |
| `30-ios-bim.png` | BIM Chat |
| `30-ios-plan.png` | Plan now (Plan BIMBY) |
| `30-ios-desk.png` | Desk (app start page) |
| `30-ios-hub.png` | Hub |
| `30-ios-nfc.png` | NFC hub |
| `30-ios-read.png` | Speed read |
| `30-ios-item.png` | To Do → task detail |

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
table above. This is a shortlist; [`GAPS.md`](GAPS.md) is the audited list with
reach paths and code evidence.

### Not separately screenshotted

| Area | Why / how to reach |
|------|-------------------|
| Full-page item detail (`ItemDetailPage`) | Not the popup: it has a Task Information card, an editing gate, and a split-steps composer. Opened from Lists and the desks that call the shell's `onTaskSelect`; Operations opens `TaskDetailPopup` over the operation instead. |
| List content Photos / Docs / Det / Icon | Lists → open a list → display deck. Only Default / Checklist / Spreadsheet are saved. |
| Lists search results | Lists toolbar search; also the "No matches for …" state. |
| List/folder dialogs (New List, New Folder, List Settings, Lists settings, Folder settings, Import, Merge, Orb picker, Add column) | Open from the Lists toolbar, inspector, or a folder/item context menu. They are not one chrome; see `GAPS.md`. |
| Full-screen item detail tabs (Graph, Notes, Resources, History) and the item settings panel | Item popup tab bay and the gear in the title row. |
| Scheduler year / season / month / week boards and Schedule Card Detail | Scheduler → Funnel span keys; click a card title. |
| Operations part page, archived board, delete confirm | Operations workspace → Parts / Show archived / Settings → Delete operation. |
| Module builder chooser, widget config, install package, upload HTML, module settings, view editor, Workflows, Help, pop-out | Modules → Build module / Settings / Add view / Workflows / ? / Pop out. |
| Plan Paste Events / Add Event / Add Plan and Plan settings | Home → Plan toolbar. Named in the Plan descriptions, not in a frame. |
| Habits settings, add/edit habit, grade breakdowns, Habits BIMBY | Habits console header and panel. |
| To Do Year / Other, settings, Session planner, Add Task, Log done | To Do fascia and row keys. |
| Tracking Log activity, pen settings, view settings, Tag library, Helper, session debrief | Tracking palette and header. |
| Docs info sheet, switcher, link dialog, import sheet, Graph / Network, Connections rail, full-screen editor, Doc Ask | Docs toolbar, editor keys, and the right rail. |
| Settings bays (You, Appearance, Points, Data, Imports, Library, Help) | Header Settings. `20-dialog-settings.png` frames the Window gray and Bouba/Kiki stack only; the rest needs scroll or another bay. |
| Inbox clarify / walk, batch keys, Helper, Bulk edit | Inbox row and footer. |
| Friend details, mission sheet, gallery, Reminder bell | Header Friend jewel and System bell. |
| Sheet pop-out (`/popout/?sheet=…`) | Separate Electron/window route |
| Module pop-out (`/popout/?module=…`) | Separate Electron/window route |
| Texts pop-out (`/popout/?view=texts`) | Separate Electron/window route |
| Affirmations sub-dialog | Inside Morning review |
| Item Types editor (full) | Settings → Manage Item Types, or Data → Library → Item Types → Edit type. Catalog types persist; system Task/Item/Note/Operation are locked. |
| From Notes dialog | Header **From Notes** — this Mac + Notes.app (Electron or localhost `/api/notes`); Playwright without macOS Notes will not list live notes |
| Phone Notes dialog | Header **Phone Notes** — queue of Telegram Shortcut dumps and unmatched texts on **iPhone Notes Store** / **Parked**; empty state is AirDrop `Dump iPhone Notes to Brain2.shortcut` |
| Inventory phone layouts | Inventory at ≤767px. The six desk frames are saved; the phone branch is not. |
| Agent bench | Agents desk → Agent bench, or `/lab/agents`. |
| Lab rooms, BIM chat test page | `/lab/**`, `/bim-chat-test`. Documented as a class in `GAPS.md`. |

---

## Naming convention

`NN-area-feature.png` — numeric prefix groups related views; `.txt` sidecar
matches the PNG basename. Prefixes in use: `01`–`10` for the rooms, `12` Docs,
`13` Inventory, `14` Agents, `15` Account, `20` dialogs, `21` item detail, `30`
iPhone, `90` ad-hoc agent captures. Legacy names (`01-home-daily-habits`,
`02-home-plan`, `03-home-todo`, `05-lists`, `06-scheduler`, `07-analytics`,
`08-home-tracking`, `09-modules`) are preserved for existing doc links. Older
frames of that same basename live in
`history/<basename>/<YYYY-MM-DDTHH-mm-ss>.png`. They are not new shots. See
Evolution reel.

A frame saved with `npm run screenshot:add` is sidecar-only: it is not a
`SHOTS` row, so `capture-screenshots` will not overwrite it. Reuse `--name` to
make an evolution frame. The caption and appearance note live in the sidecar
and in [`APPEARANCE.md`](APPEARANCE.md).
