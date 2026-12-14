/**
 * components/Operations/OperationsView.tsx — Top-level Operations surface
 *
 * The home page for every operation. Operations are filed under any number of
 * free-form **categories** ("trip", "paid", "foxtide job", "computer work", …),
 * so this board can group by category — an operation that is both *paid* and
 * *foxtide job* appears under both — filter to a subset of categories with a
 * checkbox strip (the same affordance as the Lists All view), and sort within
 * each group by name, stage, target date, newest created, or recently modified.
 *
 * A search box narrows the board by name, mission, category, or stage; while a
 * search is typed, archived operations are searched too. New operations start
 * only from the **New operation** button, which opens `NewOperationDialog` to
 * name one and pick its **pack** (the panels the workspace starts with —
 * nothing is assumed to be trip-shaped). Selecting an operation mounts its
 * `OperationWorkspace`.
 *
 * Mounted from the app shell's "Operations" tab (`app/page.tsx`).
 */
"use client"

import { useMemo, useState, useEffect } from "react"
import { Rocket } from "lucide-react"
import { useTaskStore } from "@/lib/task-store"
import {
  OPERATION_ATTR,
  DEFAULT_OPERATION_PACK_ID,
  OPERATION_PRESETS,
  getOperationCategories,
  operationCategoryKey,
  type OperationStage,
} from "@/lib/operation-types"
import {
  collectOperationCategories,
  filterOperationsByCategory,
  groupOperationsByCategory,
  isArchivedOperation,
  searchOperations,
  selectOperations,
  type OperationSortMode,
} from "@/lib/operations"
import { itemTitleOrUntitled } from "@/lib/item-utils"
import { lastWorkedLabel, operationCardFacts, targetLabel, type OperationCardFacts } from "@/lib/operation-card"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import type { Task } from "@/lib/types"
import { OperationWorkspace } from "./OperationWorkspace"
import { createOperation } from "./operation-actions"
import { NewOperationDialog } from "./dialogs/NewOperationDialog"
import { APP_NAV_KEYS, readStoredId, writeStoredId } from "@/lib/app-navigation"
import { subscribeNavRestore } from "@/lib/screen-location"
import { usePersistHydrated } from "@/lib/use-persist-hydrated"
import { registerItemWriteSurface, withItemWriteSource } from "@/lib/item-write-source"
import "./operations-chrome.css"
import { NativeSelect } from "@/components/ui/native-select"

registerItemWriteSurface({ id: "operations", label: "Operations" })

const SORT_LABELS: Record<OperationSortMode, string> = {
  name: "Name",
  stage: "Stage",
  target: "Target date",
  recent: "Newest",
  modified: "Recently modified",
}

function OperationCard({
  operation,
  facts,
  groupKey,
  onOpen,
}: {
  operation: Task
  facts: OperationCardFacts | undefined
  /** The category group this copy sits in; its chip is left off and the rest read "Also in". */
  groupKey?: string
  onOpen: () => void
}) {
  const stage = (operation.attributes?.[OPERATION_ATTR.stage] as OperationStage) ?? "planning"
  const mission =
    typeof operation.attributes?.[OPERATION_ATTR.mission] === "string"
      ? (operation.attributes[OPERATION_ATTR.mission] as string).trim()
      : ""
  const categories = getOperationCategories(operation)
  const grouped = groupKey !== undefined
  const chips = grouped ? categories.filter((name) => operationCategoryKey(name) !== groupKey) : categories
  const target = facts ? targetLabel(facts.daysToTarget) : null
  const overdue = (facts?.daysToTarget ?? 0) < 0

  return (
    <button
      type="button"
      className={`ops-card${facts?.neglectedFor != null ? " is-neglected" : ""}`}
      onClick={onOpen}
    >
      <div className="ops-card-head">
        <span className="ops-card-name">{itemTitleOrUntitled(operation)}</span>
        <span className={`ops-stage ops-stage-${stage}`}>{stage}</span>
      </div>
      <div className="ops-card-body">
        <p className={`ops-card-mission${mission ? "" : " is-empty"}`}>{mission || "No mission yet."}</p>
        {facts && (
          <>
            <div className="ops-card-progress">
              <span className="ops-progress" aria-hidden>
                <span style={{ width: `${facts.percent}%` }} />
              </span>
              <span>
                {facts.percent}%
                {facts.todoTotal > 0 ? ` · ${facts.todoDone}/${facts.todoTotal} to-dos` : " · no to-dos"}
              </span>
            </div>
            <ul className="ops-card-facts">
              {target && (
                <li className={overdue ? "is-overdue" : undefined} title={facts.targetDate ?? undefined}>
                  {target}
                </li>
              )}
              {facts.hours > 0 && <li>{facts.hours} h logged</li>}
              {facts.neglectedFor == null && (
                <li title={facts.lastWorked ?? undefined}>{lastWorkedLabel(facts.daysSinceWorked)}</li>
              )}
            </ul>
            {facts.neglectedFor != null && (
              <span className="ops-card-neglect" title={facts.lastWorked ? `Last worked ${facts.lastWorked}` : "Never worked"}>
                Untouched {facts.neglectedFor} days
              </span>
            )}
          </>
        )}
      </div>
      {(chips.length > 0 || (!grouped && categories.length === 0)) && (
        <div className="ops-card-foot">
          <span className="ops-chip-row">
            {grouped && <span className="ops-card-also">Also in</span>}
            {chips.length === 0 ? (
              <span className="ops-chip ops-chip-muted">uncategorized</span>
            ) : (
              chips.map((name) => (
                <span key={name} className="ops-chip ops-chip-static">
                  {name}
                </span>
              ))
            )}
          </span>
        </div>
      )}
    </button>
  )
}

export function OperationsView() {
  const tasks = useTaskStore((s) => s.tasks)
  const lists = useTaskStore((s) => s.lists)
  const trackingEntries = useTimeTrackingStore((s) => s.entries)
  const trackingScopes = useTimeTrackingStore((s) => s.scopes)
  const hydrated = usePersistHydrated(useTaskStore.persist)
  const [selectedId, setSelectedId] = useState<string | null>(() => readStoredId(APP_NAV_KEYS.opsId))
  const [query, setQuery] = useState("")
  const [newOpen, setNewOpen] = useState(false)
  const [presetId, setPresetId] = useState(DEFAULT_OPERATION_PACK_ID)
  const [sort, setSort] = useState<OperationSortMode>("name")
  const [grouped, setGrouped] = useState(true)
  const [hiddenCategoryKeys, setHiddenCategoryKeys] = useState<string[]>([])
  const [hideUncategorized, setHideUncategorized] = useState(false)
  const [showArchived, setShowArchived] = useState(false)

  const operations = useMemo(() => selectOperations(tasks), [tasks])
  const archivedCount = useMemo(() => operations.filter((op) => isArchivedOperation(op)).length, [operations])
  const searching = query.trim().length > 0
  const boardOps = useMemo(() => {
    // A typed search reaches archived operations too, so nothing is unfindable.
    if (searching) return searchOperations(operations, query)
    return showArchived ? operations : operations.filter((op) => !isArchivedOperation(op))
  }, [operations, showArchived, searching, query])
  const categories = useMemo(() => collectOperationCategories(boardOps), [boardOps])
  const facts = useMemo(() => {
    const now = new Date()
    return new Map(boardOps.map((op) => [op.id, operationCardFacts(op, tasks, lists, trackingEntries, now, trackingScopes)]))
  }, [boardOps, tasks, lists, trackingEntries, trackingScopes])

  useEffect(() => {
    writeStoredId(APP_NAV_KEYS.opsId, selectedId)
  }, [selectedId])

  useEffect(() => {
    return subscribeNavRestore(() => {
      setSelectedId(readStoredId(APP_NAV_KEYS.opsId))
    })
  }, [])

  useEffect(() => {
    if (!hydrated) return
    if (!selectedId) return
    if (operations.some((op) => op.id === selectedId)) return
    setSelectedId(null)
  }, [hydrated, operations, selectedId])

  // `undefined` = no filter; an empty array = every category deselected.
  const visibleCategoryKeys = useMemo(() => {
    if (hiddenCategoryKeys.length === 0) return undefined
    const hidden = new Set(hiddenCategoryKeys)
    return categories.map(operationCategoryKey).filter((key) => !hidden.has(key))
  }, [categories, hiddenCategoryKeys])

  const groups = useMemo(
    () =>
      groupOperationsByCategory(boardOps, {
        sort,
        visibleCategoryKeys,
        hideUncategorized,
      }),
    [boardOps, sort, visibleCategoryKeys, hideUncategorized],
  )

  const flat = useMemo(
    () => filterOperationsByCategory(boardOps, { sort, visibleCategoryKeys, hideUncategorized }),
    [boardOps, sort, visibleCategoryKeys, hideUncategorized],
  )

  if (selectedId) {
    return (
      <OperationWorkspace operationId={selectedId} onBack={() => setSelectedId(null)} />
    )
  }

  const openNew = (preset?: string) => {
    if (preset) setPresetId(preset)
    setNewOpen(true)
  }

  const handleCreate = (title: string, preset: string) => {
    const op = withItemWriteSource({ surface: "operations" }, () => createOperation(title, { presetId: preset }))
    setPresetId(preset)
    setNewOpen(false)
    setSelectedId(op.id)
  }

  const toggleCategory = (key: string, visible: boolean) => {
    setHiddenCategoryKeys((prev) =>
      visible ? prev.filter((k) => k !== key) : prev.includes(key) ? prev : [...prev, key],
    )
  }

  const shown = grouped
    ? new Set(groups.flatMap((g) => g.operations.map((o) => o.id))).size
    : flat.length

  return (
    <div
      className="ops95"
      data-ui-name="Operations"
      data-ui-help="Command center for project operations — board, panels, and working-now clock."
      data-ui-docs="components/Operations/README.md"
    >
      <div className="ops-window">
        <div className="ops-fascia">
          <div className="ops-mark">
            <span className="ops-power-lamp is-on" aria-hidden />
            <Rocket className="ops-title-icon" aria-hidden />
            <h2>Operations — Command Center</h2>
          </div>
          <div className="ops-menubar">
            <input
              type="text"
              role="searchbox"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search operations…"
              onKeyDown={(e) => {
                if (e.key === "Escape") setQuery("")
              }}
              aria-label="Search operations"
              disabled={operations.length === 0}
            />
            <button type="button" className="ops-btn ops-btn-default" onClick={() => openNew()}>
              New Operation
            </button>
          </div>
        </div>

        {operations.length > 0 && (
          <div className="ops-toolbar">
            <label className="ops-inline-label" htmlFor="ops-sort">
              Sort
            </label>
            <NativeSelect
              id="ops-sort"
              className="ops-input ops-input-sm"
              value={sort}
              onChange={(e) => setSort(e.target.value as OperationSortMode)}
            >
              {(Object.keys(SORT_LABELS) as OperationSortMode[]).map((mode) => (
                <option key={mode} value={mode}>
                  {SORT_LABELS[mode]}
                </option>
              ))}
            </NativeSelect>
            <label className="ops-check ops-check-inline">
              <input
                type="checkbox"
                checked={grouped}
                onChange={(e) => setGrouped(e.target.checked)}
              />
              Group by category
            </label>
            <button
              type="button"
              className="ops-btn"
              aria-pressed={showArchived}
              disabled={searching}
              title={searching ? "Search already includes archived operations." : undefined}
              onClick={() => setShowArchived((on) => !on)}
            >
              {showArchived ? "Hide archived" : "Show archived"}
            </button>
            {(categories.length > 0 || boardOps.some((op) => getOperationCategories(op).length === 0)) && (
              <div className="ops-filter" role="group" aria-label="Filter categories">
                {categories.map((name) => {
                  const key = operationCategoryKey(name)
                  return (
                    <label key={key} className="ops-filter-item">
                      <input
                        type="checkbox"
                        checked={!hiddenCategoryKeys.includes(key)}
                        onChange={(e) => toggleCategory(key, e.target.checked)}
                      />
                      {name}
                    </label>
                  )
                })}
                <label className="ops-filter-item">
                  <input
                    type="checkbox"
                    checked={!hideUncategorized}
                    onChange={(e) => setHideUncategorized(!e.target.checked)}
                  />
                  Uncategorized
                </label>
              </div>
            )}
          </div>
        )}

        <div className="ops-body">
          {operations.length === 0 ? (
            <div className="ops-empty ops-empty-presets" role="group" aria-label="Operation shapes">
              {OPERATION_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  data-no95=""
                  className="ops-preset-object"
                  title={`New ${preset.name} operation`}
                  onClick={() => openNew(preset.id)}
                >
                  <span className="ops-preset-name">{preset.name}</span>
                  <span className="ops-preset-desc">{preset.description}</span>
                </button>
              ))}
            </div>
          ) : shown === 0 ? (
            <div className="ops-empty">
              <p>
                {searching
                  ? `No operations match "${query.trim()}".`
                  : !showArchived && boardOps.length === 0 && archivedCount > 0
                    ? "Completed and inactive operations are hidden. Show archived to see them."
                    : "No operations match the selected categories."}
              </p>
            </div>
          ) : grouped ? (
            <div className="ops-groups">
              {groups.map((group) => (
                <section key={group.key || "__uncategorized__"} className="ops-category">
                  <h3 className="ops-category-head">
                    <span>{group.name}</span>
                    <span className="ops-category-count">{group.operations.length}</span>
                  </h3>
                  <div className="ops-board">
                    {group.operations.map((op) => (
                      <OperationCard
                        key={op.id}
                        operation={op}
                        facts={facts.get(op.id)}
                        groupKey={group.key}
                        onOpen={() => setSelectedId(op.id)}
                      />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          ) : (
            <div className="ops-board">
              {flat.map((op) => (
                <OperationCard key={op.id} operation={op} facts={facts.get(op.id)} onOpen={() => setSelectedId(op.id)} />
              ))}
            </div>
          )}
        </div>

        <div className="ops-status">
          <span className="ops-status-led" aria-hidden />
          {shown} showing
          {searching ? ` · searching all ${operations.length}` : ""}
          {!searching && archivedCount > 0 && !showArchived ? ` · ${archivedCount} archived hidden` : ""}
          {!searching && showArchived && archivedCount > 0 ? ` · ${archivedCount} archived` : ""}
          {" · "}
          {categories.length} categor{categories.length === 1 ? "y" : "ies"}
        </div>
      </div>

      <NewOperationDialog
        open={newOpen}
        initialPresetId={presetId}
        onClose={() => setNewOpen(false)}
        onCreate={handleCreate}
      />
    </div>
  )
}

export default OperationsView
