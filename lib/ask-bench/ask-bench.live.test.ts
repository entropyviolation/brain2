/**
 * Live, opt-in: the S4 Ask set through BIM chat with LLM on and this Mac's local model, scored on the expected fact
 * and the time each line took. Skipped unless ASK_BENCH=1.
 *
 *   ASK_BENCH=1 npx vitest run lib/ask-bench/ask-bench.live.test.ts
 *
 * - Public cases (`set.ts`): each on empty stores plus its seed.
 * - The person's own Ask lines: `ASK_BENCH_FILE` (default `<data>/ask-bench/2026-12-01-real-ask.jsonl`, gitignored),
 *   asked now against the hub's vault copy (`<data>/shared-persist.json`), each from the same copy. A line with no
 *   expected fact is `review`. Missing file: only the public cases run.
 * - `<data>` is `ASK_BENCH_DATA`, default `data` (a worktree passes the main checkout's `data/`).
 * - Budget: `ASK_BENCH_BUDGET_MS` per line (default 10 s, Patch 7); past `ASK_BENCH_CAP_MS` (default 45 s) a line is
 *   a `timeout`, a named miss. p50 and p95 go on the run's summary.
 * - Out: a `TestRun` (source `live-test`) appended to `<data>/bim-flow-runs/<date>.jsonl` as kind `test-run`, the
 *   record the Tests page reads, and printed. Nothing asserts a score: the run is the result.
 */

import fs from "node:fs"
import path from "node:path"
import { describe, expect, it, vi } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { chatCrew, forgetChatCrew } from "@/lib/bim-flow/chat-models"
import { ollamaCall } from "@/lib/bim-flow/ollama"
import { useBimChatStore, useBimFactsStore } from "@/lib/ingest/bim-chat"
import { askCase, HARD_CAP_MS, LINE_BUDGET_MS, seedStores, summarize, toTestRun, type AskResult } from "./run"
import { S4_CASES } from "./set"

const live = process.env.ASK_BENCH === "1"
const DATA = process.env.ASK_BENCH_DATA ?? "data"
const FILE = process.env.ASK_BENCH_FILE ?? path.join(DATA, "ask-bench/2026-12-01-real-ask.jsonl")
const BUDGET = Number(process.env.ASK_BENCH_BUDGET_MS ?? LINE_BUDGET_MS)
const CAP = Number(process.env.ASK_BENCH_CAP_MS ?? HARD_CAP_MS)

interface RealLine {
  id: string
  text: string
  fact: string
  expect: string[]
  code: boolean
}

function realLines(): RealLine[] {
  if (!fs.existsSync(FILE)) return []
  return fs
    .readFileSync(FILE, "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as RealLine)
}

/** Loads the vault copy into the stores once; returns a reset that puts them back to it. */
async function vaultReset(): Promise<(() => void) | null> {
  const file = path.join(DATA, "shared-persist.json")
  if (!fs.existsSync(file)) return null
  resetAllStores()
  const items = (JSON.parse(fs.readFileSync(file, "utf8")) as { items?: Record<string, unknown> }).items ?? {}
  for (const [k, v] of Object.entries(items)) if (typeof v === "string") localStorage.setItem(k, v)
  const stores = (await Promise.all([
    import("@/lib/task-store").then((m) => m.useTaskStore),
    import("@/lib/ingest/ingest-store").then((m) => m.useIngestStore),
    import("@/lib/habits-store").then((m) => m.useHabitsStore),
    import("@/lib/time-tracking-store").then((m) => m.useTimeTrackingStore),
    import("@/lib/sleep-store").then((m) => m.useSleepStore),
    import("@/lib/event-store").then((m) => m.useEventStore),
    import("@/lib/ingest/bim-chat").then((m) => m.useBimFactsStore),
  ])) as unknown as { getState: () => object; setState: (s: object, replace?: boolean) => void; persist?: { rehydrate: () => Promise<void> | void } }[]
  for (const s of stores) await s.persist?.rehydrate()
  const saved = stores.map((s) => s.getState())
  return () => {
    stores.forEach((s, i) => s.setState(saved[i]!, true))
    useBimChatStore.getState().clear()
  }
}

/** One short call per crew model, so the run's times are warm. */
async function warm(): Promise<string[]> {
  forgetChatCrew()
  const crew = await chatCrew()
  if (!crew) return []
  const models = [...new Set([crew.route[0], crew.gate[0], crew.pick[0], crew.main].filter((m): m is string => !!m))]
  for (const model of models) {
    try {
      await ollamaCall(model, AbortSignal.timeout(180_000))({ system: "Answer with JSON.", user: 'Say {"ok":true}.', schema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] }, maxTokens: 10 })
    } catch {}
  }
  return models
}

const fmt = (r: AskResult) => `${r.status.padEnd(6)} ${String(r.ms).padStart(6)}ms  ${r.case.text.slice(0, 60).padEnd(60)}  ${r.note ?? ""}${r.route ? `  [${r.route}]` : ""}`

describe.skipIf(!live)("Ask bench, live (S4, local model)", () => {
  it("asks every line with LLM on, scores the fact and the time, and keeps the run", async () => {
    // Only this Mac's model daemon may be reached: no web, no texts hub, no flow archive.
    const realFetch = globalThis.fetch
    vi.stubGlobal("fetch", (url: RequestInfo | URL, init?: RequestInit) => {
      const u = String(url instanceof Request ? url.url : url)
      if (/^https?:\/\/(127\.0\.0\.1|localhost):11434\//.test(u)) return realFetch(url, init)
      return Promise.reject(new Error("no network in the Ask bench"))
    })
    const models = await warm()
    const t0 = Date.now()
    const results: AskResult[] = []
    for (const c of S4_CASES) {
      resetAllStores()
      useBimChatStore.getState().clear()
      useBimFactsStore.getState().set([])
      await seedStores(c.seed)
      const r = await askCase(c, { llm: true, budgetMs: BUDGET, capMs: CAP })
      results.push(r)
      process.stdout.write(`${fmt(r)}\n`)
    }
    const real = realLines()
    const reset = real.length ? await vaultReset() : null
    for (const l of real) {
      reset?.()
      const r = await askCase({ ...l, now: new Date().toISOString() }, { llm: true, budgetMs: BUDGET, capMs: CAP })
      results.push(r)
      process.stdout.write(`${fmt(r)}\n`)
    }
    const at = new Date().toISOString()
    const run = toTestRun(results, {
      source: "live-test",
      variant: "llm",
      set: "ask-bench:s4",
      title: `S4 Ask set · LLM on · ${S4_CASES.length} public + ${real.length} own lines`,
      at,
      ms: Date.now() - t0,
      models,
      budgetMs: BUDGET,
    })
    const s = summarize(results, BUDGET)
    const dir = path.join(DATA, "bim-flow-runs")
    fs.mkdirSync(dir, { recursive: true })
    fs.appendFileSync(path.join(dir, `${at.slice(0, 10)}.jsonl`), `${JSON.stringify({ archivedAt: at, kind: "test-run", record: run })}\n`)
    process.stdout.write(
      `\nAsk bench: ${s.pass}/${s.n - s.review} pass (${s.passRate}%), ${s.review} review, ${s.fail} fail · ${s.timeouts} timeout · ${s.refusals} refusal · ${s.overBudget} over budget\n` +
        `p50 ${s.p50}ms · p95 ${s.p95}ms (budget ${BUDGET}ms per line) · models ${models.join(", ") || "none"}\n`,
    )
    vi.unstubAllGlobals()
    expect(run.cases.length).toBeGreaterThan(0)
  }, 60 * 60 * 1000)
})
