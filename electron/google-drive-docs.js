/**
 * electron/google-drive-docs.js — List and export this Mac's Google Drive docs
 *
 * Listing reads Drive for desktop's metadata database (title, created, modified,
 * folder, owner). The shortcut files on disk have no page body. Export asks
 * Google for the page through a saved sign-in in this app: a Doc as HTML, a
 * Sheet as Google's zip of one HTML page per tab. Images in a Doc are fetched
 * with the same sign-in and kept in the page, since Google's image links expire.
 * CommonJS, same as electron/main.js.
 */
const fs = require("fs")
const os = require("os")
const path = require("path")
const zlib = require("zlib")
const { execFile } = require("child_process")
const { parseDriveProto, driveFolderPath } = require("../lib/google-drive-proto")

const DOC = "application/vnd.google-apps.document"
const SHEET = "application/vnd.google-apps.spreadsheet"
const PARTITION = "persist:brain2-google-drive"
const CHROME_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
const ID_RE = /^[a-zA-Z0-9_-]{8,}$/
const SQLITE_CLI = "/usr/bin/sqlite3"
const MAX_IMAGES = 80
const MAX_IMAGE_BYTES = 6 * 1024 * 1024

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

// `proto` is stored with TEXT affinity. Read as text, its bytes above 0x7F are
// decoded as UTF-8 and lost, which broke every date. Hex keeps the bytes.
const ITEMS_SQL = `SELECT stable_id, id, hex(CAST(proto AS BLOB)) AS proto_hex, modified_date, mime_type, local_title, is_owner
  FROM items
  WHERE trashed = 0 AND is_tombstone = 0 AND mime_type IN ('${DOC}', '${SHEET}')`
const FOLDERS_SQL = `SELECT stable_id, local_title FROM items WHERE is_folder = 1 AND trashed = 0 AND is_tombstone = 0`
const PARENTS_SQL = `SELECT item_stable_id, parent_stable_id FROM stable_parents
  WHERE item_stable_id IN (SELECT stable_id FROM items WHERE is_folder = 1 OR mime_type IN ('${DOC}', '${SHEET}'))`

/** `node:sqlite` where the runtime has it (Node 22+). Electron 33 ships Node 20 and does not. */
function builtinSqlite() {
  try {
    return require("node:sqlite")
  } catch {
    return null
  }
}

function queryWithBuiltin(sqlite, dbPath, sqls) {
  const db = new sqlite.DatabaseSync(dbPath, { readOnly: true })
  try {
    return sqls.map((sql) => db.prepare(sql).all())
  } finally {
    db.close()
  }
}

/** macOS ships `sqlite3`; `-json` gives one array per statement. */
function queryWithCli(dbPath, sql) {
  return new Promise((resolve, reject) => {
    execFile(
      SQLITE_CLI,
      ["-readonly", "-json", dbPath, sql],
      { maxBuffer: 512 * 1024 * 1024, timeout: 60000 },
      (err, stdout) => {
        if (err) return reject(err)
        const text = String(stdout || "").trim()
        if (!text) return resolve([])
        try {
          resolve(JSON.parse(text))
        } catch (parseErr) {
          reject(parseErr)
        }
      },
    )
  })
}

async function readDb(dbPath, deps = {}) {
  const sqlite = deps.sqlite === undefined ? builtinSqlite() : deps.sqlite
  if (sqlite) {
    const [items, folders, links] = queryWithBuiltin(sqlite, dbPath, [ITEMS_SQL, FOLDERS_SQL, PARENTS_SQL])
    return { items, folders, links }
  }
  const run = deps.queryCli || queryWithCli
  const [items, folders, links] = await Promise.all([run(dbPath, ITEMS_SQL), run(dbPath, FOLDERS_SQL), run(dbPath, PARENTS_SQL)])
  return { items, folders, links }
}

/** One Drive path segment as a Docs folder segment: `/` would nest. */
function folderSegment(name) {
  return String(name || "").replace(/\//g, "-").replace(/\s+/g, " ").trim()
}

/** Turn catalog rows into list rows. Pure, so it is tested without a database. */
function docsFromRows({ items, folders, links }) {
  const titleOf = new Map()
  for (const row of folders) {
    const name = typeof row.local_title === "string" ? folderSegment(row.local_title) : ""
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
    const bytes = typeof row.proto_hex === "string" ? Buffer.from(row.proto_hex, "hex") : Buffer.alloc(0)
    const proto = parseDriveProto(bytes)
    const modifiedMs = proto.modifiedMs || Number(row.modified_date) || 0
    const createdMs = proto.createdMs || modifiedMs
    const kind = row.mime_type === SHEET ? "sheet" : "doc"
    const localTitle = typeof row.local_title === "string" ? row.local_title.replace(/\.(gdoc|gsheet)$/i, "") : ""
    // The proto title is the name in Google. The local title can carry a " (1)" Drive added on disk.
    const title = (proto.title || localTitle).replace(/\s+/g, " ").trim()
    const owned = Number(row.is_owner) !== 0
    docs.push({
      id,
      kind,
      title: title || "Untitled",
      folder: driveFolderPath(Number(row.stable_id), parentOf, titleOf),
      owned,
      createdAt: createdMs ? new Date(createdMs).toISOString() : "",
      modifiedAt: modifiedMs ? new Date(modifiedMs).toISOString() : "",
    })
  }
  return docs
}

async function listGoogleDriveDocs(deps = {}) {
  const dbs = deps.dbs || metadataDbs()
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
      for (const doc of docsFromRows(await readDb(dbPath, deps))) {
        if (!byId.has(doc.id)) byId.set(doc.id, doc)
      }
    }
  } catch (err) {
    return {
      ok: false,
      code: "read",
      error: `Could not read the Google Drive catalog on this Mac (${err && err.message ? String(err.message).slice(0, 120) : "unknown"}).`,
    }
  }
  const docs = [...byId.values()].sort((a, b) => (a.modifiedAt < b.modifiedAt ? 1 : a.modifiedAt > b.modifiedAt ? -1 : 0))
  return { ok: true, docs }
}

/**
 * Files out of a zip, stored or deflated. Google's Sheet export is one
 * `<Tab>.html` per tab plus `resources/sheet.css`.
 * @param {Buffer} buf
 * @returns {Array<{ name: string, data: Buffer }>}
 */
function readZip(buf) {
  let end = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      end = i
      break
    }
  }
  if (end < 0) throw new Error("not a zip")
  const count = buf.readUInt16LE(end + 10)
  let at = buf.readUInt32LE(end + 16)
  const out = []
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(at) !== 0x02014b50) throw new Error("bad zip directory")
    const method = buf.readUInt16LE(at + 10)
    const size = buf.readUInt32LE(at + 20)
    const nameLen = buf.readUInt16LE(at + 28)
    const extraLen = buf.readUInt16LE(at + 30)
    const commentLen = buf.readUInt16LE(at + 32)
    const local = buf.readUInt32LE(at + 42)
    const name = buf.subarray(at + 46, at + 46 + nameLen).toString("utf8")
    at += 46 + nameLen + extraLen + commentLen
    if (buf.readUInt32LE(local) !== 0x04034b50) throw new Error("bad zip entry")
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
    const raw = buf.subarray(start, start + size)
    const data = method === 0 ? Buffer.from(raw) : method === 8 ? zlib.inflateRawSync(raw) : null
    if (data) out.push({ name, data })
  }
  return out
}

/** Tabs in Google's order (the zip keeps it), each with the shared stylesheet. */
function sheetTabsFromZip(buf) {
  const files = readZip(buf)
  const css = files
    .filter((f) => f.name.endsWith(".css"))
    .map((f) => f.data.toString("utf8"))
    .join("\n")
  return files
    .filter((f) => /\.html?$/i.test(f.name) && !f.name.includes("/"))
    .map((f) => ({
      name: f.name.replace(/\.html?$/i, ""),
      html: (css ? `<style>${css}</style>` : "") + f.data.toString("utf8"),
    }))
}

function driveSession() {
  const { session } = require("electron")
  const ses = session.fromPartition(PARTITION)
  ses.setUserAgent(CHROME_UA)
  return ses
}

/**
 * Fetch with this app's Google sign-in. Electron's session fetch has no page
 * behind it, so Chromium leaves out SameSite=Lax cookies (SID, HSID…), and
 * Google answers 401 even after sign-in. The cookies the session would send to
 * each URL are written as the Cookie header instead, and redirects are
 * followed by hand so each hop gets its own host's cookies.
 */
async function signedInFetch(url, opts = {}) {
  const ses = driveSession()
  let at = url
  for (let hop = 0; hop < 6; hop++) {
    const cookies = await ses.cookies.get({ url: at })
    const headers = { "User-Agent": CHROME_UA }
    if (cookies.length) headers.Cookie = cookies.map((c) => `${c.name}=${c.value}`).join("; ")
    const res = await ses.fetch(at, { ...opts, headers, credentials: "omit", redirect: "manual" })
    const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : ""
    if (!next) {
      Object.defineProperty(res, "url", { value: at, configurable: true })
      return res
    }
    at = new URL(next, at).toString()
  }
  throw new Error("too many redirects")
}

function exportUrl(id, kind) {
  // `export?format=html` answers 400 for a Sheet. The zip is the HTML export.
  if (kind === "sheet") return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/export?format=zip`
  return `https://docs.google.com/document/d/${encodeURIComponent(id)}/export?format=html`
}

function looksLikeLogin(url, html) {
  const u = String(url || "")
  if (u.includes("accounts.google.com") || u.includes("/ServiceLogin")) return true
  const head = String(html || "").slice(0, 2500)
  return /<title>[^<]*sign in/i.test(head)
}

/** Swap Google's short-lived image links for the image itself. */
async function inlineImages(html, fetcher) {
  const srcs = [...new Set([...html.matchAll(/<img\b[^>]*\bsrc="(https:\/\/[^"]+)"/gi)].map((m) => m[1]))]
    .filter((src) => /googleusercontent\.com\//i.test(src.replace(/&amp;/g, "&")))
    .slice(0, MAX_IMAGES)
  if (srcs.length === 0) return { html, images: 0, missed: 0 }
  const found = new Map()
  let missed = 0
  for (let i = 0; i < srcs.length; i += 6) {
    await Promise.all(
      srcs.slice(i, i + 6).map(async (src) => {
        try {
          const res = await fetcher(src.replace(/&amp;/g, "&"))
          const type = String(res.headers.get("content-type") || "").split(";")[0].trim()
          if (!res.ok || !/^image\/(png|jpe?g|gif|webp)$/i.test(type)) {
            missed++
            return
          }
          const buf = Buffer.from(await res.arrayBuffer())
          if (buf.length > MAX_IMAGE_BYTES) {
            missed++
            return
          }
          found.set(src, `data:${type.toLowerCase()};base64,${buf.toString("base64")}`)
        } catch {
          missed++
        }
      }),
    )
  }
  const out = html.replace(/(<img\b[^>]*\bsrc=")(https:\/\/[^"]+)(")/gi, (all, a, src, b) => (found.has(src) ? `${a}${found.get(src)}${b}` : all))
  return { html: out, images: found.size, missed }
}

async function exportGoogleDriveDoc(id, kind, deps = {}) {
  if (!ID_RE.test(String(id || ""))) return { ok: false, code: "bad-id", error: "That Drive file has no id." }
  const which = kind === "sheet" ? "sheet" : "doc"
  const fetcher = deps.fetch || signedInFetch
  try {
    const res = await fetcher(exportUrl(id, which), { redirect: "follow" })
    const type = String(res.headers.get("content-type") || "")
    if (which === "sheet" && /zip/i.test(type) && res.ok) {
      const tabs = sheetTabsFromZip(Buffer.from(await res.arrayBuffer()))
      if (tabs.length === 0) return { ok: false, code: "export", error: "Google sent an empty sheet." }
      return { ok: true, tabs }
    }
    const html = await res.text()
    if (looksLikeLogin(res.url, html)) {
      return { ok: false, code: "login", error: "Sign in to Google once in the window, then come back." }
    }
    if (res.status === 401) {
      return { ok: false, code: "login", error: "Google wants you signed in. Sign in once in the window, then come back." }
    }
    if (res.status === 404 || res.status === 403) {
      return { ok: false, code: "login", error: "Google would not open that file for this sign-in. Sign in with the account that owns it." }
    }
    if (!res.ok || which === "sheet" || !html || html.length < 20) {
      return { ok: false, code: "export", error: `Google did not return that page (${res.status}).` }
    }
    const withImages = await inlineImages(html, fetcher)
    return { ok: true, html: withImages.html, images: withImages.images, missedImages: withImages.missed }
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

module.exports = {
  listGoogleDriveDocs,
  exportGoogleDriveDoc,
  openGoogleDriveLogin,
  docsFromRows,
  readZip,
  sheetTabsFromZip,
  inlineImages,
}
