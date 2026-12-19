"use client"

/**
 * components/Lists/CheckPromptHost.tsx — The small window a checked-off item opens, mounted once for the app
 *
 * A list with `List.checkPrompt` (set by the Lists BIMBY: "once obtained, pop up asking where I got it, when,
 * how much it cost, and my satisfaction") asks for those attributes when one of its items is checked, from any
 * screen: the task store is watched, not each checkbox (`lib/check-prompt.ts`). Every field is optional. A date
 * starts at today. Save writes only what was filled, through `updateTask`, so logged attributes (`keepLog`)
 * keep their dated history. Skip, Esc and the close button write nothing. Several checks wait in a queue.
 */
import { useEffect, useMemo, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { newlyChecked, type CheckAsk } from "@/lib/check-prompt"
import { itemTitleOrUntitled } from "@/lib/item-utils"
import { dayKey } from "@/lib/lists-helper/lifecycle"
import { useTaskStore } from "@/lib/task-store"
import type { AttributeDefinition, AttributeValue, Task } from "@/lib/types"

type Draft = Record<string, string | boolean>

function startValue(def: AttributeDefinition, had: AttributeValue | undefined): string | boolean {
  if (def.type === "boolean") return had === true
  if (def.type === "datetime") return typeof had === "string" && had ? had.slice(0, 10) : dayKey(new Date())
  // A logged value is asked fresh each time (how happy you are now), so it starts blank.
  if (def.keepLog) return ""
  return had == null ? "" : String(had)
}

function finalValue(def: AttributeDefinition, raw: string | boolean): AttributeValue | undefined {
  if (def.type === "boolean") return raw === true
  const s = String(raw).trim()
  if (!s) return undefined
  if (def.type === "number") {
    const n = Number(s.replace(/[$,]/g, ""))
    return Number.isFinite(n) ? n : undefined
  }
  return s
}

export function CheckPromptHost() {
  const [queue, setQueue] = useState<CheckAsk[]>([])
  const last = useRef<Task[]>(useTaskStore.getState().tasks)

  useEffect(
    () =>
      useTaskStore.subscribe((s) => {
        const prev = last.current
        last.current = s.tasks
        const asks = newlyChecked(prev, s.tasks, s.lists, new Date())
        if (asks.length) setQueue((q) => [...q, ...asks.filter((a) => !q.some((x) => x.taskId === a.taskId))])
      }),
    [],
  )

  const ask = queue[0]
  const task = useTaskStore((s) => (ask ? s.tasks.find((t) => t.id === ask.taskId) : undefined))
  const list = useTaskStore((s) => (ask ? s.lists.find((l) => l.id === ask.listId) : undefined))
  const defs = useMemo(
    () => (ask && list ? ask.prompt.attributeIds.map((id) => (list.itemAttributes ?? []).find((d) => d.id === id)).filter((d): d is AttributeDefinition => Boolean(d)) : []),
    [ask, list],
  )
  const [draft, setDraft] = useState<Draft>({})
  useEffect(() => {
    if (!task) return
    setDraft(Object.fromEntries(defs.map((d) => [d.id, startValue(d, task.attributes?.[d.id])])))
    // Only when a new ask comes up, not on every store write.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask?.taskId, defs])

  const next = () => setQueue((q) => q.slice(1))
  const save = () => {
    const now = task && useTaskStore.getState().tasks.find((t) => t.id === task.id)
    if (now) {
      const values: Record<string, AttributeValue> = {}
      for (const d of defs) {
        const v = finalValue(d, draft[d.id] ?? "")
        if (v !== undefined) values[d.id] = v
      }
      if (Object.keys(values).length) useTaskStore.getState().updateTask({ ...now, attributes: { ...(now.attributes ?? {}), ...values } })
    }
    next()
  }

  // An item deleted, or a list whose asked columns are gone, asks nothing.
  const dead = Boolean(ask && (!task || !list || !defs.length))
  useEffect(() => {
    if (dead) setQueue((q) => q.slice(1))
  }, [dead])
  if (!ask || !task || !defs.length) return null
  const title = ask.prompt.title?.trim() || "Checked off"
  return (
    <Dialog open onOpenChange={(open) => (open ? null : next())}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>
            {title}: {itemTitleOrUntitled(task, "Item")}
          </DialogTitle>
          <DialogDescription>All optional. Skip writes nothing.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          {defs.map((d, i) => {
            const v = draft[d.id] ?? ""
            const set = (x: string | boolean) => setDraft((p) => ({ ...p, [d.id]: x }))
            return (
              <label key={d.id} className="grid gap-1 text-sm">
                <span className="text-muted-foreground">
                  {d.name}
                  {d.unit ? ` (${d.unit.replace(/^\//, "out of ")})` : ""}
                  {d.keepLog ? " · kept over time" : ""}
                </span>
                {d.type === "boolean" ? (
                  <input type="checkbox" checked={v === true} onChange={(e) => set(e.target.checked)} />
                ) : d.type === "selection" ? (
                  <select className="h-9 rounded border border-input bg-background px-2" value={String(v)} onChange={(e) => set(e.target.value)}>
                    <option value="">—</option>
                    {(d.options ?? []).map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                ) : (
                  <Input
                    autoFocus={i === 0}
                    type={d.type === "number" ? "number" : d.type === "datetime" ? "date" : "text"}
                    inputMode={d.type === "number" ? "decimal" : undefined}
                    step={d.type === "number" ? "any" : undefined}
                    value={String(v)}
                    onChange={(e) => set(e.target.value)}
                  />
                )}
              </label>
            )
          })}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={next}>
              Skip
            </Button>
            <Button type="submit">Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
