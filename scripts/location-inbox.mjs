/**
 * scripts/location-inbox.mjs — Sealed iPhone location batches waiting on the Mac
 *
 * The phone seals a batch the way `scripts/sealed-box.mjs` does and posts it to
 * `POST /api/location-upload`. This opens it and appends the batch to a file
 * the hub drains. A crash re-reads; event ids land once.
 *
 * `GET /api/location-relay` hands the phone the public half of
 * `~/.brain2/capture-private.key`, so the next open can point the native
 * uploader at this hub. After that, a background wake posts without the web view.
 */
import fs from "node:fs"
import path from "node:path"
import { open, publicFromPrivate } from "./sealed-box.mjs"

export const INBOX_FILE = "location-inbox.jsonl"

export function inboxFile(dataDir) {
  return path.join(dataDir, INBOX_FILE)
}

/** `{ ok, publicKey }` for the phone. `ok: false` when this Mac has no capture key. */
export function relayStatus(keyFile) {
  try {
    const privateKey = fs.readFileSync(keyFile, "utf8").trim()
    if (!privateKey) return { ok: false }
    return { ok: true, publicKey: publicFromPrivate(privateKey) }
  } catch {
    return { ok: false }
  }
}

/**
 * The opened batch the phone sealed (`kind: "location"`, `events`).
 * Throws when the body, the seal, or the key is wrong.
 */
export function openLocationPost(privateKey, raw) {
  const body = JSON.parse(String(raw || ""))
  if (!body || body.kind !== "location" || typeof body.sealed !== "string") throw new Error("not a location upload")
  const text = open(privateKey, body.sealed).toString("utf8")
  const batch = JSON.parse(text)
  if (!batch || batch.kind !== "location" || !Array.isArray(batch.events)) throw new Error("not a location batch")
  return batch
}

/** Open `raw` with the key file and append one JSON line. */
export function acceptLocationUpload(keyFile, file, raw) {
  const privateKey = fs.readFileSync(keyFile, "utf8").trim()
  if (!privateKey) throw new Error("no capture key")
  const batch = openLocationPost(privateKey, raw)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.appendFileSync(file, JSON.stringify(batch) + "\n")
  return batch
}

function readBatches(file) {
  let text = ""
  try {
    text = fs.readFileSync(file, "utf8")
  } catch {
    return []
  }
  const batches = []
  for (const line of text.split("\n")) {
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      batches.push(JSON.parse(trimmed))
    } catch {
      /* a torn line is dropped; the phone sends the events again */
    }
  }
  return batches
}

/**
 * Take the waiting batches. A file left as `.reading` from a crash is taken
 * first and the new lines wait for the next call, so a drain in progress is
 * not overwritten.
 */
export function claimInbox(file) {
  const reading = `${file}.reading`
  if (!fs.existsSync(reading)) {
    if (!fs.existsSync(file)) return []
    try {
      fs.renameSync(file, reading)
    } catch {
      return []
    }
  }
  return readBatches(reading)
}

/** Forget the claimed file after the batches have been applied. */
export function finishInbox(file) {
  fs.rmSync(`${file}.reading`, { force: true })
}
