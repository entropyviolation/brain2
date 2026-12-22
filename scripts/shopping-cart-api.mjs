/**
 * scripts/shopping-cart-api.mjs — Inbox for store carts from the Brain2 Chrome extension.
 *
 * `extensions/chrome-history/cart.js` reads a cart page as it is open; the
 * service worker POSTs the cart here. The open app GETs it, files it as the
 * "{Store} cart" list (`lib/shopping-cart/`), and acks. Only the newest cart of
 * each store and profile is kept: a new read replaces the file. Loopback only;
 * a chrome-extension origin is allowed, as on `/api/chrome-history`.
 */
import fs from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { guardBrowserOrigin } from "../lib/ingest/request-origin.mjs"
import { isLoopbackRemoteAddress } from "./screentime-api.mjs"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const DEFAULT_INBOX = path.join(ROOT, "data", "shopping-cart-inbox")
const MAX_BODY = 2_000_000
const MAX_ITEMS = 300

function sendJson(res, status, body, origin) {
  const json = JSON.stringify(body)
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(json),
    "Access-Control-Allow-Headers": "Content-Type, Accept, X-Brain2-User, X-Brain2-Session",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  }
  if (origin) {
    headers["Access-Control-Allow-Origin"] = origin
    headers.Vary = "Origin"
  }
  res.writeHead(status, headers)
  res.end(json)
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on("data", (chunk) => {
      size += chunk.length
      if (size > MAX_BODY) {
        reject(Object.assign(new Error("too large"), { code: "too-large" }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")))
    req.on("error", reject)
  })
}

function header(req, name) {
  const value = req.headers?.[name]
  if (Array.isArray(value)) return typeof value[0] === "string" ? value[0] : ""
  return typeof value === "string" ? value : ""
}

function str(value, max) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : ""
}

function httpUrl(value) {
  const s = str(value, 2000)
  return /^https:\/\//i.test(s) ? s : ""
}

function num(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null
}

function slug(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40)
}

export function safeCartId(storeKey, profile) {
  const who = slug(profile) || "chrome"
  return `${slug(storeKey) || "store"}__${who}.json`
}

/** A cart the extension sent, cleaned. Null when it is not one. */
export function acceptCartEnvelope(body) {
  if (!body || body.brain2 !== "shopping-cart") return null
  const store = str(body.store, 60)
  const storeKey = slug(body.storeKey)
  if (!store || !storeKey || !Array.isArray(body.items) || body.items.length > MAX_ITEMS) return null
  const readAt = num(body.readAt) ?? Date.now()
  const items = []
  for (const row of body.items) {
    if (!row || typeof row !== "object") continue
    const productId = str(row.productId, 80)
    const name = str(row.name, 400)
    if (!productId || !name) continue
    const quantity = num(row.quantity)
    items.push({
      productId,
      name,
      url: httpUrl(row.url),
      image: httpUrl(row.image),
      price: num(row.price),
      quantity: quantity && quantity > 0 ? Math.round(quantity) : 1,
      variant: str(row.variant, 200),
      delivery: str(row.delivery, 200),
      selected: row.selected !== false,
    })
  }
  return {
    brain2: "shopping-cart",
    profile: str(body.profile, 80) || "Chrome",
    store,
    storeKey,
    url: httpUrl(body.url),
    currency: str(body.currency, 8) || "USD",
    subtotal: num(body.subtotal),
    readAt,
    items,
  }
}

function fileIdOk(id) {
  return typeof id === "string" && /^[a-z0-9-]+__[a-z0-9-]+\.json$/.test(id)
}

async function listInbox(dir) {
  let names = []
  try {
    names = await fs.readdir(dir)
  } catch (err) {
    if (err && err.code === "ENOENT") return []
    throw err
  }
  const files = []
  for (const name of names.filter(fileIdOk).sort()) {
    try {
      const envelope = acceptCartEnvelope(JSON.parse(await fs.readFile(path.join(dir, name), "utf8")))
      if (envelope) files.push({ id: name, ...envelope })
    } catch {
      continue
    }
  }
  return files
}

export async function handleShoppingCartApi(req, res, pathname, deps = {}) {
  const route = String(pathname || "").replace(/\/$/, "") || "/"
  if (route !== "/api/shopping-cart" && route !== "/api/shopping-cart/ack") return false

  const origin = header(req, "origin")
  const extension = origin.startsWith("chrome-extension://")
  const allow = extension ? origin : ""
  if (!extension && !guardBrowserOrigin(req, res)) return true
  if (req.method === "OPTIONS") {
    sendJson(res, 204, {}, allow)
    return true
  }
  if (!isLoopbackRemoteAddress(req.socket?.remoteAddress)) {
    sendJson(res, 403, { ok: false, code: "forbidden", error: "Carts are only accepted on this computer." }, allow)
    return true
  }

  const dir = deps.inboxDir || DEFAULT_INBOX

  if (route === "/api/shopping-cart" && req.method === "GET") {
    sendJson(res, 200, { ok: true, files: await listInbox(dir) }, allow)
    return true
  }

  let body = null
  try {
    body = JSON.parse((await readBody(req)) || "")
  } catch (err) {
    const tooLarge = err && err.code === "too-large"
    sendJson(res, tooLarge ? 413 : 400, { ok: false, error: tooLarge ? "That cart is too large." : "Request body must be JSON." }, allow)
    return true
  }

  if (route === "/api/shopping-cart" && req.method === "POST") {
    const envelope = acceptCartEnvelope(body)
    if (!envelope) {
      sendJson(res, 400, { ok: false, error: "Expected one store cart." }, allow)
      return true
    }
    await fs.mkdir(dir, { recursive: true })
    const id = safeCartId(envelope.storeKey, envelope.profile)
    await fs.writeFile(path.join(dir, id), JSON.stringify(envelope))
    sendJson(res, 200, { ok: true, id, items: envelope.items.length }, allow)
    return true
  }

  if (route === "/api/shopping-cart/ack" && req.method === "POST") {
    // Remove a file only if it is still the read that was filed: a newer cart may have landed since.
    const acks = Array.isArray(body?.acks) ? body.acks : []
    let removed = 0
    for (const ack of acks) {
      if (!ack || !fileIdOk(ack.id) || typeof ack.readAt !== "number") continue
      const file = path.join(dir, ack.id)
      try {
        const held = JSON.parse(await fs.readFile(file, "utf8"))
        if (held.readAt !== ack.readAt) continue
        await fs.rm(file, { force: true })
        removed += 1
      } catch {
        continue
      }
    }
    sendJson(res, 200, { ok: true, removed }, allow)
    return true
  }

  sendJson(res, 404, { ok: false, error: "unknown shopping cart route" }, allow)
  return true
}
