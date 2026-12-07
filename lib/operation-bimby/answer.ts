/**
 * lib/operation-bimby/answer.ts — Answers code can give exactly
 *
 * Pure. "What phase am I on", "what's left", "how much time", and a status
 * read straight from the operation. The model is not asked for these: the
 * numbers are counted, not guessed. Each answer names the refs it used.
 */

import { hours, type OpPart, type OpWorld } from "./world"
import type { QuestionKind } from "./read"

export interface CodeAnswer {
  text: string
  cites: string[]
}

const openFor = (w: OpWorld, p: OpPart) => w.todos.filter((t) => !t.done && (t.partId === p.id || t.part === p.title))

/** Where each part is, by its stages: "Disc: reached mockup, next clean." */
function partLines(w: OpWorld): string[] {
  return w.parts
    .filter((p) => p.stages.length)
    .map((p) => {
      const open = openFor(w, p)
      const next = p.stages.find((s) => open.some((t) => t.stage?.toLowerCase() === s.toLowerCase()))
      const reached = p.current || "nothing yet"
      return `${p.title}: reached ${reached}${next ? `, next ${next}` : open.length ? "" : ", all stages done"}.`
    })
}

/** The stage most parts are on: the shared "phase" when an operation runs on part stages. */
function commonStage(w: OpWorld): { stage: string; after: string[] } | null {
  const staged = w.parts.filter((p) => p.stages.length)
  if (!staged.length) return null
  const order = staged.reduce((a, p) => (p.stages.length > a.length ? p.stages : a), [] as string[])
  const counts = new Map<string, number>()
  for (const p of staged) {
    const next = p.stages.find((s) => openFor(w, p).some((t) => t.stage?.toLowerCase() === s.toLowerCase()))
    if (next) counts.set(next.toLowerCase(), (counts.get(next.toLowerCase()) ?? 0) + 1)
  }
  if (!counts.size) return null
  // The earliest stage some part still needs is where the operation is.
  const at = order.findIndex((s) => counts.has(s.toLowerCase()))
  if (at < 0) return null
  return { stage: order[at]!, after: order.slice(at + 1) }
}

export function phaseAnswer(w: OpWorld): CodeAnswer {
  if (w.phases.length) {
    const cur = w.phases.find((p) => p.state === "current")
    const upcoming = w.phases.filter((p) => p.state === "upcoming")
    const done = w.phases.filter((p) => p.state === "done")
    if (!cur) return { text: `All ${w.phases.length} phases are done: ${w.phases.map((p) => p.title).join(", ")}.`, cites: w.phases.map((p) => p.ref) }
    const n = w.phases.indexOf(cur) + 1
    const open = cur.steps.filter((s) => !s.done)
    const lines = [
      `You are on phase ${n} of ${w.phases.length}: ${cur.title}.${cur.steps.length ? ` ${cur.steps.length - open.length} of ${cur.steps.length} steps done${open.length ? `; open: ${open.map((s) => s.title).join(", ")}` : ""}.` : ""}`,
      upcoming.length ? `Up next: ${upcoming.map((p, i) => `${n + i + 1}. ${p.title}`).join(", ")}.` : "It is the last phase.",
    ]
    if (done.length) lines.push(`Done: ${done.map((p) => p.title).join(", ")}.`)
    return { text: lines.join("\n"), cites: [cur.ref, ...upcoming.map((p) => p.ref)] }
  }
  const common = commonStage(w)
  if (common) {
    const lines = [
      `${w.title} has no phases written down, so here it is by part stages. You are at ${common.stage}${common.after.length ? `; after it come ${common.after.join(", ")}` : ", the last stage"}.`,
      ...partLines(w),
    ]
    return { text: lines.join("\n"), cites: w.parts.map((p) => p.ref) }
  }
  return { text: `${w.title} has no phases and no part stages yet. Tell me the plan ("phases: draft, then mockup, then export") and I will lay it out.`, cites: [] }
}

export function leftAnswer(w: OpWorld): CodeAnswer {
  const open = w.todos.filter((t) => !t.done)
  if (!open.length) return { text: w.todos.length ? `Nothing is open. All ${w.todos.length} to-dos are done.` : "There are no to-dos yet.", cites: [] }
  const lines = [`${open.length} to-do${open.length === 1 ? "" : "s"} open of ${w.todos.length}.`]
  const byPart = new Map<string, string[]>()
  const loose: string[] = []
  for (const t of open) {
    if (t.part && t.stage) byPart.set(t.part, [...(byPart.get(t.part) ?? []), t.stage])
    else loose.push(t.title)
  }
  for (const [part, stages] of byPart) lines.push(`${part}: ${stages.join(", ")}.`)
  if (loose.length) lines.push(`Other: ${loose.join("; ")}.`)
  const common = commonStage(w)
  if (common) lines.push(`Next up across the parts: ${common.stage}.`)
  return { text: lines.join("\n"), cites: open.slice(0, 8).map((t) => t.ref) }
}

export function timeAnswer(w: OpWorld): CodeAnswer {
  const t = w.tracked
  const logged = w.work.reduce((s, x) => s + x.minutes, 0)
  // Tracking blocks on its pens and the items clocked on them count too: a log-only total said 3 min for an
  // operation with hours painted on a pen named for it (2026-12-06). Only the sittings alone keep the old answer.
  if (t && t.total > 0 && t.sources.some((s) => s.label !== "its own clock and logs")) {
    const lines = [
      `${hours(t.total)} in all on ${t.days} day${t.days === 1 ? "" : "s"}, counted as the Operations board counts it:`,
      ...t.sources.map((s) => `${s.label}: ${hours(s.minutes)}`),
      ...(w.work.length ? [`Sittings logged on it: ${hours(logged)}, the last on ${w.work[0]!.date}.`] : []),
    ]
    return { text: lines.join("\n"), cites: w.work.slice(0, 3).map((x) => x.ref) }
  }
  if (!w.work.length) return { text: `No work is logged on ${w.title} yet. Tell me "worked 2 hours on it today" and I will log it.`, cites: [] }
  const days = new Set(w.work.map((x) => x.date)).size
  const lines = [
    `${hours(logged)} logged across ${w.work.length} sitting${w.work.length === 1 ? "" : "s"} on ${days} day${days === 1 ? "" : "s"}${w.work.length >= 30 ? " (the last 30)" : ""}.`,
    ...w.work.slice(0, 5).map((x) => `${x.date}: ${hours(x.minutes)}${x.notes ? `, ${x.notes.slice(0, 90)}` : ""}`),
  ]
  return { text: lines.join("\n"), cites: w.work.slice(0, 5).map((x) => x.ref) }
}

export function statusAnswer(w: OpWorld): CodeAnswer {
  const open = w.todos.filter((t) => !t.done).length
  const phase = phaseAnswer(w)
  const last = w.work[0]
  const lines = [
    `${w.title}: stage ${w.stage}.${w.mission ? ` ${w.mission}` : ""}${w.target ? ` Target ${w.target}.` : ""}`,
    `${w.todos.length - open} of ${w.todos.length} to-dos done, ${open} open.`,
    phase.text.split("\n")[0]!,
    last ? `Last work: ${last.date}, ${hours(last.minutes)}.` : "No work logged yet.",
  ]
  return { text: lines.join("\n"), cites: [...phase.cites.slice(0, 3), ...(last ? [last.ref] : [])] }
}

export function codeAnswer(kind: QuestionKind, w: OpWorld): CodeAnswer | null {
  if (kind === "phase") return phaseAnswer(w)
  if (kind === "left") return leftAnswer(w)
  if (kind === "time") return timeAnswer(w)
  if (kind === "status") return statusAnswer(w)
  return null
}

/** Questions to start with, from what this operation has. */
export function starterLines(w: OpWorld): string[] {
  const out = ["What phase am I on and what's coming up?"]
  if (w.todos.some((t) => !t.done)) out.push("What's left?")
  if (w.work.length) out.push("How much time have I put in?")
  const stage = w.parts.find((p) => p.stages.length)?.stages[0]
  out.push(stage ? `All ${stage} done (time unknown)` : "Worked on this for 2 hours today")
  return out.slice(0, 4)
}
