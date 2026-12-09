import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const ROOT = process.cwd()

/** First-wave named roots must point at a living README, not a parallel blurb. */
const STAMPS: [string, string, string][] = [
  ["components/AppHeader.tsx", 'data-ui-name="Code documentation"', 'data-ui-docs="components/CodeDocs/README.md"'],
  ["components/header-reminder-bell.tsx", 'data-ui-name="Reminders"', 'data-ui-docs="components/README.md"'],
  ["components/AppHeader.tsx", 'data-ui-name="Capture"', 'data-ui-docs="components/README.md"'],
  ["components/baby-animal-nest.tsx", 'data-ui-name="Today\'s friend"', 'data-ui-docs="docs/FRIEND_COMPANION.md"'],
  ["components/Home/home-overview.tsx", 'data-ui-name="Visual dashboard"', 'data-ui-docs="components/Home/README.md"'],
  ["components/Home/needs-attention/NeedsAttention.tsx", 'data-ui-name="Needs Attention"', 'data-ui-docs="components/Home/README.md"'],
  ["components/Home/Habits/tracker/habits-desktop-page.tsx", 'data-ui-name="Habits"', 'data-ui-docs="components/Home/Habits/README.md"'],
  [
    "components/Home/Habits/panel/habits-control-panel.tsx",
    'data-ui-name="Habits control panel"',
    'data-ui-docs="components/Home/Habits/README.md"',
  ],
  ["components/Home/Habits/panel/willpower-gems.tsx", 'data-ui-name="Willpower gems"', 'data-ui-docs="components/Home/Habits/README.md"'],
  ["components/Home/Plan/plan-panel.tsx", 'data-ui-name="Plan"', 'data-ui-docs="components/Home/Plan/README.md"'],
  ["components/Home/Plan/plan-text-log.tsx", 'name: "Month Plan"', "components/Home/Plan/README.md"],
  ["components/Home/Plan/plan-text-log.tsx", 'name: "Plan log"', "components/Home/Plan/README.md"],
  ["components/Home/Plan/plan-text-log.tsx", 'name: "Plan bulk"', "components/Home/Plan/README.md"],
  ["components/Home/Plan/views/month-view.tsx", 'data-ui-name="Month calendar"', 'data-ui-docs="components/Home/Plan/README.md"'],
  ["components/Home/Plan/views/week-view.tsx", 'data-ui-name="Week calendar"', 'data-ui-docs="components/Home/Plan/README.md"'],
  ["components/Home/Plan/views/day-view.tsx", 'data-ui-name="Day schedule"', 'data-ui-docs="components/Home/Plan/README.md"'],
  ["components/Home/Plan/rail/planned-tasks-sidebar.tsx", 'data-ui-name="Planned tasks"', 'data-ui-docs="components/Home/Plan/README.md"'],
  ["components/Home/ToDo/desk/todo-desk-panel.tsx", 'data-ui-name="To Do"', 'data-ui-docs="components/Home/ToDo/README.md"'],
  ["components/Home/ToDo/desk/todo-desk-fascia.tsx", 'data-ui-name="To Do fascia"', 'data-ui-docs="components/Home/ToDo/README.md"'],
  ["components/Home/ToDo/desk/todo-desk-fascia.tsx", 'data-ui-name="Period keys"', 'data-ui-docs="components/Home/ToDo/README.md"'],
  ["components/Home/ToDo/desk/todo-period-sheet.tsx", 'data-ui-name="Period sheet"', 'data-ui-docs="components/Home/ToDo/README.md"'],
  ["components/Home/ToDo/desk/todo-season-sheet.tsx", 'data-ui-name={isYear ? "Year list" : "Season list"}', 'data-ui-docs="components/Home/ToDo/README.md"'],
  ["components/Home/ToDo/desk/todo-morning-priorities.tsx", 'data-ui-name="Morning priorities"', 'data-ui-docs="components/Home/ToDo/README.md"'],
  // Required and Assigned are one Tasks list since 2026-12-01 (README → rituals-on-this-day).
  ["components/Home/ToDo/desk/todo-period-sheet.tsx", 'data-ui-name="Tasks"', 'data-ui-docs="components/Home/ToDo/README.md"'],
  ["components/Home/ToDo/desk/todo-season-sheet.tsx", 'data-ui-name="Tasks"', 'data-ui-docs="components/Home/ToDo/README.md"'],
  ["components/Home/ToDo/desk/todo-assigned-composer.tsx", 'data-ui-name="Assigned composer"', 'data-ui-docs="components/Home/ToDo/README.md"'],
  ["components/Home/ToDo/fascia/PriorityFormulaPanel.tsx", 'data-ui-name="Priority formula"', 'data-ui-docs="components/Home/ToDo/README.md"'],
  ["components/Home/ToDo/desk/todo-desk-status.tsx", 'data-ui-name="Status bar"', 'data-ui-docs="components/Home/ToDo/README.md"'],
  ["components/Home/ToDo/desk/todo-desk-panel.tsx", 'data-ui-name="To Do plate"', 'data-ui-docs="components/Home/ToDo/README.md"'],
  ["components/Home/ToDo/fascia/TodoPeriodNav.tsx", 'data-ui-name="Period nameplate"', 'data-ui-docs="components/Home/ToDo/README.md"'],
  ["components/Home/ToDo/fascia/todo-filters.tsx", 'data-ui-name="Show / Sort / Pace"', 'data-ui-docs="components/Home/ToDo/README.md"'],
  ["components/Home/ToDo/TodoLoadPanel.tsx", 'data-ui-name="Period load"', 'data-ui-docs="components/Home/ToDo/README.md"'],
  ["components/Home/ToDo/ledger/DoneTodoSection.tsx", 'data-ui-name="Done"', 'data-ui-docs="components/Home/ToDo/README.md"'],
  ["components/Home/ToDo/ledger/MissedTodoSection.tsx", 'data-ui-name="Missed"', 'data-ui-docs="components/Home/ToDo/README.md"'],
  ["components/Home/ToDo/ledger/UndoneTodoSection.tsx", 'data-ui-name="Undone"', 'data-ui-docs="components/Home/ToDo/README.md"'],
  ["components/Home/ToDo/TodoBreakdown.tsx", 'data-ui-name="Steps"', 'data-ui-docs="components/Home/ToDo/README.md"'],
  ["components/Home/ToDo/ledger/AddTodoDialog.tsx", 'data-ui-name="Add Task"', 'data-ui-docs="components/Home/ToDo/README.md"'],
  ["components/Home/ToDo/ledger/AddDoneDialog.tsx", 'data-ui-name="Log done"', 'data-ui-docs="components/Home/ToDo/README.md"'],
  ["components/Home/Goals/goals-tracker.tsx", 'data-ui-name="Goals"', 'data-ui-docs="components/Home/Goals/README.md"'],
  ["components/Home/home-dashboard.tsx", 'data-ui-name="Home tabs"', 'data-ui-docs="components/Home/README.md"'],
  ["components/Home/Tracking/tracking-desk.tsx", 'data-ui-name="Tracking"', 'data-ui-docs="components/Home/Tracking/README.md"'],
  [
    "components/Home/Tracking/pen-palette.tsx",
    'data-ui-name="Tracking control panel"',
    'data-ui-docs="components/Home/Tracking/README.md"',
  ],
  ["components/Home/Tracking/cabinet/tracking-tools-tray.tsx", 'data-ui-name="Paint tools"', 'data-ui-docs="components/Home/Tracking/README.md"'],
  ["components/Home/Tracking/cabinet/tracking-tools-tray.tsx", 'data-ui-name="View latches"', 'data-ui-docs="components/Home/Tracking/README.md"'],
  ["components/Home/Tracking/time-grid.tsx", 'data-ui-name="Time grid"', 'data-ui-docs="components/Home/Tracking/README.md"'],
  ["components/Analytics/enhanced-analytics.tsx", 'data-ui-name="Data"', 'data-ui-docs="components/Analytics/README.md"'],
  ["components/Analytics/chrome/AnalyticsNav.tsx", 'data-ui-name="Data index"', 'data-ui-docs="components/Analytics/README.md"'],
  ["components/Analytics/meta/Observatory.tsx", 'data-ui-name="Observatory"', 'data-ui-docs="components/Analytics/README.md"'],
  ["components/Analytics/meta/CrossSection.tsx", 'data-ui-name="Cross-section"', 'data-ui-docs="components/Analytics/README.md"'],
  ["components/Lists/enhanced-list-view.tsx", 'data-ui-name="Lists"', 'data-ui-docs="components/Lists/README.md"'],
  ["components/Settings/SettingsDialog.tsx", 'data-ui-name="Settings"', 'data-ui-docs="components/Settings/README.md"'],
  ["components/Docs/DocsPanel.tsx", 'data-ui-name="Docs"', 'data-ui-docs="components/Docs/README.md"'],
  ["components/Completion/CompletionDialog.tsx", 'data-ui-name="Completion"', 'data-ui-docs="components/Completion/README.md"'],
  ["app/page.tsx", 'data-ui-name="App tabs"', 'data-ui-docs="components/README.md"'],
  ["components/ItemDetail/ItemDetailPopup.tsx", 'data-ui-name="Item detail"', 'data-ui-docs="components/ItemDetail/README.md"'],
  ["components/ItemDetail/ItemDetailPage.tsx", 'data-ui-name="Item detail"', 'data-ui-docs="components/ItemDetail/README.md"'],
  ["components/Lists/dialogs/EditListDialog.tsx", 'data-ui-name="List settings"', 'data-ui-docs="components/Lists/README.md"'],
  ["components/Lists/lists-settings/settings-dialog.tsx", 'data-ui-name="Lists settings"', 'data-ui-docs="components/Lists/README.md"'],
  ["components/Lists/dialogs/EditFolderDialog.tsx", 'data-ui-name="Folder settings"', 'data-ui-docs="components/Lists/README.md"'],
  ["components/Lists/dialogs/NewListDialog.tsx", 'data-ui-name="New list"', 'data-ui-docs="components/Lists/README.md"'],
  ["components/Lists/dialogs/NewFolderDialog.tsx", 'data-ui-name="New folder"', 'data-ui-docs="components/Lists/README.md"'],
  ["components/Lists/board/lists-inspector.tsx", 'data-ui-name="List inspector"', 'data-ui-docs="components/Lists/README.md"'],
  ["components/Lists/list-content/SheetFullscreen.tsx", 'data-ui-name="Sheet fullscreen"', 'data-ui-docs="components/Lists/README.md"'],
  ["components/Search/GlobalSearch.tsx", 'data-ui-name="Search"', 'data-ui-docs="components/Search/README.md"'],
  ["components/Reviews/reviews.tsx", 'data-ui-name="Period review"', 'data-ui-docs="components/Reviews/README.md"'],
  ["components/Reviews/morning/MorningReviewDialog.tsx", 'data-ui-name="Morning review"', 'data-ui-docs="components/Reviews/README.md"'],
  ["components/inbox/inbox-view.tsx", 'data-ui-name="Inbox"', 'data-ui-docs="components/README.md"'],
  ["components/enhanced-bulk-add.tsx", 'data-ui-name="Bulk Add"', 'data-ui-docs="components/README.md"'],
  ["components/quick-add.tsx", 'data-ui-name="Quick Add"', 'data-ui-docs="components/README.md"'],
  ["components/notes-ingest.tsx", 'data-ui-name="From Notes"', 'data-ui-docs="components/README.md"'],
  ["components/ingest-log-dialog.tsx", 'data-ui-name="Ingest"', 'data-ui-docs="components/README.md"'],
  ["components/Tracking/MetricLogger.tsx", 'data-ui-name="Metrics"', 'data-ui-docs="components/README.md"'],
  ["components/Home/Plan/event-dialog.tsx", 'data-ui-name="Plan event"', 'data-ui-docs="components/Home/Plan/README.md"'],
  ["components/Home/Tracking/entry-dialog/entry-dialog-form.tsx", 'data-ui-name="Tracking entry"', 'data-ui-docs="components/Home/Tracking/README.md"'],
  ["components/Home/Tracking/pen-settings/pen-settings-dialog.tsx", 'data-ui-name="Pen settings"', 'data-ui-docs="components/Home/Tracking/README.md"'],
  [
    "components/Home/Tracking/settings/tracking-view-settings-dialog.tsx",
    'data-ui-name="Tracking settings"',
    'data-ui-docs="components/Home/Tracking/README.md"',
  ],
  ["components/Home/Tracking/log-activity-dialog.tsx", 'data-ui-name="Log activity"', 'data-ui-docs="components/Home/Tracking/README.md"'],
  ["components/Home/Habits/daily-task-form-dialog.tsx", 'data-ui-name="Habit form"', 'data-ui-docs="components/Home/Habits/README.md"'],
  ["components/Home/Habits/settings-dialog.tsx", 'data-ui-name="Habits settings"', 'data-ui-docs="components/Home/Habits/README.md"'],
  ["components/Home/Goals/ObjectiveDetailDialog.tsx", 'data-ui-name="Objective detail"', 'data-ui-docs="components/Home/Goals/README.md"'],
  ["components/Focus/JustStartMode.tsx", 'data-ui-name="Just Start"', 'data-ui-docs="components/Focus/README.md"'],
]

describe("ui-names overlay css", () => {
  it("beats Radix tablist inline outline:none so App tabs can paint", () => {
    const css = readFileSync(`${ROOT}/components/UiNames/ui-names.css`, "utf8")
    expect(css).toMatch(/html\[data-ui-mode="names"\] \[data-ui-name\] \{[^}]*outline:[^}]*!important/)
  })

  it("floats the nameplate layer above dialogs, Just Start, and From Notes", () => {
    const css = readFileSync(`${ROOT}/components/UiNames/ui-names.css`, "utf8")
    expect(css).toMatch(/\.ui-names-layer \{[^}]*z-index:\s*310/)
    expect(css).toMatch(/\.ui-names-layer \{[^}]*pointer-events:\s*none/)
  })
})

describe("ui-name first-wave stamps", () => {
  it.each(STAMPS)("%s names %s and points at a living README", (file, name, docs) => {
    const src = readFileSync(`${ROOT}/${file}`, "utf8")
    expect(src).toContain(name)
    expect(src).toContain(docs)
  })
})
