/**
 * components/Operations/OperationWorkspace.tsx — Operation mini-app
 *
 * The full-screen workspace for a single Operation. Its tab strip is **not
 * fixed**: it is built from the panels this operation has switched on
 * (`workspacePanels`: canonical panels, then Library, Deadlines, People, and
 * Shop when those ids are stored). A trip adds Timeline, Locations, and a Plan
 * doc. Extra panels mount through `ExtraOperationPanel`. The back arrow returns
 * to the board. A gear keycap on the title row opens settings (panel choice,
 * categories, mission, stage, target date).
 *
 * Self-contained: it reads/writes only through the task store + the
 * `operation-actions` helpers, so mounting it needs just an `operationId` (and
 * optional `onBack`). Item clicks open `TaskDetailPopup` over this window.
 * A shell `onOpenItem` is accepted and not called, so the operation stays
 * mounted.
 */
"use client"

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Rocket, Settings } from "lucide-react"
import { useTaskStore } from "@/lib/task-store"
import {
  OPERATION_ATTR,
  getOperationCategories,
  isWideOperationPanel,
  type OperationStage,
} from "@/lib/operation-types"
import {
  canonicalWorkspacePanelId,
  isExtraOperationPanel,
  isWorkspaceTab,
  workspacePanelLabel,
  workspacePanels,
  type WorkspacePanelId,
} from "@/lib/operation-extra-panels"
import { ExtraOperationPanel } from "./panels/extra-operation-panel"
import { APP_NAV_KEYS, opsPanelScrollSlot, readStoredRecord, writeStoredRecordField } from "@/lib/app-navigation"
import { subscribeNavRestore } from "@/lib/screen-location"
import { usePersistedScroll } from "@/lib/use-persisted-scroll"
import { itemTitleOrUntitled } from "@/lib/item-utils"
import { renameOperation } from "./operation-actions"
import { OperationHome } from "./panels/OperationHome"
import { OperationTasksPanel } from "./panels/OperationTasksPanel"
import { PhasesPanel } from "./panels/PhasesPanel"
import { PartsPanel } from "./panels/PartsPanel"
import { ResourcesPanel } from "./panels/ResourcesPanel"
import { OperationDocsPanel } from "./panels/OperationDocsPanel"
import { OperationLogFeed } from "./panels/OperationLogFeed"
import { OperationBimbyPanel } from "./panels/OperationBimbyPanel"
import { ToDoNextRail } from "./ToDoNextRail"
import { OperationPostMortemDialog } from "./dialogs/OperationPostMortemDialog"
import { OperationMissReasonDialog } from "./dialogs/OperationMissReasonDialog"
import { OperationSettingsDialog } from "./dialogs/OperationSettingsDialog"
import { WorkingNowControl } from "./WorkingNowControl"
import {
  OperationLocationsPanel,
  OperationPlanDocPanel,
  OperationTimelinePanel,
} from "./panels/OperationFieldPlanPanels"
import type { Task } from "@/lib/types"
import { getOperationTaskTree } from "@/lib/operations"
import { TaskDetailPopup } from "@/components/ItemDetail/ItemDetailPopup"
import "@/components/ItemDetail/chrome/item-detail-chrome.css"
import "./operations-chrome.css"

/** Body for one enabled tab panel. */
function PanelBody({
  panelId,
  operation,
  onOpenItem,
}: {
  panelId: WorkspacePanelId
  operation: Task
  onOpenItem?: (id: string) => void
}) {
  if (isExtraOperationPanel(panelId)) {
    return <ExtraOperationPanel panelId={panelId} operation={operation} onOpenItem={onOpenItem} />
  }
  switch (panelId) {
    case "home":
      return <OperationHome operation={operation} />
    case "tasks":
      return <OperationTasksPanel operation={operation} onOpenItem={onOpenItem} />
    case "phases":
      return <PhasesPanel operation={operation} onOpenItem={onOpenItem} />
    case "parts":
      return <PartsPanel operation={operation} onOpenItem={onOpenItem} />
    case "timeline":
      return <OperationTimelinePanel operation={operation} onOpenItem={onOpenItem} />
    case "locations":
      return <OperationLocationsPanel operation={operation} onOpenItem={onOpenItem} />
    case "plan":
      return <OperationPlanDocPanel operation={operation} />
    case "resources":
      return <ResourcesPanel operation={operation} onOpenItem={onOpenItem} />
    case "docs":
      return <OperationDocsPanel operation={operation} />
    case "log":
      return <OperationLogFeed operation={operation} />
    case "bimby":
      return <OperationBimbyPanel operation={operation} />
    default:
      return null
  }
}

function OpsScrollPane({ slot, children }: { slot: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  usePersistedScroll(slot, ref)
  return (
    <div ref={ref} className="ops-scroll h-full min-h-0 overflow-auto">
      {children}
    </div>
  )
}

export function OperationWorkspace({
  operationId,
  onBack,
}: {
  operationId: string
  onBack?: () => void
  /**
   * The shell's full-page opener. Item clicks do not call it. They open
   * `TaskDetailPopup` over this workspace, and the operation stays mounted.
   */
  onOpenItem?: (id: string) => void
}) {
  const operation = useTaskStore((s) => s.tasks.find((t) => t.id === operationId))
  const allTasks = useTaskStore((s) => s.tasks)
  const clockTasks = useMemo(
    () =>
      getOperationTaskTree(operationId, allTasks)
        .filter((t) => !t.completed)
        .map((t) => ({ id: t.id, name: itemTitleOrUntitled(t) })),
    [operationId, allTasks],
  )
  const [renaming, setRenaming] = useState(false)
  const [titleDraft, setTitleDraft] = useState("")
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null)
  const [postMortemOpen, setPostMortemOpen] = useState(false)
  const [whyMissedOpen, setWhyMissedOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [tab, setTab] = useState<WorkspacePanelId>(() => {
    const stored = readStoredRecord(APP_NAV_KEYS.opsPanel)[operationId]
    return canonicalWorkspacePanelId(stored) ?? "home"
  })

  const opStage = (operation?.attributes?.[OPERATION_ATTR.stage] as OperationStage | undefined) ?? "planning"
  const stageSeenFor = useRef<string | null>(null)
  const stageWas = useRef(opStage)
  useEffect(() => {
    if (!operation) return
    if (stageSeenFor.current !== operation.id) {
      stageSeenFor.current = operation.id
      stageWas.current = opStage
      return
    }
    if (stageWas.current !== "abandoned" && opStage === "abandoned") setWhyMissedOpen(true)
    stageWas.current = opStage
  }, [operation, opStage])

  const panels = useMemo(() => workspacePanels(operation), [operation])
  const tabPanels = useMemo(() => panels.filter((id) => isWorkspaceTab(id)), [panels])
  const showRail = panels.includes("queue")

  // Switching a panel off in Settings must not leave the workspace on a dead tab.
  useEffect(() => {
    if (tabPanels.length > 0 && !tabPanels.includes(tab)) setTab(tabPanels[0])
  }, [tabPanels, tab])

  useEffect(() => {
    writeStoredRecordField(APP_NAV_KEYS.opsPanel, operationId, tab)
  }, [operationId, tab])

  useEffect(() => {
    return subscribeNavRestore(() => {
      const stored = readStoredRecord(APP_NAV_KEYS.opsPanel)[operationId]
      const next = canonicalWorkspacePanelId(stored)
      if (next) setTab(next)
    })
  }, [operationId])

  if (!operation) {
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
              <span className="ops-power-lamp" aria-hidden />
              <Rocket className="ops-title-icon" aria-hidden />
              <h2>Operations</h2>
            </div>
            {onBack && (
              <button type="button" className="ops-title-btn" onClick={onBack} aria-label="Back">
                ×
              </button>
            )}
          </div>
          <div className="ops-body">
            <div className="ops-empty">
              <p>Operation not found.</p>
            </div>
          </div>
        </div>
      </div>
    )
  }

  const categories = getOperationCategories(operation)
  const wideTab = isExtraOperationPanel(tab) ? false : isWideOperationPanel(tab)

  const commitRename = () => {
    renameOperation(operation.id, titleDraft)
    setRenaming(false)
  }

  return (
    <div
      className="ops95"
      data-ui-name="Operations"
      data-ui-help="Command center for project operations — board, panels, and working-now clock."
      data-ui-docs="components/Operations/README.md"
    >
      <div className="ops-window">
        <div className="ops-fascia">
          <div className="ops-fascia-row">
            {onBack && (
              <button
                type="button"
                className="ops-title-btn ops-keycap ops-keycap-back"
                data-no95=""
                onClick={onBack}
                title="Back to board"
                aria-label="Back"
              >
                ←
              </button>
            )}
            <div className="ops-mark">
              <span className="ops-power-lamp is-on" aria-hidden />
              <Rocket className="ops-title-icon" aria-hidden />
              {renaming ? (
                <input
                  autoFocus
                  className="ops-input ops-title-rename"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onBlur={commitRename}
                  onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                  aria-label="Operation name"
                />
              ) : (
                <h2>
                  <button
                    type="button"
                    className="ops-title-name"
                    data-no95
                    onClick={() => {
                      setTitleDraft(itemTitleOrUntitled(operation, ""))
                      setRenaming(true)
                    }}
                    title="Rename"
                  >
                    {itemTitleOrUntitled(operation)}
                  </button>
                </h2>
              )}
            </div>
            <span className={`ops-stage ops-stage-${opStage}`}>{opStage}</span>
            <button
              type="button"
              className="ops-title-btn ops-keycap ops-keycap-back ops-fascia-gear"
              data-no95=""
              onClick={() => setSettingsOpen(true)}
              title="Settings"
              aria-label="Settings"
            >
              <Settings aria-hidden />
            </button>
          </div>

          <div className="ops-menubar">
            <button type="button" className="ops-btn" onClick={() => setPostMortemOpen(true)}>
              After-action report
            </button>
            {categories.length > 0 && (
              <span className="ops-chip-row ops-menubar-chips">
                {categories.map((name) => (
                  <span key={name} className="ops-chip ops-chip-static">
                    {name}
                  </span>
                ))}
              </span>
            )}
            <WorkingNowControl
              operationId={operation.id}
              operationName={itemTitleOrUntitled(operation, "")}
              tasks={clockTasks}
            />
          </div>
        </div>

        <div className={`ops-body ops-split${wideTab || !showRail ? " ops-split-wide" : ""}`}>
          <Tabs
            value={tab}
            onValueChange={(next) => {
              const id = canonicalWorkspacePanelId(next)
              if (id) setTab(id)
            }}
            className="ops-main min-w-0 flex min-h-0 flex-col"
          >
            <TabsList className="ops-view-keys ops-view-clusters b2-keycap-tab flex h-auto w-full flex-wrap justify-start rounded-none">
              {(() => {
                const planDo = new Set<string>([
                  "home",
                  "tasks",
                  "phases",
                  "parts",
                  "timeline",
                  "plan",
                  "deadlines",
                ])
                const doTabs = tabPanels.filter((id) => planDo.has(id))
                const refTabs = tabPanels.filter((id) => !planDo.has(id))
                return (
                  <>
                    {doTabs.length > 0 ? (
                      <span className="ops-tab-cluster" role="presentation" data-cluster="plan-do">
                        {doTabs.map((id) => (
                          <TabsTrigger key={id} value={id}>
                            {workspacePanelLabel(id)}
                          </TabsTrigger>
                        ))}
                      </span>
                    ) : null}
                    {refTabs.length > 0 ? (
                      <span className="ops-tab-cluster" role="presentation" data-cluster="reference">
                        {refTabs.map((id) => (
                          <TabsTrigger key={id} value={id}>
                            {workspacePanelLabel(id)}
                          </TabsTrigger>
                        ))}
                      </span>
                    ) : null}
                  </>
                )
              })()}
            </TabsList>
            {tabPanels.map((id) => (
              <TabsContent key={id} value={id} className="ops-tab-pane mt-2 min-h-0 flex-1 overflow-hidden">
                <OpsScrollPane slot={opsPanelScrollSlot(operation.id, id)}>
                  <PanelBody panelId={id} operation={operation} onOpenItem={(itemId) => setDetailTaskId(itemId)} />
                </OpsScrollPane>
              </TabsContent>
            ))}
          </Tabs>

          {showRail && !wideTab && (
            <aside className="ops-rail">
              <ToDoNextRail operation={operation} onOpenItem={(itemId) => setDetailTaskId(itemId)} />
            </aside>
          )}
        </div>

        <div className="ops-status">
          <span className="ops-status-led" aria-hidden />
          {tabPanels.length} panel{tabPanels.length === 1 ? "" : "s"} on · Settings picks which
        </div>
      </div>

      <OperationSettingsDialog
        operation={operation}
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onDeleted={onBack}
      />

      <OperationPostMortemDialog
        operation={operation}
        open={postMortemOpen}
        onClose={() => setPostMortemOpen(false)}
      />
      <OperationMissReasonDialog
        operation={operation}
        open={whyMissedOpen}
        onClose={() => setWhyMissedOpen(false)}
      />
      <TaskDetailPopup
        taskId={detailTaskId}
        open={detailTaskId != null}
        onClose={() => setDetailTaskId(null)}
      />
    </div>
  )
}

export default OperationWorkspace
