#!/usr/bin/env node
/**
 * Standalone sync server (port 3847) — optional fallback when not using
 * the unified `npm run dev` server. Prefer `npm run dev` (sync on same port).
 */
import http from "node:http"
import os from "node:os"
import { handleSyncApi, syncDataPath } from "./sync-api.mjs"
import { brain2Env } from "../lib/brain2-env.mjs"

const PORT = Number(brain2Env("SYNC_PORT") || 3847)
const USER = brain2Env("SYNC_USER")
const PASS = brain2Env("SYNC_PASS")
// No default login: this server has no account sessions, so it needs its own.
if (!USER || !PASS) {
  console.error("[brain2-mobile-sync] Set SYNC_USER and SYNC_PASS (in .env.local) before starting. Prefer npm run dev.")
  process.exit(1)
}

function lanAddresses() {
  try {
    const nets = os.networkInterfaces()
    const out = []
    for (const entries of Object.values(nets || {})) {
      for (const entry of entries || []) {
        if (entry.family === "IPv4" && !entry.internal) out.push(entry.address)
      }
    }
    return out
  } catch {
    return []
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`)
  const handled = await handleSyncApi(req, res, url.pathname, { basicAuth: true })
  if (!handled) {
    res.writeHead(404, { "Content-Type": "application/json" })
    res.end(JSON.stringify({ ok: false, error: "Not found" }))
  }
})

server.listen(PORT, "0.0.0.0", () => {
  console.log(`[brain2-mobile-sync] listening on http://0.0.0.0:${PORT}`)
  console.log(`[brain2-mobile-sync] local:  http://127.0.0.1:${PORT}`)
  for (const ip of lanAddresses()) {
    console.log(`[brain2-mobile-sync] lan:    http://${ip}:${PORT}`)
  }
  console.log(`[brain2-mobile-sync] auth:   SYNC_USER ${USER} (password from env)`)
  console.log(`[brain2-mobile-sync] data:   ${syncDataPath()}`)
  console.log(`[brain2-mobile-sync] Tip: prefer npm run dev (sync on the app port).`)
})
