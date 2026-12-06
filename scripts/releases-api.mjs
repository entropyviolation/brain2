/**
 * scripts/releases-api.mjs — `/api/releases/*`: the builds this hub publishes
 *
 * `npm run release` (`scripts/release.mjs`) writes `data/releases/latest.json`
 * and the files under `data/releases/<version>/`. This serves them:
 *
 *   GET /api/releases/latest                     the signed manifest, plus a download path per file
 *   GET|HEAD /api/releases/file/<version>/<name> one release file
 *
 * Public on purpose: a friend downloads the app before they have an account.
 * A release holds the app, not anyone's vault. Nothing here writes. Only a
 * version folder that matches the release pattern and a plain file name are
 * served, so a path can never leave `data/releases/`.
 */
import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"

const require = createRequire(import.meta.url)
const { isSafeReleaseName } = require("../electron/release-sign.js")

/** `BRAIN2_RELEASES_DIR` points a test server at a scratch folder; the hub uses `data/releases`. */
const DEFAULT_DIR = process.env.BRAIN2_RELEASES_DIR || path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), "data", "releases")
let dir = DEFAULT_DIR
const VERSION_RE = /^1\.\d{8}\.\d{1,4}$/
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
}

/** Tests: point at another folder. No argument restores `data/releases`. */
export function _setReleasesDirForTests(next) {
  dir = next || DEFAULT_DIR
}

function sendJson(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...CORS })
  res.end(JSON.stringify(body))
}

export function fileUrlPath(version, name) {
  return `/api/releases/file/${encodeURIComponent(version)}/${encodeURIComponent(name)}`
}

/** The manifest with a `url` (hub-relative) on each file, or null when nothing is published. */
export function readLatestForClient(from = dir) {
  let manifest
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(from, "latest.json"), "utf8"))
  } catch {
    return null
  }
  if (!manifest || !VERSION_RE.test(manifest.version ?? "")) return null
  const files = {}
  for (const [key, f] of Object.entries(manifest.files ?? {})) {
    if (f && isSafeReleaseName(f.name)) files[key] = { ...f, url: fileUrlPath(manifest.version, f.name) }
  }
  // `files` with urls is for the page; the updater verifies `manifest` (signed, unchanged).
  return { ok: true, manifest, files }
}

/** The on-disk path for `/api/releases/file/<version>/<name>`, or null when it is not a release file. */
export function releaseFilePath(pathname, from = dir) {
  const m = /^\/api\/releases\/file\/([^/]+)\/([^/]+)$/.exec(pathname)
  if (!m) return null
  let version, name
  try {
    version = decodeURIComponent(m[1])
    name = decodeURIComponent(m[2])
  } catch {
    return null
  }
  if (!VERSION_RE.test(version) || !isSafeReleaseName(name)) return null
  const file = path.join(from, version, name)
  if (path.dirname(path.dirname(file)) !== path.resolve(from)) return null
  try {
    return fs.statSync(file).isFile() ? file : null
  } catch {
    return null
  }
}

export async function handleReleasesApi(req, res, pathname) {
  if (!pathname.startsWith("/api/releases")) return false
  if (req.method === "OPTIONS") {
    res.writeHead(204, CORS)
    res.end()
    return true
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    sendJson(res, 405, { ok: false, error: "Read only." })
    return true
  }
  if (pathname === "/api/releases/latest") {
    const latest = readLatestForClient()
    if (!latest) sendJson(res, 404, { ok: false, error: "No build published yet. On the hub Mac, run npm run release." })
    else sendJson(res, 200, latest)
    return true
  }
  const file = releaseFilePath(pathname)
  if (!file) {
    sendJson(res, 404, { ok: false, error: "No such release file." })
    return true
  }
  const size = fs.statSync(file).size
  const name = path.basename(file)
  const type = name.endsWith(".dmg")
    ? "application/x-apple-diskimage"
    : name.endsWith(".zip")
      ? "application/zip"
      : name.endsWith(".tar.gz")
        ? "application/gzip"
        : "application/octet-stream"
  res.writeHead(200, {
    "Content-Type": type,
    "Content-Length": String(size),
    "Content-Disposition": `attachment; filename="${name}"`,
    "Cache-Control": "public, max-age=31536000, immutable",
    ...CORS,
  })
  if (req.method === "HEAD") {
    res.end()
    return true
  }
  await new Promise((resolve) => {
    const stream = fs.createReadStream(file)
    stream.on("error", () => {
      res.destroy()
      resolve()
    })
    stream.on("end", resolve)
    res.on("close", () => {
      stream.destroy()
      resolve()
    })
    stream.pipe(res)
  })
  return true
}
