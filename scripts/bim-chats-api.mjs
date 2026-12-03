/**
 * scripts/bim-chats-api.mjs — BIM chats shared by the Mac app and the iPhone app.
 *
 * - `GET  /api/bim-chats`                 every chat, whole.
 * - `GET  /api/bim-chats?since=<seq>`     only what changed after that hub `seq` (new lines, names, tombstones).
 * - `GET  /api/bim-chats?ids=a,b`         those chats whole (a device that saw only a chat's new lines).
 * - `POST /api/bim-chats`                 `{ device, convos, gone }`, merged by `lib/bim-chat-sync/merge.mjs`.
 *                                         Answers `{ ok, seq }`; a device drops a line from its outbox only then.
 *
 * Kept in `<userDataDir>/private/bim-chats.json` (gitignored, per user). The hub keeps every line: no cap.
 * Written atomically (tmp + rename). A public website Origin is refused; a caller off this Mac needs the hub
 * token or a signed-in session (`guardVaultRequest`). Not a Next.js route. Both dev and prod servers call it.
 */
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { guardBrowserOrigin } from "../lib/ingest/request-origin.mjs"
import { guardVaultRequest, readHubToken } from "../lib/ingest/lan-gate.mjs"
import { emptyHub, mergePush, normalizeHub, readSince } from "../lib/bim-chat-sync/merge.mjs"
import { userDataDir } from "./user-scope.mjs"

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..")
const PREFIX = "/api/bim-chats"
const HUB_TOKEN = readHubToken()
export const BIM_CHATS_MAX_BODY = 32 * 1024 * 1024

export const bimChatsFile = () => process.env.BRAIN2_BIM_CHATS_FILE || path.join(userDataDir(ROOT), "private", "bim-chats.json")

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, X-Brain2-User, X-Brain2-Session",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
}

function sendJson(res, status, body) {
  const json = JSON.stringify(body)
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(json), "Cache-Control": "no-store", ...CORS })
  res.end(json)
}

/** Parsed files by path, kept while the file's mtime is unchanged: two devices poll every ~20 s. */
const cache = new Map()

export function loadBimChats(file = bimChatsFile()) {
  let stat
  try {
    stat = fs.statSync(file)
  } catch {
    return emptyHub()
  }
  const hit = cache.get(file)
  if (hit && hit.mtimeMs === stat.mtimeMs && hit.size === stat.size) return hit.hub
  // A file that does not parse is kept aside, never written over.
  let hub
  try {
    hub = normalizeHub(JSON.parse(fs.readFileSync(file, "utf8")))
  } catch {
    const aside = `${file}.bad-${Date.now()}`
    fs.renameSync(file, aside)
    console.warn(`[bim-chats] ${file} did not parse; kept as ${aside}`)
    hub = emptyHub()
  }
  cache.set(file, { mtimeMs: stat.mtimeMs, size: stat.size, hub })
  return hub
}

export function saveBimChats(hub, file = bimChatsFile()) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(hub))
  fs.renameSync(tmp, file)
  const stat = fs.statSync(file)
  cache.set(file, { mtimeMs: stat.mtimeMs, size: stat.size, hub })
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

export async function handleBimChatsApi(req, res, pathname, deps = {}) {
  const route = String(pathname || "").replace(/\/+$/, "")
  if (route !== PREFIX) return false
  if (!guardBrowserOrigin(req, res)) return true
  if (req.method === "OPTIONS") {
    res.writeHead(204, CORS)
    res.end()
    return true
  }
  if (!guardVaultRequest(req, res, deps.token ?? HUB_TOKEN)) return true
  const file = deps.file || bimChatsFile()

  if (req.method === "GET") {
    const q = new URL(req.url || "/", "http://hub").searchParams
    const since = Math.max(0, Number(q.get("since")) || 0)
    const ids = (q.get("ids") || "").split(",").filter(Boolean).slice(0, 200)
    sendJson(res, 200, { ok: true, ...readSince(loadBimChats(file), since, ids) })
    return true
  }

  if (req.method === "POST") {
    let body
    try {
      body = JSON.parse((await readRaw(req, BIM_CHATS_MAX_BODY)) || "{}")
    } catch (e) {
      sendJson(res, e instanceof Error && e.message === "too large" ? 413 : 400, { ok: false, error: "bad body" })
      return true
    }
    const hub = loadBimChats(file)
    if (mergePush(hub, body, body?.device)) saveBimChats(hub, file)
    sendJson(res, 200, { ok: true, seq: hub.seq })
    return true
  }

  sendJson(res, 405, { ok: false, error: "method" })
  return true
}
