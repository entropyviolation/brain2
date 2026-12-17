/**
 * scripts/bimby-threads-api.mjs — Side BIMBY threads the nightly loop can read.
 *
 * Operation, Doc Ask, and Topic chats live in the browser. This keeps a copy
 * so `npm run bim:loop` can flag a miss and aim the fix at that BIMBY.
 *
 * - `POST /api/bimby-threads`  `{ bimby, subject, lines }`. Lines merge by id.
 *   `lines: []` clears that chat. Item Expert stays on `/api/item-expert`.
 *
 * File: `<userDataDir>/private/bimby-side-threads.json` (gitignored, per user).
 * Shape: `{ threads: { <bimby>: { <subject>: { lines } } } }`. 80 lines a chat.
 * Same guards as `/api/bim-chats`.
 */
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { guardBrowserOrigin } from "../lib/ingest/request-origin.mjs"
import { guardVaultRequest, readHubToken } from "../lib/ingest/lan-gate.mjs"
import { SIDE_BIMBIES } from "../lib/bim-health/side-threads.mjs"
import { userDataDir } from "./user-scope.mjs"

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..")
const PREFIX = "/api/bimby-threads"
const HUB_TOKEN = readHubToken()
const MAX_BODY = 4 * 1024 * 1024
const MAX_LINES = 80

export const bimbyThreadsFile = () => process.env.BRAIN2_BIMBY_THREADS_FILE || path.join(userDataDir(ROOT), "private", "bimby-side-threads.json")

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, X-Brain2-User, X-Brain2-Session",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
}

function sendJson(res, status, body) {
  const json = JSON.stringify(body)
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(json), "Cache-Control": "no-store", ...CORS })
  res.end(json)
}

export function loadSideThreads(file = bimbyThreadsFile()) {
  try {
    const v = JSON.parse(fs.readFileSync(file, "utf8"))
    return v && typeof v === "object" && v.threads && typeof v.threads === "object" ? v : { threads: {} }
  } catch (e) {
    if (e && e.code === "ENOENT") return { threads: {} }
    try {
      fs.renameSync(file, `${file}.bad-${Date.now()}`)
    } catch {
      /* keep the broken file if it cannot be moved */
    }
    return { threads: {} }
  }
}

function saveSideThreads(all, file) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(all))
  fs.renameSync(tmp, file)
}

function readRaw(req, max) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on("data", (c) => {
      size += c.length
      if (size > max) {
        reject(new Error("too large"))
        req.destroy?.()
        return
      }
      chunks.push(c)
    })
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")))
    req.on("error", reject)
  })
}

const goodBimby = (id) => id !== "item-expert" && Object.prototype.hasOwnProperty.call(SIDE_BIMBIES, id)
const goodSubject = (id) => typeof id === "string" && id.length > 0 && id.length <= 500 && !/[\u0000-\u001f]/.test(id)

/** One line the loop can flag. Drops a secret and anything that is not text. */
export function slimLine(l) {
  if (!l || typeof l.text !== "string" || !l.text.trim() || /\\secret/i.test(l.text)) return null
  const who = l.who === "you" ? "you" : "bimby"
  return {
    ...(typeof l.id === "string" && l.id ? { id: l.id } : {}),
    who,
    text: l.text.slice(0, 8000),
    at: typeof l.at === "string" ? l.at : "",
    ...(l.undone ? { undone: true } : {}),
    ...(Number(l.ms) > 0 ? { ms: Number(l.ms) } : {}),
  }
}

/** Join two copies of one chat by id. The later copy wins a shared id. Capped. */
export function mergeSideLines(had, next, cap = MAX_LINES) {
  const byId = new Map()
  let n = 0
  for (const raw of [...(had ?? []), ...(next ?? [])]) {
    const l = slimLine(raw)
    if (!l) continue
    const id = l.id || `${l.who}-${l.at}-${n}`
    byId.set(id, { ...l, id })
    n++
  }
  return [...byId.values()].sort((a, b) => String(a.at).localeCompare(String(b.at)) || a.id.localeCompare(b.id)).slice(-cap)
}

export async function handleBimbyThreadsApi(req, res, pathname, deps = {}) {
  const route = String(pathname || "").replace(/\/+$/, "")
  if (route !== PREFIX) return false
  if (!guardBrowserOrigin(req, res)) return true
  if (req.method === "OPTIONS") {
    res.writeHead(204, CORS)
    res.end()
    return true
  }
  if (!guardVaultRequest(req, res, deps.token ?? HUB_TOKEN)) return true
  if (req.method !== "POST") return sendJson(res, 405, { ok: false, error: "method" }), true
  const file = deps.file || bimbyThreadsFile()
  let body
  try {
    body = JSON.parse((await readRaw(req, MAX_BODY)) || "{}")
  } catch (e) {
    sendJson(res, e instanceof Error && e.message === "too large" ? 413 : 400, { ok: false, error: "bad body" })
    return true
  }
  if (!goodBimby(body?.bimby) || !goodSubject(body?.subject) || !Array.isArray(body?.lines)) return sendJson(res, 400, { ok: false, error: "bimby" }), true
  const all = loadSideThreads(file)
  if (!all.threads[body.bimby] || typeof all.threads[body.bimby] !== "object") all.threads[body.bimby] = {}
  if (!body.lines.length) {
    delete all.threads[body.bimby][body.subject]
    if (!Object.keys(all.threads[body.bimby]).length) delete all.threads[body.bimby]
  } else {
    const had = all.threads[body.bimby][body.subject]?.lines
    all.threads[body.bimby][body.subject] = { lines: mergeSideLines(had, body.lines) }
  }
  saveSideThreads(all, file)
  sendJson(res, 200, { ok: true })
  return true
}
