/**
 * Dev hub for phone-message ingest. The poller (scripts/telegram-ingest.mjs)
 * writes pending Telegram messages; the renderer drains them and posts replies.
 */
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { guardBrowserOrigin } from "../lib/ingest/request-origin.mjs"
import { readBody, sendJson } from "./local-api-json.mjs"
import { userDataDir } from "./user-scope.mjs"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, "..")
/** Per user (`scripts/user-scope.mjs`): the owner keeps `data/message-ingest.json`. */
const dataDir = () => userDataDir(ROOT)
const dataFile = () => path.join(dataDir(), "message-ingest.json")

export function ingestDataPath() {
  return dataFile()
}

function ensureDataDir() {
  if (!fs.existsSync(dataDir())) fs.mkdirSync(dataDir(), { recursive: true })
}

function emptyStore() {
  return { pending: [], replies: [], updatedAt: null, polling: false }
}

export function readIngestStore() {
  ensureDataDir()
  if (!fs.existsSync(dataFile())) return emptyStore()
  try {
    const parsed = JSON.parse(fs.readFileSync(dataFile(), "utf8"))
    return {
      pending: Array.isArray(parsed.pending) ? parsed.pending : [],
      replies: Array.isArray(parsed.replies) ? parsed.replies : [],
      updatedAt: parsed.updatedAt ?? null,
      polling: Boolean(parsed.polling),
    }
  } catch {
    return emptyStore()
  }
}

export function writeIngestStore(next) {
  ensureDataDir()
  const current = readIngestStore()
  const payload = {
    pending: next.pending ?? current.pending,
    replies: next.replies ?? current.replies,
    polling: next.polling ?? current.polling,
    updatedAt: new Date().toISOString(),
  }
  const tmp = `${dataFile()}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), "utf8")
  fs.renameSync(tmp, dataFile())
  return payload
}

export async function handleIngestApi(req, res, pathname) {
  if (!pathname.startsWith("/api/ingest")) return false
  if (!guardBrowserOrigin(req, res)) return true
  if (req.method === "OPTIONS") {
    sendJson(res, 204, {})
    return true
  }

  if (pathname === "/api/ingest/status" && req.method === "GET") {
    const store = readIngestStore()
    sendJson(res, 200, {
      ok: true,
      pending: store.pending.length,
      polling: store.polling,
      updatedAt: store.updatedAt,
    })
    return true
  }

  if (pathname === "/api/ingest/pending" && req.method === "GET") {
    const store = readIngestStore()
    writeIngestStore({ ...store, pending: [] })
    sendJson(res, 200, { pending: store.pending })
    return true
  }

  if (pathname === "/api/ingest/enqueue" && req.method === "POST") {
    const body = JSON.parse((await readBody(req)) || "{}")
    const store = readIngestStore()
    const pending = [...store.pending, body]
    writeIngestStore({ ...store, pending })
    sendJson(res, 200, { ok: true, pending: pending.length })
    return true
  }

  if (pathname === "/api/ingest/reply" && req.method === "POST") {
    const body = JSON.parse((await readBody(req)) || "{}")
    if (!body.chatId || !body.text) {
      sendJson(res, 400, { ok: false, error: "chatId and text required" })
      return true
    }
    const store = readIngestStore()
    writeIngestStore({
      ...store,
      replies: [
        ...store.replies,
        { chatId: String(body.chatId), text: String(body.text), markup: body.markup },
      ],
    })
    sendJson(res, 200, { ok: true })
    return true
  }

  sendJson(res, 404, { ok: false, error: "unknown ingest route" })
  return true
}
