/**
 * lib/graph-integrity/undo-run.ts — Undo everything one writer did in a run or a stretch of time (G6), pure
 *
 * Graph integrity G6 (`docs/GRAPH_INTEGRITY_PLAN.md`): "undo everything the Lists BIMBY did since Tuesday". Pick
 * ledger rows by writer name, run id, or time; say what undoing them would do, as one card; `undo-apply.ts` writes
 * it as one new run and one Undo step.
 *
 * What is undone: the structure a machine row placed (a list membership, a link, a type) and an item it made.
 * A person edit made later wins: when the person touched the same field (or, for a made item, the item) after the
 * run, that step is listed under `kept` and left alone. Other field changes are counted, not undone: the ledger
 * keeps their names for the History tab, not the values to put back.
 *
 * `seeds` are the run ids, ledger row ids and made item ids, for G7's walk forward (`madeFrom`, `lib/correct/plan.ts`).
 */
import type { ItemActivityEntry } from "@/lib/item-activity"
import type { Task } from "@/lib/types"
import { chronological, rowActor } from "./probation"
import { writerOf } from "./reversal"

export interface RunSelect {
  /** Writer name (a BIMBY's name, the Gardener). */
  writer?: string
  runId?: string
  /** ISO times, inclusive. */
  since?: string
  until?: string
}

export interface RunSummary {
  runId: string
  writer: string
  first: string
  last: string
  rows: number
  items: number
}

export type UndoStep =
  | { kind: "delete"; itemId: string; rowId: string }
  | { kind: "unlist"; itemId: string; listId: string; rowId: string }
  | { kind: "unlink"; itemId: string; targetId: string; rowId: string }
  | { kind: "retype"; itemId: string; type: string; back?: string; rowId: string }

export interface KeptStep {
  itemId: string
  /** What the run did that stays: "list reading", "made the item". */
  what: string
  why: string
}

export interface UndoPlan {
  rows: number
  steps: UndoStep[]
  kept: KeptStep[]
  /** Field changes that are not structure: counted, not undone. */
  untouched: number
  seeds: string[]
}

/** Every machine run in the ledger, newest first. Rows with no run id group under the writer and the day. */
export function runsOf(all: Record<string, readonly ItemActivityEntry[]>, since?: string): RunSummary[] {
  const runs = new Map<string, RunSummary & { ids: Set<string> }>()
  for (const [itemId, rows] of Object.entries(all)) {
    if (!Array.isArray(rows)) continue
    for (const r of rows) {
      if (!r?.at || (since && r.at < since) || rowActor(r) !== "machine") continue
      const writer = writerOf(r.attribution)
      const runId = r.attribution?.runId || `${writer}@${r.at.slice(0, 10)}`
      let s = runs.get(runId)
      if (!s) runs.set(runId, (s = { runId, writer, first: r.at, last: r.at, rows: 0, items: 0, ids: new Set() }))
      s.rows += 1
      s.ids.add(itemId)
      if (r.at < s.first) s.first = r.at
      if (r.at > s.last) s.last = r.at
    }
  }
  return [...runs.values()].map(({ ids, ...s }) => ({ ...s, items: ids.size })).sort((a, b) => (a.last < b.last ? 1 : a.last > b.last ? -1 : 0))
}

/** Whether a machine row is in the selection. A run id with no stamp matches its `writer@day` group. */
export function inSelect(row: ItemActivityEntry, sel: RunSelect): boolean {
  if (rowActor(row) !== "machine") return false
  const writer = writerOf(row.attribution)
  if (sel.writer && writer !== sel.writer) return false
  if (sel.runId && (row.attribution?.runId || `${writer}@${row.at.slice(0, 10)}`) !== sel.runId) return false
  if (sel.since && row.at < sel.since) return false
  if (sel.until && row.at > sel.until) return false
  return !!(sel.writer || sel.runId || sel.since)
}

const FIELD_KIND = { lists: "list", links: "link", type: "type" } as const

type ItemNow = Pick<Task, "id" | "lists" | "links" | "type">

/** What undoing the selection would do, today. */
export function planUndo(all: Record<string, readonly ItemActivityEntry[]>, items: readonly ItemNow[], sel: RunSelect): UndoPlan {
  const byId = new Map(items.map((i) => [i.id, i]))
  const plan: UndoPlan = { rows: 0, steps: [], kept: [], untouched: 0, seeds: [] }
  const seeds = new Set<string>()
  for (const [itemId, list] of Object.entries(all)) {
    if (!Array.isArray(list)) continue
    const ordered = chronological(list)
    const picked = ordered.filter((r) => inSelect(r, sel))
    if (!picked.length) continue
    const item = byId.get(itemId)
    const pickedIds = new Set(picked.map((r) => r.id))
    const personAfter = (r: ItemActivityEntry, field?: string) =>
      ordered.some((o) => o.at > r.at && !pickedIds.has(o.id) && rowActor(o) === "person" && (!field || o.changes.some((c) => c.field === field)))
    for (const r of picked) {
      plan.rows += 1
      seeds.add(r.id)
      if (r.attribution?.runId) seeds.add(r.attribution.runId)
    }
    const made = picked.find((r) => r.create)
    if (made) {
      seeds.add(itemId)
      if (!item) continue
      if (personAfter(made)) plan.kept.push({ itemId, what: "made the item", why: "you edited it after" })
      else {
        plan.steps.push({ kind: "delete", itemId, rowId: made.id })
        continue
      }
    }
    if (!item) continue
    for (const r of picked) {
      for (const c of r.changes) {
        const kind = FIELD_KIND[c.field as keyof typeof FIELD_KIND]
        if (!kind) {
          plan.untouched += 1
          continue
        }
        for (const target of c.added ?? []) {
          if (personAfter(r, c.field)) {
            plan.kept.push({ itemId, what: `${kind} ${target}`, why: "you changed it after" })
            continue
          }
          if (kind === "list" && (item.lists ?? []).includes(target)) plan.steps.push({ kind: "unlist", itemId, listId: target, rowId: r.id })
          else if (kind === "link" && (item.links ?? []).some((l) => l.targetId === target)) plan.steps.push({ kind: "unlink", itemId, targetId: target, rowId: r.id })
          else if (kind === "type" && item.type === target) plan.steps.push({ kind: "retype", itemId, type: target, ...(c.removed?.[0] ? { back: c.removed[0] } : {}), rowId: r.id })
        }
      }
    }
  }
  plan.seeds = [...seeds]
  return plan
}

/** "Undo 3 filings, 1 link and 2 made items; 1 kept because you changed it after." */
export function undoLine(plan: UndoPlan): string {
  const n = (k: UndoStep["kind"]) => plan.steps.filter((s) => s.kind === k).length
  const parts = [
    [n("unlist"), "filing"],
    [n("unlink"), "link"],
    [n("retype"), "type"],
    [n("delete"), "made item"],
  ]
    .filter(([c]) => (c as number) > 0)
    .map(([c, w]) => `${c} ${w}${c === 1 ? "" : "s"}`)
  const head = parts.length ? `Undo ${parts.join(", ")}` : "Nothing left to undo"
  const kept = plan.kept.length ? `; ${plan.kept.length} kept because you changed ${plan.kept.length === 1 ? "it" : "them"} after` : ""
  return `${head}${kept}.`
}
