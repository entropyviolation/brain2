/**
 * lib/ask-bench/run.ts — Seed the stores, ask through the real BIM chat turn, score the answer and the time
 *
 * Each case goes through `sendToBim` (`lib/ingest/bim-chat.ts`), the turn the console and the phone run. A case
 * passes when every expected fact is in the answer (the reply text, its evidence, or the items of a list it shows),
 * it is not the "Secrets are off" refusal (F6), and it came back inside the line budget. A line that runs past the
 * hard cap is a named miss, `timeout`, never a pass (F7). Run in vitest (jsdom): the stores need it.
 */

import { getTrace } from "@/lib/agents/trace-store"
import { useEventStore } from "@/lib/event-store"
import { PASTED } from "@/lib/flight-bimby/fixture"
import { sendToBim, useBimChatStore, useBimFactsStore, type BimLine } from "@/lib/ingest/bim-chat"
import { showItems } from "@/lib/list-show-bimby/run"
import { itemTitle } from "@/lib/item-utils"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import type { AskCase, AskSeed } from "./set"
import { NEURON_DATA, type CaseStatus, type TestCase, type TestNeuron, type TestRun } from "@/lib/test-runs/types"

/** Patch 7 (F7): what code found is returned at 10 s, not a timeout at 45 s. */
export const LINE_BUDGET_MS = 10_000
/** The turn's old cap: past this the line is a `timeout`. */
export const HARD_CAP_MS = 45_000

export const REFUSAL = /secrets are off/i

/** Puts the seed in the stores. The caller resets them first. */
export async function seedStores(seed: AskSeed): Promise<void> {
  if (seed.facts?.length) useBimFactsStore.getState().set(seed.facts.map((f, i) => ({ ...f, id: `seed-fact-${i}` })))
  if (seed.events?.length) {
    useEventStore.setState({
      events: seed.events.map((e, i) => ({ id: `seed-event-${i}`, title: e.title, date: new Date(`${e.date}T00:00:00`), startTime: e.startTime, isAllDay: e.isAllDay ?? !e.startTime })) as never,
    })
  }
  const lists = (seed.lists ?? []).map((l, i) => ({ id: `seed-list-${i}`, name: l.name }))
  const tasks: Task[] = []
  const task = (title: string, extra: Partial<Task> = {}) =>
    ({ id: `seed-task-${tasks.length}`, title, lists: [], createdAt: new Date("2026-11-01T09:00:00"), completed: false, ...extra }) as unknown as Task
  seed.lists?.forEach((l, i) => l.items.forEach((t) => tasks.push(task(t, { lists: [lists[i]!.id] }))))
  seed.todos?.forEach((t) => tasks.push(task(t.title, t.day ? ({ scheduledDate: new Date(`${t.day}T00:00:00`) } as Partial<Task>) : {})))
  if (lists.length || tasks.length) {
    const s = useTaskStore.getState()
    useTaskStore.setState({ lists: [...s.lists, ...lists] as never, tasks: [...s.tasks, ...tasks] })
  }
  if (seed.flightPaste) await sendToBim(PASTED, new Date(seed.flightPaste), { llm: false, origin: "eval" })
  for (const l of seed.lines ?? []) await sendToBim(l.text, new Date(l.at), { llm: false, origin: "eval" })
  useBimChatStore.getState().clear()
}

/** Everything the reply says or shows. */
export function answerOf(reply: BimLine): string {
  const shown = reply.listShow ? showItems(reply.listShow, useTaskStore.getState().tasks).map((t) => itemTitle(t)) : []
  return [reply.text, ...(reply.evidence ?? []), ...shown].join("\n")
}

export interface AskResult {
  case: Pick<AskCase, "id" | "text" | "fact" | "code"> & { expect: string[] }
  status: CaseStatus
  /** `timeout`, `over budget`, `secrets refusal`, `missing: …`, or the error. */
  note?: string
  ms: number
  text?: string
  route?: string
  models: string[]
  neurons: TestNeuron[]
}

function neuronsOf(reply: BimLine | null): { neurons: TestNeuron[]; models: string[] } {
  const trace = reply?.traceId ? getTrace(reply.traceId) : undefined
  if (!trace) return { neurons: [], models: [] }
  const neurons = trace.events.map((e) => ({
    id: e.id,
    ...(e.parent ? { parent: e.parent } : {}),
    kind: e.kind,
    actor: e.actor,
    ...(e.agent ? { agent: e.agent } : {}),
    t0: e.t0,
    t1: e.t1,
    status: e.status,
    ...(e.note ? { note: e.note } : {}),
    ...(e.model ? { model: e.model } : {}),
    ...(e.data !== undefined ? { data: (typeof e.data === "string" ? e.data : JSON.stringify(e.data)).slice(0, NEURON_DATA) } : {}),
  }))
  return { neurons, models: [...new Set(neurons.map((n) => n.model).filter((m): m is string => !!m))] }
}

/** One question through the real turn, scored. Never throws. */
export async function askCase(
  c: Pick<AskCase, "id" | "text" | "now" | "fact" | "code"> & { expect: string[] },
  opts: { llm: boolean; budgetMs?: number; capMs?: number },
): Promise<AskResult> {
  const budget = opts.budgetMs ?? LINE_BUDGET_MS
  const cap = opts.capMs ?? HARD_CAP_MS
  const t0 = Date.now()
  const base = { case: { id: c.id, text: c.text, fact: c.fact, code: c.code, expect: c.expect } }
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const reply = await Promise.race([
      sendToBim(c.text, new Date(c.now), { llm: opts.llm, origin: "eval" }),
      new Promise<"timeout">((resolve) => (timer = setTimeout(() => resolve("timeout"), cap))),
    ])
    const ms = Date.now() - t0
    if (reply === "timeout") return { ...base, status: "error", note: "timeout", ms, models: [], neurons: [] }
    const { neurons, models } = neuronsOf(reply)
    const said = answerOf(reply)
    const missing = c.expect.filter((e) => !said.toLowerCase().includes(e.toLowerCase()))
    const note = REFUSAL.test(reply.text) ? "secrets refusal" : missing.length ? `missing: ${missing.join(", ")}` : ms > budget ? "over budget" : undefined
    // A real line with no expected fact written down is read by a person: `review`, unless it already failed.
    const status: CaseStatus = note ? "fail" : c.expect.length ? "pass" : "review"
    return { ...base, status, ...(note ? { note } : {}), ms, text: reply.text, ...(reply.route ? { route: reply.route } : {}), models, neurons }
  } catch (error) {
    return { ...base, status: "error", note: error instanceof Error ? error.message : String(error), ms: Date.now() - t0, models: [], neurons: [] }
  } finally {
    clearTimeout(timer)
  }
}

const review = (rs: readonly AskResult[]) => rs.filter((r) => r.status === "review").length

/** The nearest-rank percentile of `ms`, 0 when empty. */
export function percentile(ms: readonly number[], p: number): number {
  if (!ms.length) return 0
  const sorted = [...ms].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]!
}

export interface RunSummary {
  n: number
  pass: number
  review: number
  fail: number
  timeouts: number
  refusals: number
  overBudget: number
  passRate: number
  p50: number
  p95: number
  budgetMs: number
}

export function summarize(results: readonly AskResult[], budgetMs = LINE_BUDGET_MS): RunSummary {
  const n = results.length
  const pass = results.filter((r) => r.status === "pass").length
  const ms = results.map((r) => r.ms)
  return {
    n,
    pass,
    review: results.filter((r) => r.status === "review").length,
    fail: results.filter((r) => r.status === "fail" || r.status === "error").length,
    timeouts: results.filter((r) => r.note === "timeout").length,
    refusals: results.filter((r) => r.note === "secrets refusal").length,
    overBudget: results.filter((r) => r.note === "over budget").length,
    // Of the cases with an expected fact: a `review` case has no right answer to check.
    passRate: n - review(results) ? Math.round((pass / (n - review(results))) * 1000) / 10 : 0,
    p50: percentile(ms, 50),
    p95: percentile(ms, 95),
    budgetMs,
  }
}

/** The run as the Tests page stores it. */
export function toTestRun(
  results: readonly AskResult[],
  opts: { source: "live-test" | "vitest" | "model-eval"; variant: string; set: string; title: string; at: string; ms: number; models?: string[]; budgetMs?: number },
): TestRun {
  const s = summarize(results, opts.budgetMs)
  const cases: TestCase[] = results.map((r) => ({
    id: r.case.id,
    input: r.case.text,
    expected: `${r.case.fact} (${r.case.expect.join(" · ")})`,
    ...(r.text !== undefined ? { got: r.text } : {}),
    status: r.status,
    ms: r.ms,
    ...(r.models.length ? { models: r.models } : {}),
    tags: [r.case.code ? "code" : "model", ...(r.route ? [r.route] : [])],
    ...(r.note ? { note: r.note } : {}),
    neurons: r.neurons,
  }))
  const models = opts.models ?? [...new Set(results.flatMap((r) => r.models))]
  return {
    v: 1,
    id: `ask-bench-${opts.variant}-${opts.at}`,
    source: opts.source,
    set: opts.set,
    title: opts.title,
    agent: "bim-chat",
    variant: opts.variant,
    at: opts.at,
    ms: opts.ms,
    models,
    tags: ["S4", "ask", "latency"],
    origin: "vitest",
    summary: { ...s },
    cases,
  }
}
