/**
 * scripts/bim-chat-test-api.mjs — What the BIM chat test page (`/bim-chat-test`) reads and writes
 *
 * Owner only, routed by `scripts/persist-api.mjs` (so the dev and prod servers both serve it). Nothing here writes
 * the vault, the chats or any store. The one file it writes is its own: `<userDataDir>/private/bim-chat-test.json`
 * (gitignored), holding reruns and "Describe optimal" notes keyed by the line's id.
 *
 * - `GET  /api/bim-chat-test` → `TestPayload` (`lib/bim-chat-test/types.ts`): every line you sent, with its replies
 *   then (`lib/bim-chat-test/pairs.mjs`), the saved reruns and notes, and the worker's state.
 * - `POST { rerun: { id, llm? } }` reruns that line through today's BIM chat in the sealed worker
 *   (`lib/bim-chat-test/rerun-worker.live.test.ts`), with the line's own time as the clock and BIM's line before it
 *   as `lastBim`. Saves and answers `{ ok, rerun }`.
 * - `POST { note: { id, optimal } }` saves the optimal note; an empty one is removed.
 * - `POST { drop: { id, rerunId } }` removes one saved rerun.
 * - `POST { worker: "stop" }` stops the worker. It also stops itself 30 minutes after its last rerun, and when
 *   this hub process goes away.
 */
import { spawn } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { chatPairs } from "../lib/bim-chat-test/pairs.mjs"
import { bimChatsFile } from "./bim-chats-api.mjs"
import { userDataDir } from "./user-scope.mjs"

const IDLE_MS = 30 * 60 * 1000
const BOOT_MS = 4 * 60 * 1000

const readJson = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"))
  } catch {
    return fallback
  }
}

const readRows = (file) =>
  fs.existsSync(file)
    ? fs
        .readFileSync(file, "utf8")
        .split("\n")
        .flatMap((l) => {
          if (!l.trim()) return []
          try {
            return [JSON.parse(l)]
          } catch {
            return []
          }
        })
    : []

export const bimChatTestFile = (root) => process.env.BRAIN2_BIM_CHAT_TEST_FILE || path.join(userDataDir(root), "private", "bim-chat-test.json")

/** The page's own file: reruns and notes. Written atomically. */
export function loadTestState(file) {
  const raw = readJson(file, {})
  return { reruns: raw && typeof raw.reruns === "object" ? raw.reruns : {}, notes: raw && typeof raw.notes === "object" ? raw.notes : {} }
}

function saveTestState(file, state) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.tmp-${process.pid}`
  fs.writeFileSync(tmp, JSON.stringify(state))
  fs.renameSync(tmp, file)
}

/** Pairs, read again only when the chats file or the export changed. */
let pairsCache = { sig: "", pairs: [] }
export function loadPairs(root, chatsFile = bimChatsFile()) {
  const exportFile = path.join(root, "data", "bim-log-export", "bim-chat.jsonl")
  const sig = [chatsFile, exportFile].map((f) => (fs.existsSync(f) ? `${f}:${fs.statSync(f).mtimeMs}:${fs.statSync(f).size}` : `${f}:-`)).join("|")
  if (sig !== pairsCache.sig) pairsCache = { sig, pairs: chatPairs(readJson(chatsFile, null), readRows(exportFile)) }
  return pairsCache.pairs
}

// ── The sealed worker ────────────────────────────────────────────────────────

const worker = { state: "off", error: "", port: 0, proc: null, ready: null, idle: null, vaultAt: "" }

function stopWorker() {
  clearTimeout(worker.idle)
  const p = worker.proc
  Object.assign(worker, { state: "off", port: 0, proc: null, ready: null, idle: null })
  if (p && p.exitCode === null) {
    fetch(`http://127.0.0.1:${p.port}/quit`).catch(() => {})
    setTimeout(() => p.exitCode === null && p.kill("SIGTERM"), 3000).unref?.()
  }
}

function startWorker(root, vaultFile) {
  if (worker.ready) return worker.ready
  worker.state = "starting"
  worker.error = ""
  worker.ready = new Promise((resolve, reject) => {
    const proc = spawn("npx", ["vitest", "run", "lib/bim-chat-test/rerun-worker.live.test.ts", "--silent=false", "--dir", "lib/bim-chat-test"], {
      cwd: root,
      env: { ...process.env, BIM_CHAT_TEST_WORKER: "1", BIM_CHAT_TEST_PORT: "0", BIM_CHAT_TEST_VAULT: vaultFile, BIM_CHAT_TEST_PARENT: String(process.pid) },
      stdio: ["ignore", "pipe", "pipe"],
    })
    worker.proc = proc
    let tail = ""
    const boot = setTimeout(() => fail("the worker did not start in 4 minutes"), BOOT_MS)
    const fail = (why) => {
      clearTimeout(boot)
      if (worker.proc !== proc) return
      Object.assign(worker, { state: "error", error: `${why}${tail ? `\n${tail.slice(-1500)}` : ""}`, ready: null, proc: null })
      if (proc.exitCode === null) proc.kill("SIGTERM")
      reject(new Error(worker.error))
    }
    const read = (chunk) => {
      tail = (tail + chunk.toString("utf8")).slice(-6000)
      const m = /BIM_CHAT_TEST_READY (\d+)/.exec(tail)
      if (m && worker.proc === proc && worker.state === "starting") {
        clearTimeout(boot)
        proc.port = Number(m[1])
        Object.assign(worker, { state: "ready", port: proc.port })
        resolve(proc.port)
      }
    }
    proc.stdout.on("data", read)
    proc.stderr.on("data", read)
    proc.on("error", (e) => fail(e.message))
    proc.on("exit", (code) => {
      if (worker.proc !== proc) return
      if (worker.state === "starting") return fail(`the worker exited (${code})`)
      Object.assign(worker, { state: "off", port: 0, proc: null, ready: null })
    })
  })
  worker.ready.catch(() => {})
  return worker.ready
}

function touchIdle() {
  clearTimeout(worker.idle)
  worker.idle = setTimeout(stopWorker, IDLE_MS)
  worker.idle.unref?.()
}

process.once("exit", () => worker.proc?.exitCode === null && worker.proc.kill("SIGTERM"))

// ── Route ────────────────────────────────────────────────────────────────────

const newId = () => `rr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`

/**
 * @param {{ root: string, vaultFile: () => string, sendJson: Function, readBody: Function, chatsFile?: string, stateFile?: string }} ctx
 */
export async function handleBimChatTest(req, res, ctx) {
  const { root, sendJson, readBody } = ctx
  const stateFile = ctx.stateFile ?? bimChatTestFile(root)
  const workerInfo = () => ({ state: worker.state, ...(worker.error ? { error: worker.error } : {}), ...(worker.vaultAt ? { vaultAt: worker.vaultAt } : {}) })
  try {
    if (req.method === "GET") {
      const s = loadTestState(stateFile)
      sendJson(res, 200, { ok: true, pairs: loadPairs(root, ctx.chatsFile), reruns: s.reruns, notes: s.notes, worker: workerInfo() })
      return true
    }
    if (req.method !== "POST") {
      sendJson(res, 405, { ok: false, error: "Method not allowed" })
      return true
    }
    const body = JSON.parse((await readBody(req)) || "{}")

    if (body.worker === "stop") {
      stopWorker()
      sendJson(res, 200, { ok: true, worker: workerInfo() })
      return true
    }

    if (body.note && typeof body.note.id === "string" && typeof body.note.optimal === "string") {
      const s = loadTestState(stateFile)
      const optimal = body.note.optimal.slice(0, 20_000)
      if (optimal.trim()) s.notes[body.note.id] = { optimal, at: new Date().toISOString() }
      else delete s.notes[body.note.id]
      saveTestState(stateFile, s)
      sendJson(res, 200, { ok: true, note: s.notes[body.note.id] ?? null })
      return true
    }

    if (body.drop && typeof body.drop.id === "string" && typeof body.drop.rerunId === "string") {
      const s = loadTestState(stateFile)
      s.reruns[body.drop.id] = (s.reruns[body.drop.id] ?? []).filter((r) => r.id !== body.drop.rerunId)
      if (!s.reruns[body.drop.id].length) delete s.reruns[body.drop.id]
      saveTestState(stateFile, s)
      sendJson(res, 200, { ok: true })
      return true
    }

    if (body.rerun && typeof body.rerun.id === "string") {
      const pair = loadPairs(root, ctx.chatsFile).find((p) => p.id === body.rerun.id)
      if (!pair) {
        sendJson(res, 404, { ok: false, error: "no such line" })
        return true
      }
      const llm = body.rerun.llm !== false
      const t0 = Date.now()
      let rerun
      try {
        const port = await startWorker(root, ctx.vaultFile())
        const r = await fetch(`http://127.0.0.1:${port}/rerun`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: pair.text, now: pair.at, ...(pair.lastBim ? { lastBim: pair.lastBim } : {}), llm }),
        })
        const out = await r.json()
        if (!out.ok) throw new Error(out.error || `worker answered ${r.status}`)
        if (out.vaultAt) worker.vaultAt = out.vaultAt
        rerun = { id: newId(), at: new Date().toISOString(), llm, now: pair.at, ms: out.ms, reply: out.reply, steps: out.steps, calls: out.calls }
      } catch (e) {
        rerun = { id: newId(), at: new Date().toISOString(), llm, now: pair.at, ms: Date.now() - t0, error: e instanceof Error ? e.message.slice(0, 2000) : String(e) }
      }
      touchIdle()
      const s = loadTestState(stateFile)
      s.reruns[pair.id] = [...(s.reruns[pair.id] ?? []), rerun]
      saveTestState(stateFile, s)
      sendJson(res, 200, { ok: !rerun.error, rerun, worker: workerInfo() })
      return true
    }

    sendJson(res, 400, { ok: false, error: "unknown request" })
    return true
  } catch (e) {
    sendJson(res, 500, { ok: false, error: e instanceof Error ? e.message : String(e) })
    return true
  }
}
