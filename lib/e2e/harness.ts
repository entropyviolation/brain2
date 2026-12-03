/**
 * lib/e2e/harness.ts — One chain, one hop at a time, recorded
 *
 * An end-to-end flow types a line into BIM chat and follows the write through every store and sync it reaches
 * (docs/AGENT_LAB_TEST_PROPOSAL.md §4, §5.3). Each hop is one `hop(...)` call: the step runs, its store check
 * runs, and the hop is kept as a neuron (line → lane → store → sync → store). A failing check is kept as a
 * failed neuron and still fails the test.
 *
 * `flowCase` turns the hops into a test case, and `flowRun` turns cases into a run, in the shape of
 * `TestCase` / `TestRun` (source `vitest`) from `lib/test-runs/types.ts`. That file is not on this branch yet,
 * so the shapes are written out here; they match it field for field and can switch to an import when it lands.
 *
 * `openChat` and `settle` are the shared start and wait every chain needs. Code only: no model is called.
 */
import { useBimChatStore } from "@/lib/ingest/bim-chat"
import { useKitchenStore } from "@/lib/kitchen-store"
import { useTaskStore } from "@/lib/task-store"
import type { List, Task } from "@/lib/types"
import { resetAllStores } from "@/tests/test-utils"

/** What a hop is: the typed line, the lane that took it, a store it wrote, a sync between stores, or a person's act. */
export type HopKind = "line" | "lane" | "store" | "sync" | "act"

/** `TestNeuron` from `lib/test-runs/types.ts`. */
export interface FlowNeuron {
  id: string
  parent?: string
  kind: string
  actor: string
  agent?: string
  t0: number
  t1: number
  status: string
  note?: string
  model?: string
  data?: string
}

/** `TestCase` from `lib/test-runs/types.ts`. */
export interface FlowCase {
  id: string
  input: string
  expected?: string
  got?: string
  status: "pass" | "fail" | "review" | "decline" | "error" | "skip"
  ms?: number
  models?: string[]
  tags?: string[]
  note?: string
  neurons: FlowNeuron[]
}

/** `TestRun` from `lib/test-runs/types.ts`, with `source: "vitest"`. */
export interface FlowRun {
  v: 1
  id: string
  source: "vitest"
  set: string
  title: string
  variant?: string
  at: string
  ms?: number
  models: string[]
  tags: string[]
  origin: "vitest"
  summary?: Record<string, number | string>
  cases: FlowCase[]
}

/** `NEURON_DATA` from `lib/test-runs/types.ts`. */
const NEURON_DATA = 4000

export interface Flow {
  /** Stable case id, so two runs line up. */
  id: string
  /** The exact line typed. */
  input: string
  hops: FlowNeuron[]
  start: number
}

export function startFlow(id: string, input: string): Flow {
  return { id, input, hops: [], start: Date.now() }
}

/**
 * Run one hop. `step` does the act (send a line, tick, save a plate) and returns the store rows that prove it,
 * or throws. The rows ride on the neuron as `data`. A throw is kept as a failed hop, then thrown again.
 */
export async function hop<T>(flow: Flow, kind: HopKind, actor: string, note: string, step: () => T | Promise<T>): Promise<T> {
  const t0 = Date.now() - flow.start
  const neuron: FlowNeuron = { id: `${flow.id}:${flow.hops.length + 1}`, kind, actor, t0, t1: t0, status: "pass", note }
  flow.hops.push(neuron)
  try {
    const out = await step()
    neuron.t1 = Date.now() - flow.start
    if (out !== undefined) neuron.data = JSON.stringify(out).slice(0, NEURON_DATA)
    return out
  } catch (err) {
    neuron.t1 = Date.now() - flow.start
    neuron.status = "fail"
    neuron.data = String(err instanceof Error ? err.message : err).slice(0, NEURON_DATA)
    throw err
  }
}

/** The chain as one case: pass when every hop passed. */
export function flowCase(flow: Flow, expected: string, tags: string[] = []): FlowCase {
  const failed = flow.hops.find((h) => h.status !== "pass")
  return {
    id: flow.id,
    input: flow.input,
    expected,
    got: flow.hops.map((h) => `${h.kind}:${h.actor}:${h.status}`).join(" → "),
    status: failed ? "fail" : "pass",
    ms: flow.hops.at(-1)?.t1 ?? 0,
    models: [],
    tags: ["e2e", ...tags],
    ...(failed ? { note: `${failed.actor}: ${failed.data ?? failed.note ?? ""}`.slice(0, 200) } : {}),
    neurons: flow.hops,
  }
}

export function flowRun(set: string, title: string, cases: FlowCase[], at = new Date()): FlowRun {
  const pass = cases.filter((c) => c.status === "pass").length
  return {
    v: 1,
    id: `${set}-${at.getTime()}`,
    source: "vitest",
    set,
    title,
    variant: "code only, real stores, syncs started",
    at: at.toISOString(),
    ms: cases.reduce((n, c) => n + (c.ms ?? 0), 0),
    models: [],
    tags: ["e2e"],
    origin: "vitest",
    summary: { pass, fail: cases.length - pass, hops: cases.reduce((n, c) => n + c.neurons.length, 0) },
    cases,
  }
}

/** Microtasks and one macrotask: every sync's `later` write has landed. */
export const settle = () => new Promise((r) => setTimeout(r, 0))

export const list = (id: string, name: string) => ({ id, name, color: "#999", createdAt: new Date(2026, 0, 1) }) as List

/**
 * Fresh stores and an open BIM chat. `lists` seeds Lists (the vault's list names); the Kitchen starts empty.
 * `title` names the chat, which some lanes read.
 */
export function openChat(opts: { lists: List[]; tasks?: Task[]; title?: string }): void {
  resetAllStores()
  useKitchenStore.setState({ foods: [], recipes: [], stock: [], plates: [], plan: [], grocery: [] })
  useTaskStore.setState({ lists: opts.lists, tasks: opts.tasks ?? [], folders: [] } as never)
  useBimChatStore.setState({
    lines: [],
    past: [],
    openId: `convo-${Math.random()}`,
    openStartedAt: "",
    openMeta: opts.title ? { title: opts.title, titleBy: "you" } : { title: "" },
    busy: false,
    queued: 0,
  } as never)
}

/** Type a line into BIM chat and wait for its writes and the syncs after them. */
export async function say(text: string): Promise<void> {
  await useBimChatStore.getState().send(text)
  await settle()
}

/** The lane on BIM's last reply: the first word of its route ("KITCHEN · grocery · 1 item" → "KITCHEN"). */
export function lastLane(): string | null {
  const reply = useBimChatStore.getState().lines.filter((l) => l.who === "bim").at(-1)
  const route = (reply as { route?: string } | undefined)?.route
  return route ? route.split("·")[0]!.trim() : null
}
