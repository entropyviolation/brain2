/**
 * lib/plan-paste-bimby/run.ts — When a message is a pasted plan, and what the BIMBY says back
 *
 * Pure. The Operation BIMBY tab calls `readPastedPlan` before its own reading.
 * A pasted plan gets a card, never a write: filing waits for the File key.
 */

import { readPlan, type PlanBreakdown, type PlanItemKind } from "./extract"

/** Long and many lines: a document, not a chat line. */
export function looksLikePlanPaste(text: string): boolean {
  const lines = text.split(/\r?\n/).filter((l) => l.trim())
  return (text.length >= 600 && lines.length >= 8) || (text.length >= 2500 && lines.length >= 3)
}

export const KIND_LABEL: Record<PlanItemKind, string> = {
  brief: "Brief",
  phase: "Phases",
  step: "Steps",
  todo: "To-dos",
  check: "Repeating checks",
  deadline: "Deadlines",
  part: "Parts",
  rule: "Rules and decisions",
  note: "Notes",
}

/** The card's order. Steps are drawn under their phase. */
export const KIND_ORDER: PlanItemKind[] = ["brief", "phase", "deadline", "todo", "check", "part", "rule", "note"]

export function planSummary(plan: PlanBreakdown): string {
  const n = (k: PlanItemKind) => plan.items.filter((i) => i.kind === k).length
  const bits = [
    n("phase") ? `${n("phase")} phases with ${n("step")} dated steps` : "",
    n("deadline") ? `${n("deadline")} deadlines` : "",
    n("todo") ? `${n("todo")} to-dos` : "",
    n("check") ? `${n("check")} repeating checks` : "",
    n("part") ? `${n("part")} parts` : "",
    n("rule") ? `${n("rule")} rules` : "",
    n("note") ? `${n("note")} section notes` : "",
  ].filter(Boolean)
  const head = plan.title ? `I read “${plan.title}”${plan.author ? ` by ${plan.author}` : ""}${plan.day ? `, dated ${plan.day}` : ""}.` : "I read your plan."
  return `${head} ${bits.length ? `It breaks into ${bits.join(", ")}.` : "I found nothing to file in it."} Nothing is filed yet. Untick what you do not want, then File.`
}

/** The plan, or null when the message is not a pasted document. */
export function readPastedPlan(said: string, now = new Date()): PlanBreakdown | null {
  if (!looksLikePlanPaste(said)) return null
  const plan = readPlan(said, now)
  const real = plan.items.filter((i) => i.kind !== "note" && i.kind !== "brief").length
  return real >= 3 ? plan : null
}
