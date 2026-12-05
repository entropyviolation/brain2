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
 * - `POST { add: { text, lastBim? } }` saves a line you typed on the page (`source: "typed"`). It reruns like any
 *   other line, with the time you typed it as its clock. `POST { remove: { id } }` removes a typed line and its reruns.
 * - `POST { delete: { ids } }` deletes lines from the page: a typed line is removed for good (with its reruns, note
 *   and tags); a line from a chat is only hidden (`hidden`), so the chats are untouched and it can come back.
 *   `POST { restore: { ids } }` unhides chat lines.
 *
 * - `POST { tag: { ids, add?, remove? } }` adds or removes labels ("simple", "food", "tracking") on one or more lines.
 *   Tags are the page's own; they group lines to filter, select and export.
 *
 * Every rerun is stamped with the BIM build that answered it (`build`: the git commit and a hash of the code under
 * `lib/`), so reruns of one line across BIM chat changes stack and compare. When the code changed since the worker
 * started, the worker restarts before the next rerun, so a rerun never answers with old code.
 */
import { execFileSync, spawn } from "node:child_process"
import crypto from "node:crypto"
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
  const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {})
  const hidden = Array.isArray(raw?.hidden) ? raw.hidden.filter((id) => typeof id === "string") : []
  return { reruns: obj(raw?.reruns), notes: obj(raw?.notes), typed: obj(raw?.typed), tags: obj(raw?.tags), hidden }
}

/** A tag as kept: spaces squashed, at most 40 characters. Empty means none. */
export const cleanTag = (t) => (typeof t === "string" ? t.replace(/\s+/g, " ").trim().slice(0, 40) : "")

/** `have` with `add` put in and `remove` taken out; case-blind, so "Food" and "food" are one tag (the first kept). */
export function editTags(have, add = [], remove = []) {
  const out = [...(have ?? [])]
  const key = (t) => t.toLowerCase()
  for (const t of add.map(cleanTag).filter(Boolean)) if (!out.some((h) => key(h) === key(t))) out.push(t)
  const gone = new Set(remove.map(cleanTag).filter(Boolean).map(key))
  return out.filter((t) => !gone.has(key(t)))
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

/** The lines you typed on the page, as pairs. */
export function typedPairs(typed) {
  return Object.values(typed)
    .filter((t) => t && typeof t.id === "string" && typeof t.text === "string")
    .map((t) => ({
      id: t.id,
      at: t.at,
      text: t.text,
      chatId: "typed",
      chatTitle: "typed here",
      source: "typed",
      ...(t.lastBim ? { lastBim: t.lastBim } : {}),
      replies: [],
    }))
}

const allPairs = (root, chatsFile, typed) => [...loadPairs(root, chatsFile), ...typedPairs(typed)].sort((a, b) => a.at.localeCompare(b.at))

// ── The BIM build ────────────────────────────────────────────────────────────

const CODE_FILE = /\.(ts|tsx|mjs|js|cjs|json)$/
const NOT_CODE = /\.(test|spec)\.ts$|\.live\.test\.ts$/

function codeFiles(dir, out = []) {
  let entries = []
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const e of entries) {
    if (e.name.startsWith(".") || e.name === "node_modules") continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) codeFiles(p, out)
    else if (CODE_FILE.test(e.name) && !NOT_CODE.test(e.name)) out.push(p)
  }
  return out
}

let buildCache = { sig: "", build: null }

/**
 * The BIM build: `{ id, commit, code }`. `code` hashes the content of every code file under `lib/` (tests left out),
 * so the same code gives the same id whether or not it is committed. `sig` (paths, sizes, times) is cheap and is
 * what tells a stale worker; the content hash is only read again when it moved.
 */
export function bimBuild(root) {
  const files = codeFiles(path.join(root, "lib")).sort()
  const sig = files
    .map((f) => {
      const st = fs.statSync(f, { throwIfNoEntry: false })
      return st ? `${f}:${st.size}:${st.mtimeMs}` : f
    })
    .join("|")
  if (sig === buildCache.sig && buildCache.build) return { sig, build: buildCache.build }
  const h = crypto.createHash("sha1")
  for (const f of files) {
    h.update(path.relative(root, f))
    h.update("\0")
    try {
      h.update(fs.readFileSync(f))
    } catch {}
    h.update("\0")
  }
  const code = h.digest("hex").slice(0, 7)
  let commit = ""
  try {
    commit = execFileSync("git", ["rev-parse", "--short=8", "HEAD"], { cwd: root, stdio: ["ignore", "pipe", "ignore"] }).toString().trim()
  } catch {}
  const build = { id: code, code, ...(commit ? { commit } : {}) }
  buildCache = { sig, build }
  return { sig, build }
}

// ── The sealed worker ────────────────────────────────────────────────────────

const worker = { state: "off", error: "", port: 0, proc: null, ready: null, idle: null, vaultAt: "", sig: "", build: null, inflight: 0 }

function stopWorker() {
  clearTimeout(worker.idle)
  const p = worker.proc
  Object.assign(worker, { state: "off", port: 0, proc: null, ready: null, idle: null, sig: "", build: null })
  if (p && p.exitCode === null) {
    fetch(`http://127.0.0.1:${p.port}/quit`).catch(() => {})
    setTimeout(() => p.exitCode === null && p.kill("SIGTERM"), 3000).unref?.()
  }
}

function startWorker(root, vaultFile) {
  const { sig, build } = bimBuild(root)
  // BIM code changed since this worker loaded it: start a fresh one, so the rerun answers with the code as it is now.
  // Not while a rerun is still running on it; that one and any queued with it keep the build they started on.
  if (worker.ready && worker.sig && worker.sig !== sig && worker.inflight === 0) stopWorker()
  if (worker.ready) return worker.ready
  worker.state = "starting"
  worker.error = ""
  worker.sig = sig
  worker.build = build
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

const newId = (pre = "rr") => `${pre}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`

/**
 * @param {{ root: string, vaultFile: () => string, sendJson: Function, readBody: Function, chatsFile?: string, stateFile?: string }} ctx
 */
export async function handleBimChatTest(req, res, ctx) {
  const { root, sendJson, readBody } = ctx
  const stateFile = ctx.stateFile ?? bimChatTestFile(root)
  const workerInfo = () => ({
    state: worker.state,
    ...(worker.error ? { error: worker.error } : {}),
    ...(worker.vaultAt ? { vaultAt: worker.vaultAt } : {}),
    ...(worker.build ? { build: worker.build } : {}),
  })
  try {
    if (req.method === "GET") {
      const s = loadTestState(stateFile)
      let build
      try {
        build = bimBuild(root).build
      } catch {}
      sendJson(res, 200, { ok: true, pairs: allPairs(root, ctx.chatsFile, s.typed), reruns: s.reruns, notes: s.notes, tags: s.tags, hidden: s.hidden, worker: workerInfo(), ...(build ? { build } : {}) })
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

    if (body.tag && Array.isArray(body.tag.ids)) {
      const ids = body.tag.ids.filter((x) => typeof x === "string").slice(0, 5000)
      const add = Array.isArray(body.tag.add) ? body.tag.add : []
      const remove = Array.isArray(body.tag.remove) ? body.tag.remove : []
      const s = loadTestState(stateFile)
      const changed = {}
      for (const id of ids) {
        const next = editTags(s.tags[id], add, remove)
        if (next.length) s.tags[id] = next
        else delete s.tags[id]
        changed[id] = next
      }
      saveTestState(stateFile, s)
      sendJson(res, 200, { ok: true, tags: changed })
      return true
    }

    if (body.add && typeof body.add.text === "string") {
      const text = body.add.text.trim().slice(0, 4000)
      if (!text) {
        sendJson(res, 400, { ok: false, error: "no text" })
        return true
      }
      const s = loadTestState(stateFile)
      const lastBim = typeof body.add.lastBim === "string" ? body.add.lastBim.trim().slice(0, 4000) : ""
      const line = { id: newId("typed"), at: new Date().toISOString(), text, ...(lastBim ? { lastBim } : {}) }
      s.typed[line.id] = line
      saveTestState(stateFile, s)
      sendJson(res, 200, { ok: true, pair: typedPairs({ [line.id]: line })[0] })
      return true
    }

    if (body.remove && typeof body.remove.id === "string") {
      const s = loadTestState(stateFile)
      if (!s.typed[body.remove.id]) {
        sendJson(res, 404, { ok: false, error: "only a typed line can be removed" })
        return true
      }
      delete s.typed[body.remove.id]
      delete s.reruns[body.remove.id]
      delete s.notes[body.remove.id]
      delete s.tags[body.remove.id]
      s.hidden = s.hidden.filter((id) => id !== body.remove.id)
      saveTestState(stateFile, s)
      sendJson(res, 200, { ok: true })
      return true
    }

    // Delete from this page. A typed line goes for good; a line from a chat is hidden, so the chats stay as they are.
    if (body.delete && Array.isArray(body.delete.ids)) {
      const ids = body.delete.ids.filter((x) => typeof x === "string").slice(0, 5000)
      const s = loadTestState(stateFile)
      const hidden = new Set(s.hidden)
      const removed = []
      for (const id of ids) {
        if (s.typed[id]) {
          delete s.typed[id]
          delete s.reruns[id]
          delete s.notes[id]
          delete s.tags[id]
          hidden.delete(id)
          removed.push(id)
        } else {
          hidden.add(id)
        }
      }
      // A cap, so a page deleted from for years cannot grow its own file without end.
      s.hidden = [...hidden].slice(-20_000)
      saveTestState(stateFile, s)
      sendJson(res, 200, { ok: true, hidden: s.hidden, removed })
      return true
    }

    if (body.restore && Array.isArray(body.restore.ids)) {
      const ids = new Set(body.restore.ids.filter((x) => typeof x === "string"))
      const s = loadTestState(stateFile)
      s.hidden = s.hidden.filter((id) => !ids.has(id))
      saveTestState(stateFile, s)
      sendJson(res, 200, { ok: true, hidden: s.hidden })
      return true
    }

    if (body.rerun && typeof body.rerun.id === "string") {
      const pair = allPairs(root, ctx.chatsFile, loadTestState(stateFile).typed).find((p) => p.id === body.rerun.id)
      if (!pair) {
        sendJson(res, 404, { ok: false, error: "no such line" })
        return true
      }
      const llm = body.rerun.llm !== false
      const t0 = Date.now()
      let rerun
      let build = null
      let ready
      try {
        ready = startWorker(root, ctx.vaultFile())
        build = worker.build
      } catch (e) {
        ready = Promise.reject(e)
        ready.catch(() => {})
      }
      worker.inflight++
      try {
        const port = await ready
        const r = await fetch(`http://127.0.0.1:${port}/rerun`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: pair.text, now: pair.at, ...(pair.lastBim ? { lastBim: pair.lastBim } : {}), llm }),
        })
        const out = await r.json()
        if (!out.ok) throw new Error(out.error || `worker answered ${r.status}`)
        if (out.vaultAt) worker.vaultAt = out.vaultAt
        rerun = { id: newId(), at: new Date().toISOString(), llm, now: pair.at, ms: out.ms, ...(build ? { build } : {}), reply: out.reply, steps: out.steps, calls: out.calls }
      } catch (e) {
        rerun = {
          id: newId(),
          at: new Date().toISOString(),
          llm,
          now: pair.at,
          ms: Date.now() - t0,
          ...(build ? { build } : {}),
          error: e instanceof Error ? e.message.slice(0, 2000) : String(e),
        }
      } finally {
        worker.inflight = Math.max(0, worker.inflight - 1)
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
