/**
 * lib/item-expert-bimby/stall.ts — What is holding an item up, as plain facts
 *
 * Pure. "What's taking so long?" and "what's stopping me?" are answered from
 * these lines: how long it has been open, when it was last worked on, how often
 * it was pushed, what it still waits on, the blockers written in sitting
 * reviews and period reviews, pause reasons, resistance, and time worked
 * against the estimate. Each line is a measured fact, never a guess at why;
 * the model reads them and the person decides.
 */

import { itemTitle } from "@/lib/item-utils"
import type { Subtask, Task } from "@/lib/types"

export interface StallSources {
  /** Other items, to tell open needs from done ones. */
  tasks: readonly Task[]
  now: Date
  /** "Why was it blocked" answers from period reviews, newest first. */
  blockedReasons?: readonly { when: string; text: string }[]
  /** The newest file change in a watched folder, when one is watched. */
  folderChange?: { path: string; at: Date } | null
}

const DAY = 86_400_000

const daysAgo = (then: Date | string | undefined, now: Date): number | null => {
  if (!then) return null
  const t = (then instanceof Date ? then : new Date(then)).getTime()
  return Number.isNaN(t) ? null : Math.max(0, Math.floor((now.getTime() - t) / DAY))
}

const ago = (n: number) => (n === 0 ? "today" : n === 1 ? "yesterday" : `${n} days ago`)

const mins = (n: number) => (n >= 60 ? `${Math.floor(n / 60)}h${n % 60 ? ` ${n % 60}m` : ""}` : `${n} min`)

function flat(steps: readonly Subtask[] | undefined, out: Subtask[] = []): Subtask[] {
  for (const s of steps ?? []) {
    out.push(s)
    flat(s.subtasks, out)
  }
  return out
}

/** Holdup lines, most telling first. Empty for a finished item with nothing to say. */
export function stallFacts(item: Task, src: StallSources): { label: string; text: string }[] {
  const out: { label: string; text: string }[] = []
  const add = (label: string, text: string) => text && out.push({ label, text })
  const now = src.now
  const byId = new Map(src.tasks.map((t) => [t.id, t]))
  const openName = (id: string) => {
    const t = byId.get(id)
    return t && !t.completed ? `"${itemTitle(t) || "untitled"}"` : ""
  }

  if (item.completed) {
    const took = daysAgo(item.createdAt, item.completedDate ? new Date(item.completedDate) : now)
    if (took !== null) add("Open for", `finished after ${took} day${took === 1 ? "" : "s"} open`)
    return out
  }

  const age = daysAgo(item.createdAt, now)
  if (age !== null) add("Open for", `open ${age} day${age === 1 ? "" : "s"} (created ${ago(age)})`)

  // Work: when last, how much, against the estimate.
  const logs = [...(item.timeLogs ?? [])].sort((a, b) => `${b.date} ${b.startTime ?? ""}`.localeCompare(`${a.date} ${a.startTime ?? ""}`))
  const worked = logs.reduce((n, l) => n + (l.durationMinutes || 0), 0)
  if (logs.length) {
    const last = daysAgo(`${logs[0]!.date}T12:00:00`, now)
    add("Last worked", `last sitting ${last === null ? logs[0]!.date : ago(last)} (${logs[0]!.date}); ${mins(worked)} over ${logs.length} sitting${logs.length === 1 ? "" : "s"}`)
  } else add("Last worked", "no sitting has been logged on it")
  if (item.estimatedDuration && worked > 0) {
    const pct = Math.round((worked / item.estimatedDuration) * 100)
    add("Against estimate", `${mins(worked)} worked of a ${mins(item.estimatedDuration)} estimate (${pct}%)`)
  }
  if ((item.estimateLog?.length ?? 0) > 1) add("Estimate grew", `the estimate changed ${item.estimateLog!.length - 1} time${item.estimateLog!.length === 2 ? "" : "s"}`)

  // Steps: how many are left and when one last got done.
  const steps = flat(item.subtasks)
  if (steps.length) {
    const open = steps.filter((s) => !s.completed)
    const leaves = open.filter((s) => !(s.subtasks ?? []).some((c) => !c.completed))
    const lastDone = steps
      .map((s) => (s.completedAt ? new Date(s.completedAt).getTime() : 0))
      .reduce((a, b) => Math.max(a, b), 0)
    add("Steps left", `${open.length} of ${steps.length} steps open${leaves.length ? `: ${leaves.slice(0, 8).map((s) => s.description).join("; ")}` : ""}`)
    if (lastDone) add("Last step done", ago(daysAgo(new Date(lastDone), now) ?? 0))
    else if (steps.some((s) => s.completed)) add("Last step done", "steps were ticked without a date")
    else add("Last step done", "no step has been ticked yet")
    const waiting = open.flatMap((s) => [...(s.awaitIds ?? []), ...(s.needsTaskIds ?? [])].map(openName).filter(Boolean).map((n) => `"${s.description}" waits on ${n}`))
    if (waiting.length) add("Steps waiting", waiting.slice(0, 6).join("; "))
  } else add("Steps left", "no steps are written down, so the next action may not be clear")

  // Needs that are still open.
  const needs = [...(item.dependencies ?? []), ...(item.awaitIds ?? [])].map(openName).filter(Boolean)
  if (needs.length) add("Waits on", `still open: ${[...new Set(needs)].join(", ")}`)

  // Pushes and misses.
  const pushes = (item.daysPushed ?? 0) + (item.weeksPushed ?? 0) + (item.monthsPushed ?? 0)
  if (pushes) add("Pushed", `pushed ${pushes} time${pushes === 1 ? "" : "s"}`)
  if (item.missReason) add("Missed", `missed${item.missedAt ? ` ${new Date(item.missedAt).toISOString().slice(0, 10)}` : ""}: ${item.missReason}`)
  if (item.deadline) {
    const d = new Date(item.deadline)
    if (!Number.isNaN(d.getTime())) add("Deadline", d.getTime() < now.getTime() ? `deadline passed ${ago(daysAgo(d, now) ?? 0)}` : `deadline in ${Math.ceil((d.getTime() - now.getTime()) / DAY)} days`)
  }

  // What the person said got in the way.
  const blockers = logs.map((l) => l.sessionReview?.blocker?.trim()).filter(Boolean) as string[]
  if (blockers.length) add("Sitting blockers", blockers.slice(0, 5).join("; "))
  const pauses = logs.flatMap((l) => (l.pauseSpans ?? []).map((p) => p.reason)).filter(Boolean)
  if (pauses.length) add("Paused for", [...new Set(pauses)].slice(0, 6).join("; "))
  if (src.blockedReasons?.length) add("Review blockers", src.blockedReasons.slice(0, 5).map((b) => `${b.when}: ${b.text}`).join("; "))
  const resist = [...(item.resistanceReadings ?? [])].sort((a, b) => b.at.localeCompare(a.at))
  if (resist.length) add("Resistance", `latest ${resist[0]!.value}${resist.length > 1 ? ` (was ${resist[resist.length - 1]!.value} at first)` : ""}`)

  // Files: the folder this item is worked in.
  if (src.folderChange) add("Files last changed", `${ago(daysAgo(src.folderChange.at, now) ?? 0)} in ${src.folderChange.path}`)

  // Notes and edits: the last time anything was said or changed.
  const lastNote = [...(item.noteLog ?? [])].map((n) => n.date).sort().at(-1)
  if (lastNote) add("Last note", ago(daysAgo(`${lastNote}T12:00:00`, now) ?? 0))
  return out
}
