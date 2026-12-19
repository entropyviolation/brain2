/**
 * lib/operation-bimby/answer.ts — Answers code can give exactly
 *
 * Pure. "What phase am I on", "what's left", "how much time", and a status
 * read straight from the operation. The model is not asked for these: the
 * numbers are counted, not guessed. Each answer names the refs it used.
 */

import { hours, type OpCost, type OpPart, type OpTodo, type OpWorld } from "./world"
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

const money = (n: number): string => `$${Number.isInteger(n) ? n : n.toFixed(2)}`

function range(rows: OpCost[]): { low: number; high: number; known: number } {
  let low = 0
  let high = 0
  let known = 0
  for (const c of rows) {
    if (typeof c.low !== "number") continue
    low += c.low
    high += c.high ?? c.low
    known++
  }
  return { low, high, known }
}

const span = (r: { low: number; high: number }) => (r.low === r.high ? money(r.low) : `${money(r.low)}–${money(r.high)}`)

function costLine(c: OpCost): string {
  if (c.status !== "check") return `- ${c.name}: ${c.amount || "no amount"}`
  const guess = c.amount.replace(/^check\s*\(?/i, "").replace(/\)$/, "").trim()
  return `- ${c.name}: no real number yet${guess ? ` (guess: ${guess})` : ""}`
}

/**
 * What it has cost and will cost, counted from the Budget list. Paid rows are summed; "check" rows have no
 * real number yet and are named, never guessed into the total.
 */
export function moneyAnswer(w: OpWorld, said = ""): CodeAnswer | null {
  if (!w.budget.length) {
    if (!/\$|\b(costs?|budget|money|paid|dollars?|expenses?|fees?|price)\b/i.test(said)) return null
    return { text: `No costs are filed on ${w.title} yet. Paste a status update with a cost section ("Spent so far", "Fixed monthly costs") and I will put each cost on its budget list.`, cites: [] }
  }
  const spent = w.budget.filter((c) => c.kind === "spent")
  const monthly = w.budget.filter((c) => c.kind === "monthly")
  const perUse = w.budget.filter((c) => c.kind === "per use")
  const other = w.budget.filter((c) => !["spent", "monthly", "per use"].includes(c.kind))
  const spentLines: string[] = []
  const aheadLines: string[] = []
  const lines = spentLines
  if (spent.length) {
    const paid = spent.filter((c) => c.status === "paid")
    const check = spent.filter((c) => c.status === "check")
    const free = spent.filter((c) => c.status === "free")
    const paidSum = range(paid)
    const checkGuess = range(check.filter((c) => (c.high ?? 0) > 0))
    const head = paid.length ? `Spent so far: ${span(paidSum)} paid` : "Spent so far: nothing with a real amount yet"
    lines.push(`${head}${check.length ? `, plus ${check.length} to check (${check.map((c) => c.name).join(", ")})` : ""}.`)
    for (const c of [...paid, ...check]) lines.push(costLine(c))
    if (free.length) lines.push(`Free so far: ${free.map((c) => c.name).join(", ")}.`)
    if (check.length && checkGuess.known) lines.push(`If the ones to check are what was guessed, that adds about ${span(checkGuess)}. Check the receipts for the real numbers.`)
  }
  {
    const lines = aheadLines
  if (monthly.length) {
    const r = range(monthly.filter((c) => !c.cadence || c.cadence === "month"))
    lines.push(`Monthly going forward: about ${money(r.low)} a month now${r.high > r.low ? `, up to ${money(r.high)} if the free plans run out` : ""}.`)
    for (const c of monthly) lines.push(costLine(c))
  }
  if (perUse.length) {
    lines.push("Per use (estimates):")
    for (const c of perUse) lines.push(costLine(c))
  }
  for (const c of other) lines.push(costLine(c))
  }
  // "What are our monthly costs?" leads with what is ahead; "how much have we spent?" with what is spent.
  const ahead = /\b(monthly|a month|per month|going forward|recurring|expected|per (?:order|preview|sale|customer)|fees?|subscriptions?|burn)\b/i.test(said) && !/\b(spent|so far|paid)\b/i.test(said)
  const text = (ahead ? [...aheadLines, ...spentLines] : [...spentLines, ...aheadLines]).join("\n")
  return { text, cites: w.budget.slice(0, 12).map((c) => c.ref) }
}

function shortDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number)
  return new Date(y!, (m ?? 1) - 1, d ?? 1).toLocaleDateString("en-US", { month: "short", day: "numeric" })
}

/**
 * Next steps. The newest status update's phases first, in the order it said them, open steps only;
 * then its loose to-dos (a gap, something noticed). With no update, the current phase's open steps.
 */
export function nextAnswer(w: OpWorld): CodeAnswer {
  const byId = new Map(w.todos.map((t) => [t.id, t]))
  const latest = w.todos.map((t) => t.fromUpdate ?? "").filter(Boolean).sort().at(-1)
  const cites: string[] = []
  const lines: string[] = []
  const blocked = w.todos.filter((t) => !t.done && /^blocked$/i.test(t.status ?? ""))
  if (latest) {
    const phases = w.phases.filter((p) => p.steps.some((s) => byId.get(s.id)?.fromUpdate === latest))
    const listed = new Set<string>()
    let first = true
    for (const p of phases) {
      const open = p.steps.filter((s) => !s.done)
      if (!open.length) continue
      lines.push(first ? `Next, from the ${shortDay(latest)} update: ${p.title}` : `Then ${p.title}`)
      first = false
      open.forEach((s, i) => {
        listed.add(s.id)
        const todo = byId.get(s.id)
        if (todo) cites.push(todo.ref)
        lines.push(`${i + 1}. ${s.title}`)
      })
    }
    const loose = w.todos.filter((t) => !t.done && t.fromUpdate === latest && !listed.has(t.id))
    if (loose.length) {
      lines.push(first ? `Open from the ${shortDay(latest)} update:` : "Also open from that update:")
      for (const t of loose) {
        lines.push(`- ${t.title}`)
        cites.push(t.ref)
      }
    }
    if (!lines.length) lines.push(`Everything from the ${shortDay(latest)} update is done.`)
  } else {
    const cur = w.phases.find((p) => p.state === "current")
    if (cur) {
      const open = cur.steps.filter((s) => !s.done)
      lines.push(`Next, in ${cur.title}:`)
      open.slice(0, 10).forEach((s, i) => lines.push(`${i + 1}. ${s.title}`))
      const after = w.phases[w.phases.indexOf(cur) + 1]
      if (after) lines.push(`Then ${after.title}.`)
      cites.push(cur.ref)
    } else {
      const open = w.todos.filter((t) => !t.done)
      if (!open.length) return { text: "Nothing is open.", cites: [] }
      lines.push(`${open.length} open. The first ones:`)
      open.slice(0, 8).forEach((t: OpTodo, i) => {
        lines.push(`${i + 1}. ${t.title}`)
        cites.push(t.ref)
      })
    }
  }
  if (blocked.length) lines.push(`Blocked: ${blocked.map((t) => t.title).join(", ")}.`)
  return { text: lines.join("\n"), cites: cites.slice(0, 12) }
}

export function codeAnswer(kind: QuestionKind, w: OpWorld, said = ""): CodeAnswer | null {
  if (kind === "money") return moneyAnswer(w, said) ?? timeAnswer(w)
  if (kind === "next") return nextAnswer(w)
  if (kind === "phase") return phaseAnswer(w)
  if (kind === "left") return leftAnswer(w)
  if (kind === "time") return timeAnswer(w)
  if (kind === "status") return statusAnswer(w)
  return null
}

/** Questions to start with, from what this operation has. */
export function starterLines(w: OpWorld): string[] {
  const out = ["What phase am I on and what's coming up?"]
  if (w.todos.some((t) => t.fromUpdate && !t.done)) out.unshift("What are the next steps?")
  if (w.budget.length) out.splice(1, 0, "How much have we spent so far?")
  if (w.todos.some((t) => !t.done)) out.push("What's left?")
  if (w.work.length) out.push("How much time have I put in?")
  const stage = w.parts.find((p) => p.stages.length)?.stages[0]
  out.push(stage ? `All ${stage} done (time unknown)` : "Worked on this for 2 hours today")
  return out.slice(0, 4)
}
