/**
 * electron/release-sign.js — Sign and check a Brain2 release manifest
 *
 * The hub serves releases over plain http on the LAN or Tailscale, and the
 * Mac builds carry no Apple signature (a free Apple ID cannot make one). So
 * every release manifest is signed with the hub's own Ed25519 key
 * (`scripts/release.mjs` makes it once, outside the repo). Each app carries
 * the public half in `release.json`, and the updater installs only a manifest
 * that this key signed and a file whose SHA-512 matches the manifest.
 *
 * Shared by `scripts/release.mjs` (sign), `scripts/releases-api.mjs` (serve)
 * and `electron/updater.js` / `electron/iphone-install.js` (check). CommonJS
 * so the packaged app can require it.
 */
const crypto = require("crypto")

/** JSON with keys sorted at every level, so a signature does not depend on key order. */
function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`
  if (value && typeof value === "object") {
    const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort()
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(",")}}`
  }
  return JSON.stringify(value)
}

/** The bytes a signature covers: the manifest without its `signature` field. */
function signedBytes(manifest) {
  const { signature: _drop, ...rest } = manifest || {}
  return Buffer.from(canonicalJson(rest), "utf8")
}

function makeKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519")
  return {
    publicKey: publicKey.export({ type: "spki", format: "pem" }).toString(),
    privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  }
}

function signManifest(manifest, privateKeyPem) {
  const signature = crypto.sign(null, signedBytes(manifest), privateKeyPem).toString("base64")
  return { ...manifest, signature }
}

function verifyManifest(manifest, publicKeyPem) {
  if (!manifest || typeof manifest.signature !== "string" || !publicKeyPem) return false
  try {
    return crypto.verify(null, signedBytes(manifest), publicKeyPem, Buffer.from(manifest.signature, "base64"))
  } catch {
    return false
  }
}

/** True when `remote` was built after `local`. Compares `builtAt`, not the version text. */
function isNewerRelease(remote, local) {
  const r = Date.parse(remote?.builtAt ?? "")
  if (!Number.isFinite(r)) return false
  const l = Date.parse(local?.builtAt ?? "")
  return !Number.isFinite(l) || r > l
}

/** A release file name the hub will serve: no folders, no dots at the start. */
function isSafeReleaseName(name) {
  return typeof name === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$/.test(name) && !name.includes("..")
}

function sha512File(fs, file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha512")
    fs.createReadStream(file)
      .on("data", (d) => hash.update(d))
      .on("error", reject)
      .on("end", () => resolve(hash.digest("base64")))
  })
}

module.exports = { canonicalJson, signedBytes, makeKeyPair, signManifest, verifyManifest, isNewerRelease, isSafeReleaseName, sha512File }
