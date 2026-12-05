/**
 * lib/bim-chat-test/rerun-worker.live.test.ts — The sealed BIM chat the test page reruns lines through
 *
 * Not a test. The hub (`scripts/bim-chat-test-api.mjs`) starts it with `BIM_CHAT_TEST_WORKER=1` and a port, and
 * it stays up as a small HTTP server on 127.0.0.1 until the hub stops it. It runs under vitest because the stores
 * need its browser shim, the same way the scorecard does (`lib/bim-scorecard/real-lines.live.test.ts`).
 *
 * Sealed, so nothing you do on the page reaches Brain2:
 * - The vault is the hub's copy (`data/shared-persist.json`), read into this process's own in-memory localStorage.
 *   Nothing is written back to disk. The copy is read again when the file changes, so a rerun sees today's vault.
 * - Every store goes back to that copy before each line, so a rerun never sees what the rerun before it wrote.
 * - `fetch` reaches only this Mac's Ollama (port 11434). The hub, the web, Telegram and the texts hub all answer
 *   "down", so no write can leave and no search runs (a web question answers as it does offline).
 *
 * `GET /health` → `{ ok, vaultAt }`. `POST /rerun` `{ text, now, lastBim?, llm }` → `{ ok, reply, steps, calls, ms }`.
 * Lines run one at a time. It stops on `/quit`, or when the hub process (`BIM_CHAT_TEST_PARENT`) is gone.
 */
import fs from "node:fs"
import http from "node:http"
import { describe, it, vi } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { getTrace } from "@/lib/agents/trace-store"
import type { Trace } from "@/lib/agents/trace"
import { type BimLine, sendToBim, useBimChatStore } from "@/lib/ingest/bim-chat"
import { useIngestStore } from "@/lib/ingest/ingest-store"
import { isWriteKind } from "@/lib/ingest/phone-undo"
import { resetLaneMemory } from "@/lib/bim-scorecard/replay"
import { diffSnapshots, summarizeDiff } from "@/lib/bim-scorecard/snapshot"
import { readStores } from "@/lib/bim-scorecard/store-diff"
import type { TestStep } from "./types"

const on = process.env.BIM_CHAT_TEST_WORKER === "1"
const PORT = Number(process.env.BIM_CHAT_TEST_PORT || 0)
const VAULT = process.env.BIM_CHAT_TEST_VAULT || "data/shared-persist.json"
const TEST_CHAT = "bim-chat-test"

type Store = { getState: () => object; setState: (s: object, replace?: boolean) => void; persist?: { rehydrate: () => Promise<void> | void } }

/** The stores the executor and the lanes read, as the scorecard loads them. */
async function vaultStores(): Promise<Store[]> {
  const mods = await Promise.all([
    import("@/lib/task-store").then((m) => m.useTaskStore),
    import("@/lib/ingest/ingest-store").then((m) => m.useIngestStore),
    import("@/lib/habits-store").then((m) => m.useHabitsStore),
    import("@/lib/time-tracking-store").then((m) => m.useTimeTrackingStore),
    import("@/lib/sleep-store").then((m) => m.useSleepStore),
    import("@/lib/event-store").then((m) => m.useEventStore),
    import("@/lib/work-session-store").then((m) => m.useWorkSessionStore),
    import("@/lib/pen-color-session-store").then((m) => m.usePenColorSessionStore),
  ])
  return mods as unknown as Store[]
}

let loadedMtime = 0
let vaultAt = ""
let saved: { stores: Store[]; states: object[]; items: Record<string, string> } | null = null

/** Reads the vault copy again when it changed on disk, then puts every store and key back to it. */
async function reset(): Promise<void> {
  const stat = fs.existsSync(VAULT) ? fs.statSync(VAULT) : null
  if (!saved || (stat && stat.mtimeMs !== loadedMtime)) {
    resetAllStores()
    localStorage.clear()
    const items: Record<string, string> = {}
    if (stat) {
      const raw = (JSON.parse(fs.readFileSync(VAULT, "utf8")) as { items?: Record<string, unknown> }).items ?? {}
      for (const [k, v] of Object.entries(raw)) if (typeof v === "string") items[k] = v
      loadedMtime = stat.mtimeMs
      vaultAt = new Date(stat.mtimeMs).toISOString()
    }
    for (const [k, v] of Object.entries(items)) localStorage.setItem(k, v)
    const stores = await vaultStores()
    for (const s of stores) await s.persist?.rehydrate()
    saved = { stores, states: stores.map((s) => s.getState()), items }
  } else {
    // Keys a lane wrote last time go back too, so stores that rehydrate lazily read the vault, not the last rerun.
    localStorage.clear()
    for (const [k, v] of Object.entries(saved.items)) localStorage.setItem(k, v)
    saved.stores.forEach((s, i) => s.setState(saved!.states[i]!, true))
  }
  useBimChatStore.getState().clear()
  resetLaneMemory()
}

const clip = (v: unknown, n = 3000): string | undefined => {
  if (v === undefined || v === null) return undefined
  const s = typeof v === "string" ? v : JSON.stringify(v, null, 1)
  return s.length > n ? `${s.slice(0, n)}…` : s
}

/** A Trace as the page's step list: time order, nested by `parent`. */
export function stepsOf(trace: Trace | undefined): TestStep[] {
  if (!trace) return []
  const byId = new Map(trace.events.map((e) => [e.id, e]))
  const depth = (id: string | undefined, n = 0): number => (id && byId.has(id) && n < 12 ? depth(byId.get(id)!.parent, n + 1) : n)
  return [...trace.events]
    .sort((a, b) => a.t0 - b.t0)
    .map((e) => ({
      id: e.id,
      ...(e.parent ? { parent: e.parent } : {}),
      actor: e.actor,
      kind: e.kind,
      status: e.status,
      t0: e.t0,
      t1: e.t1,
      ms: Math.max(0, Math.round(e.t1 - e.t0)),
      depth: depth(e.parent),
      ...(e.note ? { note: e.note } : {}),
      ...(e.model ? { model: e.model } : {}),
      ...(e.data !== undefined ? { data: clip(e.data) } : {}),
    }))
}

/**
 * The card a reply draws, as plain data: the line only keeps the card's id, and the card lives in its BIMBY's store.
 * Cut to 4000 characters. Without it a brain dump rerun would show its words but not the rows it proposed.
 */
async function cardOf(line: BimLine): Promise<{ kind: string; data: string } | undefined> {
  const pick = async (kind: string, read: () => Promise<unknown>) => {
    const v = await read()
    return v === undefined || v === null ? undefined : { kind, data: clip(v, 4000)! }
  }
  if (line.reportId) return pick("report", async () => (await import("@/lib/report-bimby/store")).useReportStore.getState().plans[line.reportId!])
  if (line.wireId) return pick("wire", async () => (await import("@/lib/wire-bimby/store")).useWireStore.getState().plans[line.wireId!])
  if (line.dayId) return pick("day plan", async () => (await import("@/lib/plan-bimby/day/store")).useDayPlanStore.getState().plans[line.dayId!])
  if (line.onboardId) return pick("setup", async () => (await import("@/lib/onboard-bimby/store")).useSetupStore.getState().proposals[line.onboardId!])
  if (line.habitLineId) return pick("habits", async () => (await import("@/lib/habit-helper/store")).useHabitsBimby.getState().lines.find((l) => l.id === line.habitLineId))
  if (line.listShow) {
    const show = line.listShow
    return pick("list", async () => {
      const [{ showItems }, { useTaskStore }] = await Promise.all([import("@/lib/list-show-bimby/run"), import("@/lib/task-store")])
      return { title: show.title, items: showItems(show, useTaskStore.getState().tasks).map((t) => t.title ?? t.id) }
    })
  }
  return undefined
}

type RerunBody = { text: string; now?: string; lastBim?: string; llm?: boolean }

async function rerun(body: RerunBody) {
  await reset()
  const now = body.now ? new Date(body.now) : new Date()
  const before = useIngestStore.getState().events[0]?.id
  const was = readStores()
  const t0 = Date.now()
  const line = await sendToBim(body.text, now, { llm: body.llm !== false, origin: "eval", chatId: TEST_CHAT, ...(body.lastBim ? { lastBim: body.lastBim } : {}) })
  const ms = Date.now() - t0
  const events = useIngestStore.getState().events
  const cut = before ? events.findIndex((e) => e.id === before) : events.length
  const wrote = (cut < 0 ? [] : events.slice(0, cut)).filter((e) => e.status === "applied" && isWriteKind(e.kind)).map((e) => `${e.kind}: ${e.summary ?? e.raw ?? ""}`.slice(0, 200))
  const diff = summarizeDiff(diffSnapshots(was, readStores()))
  const trace = line.traceId ? getTrace(line.traceId) : undefined
  const card = await cardOf(line)
  return {
    ok: true,
    ms,
    vaultAt,
    calls: trace?.cost.calls ?? 0,
    steps: stepsOf(trace),
    reply: {
      id: line.id,
      at: line.at,
      text: line.text,
      ...(line.route ? { route: line.route } : {}),
      ...(line.status ? { status: line.status } : {}),
      ...(line.kind ? { kind: line.kind } : {}),
      ...(line.evidence?.length ? { evidence: line.evidence } : {}),
      ...(line.general ? { general: true } : {}),
      ...(line.readAs ? { readAs: line.readAs } : {}),
      ...(line.choices?.length ? { choices: line.choices.map((c) => c.label) } : {}),
      ...(line.more?.length ? { more: line.more.map((m) => m.text) } : {}),
      ...(card ? { card } : {}),
      writes: [...new Set([...wrote, ...diff])],
    },
  }
}

const readJson = (req: http.IncomingMessage) =>
  new Promise<RerunBody>((done, fail) => {
    const parts: Buffer[] = []
    req.on("data", (c: Buffer) => parts.push(c))
    req.on("end", () => {
      try {
        done(JSON.parse(Buffer.concat(parts).toString("utf8") || "{}"))
      } catch (e) {
        fail(e)
      }
    })
    req.on("error", fail)
  })

describe.skipIf(!on)("BIM chat test rerun worker", () => {
  it("serves reruns until stopped", async () => {
    const realFetch = globalThis.fetch
    vi.stubGlobal("fetch", (url: RequestInfo | URL, init?: RequestInit) => {
      const u = String(url instanceof Request ? url.url : url)
      if (/^https?:\/\/(127\.0\.0\.1|localhost):11434\//.test(u)) return realFetch(url, init)
      return Promise.reject(new Error("sealed: no network on the BIM chat test page"))
    })
    await reset()
    let queue: Promise<unknown> = Promise.resolve()
    await new Promise<void>((stop) => {
      const server = http.createServer(async (req, res) => {
        const send = (status: number, body: unknown) => {
          const json = JSON.stringify(body)
          res.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(json) })
          res.end(json)
        }
        if (req.url === "/health") return send(200, { ok: true, vaultAt })
        if (req.url === "/quit") {
          send(200, { ok: true })
          server.close()
          return stop()
        }
        if (req.url === "/rerun" && req.method === "POST") {
          try {
            const body = await readJson(req)
            if (typeof body.text !== "string" || !body.text.trim()) return send(400, { ok: false, error: "no text" })
            const run = queue.then(() => rerun(body))
            queue = run.catch(() => {})
            return send(200, await run)
          } catch (e) {
            return send(500, { ok: false, error: e instanceof Error ? e.message : String(e) })
          }
        }
        send(404, { ok: false })
      })
      server.listen(PORT, "127.0.0.1", () => {
        const addr = server.address()
        process.stdout.write(`\nBIM_CHAT_TEST_READY ${typeof addr === "object" && addr ? addr.port : PORT}\n`)
      })
      // Stop with the hub: vitest runs this in a fork, so watch the hub's pid, not stdin.
      const parent = Number(process.env.BIM_CHAT_TEST_PARENT || 0)
      if (parent) {
        const watch = setInterval(() => {
          try {
            process.kill(parent, 0)
          } catch {
            clearInterval(watch)
            server.close()
            stop()
          }
        }, 5000)
      }
    })
    vi.unstubAllGlobals()
  }, 7 * 24 * 60 * 60 * 1000)
})
