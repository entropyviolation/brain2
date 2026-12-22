/**
 * scripts/folder-watch-api.mjs — The Mac's folder watcher for operations
 *
 * An operation can hold folders on this Mac (`workFolders`, said in BIM chat). The app posts every such folder
 * here; the hub watches them and records each file added or saved, so Brain2 can infer when the operation was
 * worked on (`lib/operation-folders/`). The folder list comes from the person's data, never from code.
 *
 * - `POST /api/folder-watch` `{ folders: string[] }`: the folders to watch (replaces the list). Each is checked on
 *   disk; the answer says which exist. Starts watching at once and scans the last 14 days of each new folder.
 * - `GET /api/folder-watch?days=N` (1–60, default 14): `{ folders, rows: [{ at, k: "new" | "mod", f, p }] }`.
 *   A quick catch-up scan first records what changed while the hub was not running (only the newest save of a
 *   file is visible then; while running, every save is).
 *
 * Opening a file without saving leaves no trace a folder can show. Hidden files, `.git`, `node_modules` and other
 * machine folders are skipped; 100+ files in one minute (a sync, an unzip) count once.
 *
 * File: `<userDataDir>/private/folder-watch.json` (gitignored). Owner only: these are this Mac's files.
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { readBody } from "./local-api-json.mjs"
import { userDataDir } from "./user-scope.mjs"

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..")
const DAY = 86_400_000
const MAX_DAYS = 60
const MAX_ROWS = 60_000
const MAX_FOLDERS = 40
const MAX_SCAN_FILES = 20_000
const BURST = 100
const SKIP = new Set(["node_modules", ".git", ".next", "__pycache__", "venv", ".venv", "dist", "build", ".cache", ".Trash"])

export const folderWatchFile = () => process.env.BRAIN2_FOLDER_WATCH_FILE || path.join(userDataDir(ROOT), "private", "folder-watch.json")

function sendJson(res, status, body) {
  const json = JSON.stringify(body)
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(json), "Cache-Control": "no-store" })
  res.end(json)
}

/** "~/Design" → the home folder's Design. A path with ":" that is not on disk is tried with ":" read as "/". */
export function resolveFolder(folder, home = os.homedir()) {
  const abs = folder.startsWith("~") ? path.join(home, folder.slice(1)) : folder
  if (exists(abs)) return abs
  if (abs.includes(":")) {
    const alt = abs.replace(/:/g, "/")
    if (exists(alt)) return alt
  }
  return null
}

function exists(p) {
  try {
    return fs.statSync(p).isDirectory()
  } catch {
    return false
  }
}

export function loadWatch(file) {
  try {
    const v = JSON.parse(fs.readFileSync(file, "utf8"))
    return { folders: Array.isArray(v?.folders) ? v.folders.filter((f) => typeof f === "string") : [], rows: Array.isArray(v?.rows) ? v.rows : [] }
  } catch {
    return { folders: [], rows: [] }
  }
}

function saveWatch(file, state) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(state))
  fs.renameSync(tmp, file)
}

const skipPart = (name) => name.startsWith(".") || SKIP.has(name)
const keyOf = (r) => `${r.f}\u0000${r.p}\u0000${r.k}\u0000${Math.floor(r.at / 60_000)}`

/** Add rows, one per file, kind and minute; drop rows older than 60 days; cap. Returns how many were new. */
export function mergeRows(state, rows, now = Date.now()) {
  const seen = new Set(state.rows.map(keyOf))
  let added = 0
  for (const r of rows) {
    const k = keyOf(r)
    if (seen.has(k)) continue
    seen.add(k)
    state.rows.push(r)
    added++
  }
  const since = now - MAX_DAYS * DAY
  state.rows = state.rows.filter((r) => r.at >= since).sort((a, b) => a.at - b.at).slice(-MAX_ROWS)
  return added
}

/** Files under `abs` added or saved since `since`, as rows of `folder`. Bursts count once. */
export function scanFolder(folder, abs, since) {
  const raw = []
  const walk = (dir) => {
    if (raw.length >= MAX_SCAN_FILES) return
    let items
    try {
      items = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const it of items) {
      if (skipPart(it.name)) continue
      const full = path.join(dir, it.name)
      if (it.isDirectory()) walk(full)
      else if (it.isFile()) {
        try {
          const st = fs.statSync(full)
          const p = path.relative(abs, full)
          if (st.birthtimeMs >= since) raw.push({ at: Math.round(st.birthtimeMs), k: "new", f: folder, p })
          if (st.mtimeMs >= since && Math.abs(st.mtimeMs - st.birthtimeMs) > 2000) raw.push({ at: Math.round(st.mtimeMs), k: "mod", f: folder, p })
        } catch {
          /* gone */
        }
      }
    }
  }
  walk(abs)
  const perMinute = new Map()
  for (const r of raw) perMinute.set(Math.floor(r.at / 60_000), (perMinute.get(Math.floor(r.at / 60_000)) ?? 0) + 1)
  const kept = new Set()
  return raw.filter((r) => {
    const m = Math.floor(r.at / 60_000)
    if ((perMinute.get(m) ?? 0) <= BURST) return true
    if (kept.has(m)) return false
    kept.add(m)
    return true
  })
}

// ---------------------------------------------------------------- live watching

/** Live watchers by resolved folder. One process watches a folder once. */
const watching = new Map()
let pending = []
let flushTimer = null

function flushSoon(file) {
  if (flushTimer) return
  flushTimer = setTimeout(() => {
    flushTimer = null
    const rows = pending
    pending = []
    if (!rows.length) return
    const state = loadWatch(file)
    if (mergeRows(state, rows)) saveWatch(file, state)
  }, 3000)
  flushTimer.unref?.()
}

/** A change under a watched folder: a file added (born in the last 10 s) or saved. */
export function eventRow(folder, abs, name, now = Date.now()) {
  if (!name) return null
  const rel = String(name)
  if (rel.split(path.sep).some(skipPart)) return null
  try {
    const st = fs.statSync(path.join(abs, rel))
    if (!st.isFile()) return null
    return { at: now, k: now - st.birthtimeMs < 10_000 ? "new" : "mod", f: folder, p: rel }
  } catch {
    return null
  }
}

function watchAll(folders, file, home) {
  const want = new Map()
  for (const f of folders) {
    const abs = resolveFolder(f, home)
    if (abs) want.set(abs, f)
  }
  for (const [abs, w] of watching) {
    if (!want.has(abs) || w.file !== file) {
      w.watcher.close()
      watching.delete(abs)
    }
  }
  for (const [abs, folder] of want) {
    if (watching.has(abs)) continue
    try {
      const watcher = fs.watch(abs, { recursive: true, persistent: false }, (_type, name) => {
        const row = eventRow(folder, abs, name)
        if (!row) return
        pending.push(row)
        flushSoon(file)
      })
      watcher.on("error", () => {
        watcher.close()
        watching.delete(abs)
      })
      watching.set(abs, { watcher, file })
    } catch {
      /* not watchable; the catch-up scan still reads it */
    }
  }
}

/** Tests only: stop every watcher and drop pending rows. */
export function stopFolderWatchForTests() {
  for (const w of watching.values()) w.watcher.close()
  watching.clear()
  pending = []
  if (flushTimer) clearTimeout(flushTimer)
  flushTimer = null
}

/** Scan each folder back to `since` and record what is new. */
function catchUp(state, folders, since, home) {
  const rows = []
  for (const f of folders) {
    const abs = resolveFolder(f, home)
    if (abs) rows.push(...scanFolder(f, abs, since))
  }
  return mergeRows(state, rows)
}

export async function handleFolderWatchApi(req, res, _pathname, deps = {}) {
  const file = deps.file || folderWatchFile()
  const home = deps.home || os.homedir()
  const now = Date.now()
  if (req.method === "POST") {
    let body
    try {
      body = JSON.parse((await readBody(req)) || "{}")
    } catch {
      sendJson(res, 400, { ok: false, error: "bad body" })
      return true
    }
    if (!Array.isArray(body?.folders)) {
      sendJson(res, 400, { ok: false, error: "folders" })
      return true
    }
    const folders = [...new Set(body.folders.filter((f) => typeof f === "string" && /^[~/]/.test(f.trim()) && f.length <= 1000).map((f) => f.trim()))].slice(0, MAX_FOLDERS)
    const state = loadWatch(file)
    const fresh = folders.filter((f) => !state.folders.includes(f))
    state.folders = folders
    catchUp(state, fresh, now - 14 * DAY, home)
    saveWatch(file, state)
    if (!deps.noWatch) watchAll(folders, file, home)
    sendJson(res, 200, { ok: true, folders: folders.map((f) => ({ folder: f, exists: !!resolveFolder(f, home) })) })
    return true
  }
  if (req.method !== "GET") {
    sendJson(res, 405, { ok: false, error: "method" })
    return true
  }
  const days = Math.min(MAX_DAYS, Math.max(1, Number(new URL(req.url || "/", "http://x").searchParams.get("days")) || 14))
  const state = loadWatch(file)
  if (catchUp(state, state.folders, now - 2 * DAY, home)) saveWatch(file, state)
  if (!deps.noWatch) watchAll(state.folders, file, home)
  const since = now - days * DAY
  sendJson(res, 200, { ok: true, folders: state.folders, rows: state.rows.filter((r) => r.at >= since && state.folders.includes(r.f)) })
  return true
}
