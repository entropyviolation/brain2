/**
 * scripts/item-expert-api.mjs — Item Expert threads shared by the Mac app and the iPhone app.
 *
 * - `GET  /api/item-expert?item=<id>`  that item's thread `{ lines, clearedAt }`.
 * - `POST /api/item-expert`            `{ item, lines, clearedAt }`, merged by
 *                                       `lib/item-expert-bimby/thread-merge.mjs`. Answers the merged thread.
 *
 * Kept in `<userDataDir>/private/item-expert-threads.json` (gitignored, per user), 200 lines an item.
 * Written atomically (tmp + rename). Same guards as `/api/bim-chats`: a public website Origin is refused;
 * a caller off this Mac needs the hub token or a signed-in session. Both dev and prod servers call it.
 */
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { guardBrowserOrigin } from "../lib/ingest/request-origin.mjs"
import { guardVaultRequest, readHubToken } from "../lib/ingest/lan-gate.mjs"
import { mergeThread, normalizeThread, sameThread } from "../lib/item-expert-bimby/thread-merge.mjs"
import { userDataDir } from "./user-scope.mjs"

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..")
const PREFIX = "/api/item-expert"
const HUB_TOKEN = readHubToken()
const MAX_BODY = 4 * 1024 * 1024

export const itemExpertFile = () => process.env.BRAIN2_ITEM_EXPERT_FILE || path.join(userDataDir(ROOT), "private", "item-expert-threads.json")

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

export function loadThreads(file = itemExpertFile()) {
  try {
    const v = JSON.parse(fs.readFileSync(file, "utf8"))
    return v && typeof v === "object" && v.threads && typeof v.threads === "object" ? v : { threads: {} }
  } catch (e) {
    if (e && e.code === "ENOENT") return { threads: {} }
    // A file that does not parse is kept aside, never written over.
    try {
      fs.renameSync(file, `${file}.bad-${Date.now()}`)
    } catch {}
    return { threads: {} }
  }
}

function saveThreads(all, file) {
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

const goodId = (id) => typeof id === "string" && id.length > 0 && id.length < 200

export async function handleItemExpertApi(req, res, pathname, deps = {}) {
  const route = String(pathname || "").replace(/\/+$/, "")
  if (route !== PREFIX) return false
  if (!guardBrowserOrigin(req, res)) return true
  if (req.method === "OPTIONS") {
    res.writeHead(204, CORS)
    res.end()
    return true
  }
  if (!guardVaultRequest(req, res, deps.token ?? HUB_TOKEN)) return true
  const file = deps.file || itemExpertFile()

  if (req.method === "GET") {
    const item = new URL(req.url || "/", "http://hub").searchParams.get("item")
    if (!goodId(item)) return sendJson(res, 400, { ok: false, error: "item" }), true
    sendJson(res, 200, { ok: true, thread: normalizeThread(loadThreads(file).threads[item]) })
    return true
  }

  if (req.method === "POST") {
    let body
    try {
      body = JSON.parse((await readRaw(req, MAX_BODY)) || "{}")
    } catch (e) {
      sendJson(res, e instanceof Error && e.message === "too large" ? 413 : 400, { ok: false, error: "bad body" })
      return true
    }
    if (!goodId(body?.item)) return sendJson(res, 400, { ok: false, error: "item" }), true
    const all = loadThreads(file)
    const had = normalizeThread(all.threads[body.item])
    const merged = mergeThread(had, { lines: body.lines, clearedAt: body.clearedAt })
    if (!sameThread(had, merged)) {
      all.threads[body.item] = merged
      saveThreads(all, file)
    }
    sendJson(res, 200, { ok: true, thread: merged })
    return true
  }

  sendJson(res, 405, { ok: false, error: "method" })
  return true
}
