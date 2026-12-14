/**
 * lib/questions/live.ts — Compiled questions over the live stores, their keys, and the nightly lens rerun (S5)
 *
 * The Self-ask BIMBY calls `answerCompiledCode` (model off) or `answerCompiled` (one phrasing call when the model is
 * on, and one plan call when no template placed a self-shaped question). Every answer carries Right, Wrong and Pin
 * keys: Right holds the proposed claims it read, Wrong puts one Correct card (`lib/correct/`) over them, nothing
 * written until Accept, and Pin keeps it as a lens. Lenses rerun once a night, after `NIGHT_HOUR`, in code.
 */
"use client"

import type { ModelCall } from "@/lib/bim-flow/ollama"
import { liveBlindMap } from "@/lib/blind-map/live"
import { markClaim, liveClaims } from "@/lib/correct/apply"
import { formatLocalDateKey } from "@/lib/date-utils"
import { NIGHT_HOUR } from "@/lib/gardener/store"
import { parsePlan, type QuestionPlan } from "@/lib/graph/question-plan"
import { INVENTORY_LIST_ID } from "@/lib/ingest/apply-inventory"
import { itemTitleOrUntitled } from "@/lib/item-utils"
import { liveLoops } from "@/lib/open-loops/run"
import { OPERATION_DOOR_TYPE_IDS } from "@/lib/operations"
import { PERSON_TYPE_ID } from "@/lib/person-types"
import { useReportStore } from "@/lib/report-bimby/store"
import type { Effect, ReportPlan } from "@/lib/report-bimby/types"
import { CORRECTION_KINDS } from "@/lib/self-image/claim-type"
import { liveStreamRange } from "@/lib/stream/read"
import { heartbeat } from "@/lib/stream/stream"
import { useTaskStore } from "@/lib/task-store"
import { answerText, buildAnswer, codeSentences, phraseByModel, type QuestionAnswer } from "./answer"
import { compileByModel, compileQuestion, worthModelCompile, type Compiled } from "./compile"
import { gather, type QuestionWorld } from "./gather"
import { useQuestionLensStore } from "./lenses"

const DAY_MS = 86_400_000

export function liveWorld(plan: QuestionPlan, now: Date): QuestionWorld {
  const from = formatLocalDateKey(new Date(now.getTime() - plan.windowDays * DAY_MS))
  const byDay = liveStreamRange(from, formatLocalDateKey(now))
  const tasks = useTaskStore.getState().tasks
  return {
    claims: liveClaims(),
    loops: liveLoops(now),
    rows: [...byDay.values()].flat(),
    items: tasks.map((t) => ({ id: t.id, title: itemTitleOrUntitled(t), type: t.type, lists: t.lists, completed: !!t.completed })),
    projectTypes: OPERATION_DOOR_TYPE_IDS,
    personType: PERSON_TYPE_ID,
    inventoryListId: INVENTORY_LIST_ID,
    beats: heartbeat(byDay),
  }
}

export interface CompiledReply {
  text: string
  route: string
  evidence: string[]
  choices: { label: string; text: string }[]
  answer: QuestionAnswer
  answerId: string
}

let seq = 0

/** Keys under every answer. The tap sends the text back, which `answerKey` reads. */
export const keysFor = (id: string) => [
  { label: "Right", text: `answer ${id} right` },
  { label: "Wrong", text: `answer ${id} wrong` },
  { label: "Pin", text: `answer ${id} pin` },
]

function reply(answer: QuestionAnswer, compiled: Compiled, now: Date): CompiledReply {
  const id = `q-${now.getTime().toString(36)}-${++seq}`
  const evidence = [...new Set(answer.evidence.flatMap((l) => l.cites))].slice(0, 40)
  const store = useQuestionLensStore.getState()
  store.keep({ id, question: answer.question, plan: answer.plan, at: now.toISOString(), claimIds: answer.claimIds, evidence, empty: answer.empty })
  if (answer.empty) store.miss({ question: answer.question, plan: answer.plan, at: now.toISOString(), looked: answer.looked })
  const route = `SELF-ASK · ${compiled.id} · ${answer.empty ? "none" : `${answer.evidence.length} lines`} · plan ${answer.how.compiled} · phrase ${answer.how.phrased}`
  return { text: answerText(answer), route, evidence, choices: answer.empty ? [] : keysFor(id), answer, answerId: id }
}

/** Gather and answer in code. */
export function runCompiled(question: string, compiled: Compiled, now: Date): { answer: QuestionAnswer; gathered: ReturnType<typeof gather> } {
  const gathered = gather(compiled.plan, liveWorld(compiled.plan, now), now)
  const answer = buildAnswer(question, gathered, codeSentences(gathered), { compiled: compiled.how, phrased: "code" }, liveBlindMap(now))
  return { answer, gathered }
}

/** The model-off path: a template's plan, run and phrased in code. Null when no template places the question. */
export function answerCompiledCode(question: string, now: Date): CompiledReply | null {
  const compiled = compileQuestion(question)
  if (!compiled) return null
  return reply(runCompiled(question, compiled, now).answer, compiled, now)
}

/**
 * With a model: code compiles first; a self-shaped question no template placed gets one plan call. Then one
 * phrasing call over the evidence. Any model failure falls back to code. Null leaves the line to the next lane.
 */
export async function answerCompiled(question: string, now: Date, call: ModelCall | null): Promise<CompiledReply | null> {
  let compiled = compileQuestion(question)
  if (!compiled && call && worthModelCompile(question)) compiled = (await compileByModel(question, call)).compiled
  if (!compiled) return null
  const { answer, gathered } = runCompiled(question, compiled, now)
  const phrased = call ? await phraseByModel(question, gathered, call) : null
  const final = phrased ? { ...answer, sentences: phrased, how: { ...answer.how, phrased: "model" as const } } : answer
  return reply(final, compiled, now)
}

// ── Keys ───────────────────────────────────────────────────────────────────

const KEY = /^answer\s+(q-[a-z0-9-]+)\s+(right|wrong|pin)$/i
const UNPIN = /^unpin\s+(lens-[a-z0-9]+)$/i

export interface KeyReply {
  text: string
  route: string
  reportId?: string
}

/** Is this line a key? No side effects. */
export const isAnswerKey = (text: string) => KEY.test(text.trim()) || UNPIN.test(text.trim())

/** A Right, Wrong or Pin key tapped under an answer, or "unpin lens-…". Null for any other line. */
export function answerKey(text: string, now: Date): KeyReply | null {
  const t = text.trim()
  const un = UNPIN.exec(t)
  if (un) {
    const lens = useQuestionLensStore.getState().lenses.find((l) => l.id === un[1])
    if (!lens) return { text: "No such lens.", route: "SELF-ASK · lens · none · code" }
    useQuestionLensStore.getState().unpin(lens.id)
    return { text: `Unpinned "${lens.question}".`, route: "SELF-ASK · lens · unpin · code" }
  }
  const m = KEY.exec(t)
  if (!m) return null
  const [, id, act] = m
  const store = useQuestionLensStore.getState()
  const kept = store.recent.find((r) => r.id === id)
  if (!kept) return { text: "That answer is no longer kept, so the key does nothing. Ask again.", route: "SELF-ASK · key · gone · code" }
  if (act!.toLowerCase() === "pin") {
    const lens = store.pin(id!, now)
    return { text: `Pinned "${kept.question}". It reruns each night in code; the latest is kept on the lens. Say "unpin ${lens!.id}" to stop it.`, route: "SELF-ASK · lens · pin · code" }
  }
  if (act!.toLowerCase() === "right") {
    store.judge(id!, "right", now)
    const proposed = liveClaims().filter((c) => kept.claimIds.includes(c.id) && c.status === "proposed")
    for (const c of proposed) markClaim(c.id, "right", now)
    return { text: `Marked right.${proposed.length ? ` ${proposed.length} proposed claim${proposed.length === 1 ? "" : "s"} it read ${proposed.length === 1 ? "is" : "are"} held now.` : ""}`, route: `SELF-ASK · key · right · ${proposed.length} held · code` }
  }
  store.judge(id!, "wrong", now)
  const claims = liveClaims().filter((c) => kept.claimIds.includes(c.id))
  if (!claims.length) return { text: "Marked wrong. It read no claim, so nothing to correct; the plan's score drops.", route: "SELF-ASK · key · wrong · code" }
  const effect: Effect = {
    id: `correct-${id}`,
    kind: "claim",
    title: `Correct (wrong): what "${kept.question}" read`,
    reasoning: [`You marked the answer to "${kept.question}" wrong. These claims it read would be marked wrong (kept as tombstones):`, ...claims.map((c) => `${c.title} → wrong`), "One Undo reverts the whole card."],
    evidence: kept.evidence.slice(0, 20),
    fields: [
      { key: "kind", label: "Kind", type: "select", value: "wrong", options: [...CORRECTION_KINDS] },
      { key: "topic", label: "Topic", type: "text", value: kept.question },
      { key: "scope", label: "Holds in", type: "text", value: "" },
      { key: "said", label: "You said", type: "text", value: "" },
    ],
    status: "pending",
    about: claims.map((c) => c.id),
  }
  const plan: ReportPlan = { id: `correct-${id}`, text: kept.question, at: now.toISOString(), trace: [`Compiled question marked wrong: ${claims.length} claims it read go on one Correct card.`], effects: [effect] }
  useReportStore.getState().put(plan)
  return { text: `Marked wrong. A Correct card lists the ${claims.length} claim${claims.length === 1 ? "" : "s"} it read; nothing changes until you accept.`, route: `SELF-ASK · key · wrong · ${claims.length} on card · code`, reportId: plan.id }
}

// ── Lenses at night ───────────────────────────────────────────────────────

/** Rerun every pinned lens in code (compile at night, read by day). Returns how many ran. */
export function rerunLenses(now = new Date()): number {
  const store = useQuestionLensStore.getState()
  const day = formatLocalDateKey(now)
  let n = 0
  for (const lens of store.lenses) {
    const { plan } = parsePlan(lens.plan)
    if (!plan) continue
    try {
      const { answer } = runCompiled(lens.question, { id: "model", plan, how: "code" }, now)
      store.setRun(lens.id, day, answerText(answer), answer.evidence.length)
      n += 1
    } catch (e) {
      console.warn("[questions] lens rerun", e)
    }
  }
  store.setRerunOn(day)
  return n
}

/** Once a night, after `NIGHT_HOUR`, on the first read that asks. */
export function rerunLensesIfDue(now = new Date()): number {
  const store = useQuestionLensStore.getState()
  const day = formatLocalDateKey(now)
  if (!store.lenses.length || store.rerunOn === day || now.getHours() < NIGHT_HOUR) return 0
  return rerunLenses(now)
}
