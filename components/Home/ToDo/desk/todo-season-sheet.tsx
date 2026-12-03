/**
 * components/Home/ToDo/desk/todo-season-sheet.tsx — Season list
 *
 * One task list for the quarter or the year (`season.span`): search on top,
 * Required rows leading. Flex rows,
 * not the period grid. The Year lens reuses this sheet with year words.
 */
import { countInProgress } from "../todo-utils"
import { seasonOfDate, seasonSlug } from "@/lib/seasons"
import { spanLabel, spanWord } from "../span-lens"
import {
  daysLeftLabel,
  formatComfortRatio,
  formatMinutesAsHours,
  formatWorkingHours,
} from "@/lib/todo-commitment"
import { TodoLoadPanel } from "../TodoLoadPanel"
import { TodoAssignedSearch } from "./todo-assigned-search"
import { itemTitleOrUntitled } from "@/lib/item-utils"
import { taskMatchesAssignedQuery } from "@/lib/todo-steps"
import { renderSeasonRow } from "./todo-season-row"
import type { TodoDesk } from "./use-todo-desk"

export function TodoSeasonSheet({ desk }: { desk: TodoDesk }) {
  const season = desk.season
  if (!season) return null
  const span = season.span
  const word = spanWord(span)
  const isYear = span === "year"
  // One list: required rows lead (gem on the row), then the rest, prioritized first.
  const requiredVisible = season.seasonRequired.filter((task) =>
    taskMatchesAssignedQuery(itemTitleOrUntitled(task), task.subtasks, desk.assignedQuery),
  )
  const visible = [...requiredVisible, ...season.seasonAssignedVisible]
  return (
    <div
      className="todo-sheet"
      data-season={isYear ? undefined : seasonSlug(seasonOfDate(desk.focusedDate))}
      data-span={span}
      data-ui-name={isYear ? "Year list" : "Season list"}
      data-ui-help={
        isYear
          ? "Open tasks scheduled on this year, or on a day, week, or month in it."
          : "Open tasks already scheduled on a day, week, or month in this quarter."
      }
      data-ui-docs="components/Home/ToDo/README.md"
      data-ui-docs-anchor="data"
    >
      <p className="todo-hint">
        {isYear ? "Tasks scheduled on" : "Tasks scheduled on a day, week, or month in"} {spanLabel(span, season.seasonKey)}
        {isYear ? ", or on a day, week, or month in it." : "."}
      </p>
      {desk.loadOpen && (
      <TodoLoadPanel
        daysLeft={daysLeftLabel(span, desk.focusedDate)}
        estimate={formatMinutesAsHours(season.seasonEstimate.minutes)}
        estimateMinutes={season.seasonEstimate.minutes}
        unestimated={season.seasonEstimate.unestimated}
        included={season.seasonEstimate.included}
        scope={desk.estimateScope}
        onScopeChange={desk.setEstimateScope}
        hoursLeft={formatWorkingHours(season.seasonClockHours)}
        workingHours={formatWorkingHours(season.seasonHours)}
        workingHoursValue={season.seasonHours}
        comfortRatioText={formatComfortRatio(season.seasonRatio)}
        comfortRatioValue={season.seasonRatio}
        band={season.seasonBand}
        inProgress={countInProgress(desk.tasks)}
        wipLimit={desk.wipLimit}
      />
      )}
      <div className="todo-ledger">
        <section
          className="todo-band is-all"
          role="region"
          aria-label="Tasks"
          data-ui-name="Tasks"
          data-ui-help={`One list for this ${word}. Required rows lead, marked with the Required gem; prioritized rows lead the rest.`}
          data-ui-docs="components/Home/ToDo/README.md"
          data-ui-docs-anchor="required-prioritized-assigned"
        >
          <div className="todo-assigned-bar">
            <TodoAssignedSearch
              value={desk.assignedQuery}
              onChange={(event) => desk.setAssignedQuery(event.target.value)}
            />
            <span className="todo-ledger-count">
              {season.seasonOpen.length} open
              {season.seasonRequired.length > 0 ? <> · <span className="is-required">{season.seasonRequired.length} required</span></> : null}
            </span>
          </div>
          {visible.length === 0 ? (
            <p className="todo-empty-inline">
              {desk.assignedQuery.trim()
                ? "Nothing matches."
                : isYear
                  ? "Nothing scheduled in this year yet. Add a task to place it on this year."
                  : "Nothing scheduled in this season yet. Add a task to place it on this month, or the season's first month."}
            </p>
          ) : (
            <ul className="todo-season-list">
              {visible.map((task, index) =>
                renderSeasonRow(task, desk, season.seasonKey, span, index === requiredVisible.length - 1 && visible.length > requiredVisible.length),
              )}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}
