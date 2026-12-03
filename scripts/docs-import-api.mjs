/**
 * scripts/docs-import-api.mjs — Short-lived inbox for iPhone Notes
 *
 * The iPhone app asks for a one-time URL (hub token or this Mac). The Notes
 * shortcut POSTs each note there. The review sheet polls the same URL.
 * Notes stay in memory for two hours. They are not written into Docs until
 * the person presses Import.
 */
import { randomBytes } from "node:crypto"
import { readHubToken, vaultRequestAllowed } from "../lib/ingest/lan-gate.mjs"
import { guardBrowserOrigin } from "../lib/ingest/request-origin.mjs"
import { readBody, sendJson } from "./local-api-json.mjs"

const TTL_MS = 2 * 60 * 60 * 1000
const MAX_NOTES = 5000
const MAX_BODY = 400_000

/** @type {Map<string, { created: number, notes: object[] }>} */
const sessions = new Map()

export function _resetDocsImportSessions() {
  sessions.clear()
}

function prune() {
  const now = Date.now()
  for (const [token, session] of sessions) {
    if (now - session.created > TTL_MS) sessions.delete(token)
  }
}

function header(req, name) {
  const value = req.headers?.[name]
  return Array.isArray(value) ? value[0] || "" : value || ""
}

function publicBase(req) {
  const host = header(req, "host")
  const proto = header(req, "x-forwarded-proto") || "http"
  return `${proto}://${host}`
}

/**
 * The shortcut sends either the iphone-notes text or `{ "dump": "iphone-notes:…" }`.
 * @returns {{ id: string, title: string, folder: string, account: string, createdAt: string, modifiedAt: string, body: string } | null}
 */
export function parseDocsNotePost(raw) {
  let text = String(raw || "").replace(/^\uFEFF/, "").trim()
  if (!text) return null
  if (text.startsWith("{")) {
    try {
      const json = JSON.parse(text)
      if (json && typeof json.dump === "string") text = json.dump.trim()
    } catch {
      return null
    }
  }
  if (!/^iphone-notes\b/i.test(text)) return null
  const sep = text.search(/^\s*---\s*$/m)
  const headerBlock = sep >= 0 ? text.slice(0, sep) : text
  const body = sep >= 0 ? text.slice(sep).replace(/^\s*---\s*/, "").trim() : ""
  const fields = {}
  for (const line of headerBlock.split(/\r?\n/)) {
    const hit = /^\s*([a-z]+)\s*:\s*(.*)$/i.exec(line)
    if (hit) fields[hit[1].toLowerCase()] = hit[2].trim()
  }
  const title = fields.title || "Untitled"
  const folder = fields.folder || ""
  const modifiedAt = fields.modified || ""
  const createdAt = fields.created || ""
  const id = fields.id || `${title}|${folder}|${modifiedAt}`
  return {
    id: id.startsWith("iphone:") ? id : `iphone:${id}`,
    title,
    folder,
    account: fields.account || "On My iPhone",
    createdAt,
    modifiedAt,
    body: body.slice(0, MAX_BODY),
    kind: "note",
  }
}

function sessionOf(token) {
  prune()
  return sessions.get(token) || null
}

export async function handleDocsImportApi(req, res, pathname) {
  const path = String(pathname || "").replace(/\/$/, "") || "/"
  if (path !== "/api/docs-import/start" && !path.startsWith("/api/docs-import/")) return false
  if (!guardBrowserOrigin(req, res)) return true

  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": header(req, "origin") || "*",
      "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, X-Brain2-User, X-Brain2-Session",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    })
    res.end()
    return true
  }

  if (path === "/api/docs-import/start") {
    if (req.method !== "POST") {
      sendJson(res, 405, { ok: false, error: "POST to start." })
      return true
    }
    if (!vaultRequestAllowed(req, readHubToken())) {
      sendJson(res, 403, { ok: false, error: "Sign in on this Mac, or pair the phone, then try again." })
      return true
    }
    prune()
    const token = randomBytes(24).toString("hex")
    sessions.set(token, { created: Date.now(), notes: [] })
    sendJson(res, 200, { ok: true, token, postUrl: `${publicBase(req)}/api/docs-import/${token}` })
    return true
  }

  const token = path.slice("/api/docs-import/".length)
  if (!/^[a-f0-9]{32,}$/.test(token)) {
    sendJson(res, 404, { ok: false, error: "Unknown notes session." })
    return true
  }
  const session = sessionOf(token)
  if (!session) {
    sendJson(res, 404, { ok: false, error: "That notes session expired. Close the sheet and open it again." })
    return true
  }

  if (req.method === "GET") {
    sendJson(res, 200, { ok: true, notes: session.notes })
    return true
  }
  if (req.method !== "POST") {
    sendJson(res, 405, { ok: false, error: "POST a note, or GET the list." })
    return true
  }
  const note = parseDocsNotePost(await readBody(req))
  if (!note) {
    sendJson(res, 400, { ok: false, error: "Expected an iphone-notes dump." })
    return true
  }
  if (!session.notes.some((item) => item.id === note.id) && session.notes.length < MAX_NOTES) {
    session.notes.push(note)
  }
  sendJson(res, 200, { ok: true, count: session.notes.length })
  return true
}
