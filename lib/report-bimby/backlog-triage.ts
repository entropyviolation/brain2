/**
 * lib/report-bimby/backlog-triage.ts — Suggested accept/reject for a crowded Approve board
 *
 * Heuristics only: nothing writes until you click Apply suggested on the board. `skip` means
 * leave for you (edit time, confirm a pattern, or read the why).
 */
import { looksLikePage } from "@/lib/notes-bimby/read"
import { fieldValue, type Effect, type ReportPlan } from "./types"

export type TriageVerdict = "accept" | "reject" | "skip"

const lower = (s: string) => s.toLowerCase()

function isIdeaDump(text: string): boolean {
  if (looksLikePage(text)) return true
  return /\b(?:more ideas|episode ideas|50 episode)\b/i.test(text)
}

function filingAs(effect: Effect): string {
  return fieldValue(effect, "as").trim().toLowerCase()
}

function wakeFilings(plan: ReportPlan): Effect[] {
  return plan.effects.filter((e) => e.status === "pending" && e.kind === "file" && e.title.startsWith("Tracking · Wake:"))
}

/** One pending effect on one plan message. */
export function triageEffect(effect: Effect, plan: ReportPlan): TriageVerdict {
  if (effect.status !== "pending") return "skip"

  const text = plan.text
  const title = lower(effect.title)

  if (effect.kind === "day-note") return "accept"
  if (effect.kind === "cycle") return "accept"

  if (effect.kind === "habit-cell") {
    if (isIdeaDump(text)) return "reject"
    if (text.trim().split(/\s+/).length > 80 && !/\b(habit|H\d+\b)/i.test(text)) return "reject"
    return "skip"
  }

  if (effect.kind === "timeblock") {
    const guessed = effect.reasoning.some((r) => /\bassumed 2 hours\b/i.test(r))
    const emptyChrome = effect.evidence.some((e) => /no dev visits among 0 pages|Work signs[^:]*: none found/i.test(e))
    if (guessed && emptyChrome) return "reject"
    if (/\bplaylistlab\b/i.test(title) && emptyChrome) return "reject"
    return "skip"
  }

  if (effect.kind === "pattern") return "reject"

  if (effect.kind === "person-note") {
    const note = fieldValue(effect, "note") || text
    if (/\?\s*$/.test(note.trim()) || /\bwhat are they\b/i.test(note)) return "reject"
    return "skip"
  }

  if (effect.kind === "relation" || effect.kind === "consider") return "accept"

  if (effect.kind === "file") {
    if (title.includes("log the rest")) return "accept"
    if (title.startsWith("inbox:") || title.startsWith("notes:")) return "accept"
    if (title.startsWith("brain2:")) return "accept"
    if (title.startsWith("tracking · wake:")) {
      const wakes = wakeFilings(plan)
      if (wakes.length > 1 && /\b\w+ said i woke up at\b/i.test(text)) return "reject"
      if (/\bblack coffee around the time i woke up\b/i.test(text)) return "accept"
      if (wakes.length === 1) return "accept"
      return "skip"
    }
    if (filingAs(effect) === "note" && title.startsWith("tracking ·")) return "accept"
    if (filingAs(effect) === "note" && title.startsWith("notes:")) return "accept"
    if (filingAs(effect) === "item" && /long jacket/i.test(title)) return "accept"
    if (title.includes("wearing: the long jacket")) return "accept"
    if (title.includes("mood: feeling good about how you look")) return "accept"
    if (filingAs(effect) === "todo" && /take off cute furry jacket/i.test(title)) return "reject"
    if (filingAs(effect) === "todo" && /take another addy/i.test(title)) return "accept"
    if (title.startsWith("to do today:") && /feeling low motivation/i.test(title)) return "reject"
  }

  if (effect.kind === "line") {
    if (title.includes("log the rest")) return "accept"
    return "skip"
  }

  if (effect.kind === "item-note") return "accept"

  return "skip"
}

export interface TriageSummary {
  accept: { planId: string; effectId: string }[]
  reject: { planId: string; effectId: string }[]
  skip: number
}

/** Every still-pending effect on Approve plans (not Tidy up). */
export function triageApproveBoard(plans: Record<string, ReportPlan>): TriageSummary {
  const accept: TriageSummary["accept"] = []
  const reject: TriageSummary["reject"] = []
  let skip = 0
  for (const plan of Object.values(plans)) {
    if (plan.tidy) continue
    for (const effect of plan.effects) {
      const verdict = triageEffect(effect, plan)
      if (verdict === "accept") accept.push({ planId: plan.id, effectId: effect.id })
      else if (verdict === "reject") reject.push({ planId: plan.id, effectId: effect.id })
      else if (effect.status === "pending") skip += 1
    }
  }
  return { accept, reject, skip }
}