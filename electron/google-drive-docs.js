/**
 * electron/google-drive-docs.js — List and export this Mac's Google Drive docs
 *
 * Listing reads Drive for desktop's metadata database (title, created, modified,
 * folder, owner). The `.gdoc` shortcut files on disk are only an id, no page.
 * Export opens Google's export link in the default browser, which is already
 * signed in, and reads the file it saves to Downloads: a Doc as HTML, a Sheet
 * as Google's zip of one HTML page per tab. The file then goes to the Trash.
 * Images in a Doc are fetched and kept in the page, since Google's links expire.
 *
 * Signing in inside this app does not work: Google answers "Couldn't sign you
 * in. This browser or app may not be secure" to Electron, even dressed as
 * Firefox. So the app never signs in to Google itself.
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
const ID_RE = /^[a-zA-Z0-9_-]{8,}$/
const SQLITE_CLI = "/usr/bin/sqlite3"
const MAX_IMAGES = 80
const MAX_IMAGE_BYTES = 6 * 1024 * 1024
const DOWNLOAD_WAIT_MS = 120000
const DOWNLOAD_POLL_MS = 500
// Chrome, Safari and Firefox write a partial file under these names first.
const PARTIAL_RE = /\.(crdownload|download|part)$/i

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

function downloadsDir() {
  return path.join(os.homedir(), "Downloads")
}

/** How a browser writes a Google title as a file name: path and odd characters become `_`. */
function fileStem(title) {
  return String(title || "")
    .replace(/[\\/:*?"<>|~]/g, "_")
    .trim()
    .slice(0, 60)
}

/**
 * The finished export in `dir`: a new `.html` (Doc) or `.zip` (Sheet), written
 * after `since`, whose size held still for one poll. A name that starts like
 * the title wins over any other new file of that type. Pure over `entries`.
 * @param {Array<{ name: string, mtimeMs: number, size: number }>} entries
 * @param {Map<string, number>} lastSize name → size seen on the last poll
 */
function pickDownload(entries, { ext, since, stem, lastSize }) {
  const fresh = entries.filter(
    (e) => e.name.toLowerCase().endsWith(ext) && !PARTIAL_RE.test(e.name) && e.mtimeMs >= since && e.size > 0 && lastSize.get(e.name) === e.size,
  )
  if (fresh.length === 0) return null
  const named = stem ? fresh.filter((e) => e.name.toLowerCase().startsWith(stem.toLowerCase())) : []
  const pool = named.length ? named : fresh
  return pool.sort((a, b) => b.mtimeMs - a.mtimeMs)[0]
}

/**
 * Other finished copies of the same export in `entries`: same type, written
 * after `since`, named like the title. Pure over `entries`.
 */
function sameExportCopies(entries, { ext, since, stem, keep }) {
  if (!stem) return []
  const lower = stem.toLowerCase()
  return entries.filter(
    (e) => e.name !== keep && e.name.toLowerCase().endsWith(ext) && !PARTIAL_RE.test(e.name) && e.mtimeMs >= since && e.name.toLowerCase().startsWith(lower),
  )
}

function listEntries(dir) {
  const out = []
  for (const name of fs.readdirSync(dir)) {
    try {
      const st = fs.statSync(path.join(dir, name))
      if (st.isFile()) out.push({ name, mtimeMs: Math.max(st.mtimeMs, st.birthtimeMs || 0), size: st.size })
    } catch {
      /* gone between list and stat */
    }
  }
  return out
}

let pendingExport = 0

/** Open the export link in the default browser, then wait for the file in Downloads. */
async function exportViaBrowser(id, kind, title, deps = {}) {
  const ticket = ++pendingExport
  const dir = deps.dir || downloadsDir()
  const openUrl = deps.openExternal || ((url) => require("electron").shell.openExternal(url, { activate: false }))
  const ext = kind === "sheet" ? ".zip" : ".html"
  const since = Date.now() - 2000
  const lastSize = new Map()
  await openUrl(exportUrl(id, kind))
  const until = Date.now() + (deps.waitMs || DOWNLOAD_WAIT_MS)
  while (Date.now() < until) {
    if (ticket !== pendingExport) return { cancelled: true }
    let entries = []
    try {
      entries = listEntries(dir)
    } catch {
      return { error: "Could not read the Downloads folder. Allow this app to read Downloads, then try again." }
    }
    const hit = pickDownload(entries, { ext, since, stem: fileStem(title), lastSize })
    if (hit) {
      const file = path.join(dir, hit.name)
      const data = fs.readFileSync(file)
      const trash = deps.trash || ((p) => require("electron").shell.trashItem(p))
      await Promise.resolve(trash(file)).catch(() => {})
      // A browser that got the link twice saves "name (1).zip"; trash those copies too.
      for (const dupe of sameExportCopies(entries, { ext, since, stem: fileStem(title), keep: hit.name })) {
        await Promise.resolve(trash(path.join(dir, dupe.name))).catch(() => {})
      }
      return { data }
    }
    for (const e of entries) lastSize.set(e.name, e.size)
    await new Promise((r) => setTimeout(r, deps.pollMs || DOWNLOAD_POLL_MS))
  }
  return { timeout: true }
}

async function plainFetch(url) {
  return require("electron").net.fetch(url, { credentials: "omit" })
}

/** id → the export already running for it, so a second ask never opens the browser again. */
const inflightExports = new Map()

function exportGoogleDriveDoc(id, kind, title, deps = {}) {
  const key = `${kind === "sheet" ? "sheet" : "doc"}:${id}`
  const running = inflightExports.get(key)
  if (running) return running
  const job = exportGoogleDriveDocOnce(id, kind, title, deps).finally(() => inflightExports.delete(key))
  inflightExports.set(key, job)
  return job
}

async function exportGoogleDriveDocOnce(id, kind, title, deps = {}) {
  if (!ID_RE.test(String(id || ""))) return { ok: false, code: "bad-id", error: "That Drive file has no id." }
  const which = kind === "sheet" ? "sheet" : "doc"
  let got
  try {
    got = await exportViaBrowser(id, which, title, deps)
  } catch {
    return { ok: false, code: "export", error: "Could not open your browser to fetch that page." }
  }
  if (got.cancelled) return { ok: false, code: "cancelled", error: "" }
  if (got.error) return { ok: false, code: "export", error: got.error }
  if (got.timeout) {
    return {
      ok: false,
      code: "timeout",
      error: "The page did not arrive in Downloads. If your browser asked you to sign in to Google or to allow downloads, do that, then try again.",
    }
  }
  try {
    if (which === "sheet") {
      const tabs = sheetTabsFromZip(got.data)
      if (tabs.length === 0) return { ok: false, code: "export", error: "Google sent an empty sheet." }
      return { ok: true, tabs }
    }
    const html = got.data.toString("utf8")
    if (looksLikeLogin("", html) || html.length < 20) {
      return { ok: false, code: "export", error: "Your browser saved a sign-in page, not the doc. Sign in to Google in your browser, then try again." }
    }
    const withImages = await inlineImages(html, deps.fetch || plainFetch)
    return { ok: true, html: withImages.html, images: withImages.images, missedImages: withImages.missed }
  } catch {
    return { ok: false, code: "export", error: "Could not read the page your browser saved." }
  }
}

module.exports = {
  listGoogleDriveDocs,
  exportGoogleDriveDoc,
  docsFromRows,
  pickDownload,
  sameExportCopies,
  fileStem,
  readZip,
  sheetTabsFromZip,
  inlineImages,
}
