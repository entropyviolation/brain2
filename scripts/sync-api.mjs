/**
 * Shared sync API handlers (backup snapshot on disk).
 * Used by the standalone sync server and the unified Next+sync dev server.
 */
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { guardBrowserOrigin } from "../lib/ingest/request-origin.mjs"
import { brain2Env } from "../lib/brain2-env.mjs"
import { pullBackupView, requestWantsFullPull } from "../lib/phone-hub-view.mjs"
import { readBody } from "./local-api-json.mjs"
import { userDataDir } from "./user-scope.mjs"

export { pullBackupView, requestWantsFullPull }

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, "..")
/** Per user (`scripts/user-scope.mjs`): the owner keeps `data/mobile-sync.json`. */
const dataDir = () => userDataDir(ROOT)
const dataFile = () => path.join(dataDir(), "mobile-sync.json")


function ensureDataDir() {
  if (!fs.existsSync(dataDir())) fs.mkdirSync(dataDir(), { recursive: true })
}

export function syncDataPath() {
  return dataFile()
}

export function readSyncStore() {
  ensureDataDir()
  if (!fs.existsSync(dataFile())) return { backup: null, updatedAt: null }
  try {
    return JSON.parse(fs.readFileSync(dataFile(), "utf8"))
  } catch {
    return { backup: null, updatedAt: null }
  }
}

export function writeSyncStore(backup) {
  ensureDataDir()
  const payload = { backup, updatedAt: new Date().toISOString() }
  const tmp = `${dataFile()}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), "utf8")
  fs.renameSync(tmp, dataFile())
  return payload
}

function backupStats(backup) {
  if (!backup?.stores || typeof backup.stores !== "object") {
    return { taskCount: 0, eventCount: 0, listCount: 0, storeCount: 0 }
  }
  const taskStore = backup.stores["brain2-task-storage"] || backup.stores["cogs-task-storage"]
  const eventStore = backup.stores["brain2-event-storage"] || backup.stores["cogs-event-storage"]
  const taskState = taskStore?.state || taskStore
  const eventState = eventStore?.state || eventStore
  return {
    taskCount: Array.isArray(taskState?.tasks) ? taskState.tasks.length : 0,
    eventCount: Array.isArray(eventState?.events) ? eventState.events.length : 0,
    listCount: Array.isArray(taskState?.lists) ? taskState.lists.length : 0,
    storeCount: Object.keys(backup.stores).length,
  }
}

function isMeaningfulBackup(backup) {
  const stats = backupStats(backup)
  return stats.storeCount > 0 && (stats.taskCount > 0 || stats.eventCount > 0 || stats.listCount > 0)
}

const SYNC_APP_IDS = new Set(["brain2", "cogs"])

/**
 * Accept a hub push, or say why not. A current backup is `app: "brain2"`.
 * Older files are `cogs`. A smaller task list must not replace a full vault.
 * @returns {{ ok: true } | { ok: false, status: number, error: string }}
 */
export function validateIncomingBackup(existingBackup, backup) {
  if (!backup || !SYNC_APP_IDS.has(backup.app) || typeof backup.stores !== "object" || Array.isArray(backup.stores)) {
    return { ok: false, status: 400, error: "Invalid backup payload" }
  }
  const incomingStats = backupStats(backup)
  const existingStats = backupStats(existingBackup)
  if (!isMeaningfulBackup(backup)) {
    return { ok: false, status: 400, error: "Empty snapshot — nothing to store" }
  }
  if (
    existingStats.taskCount >= 20 &&
    incomingStats.taskCount < Math.floor(existingStats.taskCount * 0.25)
  ) {
    return {
      ok: false,
      status: 409,
      error: `Refusing shrink from ${existingStats.taskCount} → ${incomingStats.taskCount} tasks`,
    }
  }
  return { ok: true }
}

function wantsFullPull(req) {
  const ua = req.headers?.["user-agent"]
  return requestWantsFullPull(req.url, typeof ua === "string" ? ua : "")
}

function sendJson(res, status, body) {
  const json = JSON.stringify(body)
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(json),
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, X-Brain2-User, X-Brain2-Session",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  })
  res.end(json)
}

function unauthorized(res) {
  res.writeHead(401, {
    "Content-Type": "application/json; charset=utf-8",
    "WWW-Authenticate": 'Basic realm="cogs-mobile-sync"',
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, X-Brain2-User, X-Brain2-Session",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  })
  res.end(JSON.stringify({ ok: false, error: "Unauthorized" }))
}

/**
 * Basic auth for the standalone sync server only (`scripts/mobile-sync-server.mjs`).
 * There is no default: an unset SYNC_USER or SYNC_PASS refuses every request.
 * Behind the hub router, the account session guards `/api/sync` instead.
 */
export function checkSyncBasicAuth(req, user = brain2Env("SYNC_USER"), pass = brain2Env("SYNC_PASS")) {
  if (!user || !pass) return false
  const header = req.headers.authorization || ""
  if (!header.startsWith("Basic ")) return false
  try {
    const decoded = Buffer.from(header.slice(6), "base64").toString("utf8")
    const idx = decoded.indexOf(":")
    if (idx < 0) return false
    return decoded.slice(0, idx) === user && decoded.slice(idx + 1) === pass
  } catch {
    return false
  }
}

/**
 * @param {{ basicAuth?: boolean }} [opts] basicAuth: true when no account session guards the call
 * @returns {Promise<boolean>} true if the request was handled
 */
export async function handleSyncApi(req, res, pathname, opts = {}) {
  if (pathname !== "/api/health" && !pathname.startsWith("/api/sync")) return false
  if (!guardBrowserOrigin(req, res)) return true

  if (req.method === "OPTIONS" && (pathname.startsWith("/api/sync") || pathname === "/api/health")) {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, X-Brain2-User, X-Brain2-Session",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    })
    res.end()
    return true
  }

  if (pathname === "/api/health") {
    sendJson(res, 200, { ok: true, service: "cogs-mobile-sync" })
    return true
  }

  if (!pathname.startsWith("/api/sync")) return false

  if (opts.basicAuth && !checkSyncBasicAuth(req)) {
    unauthorized(res)
    return true
  }

  if (req.method === "GET" && pathname === "/api/sync/status") {
    const store = readSyncStore()
    const stats = backupStats(store.backup)
    sendJson(res, 200, {
      ok: true,
      hasData: isMeaningfulBackup(store.backup),
      updatedAt: store.updatedAt,
      exportedAt: store.backup?.exportedAt ?? null,
      stats,
    })
    return true
  }

  if (req.method === "GET" && pathname === "/api/sync/pull") {
    const store = readSyncStore()
    sendJson(res, 200, {
      ok: true,
      backup: pullBackupView(store.backup, wantsFullPull(req)),
      updatedAt: store.updatedAt,
    })
    return true
  }

  if (req.method === "POST" && pathname === "/api/sync/push") {
    try {
      const raw = await readBody(req)
      const body = JSON.parse(raw || "{}")
      const backup = body.backup
      const existing = readSyncStore()
      const verdict = validateIncomingBackup(existing.backup, backup)
      if (!verdict.ok) {
        sendJson(res, verdict.status, { ok: false, error: verdict.error })
        return true
      }
      const stored = writeSyncStore(backup)
      sendJson(res, 200, { ok: true, updatedAt: stored.updatedAt })
    } catch (err) {
      sendJson(res, 400, {
        ok: false,
        error: err instanceof Error ? err.message : "Invalid JSON",
      })
    }
    return true
  }

  sendJson(res, 404, { ok: false, error: "Not found" })
  return true
}
