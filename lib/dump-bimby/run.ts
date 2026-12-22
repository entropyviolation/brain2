/**
 * lib/dump-bimby/run.ts — BIM chat's door to the Dump BIMBY
 *
 * `tryDump` takes a brain dump (`looksLikeDump`) and answers with a plan card, written nowhere
 * until Accept. For each plan in it: when an open task is already about it, an `amend` to that
 * task (priority, today, deadline, a dated note), else a `line` that files a new To Do (urgent
 * or due today) or an Inbox item. Days you said the same plan before are the evidence, and a
 * plan said on two or more earlier days is a recurring intention. A dose, a thing on the way,
 * a note to BIM about BIM, and what is left are one filing each. Every thought pattern the
 * message shows is kept in the ledger as proposed and put at the end of the card to confirm.
 * Rules only, no model, so it answers at once with LLM on or off.
 */
"use client"

import { bimLogs } from "@/lib/habit-helper/logs"
import { itemTitle } from "@/lib/item-utils"
import { useTaskStore } from "@/lib/task-store"
import { useReportStore } from "@/lib/report-bimby/store"
import { fmtDateTime } from "@/lib/report-bimby/time"
import type { Effect, ReportPlan } from "@/lib/report-bimby/types"
import { PATTERNS, readPatterns, type PatternHit } from "@/lib/thought-patterns/patterns"
import { useThoughtPatternStore, type PatternObservation } from "@/lib/thought-patterns/store"
import { readLinePrefix } from "@/lib/ingest/bim-chat-prefix"
import { matchTask, priorMentions, type Said } from "./match"
import { briefTitle, looksLikeDump, readDeadlineGoal, readDump, type DeadlineGoal, type Intention } from "./parse"
import { looksLikeDayPlan } from "@/lib/plan-bimby/day/read"

export interface DumpReply {
  text: string
  reportId: string
  route: string
  /** Word keys under the reply. A deadline card offers "break it down". */
  choices?: { label: string; text: string }[]
}

const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })
const clock = (ms: number) => new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).replace(":00", "").toLowerCase().replace(/\s/g, "")

interface Stored {
  tasks: { id: string; name: string; createdAt?: string }[]
  logs: Said[]
}

export function storedForDump(): Stored {
  const tasks = useTaskStore
    .getState()
    .tasks.filter((t) => !t.completed && t.type !== "person" && t.type !== "log" && !!itemTitle(t))
    .map((t) => ({ id: t.id, name: itemTitle(t), createdAt: t.createdAt ? new Date(t.createdAt).toISOString() : undefined }))
  let logs: Said[] = []
  try {
    logs = bimLogs()
  } catch {}
  return { tasks, logs }
}

/** The whole card, from the read and what is stored. Pure apart from ids from `now`. */
export function buildDumpPlan(text: string, now: Date, data: Stored): { plan: ReportPlan; hits: PatternHit[]; counts: { amend: number; fresh: number; briefs: number }; quoted: boolean; deadline: DeadlineGoal | null } {
  const id = `dump_${now.getTime().toString(36)}`
  const read = readDump(text, now)
  // One goal with a clock is the whole card: a required to-do, not a brief and not the rest of the evening.
  if (read.deadline) {
    const g = read.deadline
    const trace = [
      `Read one goal with a deadline: ${g.title}, due by ${g.clockWord}${g.doneWhen ? `, done when ${g.doneWhen}` : ""}${read.quoted ? ". A quoted block was left out" : ""}.`,
    ]
    const done = g.doneWhen ? `Done when ${g.doneWhen}.` : ""
    const plan: ReportPlan = {
      id,
      text,
      at: now.toISOString(),
      trace,
      effects: [
        {
          id: `${id}-0`,
          status: "pending",
          kind: "line",
          title: `To Do today: ${g.title}`,
          reasoning: [`One goal, required, due by ${g.clockWord}${g.clockWord === "midnight" ? " (11:59 PM)." : "."}`, done, "Break it down is the key under this reply."].filter(Boolean),
          evidence: [`“${g.source}”`],
          fields: [
            { key: "line", label: "Line BIM files", type: "text", value: `to do today: ${g.title}` },
            { key: "required", label: "Required", type: "select", value: "yes", options: ["yes", "no"] },
            { key: "by", label: "Due by", type: "datetime", value: fmtDateTime(g.by, true) },
            { key: "note", label: "Done when", type: "text", value: done },
            { key: "break", label: "Break it down", type: "select", value: "break it down", options: ["break it down"] },
          ],
        },
      ],
    }
    return { plan, hits: [], counts: { amend: 0, fresh: 1, briefs: 0 }, quoted: read.quoted, deadline: g }
  }
  const hits = readPatterns(text)
  const trace = [
    `Read a brain dump: ${read.intentions.length} plan${read.intentions.length === 1 ? "" : "s"}, ${read.briefs.length} brief${read.briefs.length === 1 ? "" : "s"}${read.quoted ? ", 1 quoted block left out" : ""}, ${hits.length} thought pattern${hits.length === 1 ? "" : "s"}.`,
    `Checked ${data.tasks.length} open tasks and ${data.logs.length} earlier lines for the same plans.`,
  ]
  const effects: Effect[] = []
  const counts = { amend: 0, fresh: 0, briefs: 0 }
  const push = (e: Omit<Effect, "id" | "status">) => effects.push({ ...e, id: `${id}-${effects.length}`, status: "pending" })

  for (const it of read.intentions) {
    const before = priorMentions(it.title, data.logs, now)
    const told = before.length ? [`You said this before on ${before.map(day).join(", ")}.`] : []
    if (before.length >= 2) hits.push({ pattern: "recurring-intention", quote: `${it.title}: said on ${before.length} earlier days (${before.slice(-3).map(day).join(", ")}).` })
    const task = matchTask(it.title, data.tasks)
    if (task) {
      counts.amend++
      const since = data.tasks.find((t) => t.id === task.id)?.createdAt
      push({
        kind: "amend",
        ref: task.id,
        title: `${task.name}: said again${it.urgency === 5 ? ", now" : it.urgency === 4 ? ", ASAP" : ""}`,
        reasoning: [
          `You already have this open: “${task.name}”${since ? ` (on your list since ${day(since.slice(0, 10))})` : ""}. Amending it instead of making a twin.`,
          ...told,
          it.gate ? `It waits on: ${it.gate}.` : "",
        ].filter(Boolean),
        evidence: [`“${it.source}”`],
        fields: amendFields(it, now),
      })
      continue
    }
    counts.fresh++
    const today = it.urgency > 0 || !!it.by || !!it.before
    const line = `${today ? "to do today" : "inbox"}: ${it.title}${it.by ? ` by ${clock(it.by)}` : ""}${it.before ? ` (before ${it.before}${it.required === false ? ", if time" : ""})` : ""}${it.gate ? ` (needs ${it.gate} first)` : ""}`
    push({
      kind: "line",
      title: `${today ? "To Do today" : "Inbox"}: ${it.title}`,
      reasoning: [
        it.before ? `To do before ${it.before}${it.by ? `, around ${clock(it.by)}` : ""}${it.required === false ? ". Said as best case, so only if time." : "."}` : today ? (it.by ? `Due by ${clock(it.by)} today.` : it.urgency === 5 ? "Said as right now." : "Said as ASAP, so today.") : "No day said, so it waits in Inbox.",
        ...told,
        "No open task is about this yet.",
      ],
      evidence: [`“${it.source}”`],
      fields: [{ key: "line", label: "Line BIM files", type: "text", value: line }],
    })
  }
  if (read.intake) {
    push({
      kind: "line",
      title: `Intake: ${read.intake.drug}`,
      reasoning: [`A dose said in passing, logged at send time.${read.intake.last ? " You called it one of your last: say “only N left” to set the count." : ""}`],
      evidence: [`“${read.intake.source}”`],
      fields: [{ key: "line", label: "Line BIM files", type: "text", value: `intake drug: ${read.intake.drug}` }],
    })
  }
  for (const w of read.waiting) {
    push({ kind: "line", title: `On the way: ${w}`, reasoning: ["Something you are waiting on, kept as a note so it can be asked about."], evidence: [`“${w}”`], fields: [{ key: "line", label: "Line BIM files", type: "text", value: `note: waiting on: ${w}` }] })
  }
  for (const f of read.feedback) {
    push({ kind: "line", title: "Note to BIM", reasoning: ["This is about how BIM works, so it goes to the brain2 list, not your log."], evidence: [`“${f}”`], fields: [{ key: "line", label: "Line BIM files", type: "text", value: `brain2: BIM feedback: ${f}` }] })
  }
  // A brief the reader could not make a step of is still work: kept whole on a list rather than logged.
  const prefixed = /^\s*brain2\s*:/i.test(text)
  for (const b of read.briefs) {
    const title = briefTitle(b)
    const onBrain2 = prefixed || /\b(?:brain2|bim|iphone|app)\b/i.test(b)
    const line = `${onBrain2 ? "brain2" : "inbox"}: ${title}`
    counts.briefs++
    push({
      kind: "line",
      leftover: true,
      title: `${onBrain2 ? "Brain2" : "Inbox"}: ${title}`,
      reasoning: [
        "A brief, not a step: longer than a to-do, and still real work. Kept whole so the words are not lost.",
      ],
      evidence: [`“${b.length > 140 ? `${b.slice(0, 137)}…` : b}”`],
      fields: [{ key: "line", label: "Line BIM files", type: "text", value: line }],
    })
  }
  if (read.rest.length) {
    const rest = read.rest.join(". ")
    push({ kind: "line", leftover: true, title: "Log the rest", reasoning: ["What is left after the plans, kept as one log line. Reject it to keep only the plans."], evidence: [`“${rest.length > 140 ? `${rest.slice(0, 137)}…` : rest}”`], fields: [{ key: "line", label: "Line BIM files", type: "text", value: `log: ${rest}` }] })
  }
  hits.forEach((h, i) => {
    const def = PATTERNS[h.pattern]
    push({
      kind: "pattern",
      ref: `${id}-p${i}`,
      title: `${def.name}: ${h.quote.length > 60 ? `${h.quote.slice(0, 57)}…` : h.quote}`,
      reasoning: [def.means, "Accept if this is a fair read. It is kept in your thought-pattern ledger either way, and a Reject marks it wrong."],
      evidence: [`“${h.quote}”`],
      fields: [{ key: "note", label: "Your note (optional)", type: "text", value: "" }],
    })
  })
  return { plan: { id, text, at: now.toISOString(), trace, effects }, hits, counts, quoted: read.quoted, deadline: null }
}

function amendFields(it: Intention, now: Date): Effect["fields"] {
  return [
    { key: "urgency", label: "Priority (1–5)", type: "select", value: it.urgency ? String(it.urgency) : "keep", options: ["keep", "3", "4", "5"] },
    { key: "today", label: "On today's to do", type: "select", value: it.urgency || it.by ? "yes" : "no", options: ["yes", "no"] },
    { key: "by", label: "Due by", type: "datetime", value: it.by ? fmtDateTime(it.by, true) : "" },
    { key: "note", label: "Note on the task", type: "text", value: `Said again ${now.toLocaleDateString("en-US", { month: "short", day: "numeric" })}: ${it.source}` },
  ]
}

/** The reply for one goal with a clock. The quoted block is named once, on the same line. */
export function deadlineReply(goal: DeadlineGoal, quoted: boolean): string {
  const done = goal.doneWhen ? ` — done when ${goal.doneWhen}` : ""
  const quote = quoted ? " The quoted block isn't yours, so I left it out." : ""
  return `One goal with a deadline: ${goal.said} by ${goal.clockWord}${done}.${quote}\n\nNothing is filed until you accept.`
}

/** A rollout requirement, in the words the card keeps. Null when the line is some other repeat. */
function rolloutKept(body: string): string | null {
  if (!/\b(?:multi-?user|rollout)\b/i.test(body) || !/\bbim chat\b/i.test(body) || !/\bwork/i.test(body)) return null
  const head = "BIM chat actually works, for real, before the first multiuser rollout"
  return /\badvice\b/i.test(body) ? `${head} — and it's where the advice comes from` : head
}

/**
 * A prefixed requirement said again. The open task is amended; a second copy is not proposed.
 * Null when the line is a dump (that card already amends its plans) or nothing open is about it.
 */
export function tryAmendSaid(text: string, now = new Date()): DumpReply | null {
  if (looksLikeDump(text)) return null
  const prefix = readLinePrefix(text)
  if (!prefix || prefix.empty || prefix.body.trim().length < 80) return null
  const body = prefix.body.trim()
  const data = storedForDump()
  const task = matchTask(body, data.tasks) ?? matchTask(briefTitle(body), data.tasks)
  if (!task) return null
  const id = `dump_${now.getTime().toString(36)}`
  const kept = rolloutKept(body)
  const note = `Said again ${now.toLocaleDateString("en-US", { month: "short", day: "numeric" })}: ${body.length > 140 ? `${body.slice(0, 137)}…` : body}`
  const plan: ReportPlan = {
    id,
    text,
    at: now.toISOString(),
    trace: [`“${task.name}” is already open. This line amends it instead of adding a twin.`],
    effects: [
      {
        id: `${id}-0`,
        status: "pending",
        kind: "amend",
        ref: task.id,
        title: `${task.name}: said again`,
        reasoning: [`You already have this open: “${task.name}”. Amending it instead of making a twin.`],
        evidence: [`“${body.length > 140 ? `${body.slice(0, 137)}…` : body}”`],
        fields: [
          { key: "urgency", label: "Priority (1–5)", type: "select", value: "keep", options: ["keep", "3", "4", "5"] },
          { key: "today", label: "On today's to do", type: "select", value: "no", options: ["yes", "no"] },
          { key: "by", label: "Due by", type: "datetime", value: "" },
          { key: "note", label: "Note on the task", type: "text", value: note },
        ],
      },
    ],
  }
  useReportStore.getState().put(plan)
  const reply = kept
    ? `Not a fix — a rollout requirement. Kept once: “${kept}.”\n\nYou've said this before, so it amends that goal instead of adding a twin. Nothing is filed until you accept.`
    : `You've said this before, so it amends “${task.name}” instead of adding a twin. Nothing is filed until you accept.`
  return { text: reply, reportId: id, route: "DUMP · amend · code" }
}

export function tryDump(text: string, now = new Date()): DumpReply | null {
  // A list of the rest of the day is the day lane's: it becomes the editable day card, not a dump card.
  // A single goal with a clock stays here even when the day reader also sees a list.
  if (!looksLikeDump(text) || (looksLikeDayPlan(text) && !readDeadlineGoal(text, now))) return null
  const started = Date.now()
  const { plan, hits, counts, quoted, deadline } = buildDumpPlan(text, now, storedForDump())
  if (deadline) {
    if (!plan.effects.length) return null
    useReportStore.getState().put(plan)
    return {
      text: deadlineReply(deadline, quoted),
      reportId: plan.id,
      route: "DUMP · deadline · code",
      choices: [{ label: "break it down", text: "break it down" }],
    }
  }
  if (!plan.effects.length) return null
  const obs: PatternObservation[] = hits.map((h, i) => ({ ...h, id: `${plan.id}-p${i}`, at: now.toISOString(), source: "bim-dump", planId: plan.id, status: "proposed" }))
  if (obs.length) useThoughtPatternStore.getState().add(obs)
  useReportStore.getState().put(plan)
  const parts = [
    counts.fresh ? `${counts.fresh} new` : "",
    counts.amend ? `${counts.amend} already on your list (amend, not add)` : "",
    counts.briefs ? `${counts.briefs} brief${counts.briefs === 1 ? "" : "s"} kept whole` : "",
  ].filter(Boolean)
  const urgent = plan.effects.filter((e) => e.kind !== "pattern" && /: said again, now|^To Do today/.test(e.title)).length
  return {
    text: `That was a brain dump. ${parts.join(", ") || "No plans"}${urgent ? `, ${urgent} for today` : ""}${hits.length ? `, and ${hits.length} thought pattern${hits.length === 1 ? "" : "s"} at the end` : ""}.${quoted ? " The quoted block isn't yours, so I left it out." : ""} Nothing is filed until you accept.`,
    reportId: plan.id,
    route: `DUMP · code · ${((Date.now() - started) / 1000).toFixed(1)}s`,
  }
}
