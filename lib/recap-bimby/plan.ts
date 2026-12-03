/**
 * lib/recap-bimby/plan.ts — Checked ops as a Report card
 *
 * Each op becomes one `Effect` on a `ReportPlan`, drawn by the Report card (`components/Bim/report-card.tsx`)
 * with editable fields and Accept / Reject. Nothing is written here. The row's present state is the
 * evidence, so the card says what changes from what. Pure.
 */

import { clock } from "@/lib/day-log-bimby/gather"
import type { Evidence } from "@/lib/day-log-bimby/types"
import type { Effect, ReportPlan } from "@/lib/report-bimby/types"
import { rowOf } from "./read"
import type { Recap, RecapHabit, RecapOp, RecapTodo } from "./types"

let seq = 0
const eid = () => `rcp_${Date.now().toString(36)}_${(seq++).toString(36)}`

/** A select's options always hold its value, so what it shows is what Accept writes. */
const withValue = (options: string[] | undefined, value: string): string[] => (options?.includes(value) ? options : [value, ...(options ?? [])])
const said = (op: RecapOp) => `You said: “${op.words}”.`
const rowText = (e: Evidence) => `E${e.n} ${e.startMin !== null ? `${clock(e.startMin)}${e.endMin !== undefined ? `–${clock(e.endMin)}` : ""} ` : ""}${e.what}`

function effectOf(r: Recap, op: RecapOp): Effect | null {
  const base = { id: eid(), status: "pending" as const }
  const dayNote = (words: string, date = r.date, why?: string): Effect => ({
    ...base,
    kind: "day-note",
    title: `Keep on the ${date} Day Log: ${words.length > 60 ? `${words.slice(0, 60)}…` : words}`,
    reasoning: [why ?? "No row, habit or To Do in the recap matches these words, so they are kept word for word on that day's Day Log, which rebuilds with them."],
    evidence: [],
    fields: [
      { key: "date", label: "Day", type: "text", value: date },
      { key: "text", label: "Words", type: "text", value: words },
    ],
  })
  if (op.op === "note") return dayNote(op.words, op.date, op.why)
  if (op.op === "supply") {
    return {
      ...base,
      kind: "inventory",
      title: `Supply · ${op.what} +${op.delta}`,
      reasoning: [said(op), op.assumed ? `You picked it up and didn't say how many. A refill is +${op.delta}. Change Add if this bottle was a different count. Leave Count blank: Accept adds to what Inventory holds now.` : `The refill adds ${op.delta}. Leave Count blank and Accept adds that to Inventory. A Count, if you set one, is the new total instead.`],
      evidence: [],
      fields: [
        { key: "name", label: "Item", type: "text", value: op.what },
        { key: "delta", label: "Add", type: "number", value: String(op.delta) },
        { key: "qty", label: "Count", type: "number", value: "" },
      ],
    }
  }
  if (op.op === "intake") {
    const when = op.minute !== undefined ? clock(op.minute) : "unknown"
    const titled = op.count ? `${op.count} ${op.what}` : op.what
    const why = op.placed
      ? op.placed
      : op.minute !== undefined
        ? `The time is ${when}, from the stop that matches. Change it if that wasn't it.`
        : "No clock was said, so it is logged on that day with the time unknown. A time typed here, like 15:30, is used instead."
    return {
      ...base,
      kind: "intake",
      title: `Intake · ${titled}${op.minute !== undefined ? ` at ${when}` : " (time unknown)"}`,
      reasoning: [said(op), ...(op.assumed && op.count ? [`You didn't say how many. The card says ${op.count}. Change Count if the dose was different.`] : []), why],
      evidence: [],
      fields: [
        { key: "date", label: "Day", type: "text", value: r.date },
        { key: "what", label: "What", type: "text", value: op.what },
        ...(op.class === "drug" ? [{ key: "count", label: "Count", type: "number" as const, value: op.count ? String(op.count) : "" }] : []),
        { key: "class", label: "Class", type: "select", value: op.class, options: ["food", "drink", "drug"] },
        { key: "time", label: "Time", type: "text", value: when },
      ],
    }
  }
  if (op.op === "add") {
    const view = r.scopes.find((s) => s.name === op.view)
    return {
      ...base,
      kind: "entry-add",
      title: `Add ${op.view} · ${op.pen} ${clock(op.startMin)}–${clock(op.endMin)}`,
      reasoning: [said(op), `Nothing on ${op.view} covers it in the recap, so a new block is proposed on the pen named ${op.pen}.`],
      evidence: [],
      fields: [
        { key: "date", label: "Day", type: "text", value: r.date },
        { key: "view", label: "View", type: "select", value: op.view, options: r.scopes.filter((s) => s.pens.length).map((s) => s.name) },
        { key: "pen", label: "Pen", type: view ? "select" : "text", value: op.pen, ...(view ? { options: view.pens.map((p) => p.name) } : {}) },
        { key: "start", label: "Start", type: "text", value: clock(op.startMin) },
        { key: "end", label: "End", type: "text", value: clock(op.endMin) },
        { key: "note", label: "Note", type: "text", value: op.words },
      ],
    }
  }
  const row = rowOf(r, op.ref)
  if (!row) return null
  if (op.op === "habit") {
    const h = row as RecapHabit
    const goal = h.kind === "goal"
    return {
      ...base,
      kind: "habit-cell",
      ref: h.id,
      title: `${h.ref} ${h.name}: ${h.met ? "done" : "not done"} → ${op.done ? "done" : "not done"}${goal && op.done ? ` (${op.value ?? h.goal ?? ""}${h.unit ? ` ${h.unit}` : ""})` : ""}`,
      reasoning: [said(op), `The cell for ${r.date} is written through the Habits BIMBY's writer, so the Done list and points follow.`, ...(goal && op.done && op.value === undefined ? [`No amount was said, so the goal (${h.goal ?? "?"}) is used. Change it here.`] : [])],
      evidence: [`Now: ${h.met ? "done" : h.missed ? "missed" : "not done"}${h.value !== undefined ? `, ${h.value}${h.goal ? `/${h.goal}` : ""}` : ""}`],
      fields: [
        { key: "day", label: "Day", type: "text", value: r.date },
        { key: "done", label: "Done", type: "select", value: op.done ? "yes" : "no", options: ["yes", "no"] },
        ...(goal ? [{ key: "amount", label: `Amount${h.unit ? ` (${h.unit})` : ""}`, type: "number" as const, value: String(op.value ?? h.goal ?? "") }] : []),
        { key: "name", label: "Habit", type: "text", value: h.name },
      ],
    }
  }
  if (op.op === "todo") {
    const t = row as RecapTodo
    const at = op.atMin ?? (t.doneAt ? new Date(t.doneAt).getHours() * 60 + new Date(t.doneAt).getMinutes() : 12 * 60)
    return {
      ...base,
      kind: "todo-done",
      ref: t.id,
      title: `${t.ref} ${t.title}: ${t.done ? "finished" : "open"} → ${op.done ? `finished ${clock(at)}` : "open"}`,
      reasoning: [said(op), ...(op.done && op.atMin === undefined ? ["No time was said, so noon is used. Change it here."] : [])],
      evidence: [`Now: ${t.done ? `finished${t.doneAt ? ` ${t.doneAt.slice(0, 16).replace("T", " ")}` : ""}` : "open"}`],
      fields: [
        { key: "done", label: "Finished", type: "select", value: op.done ? "yes" : "no", options: ["yes", "no"] },
        { key: "at", label: "When", type: "datetime", value: `${r.date}T${clock(at)}` },
      ],
    }
  }
  const e = row as Evidence
  if (!e.entryId) return dayNote(op.words)
  const scope = r.scopes.find((s) => s.id === e.scopeId)
  // The row's own pen, read back from the view: the longest pen name its words start with. A select whose value
  // is not one of its options shows the first option, and an accept would then write a pen nobody chose.
  const pen = scope?.pens.filter((p) => e.what.toLowerCase().startsWith(p.name.toLowerCase())).sort((a, b) => b.name.length - a.name.length)[0]?.name ?? e.what.split(" · ")[0]!.replace(/\s*\(.*\)$/, "")
  const common = { ...base, ref: e.entryId, evidence: [`Now: ${rowText(e)}${e.machine ? " (recorded by a machine)" : ""}${e.estimated ? " (time guessed)" : ""}`] }
  if (op.op === "delete")
    return { ...common, kind: "entry-delete", title: `Remove ${rowText(e)}`, reasoning: [said(op), ...(e.machine ? ["A phone or Mac sync wrote this row; a later sync may write it again."] : [])], fields: [{ key: "date", label: "Day", type: "text", value: r.date }] }
  if (op.op === "relabel")
    return {
      ...common,
      kind: "entry-edit",
      title: `E${e.n} ${pen} → ${op.pen}`,
      reasoning: [said(op), `Same time, pen changed on ${scope?.name ?? "its view"}.`],
      fields: [
        { key: "date", label: "Day", type: "text", value: r.date },
        { key: "pen", label: "Pen", type: "select", value: op.pen, options: withValue(scope?.pens.map((p) => p.name), op.pen) },
        { key: "start", label: "Start", type: "text", value: e.startMin !== null ? clock(e.startMin) : "" },
        { key: "end", label: "End", type: "text", value: e.endMin !== undefined ? clock(e.endMin) : "" },
      ],
    }
  const newPen = op.pen ?? pen
  const start = op.startMin ?? e.startMin ?? 0
  const end = op.endMin ?? (op.startMin !== undefined && e.endMin !== undefined && e.startMin !== null ? op.startMin + (e.endMin - e.startMin) : e.endMin ?? start)
  return {
    ...common,
    kind: "entry-edit",
    title: `E${e.n} ${pen}${newPen !== pen ? ` → ${newPen}` : ""}: ${e.startMin !== null ? clock(e.startMin) : "?"}${e.endMin !== undefined ? `–${clock(e.endMin)}` : ""} → ${clock(start)}${end !== start ? `–${clock(end)}` : ""}`,
    reasoning: [said(op), ...(op.endMin === undefined && op.startMin !== undefined && e.endMin !== undefined ? ["Only a start was said, so the block keeps its length."] : []), ...(op.startMin === undefined ? ["Only an end was said, so the start stays."] : [])],
    fields: [
      { key: "date", label: "Day", type: "text", value: r.date },
      { key: "pen", label: "Pen", type: "select", value: newPen, options: withValue(scope?.pens.map((p) => p.name), newPen) },
      { key: "start", label: "Start", type: "text", value: clock(start) },
      { key: "end", label: "End", type: "text", value: clock(end) },
    ],
  }
}

/** The card for one correction. Null when no op made an effect. */
/**
 * Changes to the same row are one card: a relabel and a new time on E12 would otherwise be two edits, and the
 * second, accepted after the first, would write the old pen back. Later words win; a removal wins over an edit.
 */
export function mergeOps(ops: RecapOp[]): RecapOp[] {
  const out: RecapOp[] = []
  const edits = new Map<string, number>()
  for (const op of ops) {
    if (op.op !== "move" && op.op !== "relabel" && op.op !== "delete") {
      out.push(op)
      continue
    }
    const at = edits.get(op.ref)
    if (at === undefined) {
      edits.set(op.ref, out.length)
      out.push(op)
      continue
    }
    const was = out[at]!
    if (was.op === "delete" || op.op === "delete") {
      out[at] = op.op === "delete" ? op : was
      continue
    }
    const words = was.words === op.words ? op.words : `${was.words} · ${op.words}`
    const pen = op.op === "relabel" ? op.pen : was.op === "relabel" ? was.pen : undefined
    const times = { ...(was.op === "move" ? { startMin: was.startMin, endMin: was.endMin } : {}), ...(op.op === "move" ? Object.fromEntries(Object.entries({ startMin: op.startMin, endMin: op.endMin }).filter(([, v]) => v !== undefined)) : {}) }
    out[at] = { op: "move", ref: op.ref, ...times, ...(pen ? { pen } : {}), words } as RecapOp
  }
  return out
}

export function planOf(r: Recap, text: string, ops: RecapOp[], by: string, now: Date): ReportPlan | null {
  const effects = mergeOps(ops).map((op) => effectOf(r, op)).filter((e): e is Effect => !!e)
  if (!effects.length) return null
  return {
    id: `recap_${now.getTime().toString(36)}`,
    text,
    at: now.toISOString(),
    trace: [`Read against the ${r.date} recap (${r.evidence.length} rows, ${r.habits.length} habits, ${r.todos.length} To Dos) by ${by}.`, ...ops.map((o) => `${o.op}${"ref" in o ? ` ${o.ref}` : ""}: “${o.words}”`)],
    effects,
  }
}
