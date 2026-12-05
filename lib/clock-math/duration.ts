/**
 * lib/clock-math/duration.ts — "How long will X take?" answered from the item (pure)
 *
 * The question names a thing in the vault: "how long will the laundry take?", "how many minutes will Foxtide
 * rebuild take?", "how much time do I need for cleaning the kitchen?". The item is matched by its words
 * (`matchTask`), then the time comes from, in order:
 *   1. the item's typed estimate (`estimatedDuration`, or its three-point `pertEstimate`);
 *   2. what the same title, or items of the same type, usually take you (`usualDurationMinutes`).
 * A matched item with no estimate gets an honest "no time yet", never a guess. With no item named, null: the line
 * goes on to the other lanes.
 */

import { matchTask } from "@/lib/dump-bimby/match"
import { usualDurationMinutes } from "@/lib/estimated-values"
import { itemTitle } from "@/lib/item-utils"
import type { Task } from "@/lib/types"
import { formatSpan } from "@/lib/ingest/bim-facts"

const MIN = 60_000

export interface DurationAsk {
  /** The thing whose time is asked. */
  subject: string
}

export interface DurationAnswer {
  text: string
  route: string
  /** Minutes the answer gives, null when the item has no time yet. */
  minutes: number | null
  /** The item the answer is about. */
  taskId: string
}

const Q = "how (?:long|much time|many (?:minutes?|mins?|hours?|hrs?))"
const AUX = "(?:will|would|does|do|should|might|could|is)"
const HEDGE = "(?:usually |normally |typically |on average )?"

function clean(text: string): string {
  return text
    .trim()
    .replace(/^(?:hey|hi|ok|okay|so|um+|bim)[,!\s]+(?:bim[,!\s]+)?/i, "")
    .replace(/^(?:do you know|can you tell me|can you say|tell me|i'?m wondering|wondering|quick question[:,]?)\s+/i, "")
    .split("?")[0]!
    .replace(/\s+/g, " ")
    .replace(/\b(?:please|pls)$/i, "")
    .replace(/[,.;!\s]+$/, "")
    .trim()
}

function subjectOf(text: string): string {
  return text
    .replace(/^(?:it|that|this) (?:take|last)\b/i, "")
    .replace(/^(?:me|us) to\s+/i, "")
    .replace(/^to\s+/i, "")
    .replace(/\b(?:for me|for us)$/i, "")
    .replace(/\s+/g, " ")
    .trim()
}

/** The question, or null when the line does not ask how long something takes. */
export function parseDurationAsk(text: string): DurationAsk | null {
  const t = clean(text)
  if (!t || t.length > 200) return null
  let m = new RegExp(`^${Q} ${AUX} (?:it|that|this) ${HEDGE}take(?: (?:me|us))?(?: to)? (.+)$`, "i").exec(t)
  if (!m) m = new RegExp(`^${Q} ${AUX} ${HEDGE}(.+?) (?:take|last)$`, "i").exec(t)
  if (!m) m = new RegExp(`^${Q} (?:should|do|does|will|would) (?:i|we) ${HEDGE}(?:need|budget|plan|set aside)(?: for| to)? (.+)$`, "i").exec(t)
  if (!m) return null
  const subject = subjectOf(m[m.length - 1]!)
  if (!subject || /^(?:it|that|this|me|us)$/i.test(subject)) return null
  return { subject }
}

function estimateMinutes(task: Task): { minutes: number; kind: "typed" | "pert"; rough: boolean } | null {
  const pert = task.pertEstimate
  if (pert) {
    const minutes = Math.round((pert.optimistic + 4 * pert.likely + pert.pessimistic) / 6)
    if (minutes > 0) return { minutes, kind: "pert", rough: false }
  }
  const typed = task.estimatedDuration
  if (typeof typed === "number" && Number.isFinite(typed) && typed > 0) {
    return { minutes: Math.round(typed), kind: "typed", rough: !!task.timeRough }
  }
  return null
}

/** The answer to "how long will X take?", from the item's own estimate and history. */
export function answerDuration(text: string, tasks: readonly Task[]): DurationAnswer | null {
  const ask = parseDurationAsk(text)
  if (!ask) return null
  // Several items can share a title (a chore done before, and today's). One candidate per title, open first, so
  // the history behind that title is not read as two items tied for the same name.
  const byTitle = new Map<string, Task>()
  for (const t of tasks) {
    const key = itemTitle(t).replace(/\s+/g, " ").trim().toLowerCase()
    if (!key) continue
    const seen = byTitle.get(key)
    if (!seen || (seen.completed && !t.completed)) byTitle.set(key, t)
  }
  const named = matchTask(ask.subject, [...byTitle.values()].map((t) => ({ id: t.id, name: itemTitle(t) })))
  if (!named) return null
  const task = byTitle.get(named.name.replace(/\s+/g, " ").trim().toLowerCase())
  if (!task) return null
  const name = itemTitle(task)
  const estimate = estimateMinutes(task)
  if (estimate) {
    const source = estimate.kind === "pert" ? "the three-point estimate" : estimate.rough ? "the rough estimate" : "the estimate"
    return { text: `About ${formatSpan(estimate.minutes * MIN)}: ${source} on ${name}.`, route: "TIME · estimate · code", minutes: estimate.minutes, taskId: task.id }
  }
  const usual = usualDurationMinutes([...tasks], task)
  if (usual) {
    const n = usual.sampleCount
    const source = usual.match === "title" ? `your usual on ${name}` : `your usual on items like ${name}`
    return {
      text: `About ${formatSpan(usual.minutes * MIN)}: ${source} (${n} session${n === 1 ? "" : "s"}).`,
      route: "TIME · history · code",
      minutes: usual.minutes,
      taskId: task.id,
    }
  }
  return { text: `${name} has no time estimate yet.`, route: "TIME · none · code", minutes: null, taskId: task.id }
}
