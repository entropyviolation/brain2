/**
 * scripts/google-drive-api.mjs — List this Mac's Google Docs and Sheets
 *
 * Loopback only. The formatted page is fetched by Electron (`window.desktop`),
 * which can keep a Google sign-in. This route only reads the local Drive catalog.
 */
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import { guardBrowserOrigin } from "../lib/ingest/request-origin.mjs"
import { isLoopbackRemoteAddress } from "./notes-api.mjs"
import { sendJson } from "./local-api-json.mjs"

const require = createRequire(fileURLToPath(import.meta.url))

function defaultList() {
  const { listGoogleDriveDocs } = require("../electron/google-drive-docs.js")
  return listGoogleDriveDocs()
}

export async function handleGoogleDriveApi(req, res, pathname, deps = {}) {
  const path = String(pathname || "").replace(/\/$/, "") || "/"
  if (path !== "/api/google-drive/list") return false
  if (!guardBrowserOrigin(req, res)) return true
  if (req.method === "OPTIONS") {
    sendJson(res, 204, {})
    return true
  }
  if (!isLoopbackRemoteAddress(req.socket?.remoteAddress)) {
    sendJson(res, 403, {
      ok: false,
      code: "forbidden",
      error: "Google Drive import only runs on this Mac.",
    })
    return true
  }
  if (req.method !== "POST") {
    sendJson(res, 405, { ok: false, error: "POST the list." })
    return true
  }
  try {
    const list = deps.listGoogleDriveDocs || defaultList
    const result = await list()
    sendJson(res, 200, result && typeof result === "object" ? result : { ok: false, error: "Could not read Google Drive." })
  } catch {
    sendJson(res, 200, { ok: false, code: "read", error: "Could not read the Google Drive catalog on this Mac." })
  }
  return true
}
