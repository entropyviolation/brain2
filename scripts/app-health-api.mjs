/**
 * scripts/app-health-api.mjs — Each user's app crashes and screen opens, kept on the hub for the admin.
 *
 * - `POST /api/app-health`  `{ device, events: [{ t: "error" | "screen", at, ... }] }` → `{ ok, kept }`.
 *
 * Appended to `<userDataDir>/private/app-health.jsonl` (gitignored, per user), one event per line with the
 * user id and when the hub got it. The client is `lib/app-health.ts`. The admin dashboard's Health page reads
 * the file directly; there is no GET, so a user cannot read anything back. At 4 MB the file moves to `.1`
 * (one old copy kept). Shared data with the admin is a condition of the account (`lib/terms.mjs`).
 * A public website Origin is refused; a caller off this Mac needs a signed-in session or the hub token.
 */
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { guardBrowserOrigin } from "../lib/ingest/request-origin.mjs"
import { guardVaultRequest, readHubToken } from "../lib/ingest/lan-gate.mjs"
import { currentUser, userDataDir } from "./user-scope.mjs"

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..")
const PREFIX = "/api/app-health"
const HUB_TOKEN = readHubToken()
const MAX_BODY = 256 * 1024
const MAX_EVENTS = 200
const ROTATE_BYTES = 4 * 1024 * 1024

export const appHealthFile = () => path.join(userDataDir(ROOT), "private", "app-health.jsonl")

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

const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : "")

/** One client event, cut to known fields and sizes, or null. Pure. */
export function cleanEvent(raw) {
  if (!raw || typeof raw !== "object") return null
  const at = Date.parse(str(raw.at, 40)) ? new Date(Date.parse(raw.at)).toISOString() : new Date().toISOString()
  if (raw.t === "screen") {
    const screen = str(raw.screen, 120).trim()
    return screen ? { t: "screen", at, screen } : null
  }
  if (raw.t === "error") {
    const msg = str(raw.msg, 500).trim()
    if (!msg) return null
    const count = Math.max(1, Math.min(10000, Math.floor(Number(raw.count) || 1)))
    return { t: "error", at, msg, src: str(raw.src, 300), stack: str(raw.stack, 2000), screen: str(raw.screen, 120), count }
  }
  return null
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

export async function handleAppHealthApi(req, res, pathname, deps = {}) {
  const route = String(pathname || "").replace(/\/+$/, "")
  if (route !== PREFIX) return false
  if (!guardBrowserOrigin(req, res)) return true
  if (req.method === "OPTIONS") {
    res.writeHead(204, CORS)
    res.end()
    return true
  }
  if (!guardVaultRequest(req, res, deps.token ?? HUB_TOKEN)) return true
  if (req.method !== "POST") {
    sendJson(res, 405, { ok: false, error: "method" })
    return true
  }
  let body
  try {
    body = JSON.parse((await readRaw(req, MAX_BODY)) || "{}")
  } catch (e) {
    sendJson(res, e instanceof Error && e.message === "too large" ? 413 : 400, { ok: false, error: "bad body" })
    return true
  }
  const device = str(body?.device, 40)
  const user = currentUser()
  const got = new Date().toISOString()
  const events = (Array.isArray(body?.events) ? body.events : []).slice(0, MAX_EVENTS).map(cleanEvent).filter(Boolean)
  if (events.length) {
    const file = deps.file || appHealthFile()
    fs.mkdirSync(path.dirname(file), { recursive: true })
    try {
      if (fs.statSync(file).size > ROTATE_BYTES) fs.renameSync(file, `${file}.1`)
    } catch {
      /* no file yet */
    }
    fs.appendFileSync(file, events.map((e) => JSON.stringify({ ...e, user, device, got })).join("\n") + "\n")
  }
  sendJson(res, 200, { ok: true, kept: events.length })
  return true
}
