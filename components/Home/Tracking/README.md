## Agent card

_Last mapped: 2026-10-27._

Tracking is the retrospective desk: painted time, task actuals, and the day-summary prose. It sits beside the plan and stays separate from it.

Blocks are minute intervals on `useTimeTrackingStore` in `lib/time-tracking-store.ts` (`brain2-timegrid-store`). One id is the same block on the Time Grid, the Activity Log, and Data. Assumed time stays hatched. Cell size only changes the drawing. Opening the block editor does not rewrite the paint, and the editor opens on the click. Do not start a second clock.

Write door: `paintMinutes` in `lib/time-tracking-store.ts`. Grid release, Fill, `submitTrackingLog` / `paintLogInstant` (`tracking-log-model.ts`), and the now clocks persist a block there. The block editor’s `saveBlock` (`entry-dialog/save-block.ts`) calls `updateEntry` on this same store, then `syncCountTicksForEntry` so ticks linked by `sourceEntryId` follow that clock. A food diary move and a plain-log time edit do the same. Shelf moves and duplicates leave the clock and those ticks on the source. Painting detail stays under `time-grid.tsx` behavior.

Time Grid (`time-grid.tsx`) and Activity Log (`tracking-activity-log.tsx`) read `entries` on that store.

Test: `npx vitest run components/Home/Tracking/tracking-log-model.test.ts`

Plan: `docs/TRACKING_REDESIGN.md` (survivor). Time Grid polish notes are frozen in `docs/archive/TRACKING_TIMEGRID_REDESIGN.md`.

Leave the To do task editors, Item detail, and the Lists visual standard alone.

# `components/Home/Tracking/` — Time & Day Logging

The Home **Tracking** sub-tab is the **retrospective** desk: painted time, task actuals, and day-summary prose — what the record says happened, beside the plan and never merged into it ([`docs/TEMPORAL_POLARITY.md`](../../../docs/TEMPORAL_POLARITY.md)). Day Log may show **prospective** plan ghosts for confirmation. The day summary well is retrospective *prose* (“what actually happened”), not plan text. The header **Now** word key opens a separate popup (`components/header-tracking/`, mounted from `cognitive-state.tsx`). That popup reuses this Time Grid, the Tracking log writers, and the day summary. It does not replace this desk.

Time is stored as **minute-resolution intervals**, not slots. Each painted block is a real event with an id, a start, an end, a **primary pen** (optional **secondaries**), optional detail variants, and an optional **display name** — so the same block can be seen and edited from the grid, from the Activity Log, or from Data, and every view reports the same number. Assumed blocks stay hatched. A later block dialog will draw that block as a differential — event, object, label, higher labels, and the characteristics left out (GS-7, [`docs/ScienceandSanityBrain2.md`](../../../docs/ScienceandSanityBrain2.md)). Opening it does not rewrite the paint.

## Public door

Other rooms may import:

- `WorkingNowStrip` (`working-now-strip.tsx`) — `components/header-tracking/current-moment/current-moment.tsx` (header Now popup, inside Current moment on both panes). Search or create an operation, then start. _Last mapped: 2026-10-25._
- `PenColorNowStrip` (`pen-color-now-strip.tsx`) — the Tracking NOW row, and Current moment with `scopeId="activity"` (search or create an Activity pen; same pen-color session)
- `TrackingDayNotes` (`tracking-day-notes.tsx`) — the day summary well, opened in the Now popup without changing this desk’s Expand preference
- `usePenColorSessionClock` (`pen-color-now-strip.tsx`) — `components/header-now-rows.tsx` (loaded by the header now well only while a session is live)
- `useTrackingUndoHotkey` (`tracking-undo.ts`) — `components/cognitive-state.tsx`, `components/Home/home-dashboard.tsx`
- `TrackingDesk` (`tracking-desk.tsx`) — `components/Home/home-dashboard.tsx` (lazy)
- `DepthControl` (`depth-control.tsx`) — `components/Analytics/time/TrackingAnalytics.tsx`, `components/Analytics/time/PlacesView.tsx`
- `DEFAULT_WAKE_MIN`, `firstUnpaintedWakingHour` (`waking-scroll.ts`) — `components/Home/Plan/views/day-view.tsx`

The live timer is shared. `WorkingNowStrip` lives here. The clock hook `useWorkSessionClock` lives in `components/Operations/WorkingNowControl.tsx`. The header well is `components/header-now-box.tsx`. While both sessions are idle that shell reads only the session flags and does not import the timegrid; a live session loads `components/header-now-rows.tsx` for the clocks, **objectives for right now** popup, the **Task** key on a pen clock, pause, stop, and pen color. _Last mapped: 2026-10-25._ The one-second label does not walk the vault. A tick that would rewrite an unchanged block is skipped. The pen clock grows only while the header clock is on screen. A refresh keeps the sitting (the persisted pen-color session). Off screen for a few seconds after the well has been on screen, that sitting ends and the task and step stay open. The Tracking strip does not paint a second clock. Typing an objective keeps the letters local and writes the time grid after a 400 ms pause, on blur, or when the field unmounts (`now-objectives-list.tsx`; [`docs/PERF_PLAN.md`](../../../docs/PERF_PLAN.md)). _Last mapped: 2026-10-27._ Tracking may paint time via `time-tracking-store` and must not start a second clock. A refresh should not JSON.parse the timegrid blob before the desk paints.

Grids, pen dialogs, and CSS stay private. Current practice already imports these from outside:

- Grids: `TimeGrid` (`time-grid.tsx`) from `components/header-tracking/panes/tracking-pane.tsx` (header Now popup, not the Home desk) and `components/Reviews/end/NightTimeGlance.tsx`; `ActualDayView` (`actual-day-view.tsx`) and `TrackingActivityLog` (`tracking-activity-log.tsx`) from `components/Reviews/end/NightTimeGlance.tsx`
- Pen dialogs: `EntryDialog` (`entry-dialog.tsx`), `LogActivityDialog` (`log-activity-dialog.tsx`), and `openPenSettings` (`open-pen-settings.ts`) from `components/Analytics/time/TrackingAnalytics.tsx`; `PenSettingsHost` (`pen-settings-host.tsx`) from `app/page.tsx`. The host subscribes to the open bus, and closes when a block asks to be shown on the Time Grid. `pen-settings/pen-settings-gate.tsx` loads the timegrid store when a pen dialog opens.
- Tag dialogs: `openTagSettings` / `openTagSettingsFromName` (`open-tag-settings.ts`) from the habit tag catalog, Tags library, item-tag chips, pen/block tag toggles, working-now, Activity Log, and Day Log beads; `TagSettingsHost` (`tag-settings-host.tsx`) from `app/page.tsx`. The host subscribes to the open bus, and closes when a block asks to be shown on the Time Grid. `tag-settings-gate.tsx` loads the timegrid store when a tag dialog opens. Catalog chips share `catalog-tag-chip.tsx` (bead + name; double-click opens settings).
- CSS: `tracking-chrome.css` from `app/layout.tsx` and `components/Home/home-dashboard.tsx`

## Sections

_Split 2026-12-02 to save agent tokens._ This README is an index. The rest lives in `readme/` beside it, one part per line below. Open only the part you need, or grep `readme/` for a file name. After a code change, edit the part that covers it and keep this index short.

- [`readme/files-rows-tracking-desk-tsx-block-editor-bl.md`](readme/files-rows-tracking-desk-tsx-block-editor-bl.md) (32 KB): Files — rows `tracking-desk.tsx` … `block-editor/block-pen-section.test.tsx`
- [`readme/files-rows-entry-dialog-tsx-tracking-day-not.md`](readme/files-rows-entry-dialog-tsx-tracking-day-not.md) (32 KB): Files — rows `entry-dialog.tsx` … `tracking-day-notes.tsx`
- [`readme/files-rows-day-summary-day-photos-tsx-sessio.md`](readme/files-rows-day-summary-day-photos-tsx-sessio.md) (26 KB): Files — rows `day-summary/day-photos.tsx` … `session-handoff-note.tsx`
- [`readme/cabinet.md`](readme/cabinet.md) (18 KB): Cabinet (looks) · Where they appear · Undo · The data model · Categories, granularity, certainty
- [`readme/tracking-log.md`](readme/tracking-log.md) (18 KB): Tracking log · Activity Log · Tracking Helper (chat)
- [`readme/the-desk.md`](readme/the-desk.md) (17 KB): The desk (Home Tracking layout) · `time-grid.tsx` behavior
- [`readme/day-or-week.md`](readme/day-or-week.md) (16 KB): Day or week · Attaching scopes to each other · Consistency · Tags → habits · Sleep
- [`readme/actual-day-view-tsx-behavior.md`](readme/actual-day-view-tsx-behavior.md) (18 KB): `actual-day-view.tsx` behavior · Day summary · Default action format · Not on this tab · Related · Pinned nav stack · Spending dialog · Suggested transit tiles (Location view) · Block ends in the entry dialog · Transit blocks
- [`readme/point-tool-and-deferred-syncs.md`](readme/point-tool-and-deferred-syncs.md) (3 KB): Point tool and deferred syncs · Day tubes popup · Objectives for right now: links and times
