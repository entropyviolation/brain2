/**
 * electron/folder-watch.js — Read when files changed in a folder an item is worked in
 *
 * The Item Expert can tie a folder to an item (`Task.watchedFolders`). The
 * renderer asks here, every couple of minutes, for the file save times in that
 * folder after a cursor; `lib/item-expert-bimby/folder-watch.ts` turns them
 * into sittings. Read only: it never opens a file, only `stat`s it.
 *
 * Hidden files and folders, `node_modules`, and app bundles are skipped. A walk
 * stops at 40,000 entries or 14 levels deep, so a huge folder cannot hang the app.
 *
 * CommonJS (matches electron/main.js).
 */
const fs = require("node:fs")
const path = require("node:path")
const os = require("node:os")

/** MUST match `folderWatch` in electron/preload.js. */
const FOLDER_WATCH_SCAN = "cogs:folder-watch:scan"

const MAX_ENTRIES = 40_000
const MAX_DEPTH = 14
const SKIP = new Set(["node_modules", "__pycache__"])

function expand(p) {
  const s = String(p || "").trim()
  if (s === "~") return os.homedir()
  return s.startsWith("~/") ? path.join(os.homedir(), s.slice(2)) : s
}

/**
 * Save times after `sinceMs` under `root`. `{ ok, exists, times, files, newestMs, scanned }`:
 * `times` are file mtimes (ms) newer than the cursor, `files` the newest few names relative to the folder.
 */
async function scanFolder(root, sinceMs) {
  const dir = expand(root)
  if (!dir || !path.isAbsolute(dir)) return { ok: false, error: "The folder path must start with / or ~/." }
  let st
  try {
    st = await fs.promises.stat(dir)
  } catch {
    return { ok: true, exists: false, times: [], files: [], newestMs: 0, scanned: 0 }
  }
  if (!st.isDirectory()) return { ok: false, error: "That path is a file, not a folder." }
  const since = Number(sinceMs) || 0
  const hits = []
  let newestMs = 0
  let scanned = 0
  const walk = async (d, depth) => {
    if (depth > MAX_DEPTH || scanned >= MAX_ENTRIES) return
    let entries
    try {
      entries = await fs.promises.readdir(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (scanned >= MAX_ENTRIES) return
      if (e.name.startsWith(".") || SKIP.has(e.name) || e.name.endsWith(".app")) continue
      scanned++
      const full = path.join(d, e.name)
      if (e.isDirectory()) {
        await walk(full, depth + 1)
        continue
      }
      if (!e.isFile()) continue
      try {
        const m = (await fs.promises.stat(full)).mtimeMs
        if (m > newestMs) newestMs = m
        if (m > since) hits.push({ m, rel: path.relative(dir, full) })
      } catch {
        // Gone between readdir and stat.
      }
    }
  }
  await walk(dir, 0)
  hits.sort((a, b) => b.m - a.m)
  return {
    ok: true,
    exists: true,
    times: hits.slice(0, 5000).map((h) => Math.round(h.m)),
    files: hits.slice(0, 12).map((h) => h.rel),
    newestMs: Math.round(newestMs),
    scanned,
  }
}

function registerFolderWatchIpc(ipcMain) {
  ipcMain.handle(FOLDER_WATCH_SCAN, (_event, root, sinceMs) => scanFolder(root, sinceMs))
}

module.exports = { FOLDER_WATCH_SCAN, scanFolder, registerFolderWatchIpc }
