/**
 * electron/google-drive-docs.js — List and export this Mac's Google Drive docs
 *
 * Listing reads Drive for desktop's metadata database (title, created, modified,
 * folder). The shortcut files on disk have no page body. Export asks Google for
 * the same HTML it uses when you open a Doc or a Sheet, through a saved sign-in
 * in this app. CommonJS, same as electron/main.js.
 */
const fs = require("fs")
const os = require("os")
const path = require("path")
const { parseDriveProto, driveFolderPath } = require("../lib/google-drive-proto")

const DOC = "application/vnd.google-apps.document"
const SHEET = "application/vnd.google-apps.spreadsheet"
const PARTITION = "persist:brain2-google-drive"
const CHROME_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
const ID_RE = /^[a-zA-Z0-9_-]{8,}$/

function metadataDbs() {
  const base = path.join(os.homedir(), "Library", "Application Support", "Google", "DriveFS")
  let entries = []
  try {
    entries = fs.readdirSync(base, { withFileTypes: true })
  } catch {
    return []
  }
  return entries
    .filter((e) => e.isDirectory() && /^\d+$/.test(e.name))
    .map((e) => path.join(base, e.name, "metadata_sqlite_db"))
    .filter((p) => fs.existsSync(p))
}

function asBytes(value) {
  if (!value) return Buffer.alloc(0)
  if (Buffer.isBuffer(value)) return value
  if (value instanceof Uint8Array) return Buffer.from(value)
  if (typeof value === "string") return Buffer.from(value, "latin1")
  return Buffer.from(value)
}

function openDb(dbPath) {
  const { DatabaseSync } = require("node:sqlite")
  return new DatabaseSync(dbPath, { readOnly: true })
}

function listOneDb(dbPath) {
  const db = openDb(dbPath)
  try {
    const items = db
      .prepare(
        `SELECT stable_id, id, proto, modified_date, mime_type, local_title
         FROM items
         WHERE trashed = 0 AND is_tombstone = 0 AND mime_type IN (?, ?)`,
      )
      .all(DOC, SHEET)
    const folders = db
      .prepare(`SELECT stable_id, local_title FROM items WHERE is_folder = 1 AND trashed = 0 AND is_tombstone = 0`)
      .all()
    const links = db.prepare(`SELECT item_stable_id, parent_stable_id FROM stable_parents`).all()
    const titleOf = new Map()
    for (const row of folders) {
      const name = typeof row.local_title === "string" ? row.local_title.trim() : ""
      if (name) titleOf.set(Number(row.stable_id), name)
    }
    const parentOf = new Map()
    for (const row of links) {
      const child = Number(row.item_stable_id)
      if (!parentOf.has(child)) parentOf.set(child, Number(row.parent_stable_id))
    }
    const docs = []
    for (const row of items) {
      const id = typeof row.id === "string" ? row.id.trim() : ""
      if (!ID_RE.test(id)) continue
      const proto = parseDriveProto(asBytes(row.proto))
      const modifiedMs = proto.modifiedMs || Number(row.modified_date) || 0
      const createdMs = proto.createdMs || modifiedMs
      const kind = row.mime_type === SHEET ? "sheet" : "doc"
      const localTitle = typeof row.local_title === "string" ? row.local_title.replace(/\.(gdoc|gsheet)$/i, "").trim() : ""
      docs.push({
        id,
        kind,
        title: localTitle || proto.title || "Untitled",
        folder: driveFolderPath(Number(row.stable_id), parentOf, titleOf),
        createdAt: createdMs ? new Date(createdMs).toISOString() : "",
        modifiedAt: modifiedMs ? new Date(modifiedMs).toISOString() : "",
      })
    }
    return docs
  } finally {
    db.close()
  }
}

function listGoogleDriveDocs() {
  const dbs = metadataDbs()
  if (dbs.length === 0) {
    return {
      ok: false,
      code: "no-drive",
      error: "Google Drive is not signed in on this Mac. Open Drive for desktop once, then try again.",
    }
  }
  const byId = new Map()
  try {
    for (const dbPath of dbs) {
      for (const doc of listOneDb(dbPath)) {
        if (!byId.has(doc.id)) byId.set(doc.id, doc)
      }
    }
  } catch (err) {
    return {
      ok: false,
      code: "read",
      error: "Could not read the Google Drive catalog on this Mac.",
    }
  }
  const docs = [...byId.values()].sort((a, b) => (a.modifiedAt < b.modifiedAt ? 1 : a.modifiedAt > b.modifiedAt ? -1 : 0))
  return { ok: true, docs }
}

function driveSession() {
  const { session } = require("electron")
  const ses = session.fromPartition(PARTITION)
  ses.setUserAgent(CHROME_UA)
  return ses
}

function exportUrl(id, kind) {
  if (kind === "sheet") return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/export?format=html`
  return `https://docs.google.com/document/d/${encodeURIComponent(id)}/export?format=html`
}

function looksLikeLogin(url, html) {
  const u = String(url || "")
  if (u.includes("accounts.google.com")) return true
  const head = String(html || "").slice(0, 2500)
  return /<title>[^<]*sign in/i.test(head)
}

async function exportGoogleDriveDoc(id, kind) {
  if (!ID_RE.test(String(id || ""))) return { ok: false, code: "bad-id", error: "That Drive file has no id." }
  const which = kind === "sheet" ? "sheet" : "doc"
  try {
    const res = await driveSession().fetch(exportUrl(id, which), { redirect: "follow" })
    const html = await res.text()
    if (looksLikeLogin(res.url, html)) {
      return { ok: false, code: "login", error: "Sign in to Google once in the window, then come back." }
    }
    if (!res.ok || !html || html.length < 20) {
      return { ok: false, code: "export", error: "Google did not return that page." }
    }
    return { ok: true, html }
  } catch {
    return { ok: false, code: "export", error: "Could not reach Google to fetch that page." }
  }
}

let loginWindow = null

function openGoogleDriveLogin() {
  const { BrowserWindow } = require("electron")
  if (loginWindow && !loginWindow.isDestroyed()) {
    loginWindow.focus()
    return Promise.resolve({ ok: true })
  }
  const win = new BrowserWindow({
    width: 480,
    height: 720,
    title: "Sign in to Google",
    autoHideMenuBar: true,
    webPreferences: {
      session: driveSession(),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  })
  loginWindow = win
  win.loadURL(
    "https://accounts.google.com/ServiceLogin?continue=" + encodeURIComponent("https://drive.google.com/drive/my-drive"),
  )
  return new Promise((resolve) => {
    win.on("closed", () => {
      if (loginWindow === win) loginWindow = null
      resolve({ ok: true })
    })
  })
}

module.exports = { listGoogleDriveDocs, exportGoogleDriveDoc, openGoogleDriveLogin }
