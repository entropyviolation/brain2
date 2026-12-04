/**
 * lib/report-bimby/compare.ts — A told day held against what was planned for it
 *
 * Pure. In: the steps of the day's intentions from the follow-through ledger (a filed day plan is
 * one of them), the rows of a live day plan that was never filed, and what the person just said they
 * did. Out: plain lines for the reply and the card's trace: what was followed through, what is still
 * not done, and what was done instead. Nothing is judged that the words and records do not show: an
 * unplanned action is "done instead" only when a plan for that day existed before it.
 */

import { overlap } from "@/lib/follow-through/read"
import type { Hedge, Verdict } from "@/lib/follow-through/types"

export interface PlannedStep {
  what: string
  hedge: Hedge
  verdict: Verdict
  /** ISO minute the plan was said. */
  plannedAt: string
  /** What fulfilled it and when, once linked. */
  doneWhat?: string
  doneAt?: string
  displacedBy?: string
}

export interface PlanRow {
  title: string
  doneAt?: string
}

export interface ToldAction {
  what: string
  /** ISO start. */
  at: string
  end?: string
  /** Linked to a step by the follow-through linker. */
  linked: boolean
}

export interface DayComparison {
  followed: string[]
  notYet: string[]
  instead: string[]
  lines: string[]
}

const clock = (iso: string) => {
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
}

const HEDGE_ORDER: Record<Hedge, number> = { must: 0, will: 1, maybe: 2 }

export function compareDay(steps: PlannedStep[], rows: PlanRow[], told: ToldAction[]): DayComparison {
  const followed: string[] = []
  const notYet: string[] = []
  const used = new Set<ToldAction>()
  for (const s of steps) {
    if ((s.verdict === "done" || s.verdict === "late") && s.doneAt) {
      followed.push(`${s.what} (${s.verdict === "late" ? "late, " : ""}${clock(s.doneAt)}${s.doneWhat && s.doneWhat.toLowerCase() !== s.what.toLowerCase() ? `, as "${s.doneWhat}"` : ""})`)
      const hit = told.find((t) => t.what === s.doneWhat && t.at === s.doneAt)
      if (hit) used.add(hit)
    }
  }
  for (const s of [...steps].filter((x) => x.verdict === "open").sort((a, b) => HEDGE_ORDER[a.hedge] - HEDGE_ORDER[b.hedge])) notYet.push(s.hedge === "must" ? `${s.what} (you said you need to)` : s.hedge === "maybe" ? `${s.what} (a maybe)` : s.what)
  const displaced = steps.filter((s) => s.verdict === "displaced").map((s) => `${s.what}${s.displacedBy ? `, displaced by ${s.displacedBy}` : ""}`)

  // Day plan rows that were never filed: matched by their words against what was told.
  for (const r of rows) {
    if (r.doneAt) {
      followed.push(`${r.title} (done ${clock(r.doneAt)})`)
      continue
    }
    const hit = told.find((t) => !used.has(t) && (overlap(r.title, t.what) >= 0.5 || overlap(t.what, r.title) >= 0.5))
    if (hit) {
      used.add(hit)
      followed.push(`${r.title} (${clock(hit.at)}, as "${hit.what}")`)
    } else notYet.push(r.title)
  }

  const planned = steps.length + rows.length > 0
  const firstPlan = steps.map((s) => s.plannedAt).sort()[0]
  const instead = planned
    ? told.filter((t) => !t.linked && !used.has(t) && (!firstPlan || t.at >= firstPlan || rows.length > 0)).map((t) => `${t.what} ${clock(t.at)}${t.end ? `–${clock(t.end)}` : ""}`)
    : []

  const lines: string[] = []
  if (!planned) lines.push("No plan or intention for today is on file, so there is nothing to hold this against. Tell BIM a plan for the day and the next report is compared with it.")
  else {
    lines.push(`Against your plan for today (${steps.length + rows.length} thing${steps.length + rows.length === 1 ? "" : "s"}):`)
    lines.push(followed.length ? `Followed through: ${followed.join("; ")}.` : "Followed through: nothing yet.")
    if (notYet.length) lines.push(`Not done yet: ${notYet.join("; ")}.`)
    if (displaced.length) lines.push(`Displaced earlier: ${displaced.join("; ")}.`)
    if (instead.length) lines.push(`Not in the plan: ${instead.join("; ")}.`)
  }
  return { followed, notYet, instead, lines }
}
