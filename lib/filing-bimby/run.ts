/**
 * lib/filing-bimby/run.ts — BIM chat's door to the Filing BIMBY (lane `filing`)
 *
 * `tryFiling` reads a line with every lane reader (`read.ts`), against today's earlier lines (`thread.ts`) and
 * the vault's people, projects and habits. When it claims the line, the filings are one card in
 * `useReportStore` (`card.ts`, drawn by `components/Bim/report-card.tsx`), the reply answers first, and the
 * line is kept in today's thread for the lines after it. Nothing is written until Accept.
 *
 * It also owns four short commands: "done: <to-do>" (check one off, from a choice), "save the multi-user
 * roadmap", "re-read today's lines" (once a model is back, the lines filed by code while it was down are read
 * again by the Stream BIMBY's model reader), "day card" (`day-card.ts`), and the talk dial (`dial.ts`).
 */
"use client"

import { chatCrew } from "@/lib/bim-flow/chat-models"
import { closeNames } from "@/lib/close-names"
import { itemTitle } from "@/lib/item-utils"
import { useHabitsStore } from "@/lib/habits-store"
import { useReportStore } from "@/lib/report-bimby/store"
import type { ReportPlan } from "@/lib/report-bimby/types"
import { pieces, planFrom } from "@/lib/stream-bimby/parse"
import { readWithModel, withCoverage } from "@/lib/stream-bimby/llm"
import { useTaskStore } from "@/lib/task-store"
import { OPERATION_ATTR } from "@/lib/operation-types"
import { isOperation } from "@/lib/operations"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { OWED_LIST_KEY, tryOwed } from "@/lib/ingest/bim-owed-run"
import { applyFilingEffect, itemNamed } from "./apply"
import { filingPlan, laneCount } from "./card"
import { dayCard, DAY_CARD_ASK } from "./day-card"
import { readDialAsk, useBimTalkDial } from "./dial"
import { ROADMAP_STEPS, SAVE_ROADMAP } from "./questions"
import { claims, readFiling } from "./read"
import { keepInThread, markReread, threadFor } from "./thread"
import type { Filing, FilingContext } from "./types"
import { titleCase } from "./words"

export interface FilingReply {
  text: string
  route: string
  reportId?: string
  choices?: { label: string; text: string }[]
  evidence?: string[]
}

const PROJECT_LISTS = /\b(?:projects?|brain2|trips?|wardrobe|to\s+try|art\s+log|places|activities|shopping\s+lists?)\b/i

/** People, projects and habits, as the vault names them. Kept small: names only, newest 400 items. */
export function vaultContext(now: Date, model: FilingContext["model"]): FilingContext {
  const { tasks, lists } = useTaskStore.getState()
  const projectLists = new Set(lists.filter((l) => PROJECT_LISTS.test(l.name)).map((l) => l.id))
  const parents = new Set(tasks.map((t) => t.parentTaskId).filter(Boolean))
  const people: string[] = []
  const items: FilingContext["items"] = []
  const operations: NonNullable<FilingContext["operations"]> = []
  const todos: string[] = []
  for (const t of tasks) {
    if ((t as { deleted?: boolean }).deleted) continue
    const title = itemTitle(t)
    if (title && !t.completed && isOperation(t)) operations.push({ title, stage: String(t.attributes?.[OPERATION_ATTR.stage] ?? "") })
    else if (title && title.length <= 80 && !t.completed && (t.type === "task" || t.type === "todo" || !t.type)) todos.push(title)
    if (!title || title.length > 60) continue
    if (t.personProfile || t.type === "person") people.push(title)
    else if (t.type === "project" || parents.has(t.id) || (t.lists ?? []).some((l) => projectLists.has(l))) items.push({ title, id: t.id })
  }
  for (const c of closeNames()) if (!people.some((p) => p.toLowerCase().startsWith(c))) people.push(titleCase(c))
  return {
    now,
    people,
    items: items.slice(-400),
    habits: useHabitsStore.getState().tasks.map((h) => ({ id: h.id, name: h.name })),
    thread: threadFor(now),
    model,
    operations,
    todos: todos.slice(-600),
    pens: Object.fromEntries(useTimeTrackingStore.getState().scopes.map((sc) => [sc.id, sc.pens.map((p) => p.name)])),
  }
}

async function modelState(llm: boolean): Promise<FilingContext["model"]> {
  if (!llm) return "off"
  try {
    return (await chatCrew()) ? "on" : "down"
  } catch {
    return "down"
  }
}

function evidenceOf(filings: Filing[], mended: [string, string][], trace: string[]): string[] {
  return [
    ...filings.map((f) => `${f.lane.toUpperCase()} · ${f.title} — ${f.why} (“${f.source.slice(0, 80)}”)`),
    ...(mended.length ? [`Spelling mended: ${mended.map(([a, b]) => `${a} → ${b}`).join(", ")}`] : []),
    ...trace.map((t) => `TRACE · ${t}`),
  ]
}

/** "done: Get a new charger": the to-do checked off, made first from its waiting card when it was never accepted. */
async function tryDone(text: string, now: Date): Promise<FilingReply | null> {
  const m = /^done:\s*(.+)$/i.exec(text.trim())
  if (!m) return null
  const title = m[1]!.trim()
  const fx = (as: string) => ({ id: "done", kind: "file" as const, title, reasoning: [], evidence: [], status: "pending" as const, fields: [{ key: "as", label: "", type: "text" as const, value: as }, { key: "title", label: "", type: "text" as const, value: title }, { key: "note", label: "", type: "text" as const, value: "" }] })
  if (!itemNamed(title)) {
    // Still waiting on a card: accept that filing first.
    const store = useReportStore.getState()
    for (const plan of Object.values(store.plans).filter((p) => p.id.startsWith("filing_")).reverse()) {
      const e = plan.effects.find((x) => x.kind === "file" && x.status === "pending" && x.fields.find((f) => f.key === "as")?.value !== "close" && x.fields.find((f) => f.key === "title")?.value.toLowerCase() === title.toLowerCase())
      if (!e) continue
      const made = applyFilingEffect(e, now)
      store.setStatus(plan.id, e.id, made.ok ? "applied" : "failed", made.message)
      break
    }
  }
  const res = applyFilingEffect(fx("close"), now)
  return { text: res.ok ? `${res.message} Nice.` : res.message, route: "FILING · done · code" }
}

function trySaveRoadmap(text: string, now: Date): FilingReply | null {
  if (!SAVE_ROADMAP.test(text.trim())) return null
  const filings: Filing[] = [
    { lane: "items", title: "Brain2 roadmap: Multi-user", file: { as: "item", title: "Roadmap: Multi-user", list: "Brain2", links: ["Multi-user: anyone can use it"] }, why: "The three steps, kept as a roadmap.", source: "save the roadmap" },
    ...ROADMAP_STEPS.map((s, i): Filing => ({ lane: "items", title: `Step ${i + 1}: ${s.split(":")[0]}`, file: { as: "item", title: s.split(":")[0]!, under: "Roadmap: Multi-user", note: s }, why: `Step ${i + 1} of 3.`, source: s })),
  ]
  const plan = filingPlan(text, now, filings, ["Saved the three steps as a roadmap."])
  useReportStore.getState().put(plan)
  return { text: "The roadmap is on the card: 3 steps under \"Roadmap: Multi-user\". Accept to keep it.", route: "FILING · roadmap · code", reportId: plan.id }
}

/** Once a model is back: the lines filed by code while it was down, read again by the model. */
async function tryReread(text: string, now: Date, llm: boolean): Promise<FilingReply | null> {
  if (!/^re-?read\s+(?:today'?s\s+lines|today|them)\b/i.test(text.trim())) return null
  const offline = threadFor(now).filter((e) => e.offline)
  if (!offline.length) return { text: "Nothing to re-read: every line today was read with a model, or there were none.", route: "FILING · re-read · code" }
  if (!llm || (await modelState(true)) !== "on") return { text: `${offline.length} line${offline.length === 1 ? "" : "s"} wait for a re-read, but no model is answering yet. Say "re-read today's lines" again once it's back.`, route: "FILING · re-read · code" }
  const trace: string[] = []
  const all: ReturnType<typeof withCoverage>["filed"] = []
  const already = new Set(offline.flatMap((e) => e.filings.map((f) => (f.line ?? f.file?.title ?? "").toLowerCase())))
  for (const e of offline) {
    const at = new Date(e.at)
    const ps = pieces(e.text, at).pieces
    const reading = await readWithModel(e.text, ps).catch(() => null)
    if (!reading) {
      trace.push(`${e.at}: the model did not answer.`)
      continue
    }
    const fresh = reading.filed.filter((f) => !already.has(f.filing.line.toLowerCase()))
    trace.push(`${e.text.slice(0, 40)}…: ${reading.filed.length} read, ${fresh.length} new.`)
    all.push(...fresh)
  }
  markReread(now, offline.map((e) => e.at))
  if (!all.length) return { text: `Re-read ${offline.length} line${offline.length === 1 ? "" : "s"} with the model. Nothing new beyond what the code already filed.`, route: "FILING · re-read · model", evidence: trace }
  const plan: ReportPlan = planFrom(`Re-read of ${offline.length} lines`, now, all.map((f) => f.filing), trace)
  useReportStore.getState().put(plan)
  return { text: `Re-read ${offline.length} line${offline.length === 1 ? "" : "s"} with the model: ${plan.effects.length} more filing${plan.effects.length === 1 ? "" : "s"} on the card.`, route: "FILING · re-read · model", reportId: plan.id, evidence: trace }
}

export async function tryFiling(text: string, now = new Date(), opts: { llm?: boolean; photos?: number } = {}): Promise<FilingReply | null> {
  if (opts.photos) return null
  const t0 = Date.now()
  const chip = (what: string, via = "code") => `FILING · ${what} · ${via} · ${((Date.now() - t0) / 1000).toFixed(1)}s`
  const dial = useBimTalkDial.getState()
  const setDial = readDialAsk(text, dial.dial)
  if (setDial) {
    dial.setDial(setDial)
    return { text: `Talk dial: ${setDial}. ${setDial === "log" ? "I'll file quietly and say one line." : setDial === "chat" ? "I'll say why each thing went where it went." : "I'll file quietly and talk when you ask something or something's urgent."}`, route: chip("dial") }
  }
  const done = await tryDone(text, now)
  if (done) return done
  const saved = trySaveRoadmap(text, now)
  if (saved) return saved
  const reread = await tryReread(text, now, !!opts.llm)
  if (reread) return reread
  if (DAY_CARD_ASK.test(text.trim())) {
    const card = dayCard(threadFor(now), now)
    return card ? { text: card.text, route: chip("day card"), ...(card.choices.length ? { choices: card.choices } : {}) } : { text: "Nothing filed today yet, so there is no day card.", route: chip("day card") }
  }

  const model = await modelState(!!opts.llm)
  const ctx = vaultContext(now, model)
  const read = readFiling(text, ctx, dial.dial)
  if (!claims(text, read, now)) return null

  // A who-to-text-back question: the Text-back BIMBY answers; this adds the link and the one-tap to-dos.
  let owedText: string | null = null
  let owedEvidence: string[] = []
  if (read.owed) {
    const owed = await tryOwed(text, now).catch(() => null)
    if (owed) {
      owedText = owed.text
      owedEvidence = owed.evidence ?? []
      try {
        const who = (JSON.parse(globalThis.localStorage?.getItem(OWED_LIST_KEY) ?? "{}") as { who?: string[] }).who ?? []
        if (who.length) read.choices.unshift({ label: "Make them to-dos", text: `to do: ${who.map((w) => `text ${w} back`).join(", ")}` })
      } catch {
        /* no list kept: no one-tap to-dos */
      }
    }
  }

  const people = [...new Set(read.filings.flatMap((f) => f.file?.links ?? []).filter((l) => ctx.people.includes(l)).concat(ctx.people.filter((p) => new RegExp(`\\b${p.split(/\s+/)[0]}\\b`, "i").test(text))))]
  const offline = model === "down"
  const plan = read.filings.length ? filingPlan(text, now, read.filings, read.trace) : null
  if (plan) useReportStore.getState().put(plan)
  keepInThread(now, { at: now.toISOString(), text, ...(plan ? { planId: plan.id } : {}), filings: read.filings.map(({ lane, title, file, line }) => ({ lane, title, ...(file ? { file } : {}), ...(line ? { line } : {}) })), people, ...(offline ? { offline: true } : {}) })

  const back = read.filings.filter((f) => f.back).map((f) => f.back!)
  const parts: string[] = []
  if (owedText) parts.push(owedText)
  parts.push(...read.reply.filter((r) => !(owedText && /^Filed \d/.test(r))))
  if (owedText) {
    const reach = ctx.thread.flatMap((e) => e.filings).find((f) => f.file?.as === "todo" && /^reach out\b/i.test(f.file.title))
    if (reach) parts.push(`This goes with "${reach.file!.title}" from earlier.`)
  }
  if (dial.dial === "chat" && plan) parts.push(...read.filings.map((f) => `• ${f.title}: ${f.why}`))
  if (plan && dial.dial !== "log") parts.push(`On the card: ${laneCount(read.filings)}. Nothing is filed until you accept.`)
  // A model that was down is back: say so once, with the re-read one tap away.
  if (model === "on") {
    const waiting = ctx.thread.filter((e) => e.offline).length
    if (waiting) {
      parts.push(`The model is back. ${waiting} line${waiting === 1 ? "" : "s"} from today were filed by code while it was off.`)
      read.choices.push({ label: "Re-read them", text: "re-read today's lines" })
    }
  }
  const lanes = [...new Set(read.filings.map((f) => f.lane))]
  return {
    text: parts.filter(Boolean).join("\n\n"),
    route: chip(owedText ? `text-back + ${lanes.join(" + ") || "reply"}` : lanes.join(" + ") || "answer"),
    ...(plan ? { reportId: plan.id } : {}),
    ...(read.choices.length ? { choices: read.choices.slice(0, 4) } : {}),
    evidence: [...owedEvidence, ...evidenceOf(read.filings, read.mended, read.trace), ...back.map((b) => `LINKED BACK · ${b}`)],
  }
}
