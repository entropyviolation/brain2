/**
 * components/Settings/ShapeExport.tsx — Hand over the shape, not the life (idea 43)
 *
 * Export writes one file of this person's own types, relations with their
 * phrases, workflows, and rules. No items, lists, days, or logs; ids of items
 * and lists and the words of kept-local items are cut (`lib/shape-export.ts`).
 * Import shows what a file would add, then adds only ids not already here,
 * with every rule and workflow switched off.
 */
"use client"

import type React from "react"
import { useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { DownloadCloud, Shapes, UploadCloud } from "lucide-react"
import { buildShapeFile, parseShapeFile, planShapeImport, type ShapeImportPlan } from "@/lib/shape-export"
import { useItemTypeStore } from "@/lib/item-type-store"
import { useWorkflowsStore } from "@/lib/workflows-store"
import { useRulesStore } from "@/lib/rules/rules-store"
import { useTaskStore } from "@/lib/task-store"
import type { ItemTypeDefinition, WorkflowDefinition } from "@/lib/types"
import type { RelationDef } from "@/lib/links"
import type { RuleDraft } from "@/lib/rules/rule-types"

function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }))
  const a = document.createElement("a")
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function ShapeExport() {
  const fileRef = useRef<HTMLInputElement>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [plan, setPlan] = useState<{ source: string; plan: ShapeImportPlan } | null>(null)

  const handleExport = () => {
    const types = useItemTypeStore.getState()
    const tasks = useTaskStore.getState()
    const file = buildShapeFile({
      types: types.types as unknown as Parameters<typeof buildShapeFile>[0]["types"],
      relations: types.relations as unknown as Parameters<typeof buildShapeFile>[0]["relations"],
      relationOverrides: types.relationOverrides as Record<string, Record<string, unknown>>,
      workflows: useWorkflowsStore.getState().workflows as unknown as Parameters<typeof buildShapeFile>[0]["workflows"],
      rules: useRulesStore.getState().rules as unknown as Parameters<typeof buildShapeFile>[0]["rules"],
      items: tasks.tasks,
      lists: tasks.lists,
    })
    download(`brain2-shape-${file.exportedAt.slice(0, 10)}.json`, JSON.stringify(file, null, 2))
    const { references, keptLocal, runState } = file.cut
    setStatus(
      `Shape downloaded: ${file.types.length} types, ${file.relations.length} relations, ${file.workflows.length} workflows, ${file.rules.length} rules. ` +
        `Cut ${references} item or list references, ${keptLocal} kept-local words, ${runState} run records.`,
    )
  }

  const handleFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      const parsed = parseShapeFile(String(reader.result ?? ""))
      if (fileRef.current) fileRef.current.value = ""
      if ("error" in parsed) {
        setStatus(parsed.error)
        setPlan(null)
        return
      }
      const types = useItemTypeStore.getState()
      setPlan({
        source: file.name,
        plan: planShapeImport(parsed, {
          typeIds: new Set(types.types.map((row) => row.id)),
          relationIds: new Set(types.relations.map((row) => row.id)),
          workflowIds: new Set(useWorkflowsStore.getState().workflows.map((row) => row.id)),
          ruleIds: new Set(useRulesStore.getState().rules.map((row) => row.id)),
        }),
      })
      setStatus(null)
    }
    reader.readAsText(file)
  }

  const handleAdd = () => {
    if (!plan) return
    const { types, relations, workflows, rules } = plan.plan
    const typeStore = useItemTypeStore.getState()
    for (const row of types) typeStore.addType(row as unknown as ItemTypeDefinition)
    if (relations.length) typeStore.addRelations(relations as unknown as RelationDef[])
    const flows = useWorkflowsStore.getState()
    for (const row of workflows) flows.addWorkflowDefinition({ ...(row as unknown as WorkflowDefinition), enabled: false })
    const ruleStore = useRulesStore.getState()
    for (const row of rules) ruleStore.add({ ...(row as unknown as RuleDraft), on: false })
    setStatus(`Added from ${plan.source}: ${types.length} types, ${relations.length} relations, ${workflows.length} workflows and ${rules.length} rules, all switched off.`)
    setPlan(null)
  }

  const p = plan?.plan
  return (
    <div className="mt-4 space-y-3 rounded-lg border border-dashed p-4">
      <div className="flex items-center gap-2">
        <Shapes className="h-4 w-4" />
        <h3 className="font-semibold">Share the shape</h3>
      </div>
      <p className="text-sm text-muted-foreground">
        Your types, relations and their phrases, workflows, and rules, for someone starting their own Brain2. No items,
        lists, days, or logs. Kept-local words are cut. Rules and workflows arrive switched off.
      </p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button onClick={handleExport} variant="outline" className="flex-1">
          <DownloadCloud className="mr-2 h-4 w-4" />
          Export shape
        </Button>
        <Button onClick={() => fileRef.current?.click()} variant="outline" className="flex-1">
          <UploadCloud className="mr-2 h-4 w-4" />
          Add a shape
        </Button>
      </div>
      <input ref={fileRef} type="file" accept=".json" onChange={handleFile} className="hidden" />
      {p ? (
        <div className="space-y-2 border border-dashed p-3 text-sm">
          <p>
            {plan.source} would add {p.types.length} types, {p.relations.length} relations, {p.workflows.length} workflows,
            and {p.rules.length} rules. {p.skipped ? `${p.skipped} already here stay as they are.` : ""}
          </p>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={handleAdd}>
              Add
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setPlan(null)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
      {status ? <p className="text-xs text-muted-foreground">{status}</p> : null}
    </div>
  )
}
