/**
 * lib/filing-bimby/card.ts — One line's filings as one card (pure)
 *
 * Tracking and Inbox filings are `line` effects (an executor command, editable). Items and Lists filings are
 * `file` effects (`apply.ts`). A habit is a `habit-cell` effect (the Recap BIMBY's writer). Titles start with the
 * lane, so the card reads by lane: "Tracking · Wake: about 1:15–1:30 PM (inferred)".
 */

import type { Effect, EffectField, ReportPlan } from "@/lib/report-bimby/types"
import type { Filing } from "./types"

const LANE: Record<Filing["lane"], string> = { tracking: "Tracking", ops: "Operations", plan: "Plan", items: "Items", lists: "Lists", inbox: "Inbox" }
const ORDER: Filing["lane"][] = ["tracking", "ops", "plan", "items", "lists", "inbox"]

function fieldsOf(f: Filing): EffectField[] {
  if (f.line) return [{ key: "line", label: "Line BIM files", type: "text", value: f.line }]
  if (f.habit) return [
    { key: "day", label: "Day", type: "text", value: f.habit.day },
    { key: "done", label: "Done", type: "select", value: "yes", options: ["yes", "no"] },
    { key: "amount", label: "Amount", type: "number", value: "1" },
    { key: "name", label: "Habit", type: "text", value: f.habit.name },
  ]
  const s = f.file!
  if (s.as === "block") return [
    { key: "as", label: "As", type: "select", value: "block", options: ["block"] },
    { key: "view", label: "View", type: "text", value: s.view ?? "" },
    { key: "title", label: "Pen", type: "text", value: s.title },
    { key: "due", label: "Day (YYYY-MM-DD)", type: "text", value: s.due ?? "" },
    { key: "from", label: "From (HH:mm)", type: "text", value: s.from ?? "" },
    { key: "to", label: "To (HH:mm)", type: "text", value: s.to ?? "" },
  ]
  if (s.as === "work") return [
    { key: "as", label: "As", type: "select", value: "work", options: ["work"] },
    { key: "title", label: "Operation", type: "text", value: s.title },
    { key: "due", label: "Day (YYYY-MM-DD)", type: "text", value: s.due ?? "" },
    { key: "from", label: "From (HH:mm)", type: "text", value: s.from ?? "" },
    { key: "to", label: "To (HH:mm, empty = still going)", type: "text", value: s.to ?? "" },
    { key: "view", label: "Activity pen", type: "text", value: s.view ?? "" },
  ]
  if (s.as === "plan") return [
    { key: "as", label: "As", type: "select", value: "plan", options: ["plan"] },
    { key: "title", label: "Title", type: "text", value: s.title },
    { key: "due", label: "Day (YYYY-MM-DD)", type: "text", value: s.due ?? "" },
    { key: "from", label: "From (HH:mm)", type: "text", value: s.from ?? "" },
    { key: "to", label: "To (HH:mm)", type: "text", value: s.to ?? "" },
    { key: "under", label: "To Do", type: "text", value: s.under ?? "" },
    { key: "links", label: "Operation", type: "text", value: (s.links ?? []).join(" · ") },
    { key: "note", label: "Note", type: "text", value: s.note ?? "" },
  ]
  if (s.as === "status") return [
    { key: "as", label: "As", type: "select", value: "status", options: ["status"] },
    { key: "title", label: "Operation", type: "text", value: s.title },
    { key: "note", label: "Status", type: "text", value: s.note ?? "" },
  ]
  return [
    { key: "as", label: "As", type: "select", value: s.as, options: ["todo", "item", "note", "event", "close"] },
    { key: "title", label: "Title", type: "text", value: s.title },
    { key: "due", label: "Day (YYYY-MM-DD)", type: "text", value: s.due ?? "" },
    { key: "list", label: "List", type: "text", value: s.list ?? "" },
    { key: "under", label: "Under", type: "text", value: s.under ?? "" },
    { key: "links", label: "Links (· between)", type: "text", value: (s.links ?? []).join(" · ") },
    { key: "note", label: "Note", type: "text", value: s.note ?? "" },
    { key: "priority", label: "Priority", type: "select", value: s.priority ? "yes" : "no", options: ["yes", "no"] },
  ]
}

export function filingPlan(text: string, now: Date, filings: Filing[], trace: string[]): ReportPlan {
  const id = `filing_${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 5)}`
  const sorted = [...filings].sort((a, b) => ORDER.indexOf(a.lane) - ORDER.indexOf(b.lane))
  const effects: Effect[] = sorted.map((f, i) => ({
    id: `${id}-${i}`,
    kind: f.line ? "line" : f.habit ? "habit-cell" : "file",
    title: `${LANE[f.lane]} · ${f.title}`,
    reasoning: [f.why, ...(f.back ? [`Goes back to an earlier line: ${f.back}.`] : [])],
    evidence: [`“${f.source}”`],
    fields: fieldsOf(f),
    status: "pending",
    ...(f.habit ? { ref: f.habit.id } : {}),
  }))
  return { id, text, at: now.toISOString(), trace, effects }
}

/** "Tracking 5 · Items 4 · Lists 2". */
export function laneCount(filings: Filing[]): string {
  return ORDER.map((l) => [l, filings.filter((f) => f.lane === l).length] as const)
    .filter(([, n]) => n)
    .map(([l, n]) => `${LANE[l]} ${n}`)
    .join(" · ")
}
