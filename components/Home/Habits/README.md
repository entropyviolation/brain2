# `components/Home/Habits/` — Habit Tracker

The Home **Habits** sub-tab — the house’s **favorite surface** and most developed UI. Other rooms look here for the **Habits Tab Control Panel**, analog furniture, **Willpower gems**, CRT phosphor, and designrefs skeuomorph ([`docs/DESIGN_STYLE.md` — Look at Habits](../../../docs/DESIGN_STYLE.md#look-at-habits--how-to-extend)). Supports five measurement types (boolean, goal, text, climb) at **daily**, **weekly**, **monthly**, and **season** (`quarterly`) frequencies. A season is a calendar quarter (`lib/seasons.ts`: Q1 Spring, Q2 Summer, Q3 Fall, Q4 Winter). TIME/COUNT are legacy aliases for GOAL.

Climb (incremental) habits are **not** a per-key spreadsheet. They log one number per day, like a goal, with a derived target. Rules live in **`lib/incremental-habits.ts`**.

## Public door

_Last mapped: 2026-10-27_

Other rooms may import **`WeeklyTaskTracker`** from `habit-tracker.tsx` (also the default export). Home loads that named export in `components/Home/home-dashboard.tsx`. That export is a switch: under 767px it mounts the phone page, and at 768px and up it mounts the desktop console in `tracker/habits-desktop-page.tsx`. See **Phone**. `tracker/` is inside this folder. Outside rooms do not import it.

This room writes **`useHabitsStore`** in `lib/habits-store.ts`. The live persist key is `brain2-habits-store` (`persistKey("habits-store")`). `cogs-habits-store` is the legacy alias. Persist version is 27.

Interior files stay in this folder. A new import from outside stays off the large views, CSS, and dialogs:

- Large views: `TaskGrid` (`sheet/task-grid.tsx`); `PeriodHabitList`, `weekPeriodColumns`, `monthPeriodColumns`, `seasonPeriodColumns` (`period-habit-list.tsx`); `HabitHeatmap` (`sheet/habit-heatmap.tsx`); `HabitsControlPanel` and the re-export `HABITS_CONTROL_PANEL_DEFAULT_WIDTH` (`panel/habits-control-panel.tsx`); `HabitsTabControls` (`panel/habits-tab-controls.tsx`); `WeekNavigation` (`period/week-navigation.tsx`); period lens adapter in `period/habits-period-cursor.ts` (`habitsCalendarKey`, `habitsLensFromStored`, `retainHabitsCursorDate`, `retainHabitsWeekDates`, `habitsViewedWeekStart`, `habitsViewedMonth`, `habitsViewedQuarter`, `isOnCurrentPeriod`) over Home-day anchors from `lib/use-current-date.ts`.
- **Willpower gems** stay interior. `panel/willpower-gems.tsx` exports `WillpowerGems`, `WillpowerGemsSettingsField`, `WillpowerSettingsField`, `willpowerSrc`, and `DEFAULT_WILLPOWER_ORB`. Nothing outside this folder imports them.
- The habit-detail **sand** close stays interior. A background click, Escape, and the skip × leave it at once. On the desktop, Enter hurries the wind and, left alone, the dune blows off to the right. On iOS the dune waits under **Blow on the sand**, and a long hard breath pushes it straight into the screen. `daily-task-form-dialog.tsx` calls `useWindowSandClose` and `WindowSandClose` from `components/ui/window-sand-close`. Nothing outside this folder imports that animation.
- Dialogs and form chrome: `TaskFormDialog` (`daily-task-form-dialog.tsx`), `TaskForm` (`daily-task-form.tsx`; field groups in `habit-form/`, imported only from that file), `PriorityReasonDialog` (`dialogs/PriorityReasonDialog.tsx`), `SettingsDialog` (`settings-dialog.tsx`), `GradeBreakdownDialog` (`dialogs/grade-breakdown-dialog.tsx`), `OutputGradeBreakdownDialog` (`dialogs/output-grade-breakdown-dialog.tsx`), `GoodDaysDialog` (`dialogs/good-days-dialog.tsx`), `HabGradeSheet` (`dialogs/hab-grade-sheet.tsx`), `HabitGemChooser` / `HabitGemSettingsField` / `habitGemDefaultForTests` (`gem-picker.tsx`), `HabitSourcesField` (`habit-sources-field.tsx`), `HabitListPopup` (`habit-list-popup.tsx`), `HabitPeriodBreakdown` (`dialogs/habit-period-breakdown.tsx`), `HabitSpanBreakdownDialog` (`dialogs/habit-span-breakdown.tsx`).
- CSS: `habit-grid.css`, `habit-chrome.css`, `habit-form-dialog.css`, `noble-gas-tube.css`, `cockpit-switch.css`, `settings/settings-pager.css`, `habit-led-lamp.css`, `habit-led-switch.css`, `sheet/percent-led.css`, `percent-led-bar.css`, `wands/habit-wand-banner.css`, `phone/habits-phone.css` (phone tree only).
- Sheet furniture: `HabitCompletionCell` (`sheet/habit-completion-cell.tsx`); `HabitCompletionDetail` (`sheet/habit-completion-detail.tsx`); `HabitLedLamp` and `HabitExemptCell` (`sheet/habit-led-lamp.tsx`); `HabitNumberField` and `HabitTextField` (`habit-value-field.tsx`); `HabitRowName` (`sheet/habit-row-name.tsx`); `HabitPercentReadout` (`sheet/habit-percent-readout.tsx`); `PercentLed` (`sheet/percent-led.tsx`); `PercentLedBar` (`percent-led-bar.tsx`); `CockpitSwitch` (`cockpit-switch.tsx`); `HabitBarRocker` (`habit-led-switch.tsx`); `HabitControlBar` (`control-bar/habit-priority-bar.tsx`); `HabitSortControl` (`control-bar/habit-sort-control.tsx`); `HabitMonthWindowControl` (`panel/habit-month-window-control.tsx`); `ExemptionWandButton` (`wands/exemption-wand-button.tsx`); `MissedOpWandButton` (`wands/missed-op-wand-button.tsx`); `HabitWandBanner` (`wands/habit-wand-banner.tsx`); `NobleGasTube` (`noble-gas-tube.tsx`); `PriorityMathPanel` (`dialogs/priority-math.tsx`); gem pieces in `habit-gems.tsx` (`HabitGemImg`, `HabitSlotGem`, `HabitTypeGem`, `EditGem`, `DeleteGem`, `HabitRowGem`, `HabitEditGemButton`, `IssueGem`, `HabitWeekSparkline`).

Current practice — outside files already import these interior pieces:

- `components/Lists/daily-habits-list.tsx` — `HabitNumberField`, `HabitTextField` (`habit-value-field.tsx`); `filterHabitsByFrequency` (`period-habit-list.tsx`); `TaskFormDialog` (`daily-task-form-dialog.tsx`); `SettingsDialog` (`settings-dialog.tsx`).
- `components/Home/home-day-stats.ts` — `filterHabitsByFrequency` (`period-habit-list.tsx`).
- `components/Home/ToDo/ledger/TodoTable.tsx` and `components/Home/ToDo/TodoLoadPanel.tsx` — `PercentLedBar` (`percent-led-bar.tsx`).
- `components/Home/points-stats.tsx` — `HabitSlotGem` (`habit-gems.tsx`).
- `components/Home/needs-attention/NeedsAttention.tsx` — `IssueGem` (`habit-gems.tsx`).
- `components/Home/Plan/rail/planned-tasks-sidebar.tsx` — `HabitGemImg`, `HabitRowGem` (`habit-gems.tsx`).
- `components/Home/Plan/gem/plan-gem-day-body.tsx` — `HabitGemImg` (`habit-gems.tsx`).
- `app/layout.tsx` — `habit-grid.css`, `habit-chrome.css`, `habit-form-dialog.css`, `settings/settings-pager.css`, `habit-led-lamp.css`, `cockpit-switch.css`. `components/Home/home-dashboard.tsx` — `habit-chrome.css`.

## Sections

_Split 2026-12-02 to save agent tokens._ This README is an index. The rest lives in `readme/` beside it, one part per line below. Open only the part you need, or grep `readme/` for a file name. After a code change, edit the part that covers it and keep this index short.

- [`readme/module-feeds-and-the-double-click-detail-vie.md`](readme/module-feeds-and-the-double-click-detail-vie.md) (13 KB): Module feeds and the double-click detail view · Phone
- [`readme/data.md`](readme/data.md) (18 KB): Data
- [`readme/folders.md`](readme/folders.md) (1 KB): Folders
- [`readme/files-rows-habit-tracker-tsx-period-habits-p.md`](readme/files-rows-habit-tracker-tsx-period-habits-p.md) (32 KB): Files — rows `habit-tracker.tsx` … `period/habits-period-cursor.ts`
- [`readme/files-rows-daily-task-form-tsx-settings-sett.md`](readme/files-rows-daily-task-form-tsx-settings-sett.md) (13 KB): Files — rows `daily-task-form.tsx` … `settings/settings-pages.ts`
- [`readme/period-breakdown.md`](readme/period-breakdown.md) (15 KB): Period breakdown · Span breakdown · Exemption wand · Paused habits · Cell history · Missed opportunity · Wand view banner · Connections · Time estimate · Done task wording
- [`readme/auto-fill-from-tracking.md`](readme/auto-fill-from-tracking.md) (18 KB): Auto-fill from Tracking · NFC scans · Tags · Tabs on the desktop page · Daily layout & chrome intent
- [`readme/habit-types.md`](readme/habit-types.md) (2 KB): Habit types (`TaskType`)
- [`readme/add-edit-habit-window.md`](readme/add-edit-habit-window.md) (20 KB): Add / Edit Habit window
- [`readme/list-routing.md`](readme/list-routing.md) (3 KB): List routing · Stat pipelines
- [`readme/notes.md`](readme/notes.md) (24 KB): Notes
- [`readme/willpower-gems-later.md`](readme/willpower-gems-later.md) (3 KB): Willpower gems — later
