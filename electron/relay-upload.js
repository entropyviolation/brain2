/**
 * electron/relay-upload.js — Seal a payload and drop it at the relay, from a downloaded build
 *
 * A downloaded build runs from `app://local`, which has no `/api` routes, and a friend's
 * Mac often cannot reach the hub at all (it sits on the owner's tailnet). The relay
 * (`scripts/capture-box.mjs` + `capture-upload.mjs`) is a public, always-on mailbox:
 * this posts `{ kind, sealed }` to its `POST /upload`, and the hub Mac drains it when
 * it is awake (`lib/bim-chat-sync/relay-drain.mjs`).
 *
 * The payload is sealed to the hub's capture public key here, in main, with Node's
 * crypto (the renderer's WebCrypto has no X25519 in this Electron). Same wire form as
 * `scripts/sealed-box.mjs`, so the hub opens it with `open`. The relay cannot read it.
 *
 * The relay address, the add-only upload token and the public key come from
 * `release.json` (`relay: { url, uploadToken, publicKey }`, written by `npm run release`).
 * None of them is handed to the renderer: it gets `upload(kind, payload)` only.
 */
const crypto = require("node:crypto")

const INFO = Buffer.from("brain2-capture-v1")
/** The relay refuses a body over 512 KB (`capture-upload.mjs`); stay under it with room for the JSON. */
const MAX_SEALED = 480 * 1024
const KINDS = new Set(["bim-chats"])

const b64u = (buf) => Buffer.from(buf).toString("base64url")
const spki = (keyObject) => keyObject.export({ type: "spki", format: "der" })

/** Seal to a base64 SPKI X25519 public key. Matches `seal` in `scripts/sealed-box.mjs`. */
function seal(publicKeyB64, plaintext) {
  const recipient = crypto.createPublicKey({ key: Buffer.from(publicKeyB64, "base64"), format: "der", type: "spki" })
  const eph = crypto.generateKeyPairSync("x25519")
  const shared = crypto.diffieHellman({ privateKey: eph.privateKey, publicKey: recipient })
  const epkDer = spki(eph.publicKey)
  const key = Buffer.from(crypto.hkdfSync("sha256", shared, Buffer.concat([epkDer, spki(recipient)]), INFO, 32))
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv)
  cipher.setAAD(INFO)
  const ct = Buffer.concat([cipher.update(plaintext), cipher.final()])
  return ["v1", b64u(epkDer), b64u(iv), b64u(cipher.getAuthTag()), b64u(ct)].join(".")
}

/** The relay settings from a release stamp, or null when this build has none. */
function relayOf(release) {
  const r = release && release.relay
  if (!r || typeof r !== "object") return null
  const url = String(r.url || "").trim().replace(/\/+$/, "")
  const uploadToken = String(r.uploadToken || "").trim()
  const publicKey = String(r.publicKey || "").trim()
  if (!/^https?:\/\//.test(url) || !uploadToken || !publicKey) return null
  return { url, uploadToken, publicKey }
}

/**
 * Seal and post one payload. Never throws.
 * `{ ok: true, seq }`, or `{ ok: false, off }` (no relay in this build), `{ ok: false, tooBig }`
 * (split it and try again), or `{ ok: false, error }` (keep it, retry later).
 */
async function uploadToRelay(relay, kind, payload, { fetch: doFetch = fetch } = {}) {
  if (!relay) return { ok: false, off: true }
  if (!KINDS.has(kind)) return { ok: false, error: "kind" }
  let sealed
  try {
    sealed = seal(relay.publicKey, JSON.stringify(payload))
  } catch (err) {
    return { ok: false, error: `seal: ${err instanceof Error ? err.message : err}` }
  }
  if (sealed.length > MAX_SEALED) return { ok: false, tooBig: true }
  try {
    const res = await doFetch(`${relay.url}/upload`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${relay.uploadToken}` },
      body: JSON.stringify({ kind, sealed }),
      signal: AbortSignal.timeout(30000),
    })
    if (res.status === 413) return { ok: false, tooBig: true }
    const body = await res.json().catch(() => null)
    if (!res.ok || !body || !body.ok) return { ok: false, error: `relay answered ${res.status}` }
    return { ok: true, seq: body.seq }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

/** `cogs:relay:upload` and `cogs:relay:ready`; preload exposes them as `window.desktop.relay`. */
function registerRelayIpc(ipcMain, release) {
  const relay = relayOf(release)
  ipcMain.handle("cogs:relay:ready", () => Boolean(relay))
  ipcMain.handle("cogs:relay:upload", (_e, kind, payload) => uploadToRelay(relay, String(kind || ""), payload))
}

module.exports = { seal, relayOf, uploadToRelay, registerRelayIpc, MAX_SEALED }
