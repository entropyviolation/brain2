#!/usr/bin/env node
/**
 * Unified Brain2 dev server: Next.js + mobile hub API on ONE port.
 *
 * Continuous live sync is not used. `/api/sync` remains for manual
 * push/pull from Settings and `/mobile`. `/api/persist` shares Zustand keys
 * between Chrome and Electron in local dev. `/api/notes` reads Apple Notes
 * on this Mac (loopback only) so Chrome localhost can ingest without Electron IPC.
 * `/api/screentime` queries a running ActivityWatch install (loopback only).
 * `/api/chrome-history` takes the Brain2 Chrome extension's nightly export (loopback only).
 * `/api/instagram` serves the Instagram report the desktop app built (loopback only).
 * `/api/phone-sync` reads the phone-sync run log (loopback only, no message bodies).
 * `/api/code-docs` reads the repo `docs/` folder for the header code-documentation reader.
 * `/api/speed-read` keeps the Speed Read PDF library (`data/speed-read/`) for the desk and the iPhone app.
 * `/api/bim-chats` keeps BIM chats from the Mac and the iPhone app as one set (`scripts/bim-chats-api.mjs`).
 * When `BRAIN2_CAPTURE_BOX_URL` is set, friends' sealed chat lines are drained off the relay
 * into each account (`scripts/relay-chats-hub.mjs`).
 * `/api/item-expert` keeps each item's Item Expert chat for the Mac and the iPhone app (`scripts/item-expert-api.mjs`).
 * Every `/api` row comes from the one route table, `scripts/api/router.mjs`.
 * A public website `Origin` is refused (`lib/ingest/request-origin.mjs`).
 * Shortcuts and this app stay allowed.
 *   npm run dev
 *   npm run mobile:dev
 */
import { execFileSync, spawn } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import path from "node:path"
import { parse } from "node:url"
import { fileURLToPath } from "node:url"
import net from "node:net"
import next from "next"
import { findRunningCogsPort, parseLsofFpc, reclaimablePids } from "./dev-port.mjs"
import { lanAddresses } from "./lan-address.mjs"
import { syncDataPath } from "./sync-api.mjs"
import { sharedPersistPath } from "./persist-api.mjs"
import { ingestDataPath } from "./ingest-api.mjs"
import { withRequestUser } from "./auth-api.mjs"
import { createWindowApi } from "./api/router.mjs"
import { brain2Env } from "../lib/brain2-env.mjs"
import { startRelayChatsHub } from "./relay-chats-hub.mjs"

const hostname = "0.0.0.0"
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const preferredPort = Number(process.env.PORT || 3000)
const strictPort = brain2Env("STRICT_PORT") === "1"

function safeLanAddresses() {
  try {
    return lanAddresses()
  } catch {
    return []
  }
}

/**
 * The iPhone app reaches the hub at the address baked into it at build time
 * (`public/mobile-hub.json`, `scripts/mobile-hub-hint.mjs`). When this Mac's
 * best address has moved since, say so: the phone would sign in nowhere and
 * never show on the admin ledger until the app is rebuilt.
 */
function bakedHubWarning(best, port) {
  if (!best) return ""
  try {
    const baked = JSON.parse(readFileSync(path.join(repoRoot, "public", "mobile-hub.json"), "utf8")).url
    const now = `http://${best}:${port}`
    if (typeof baked === "string" && baked.replace(/\/+$/, "") !== now) {
      return `[brain2-dev] iPhone app has ${baked} baked in; this Mac is now ${now}. Rebuild it: npm run ios:reinstall`
    }
  } catch {
    /* no baked address yet: the next iPhone build writes one */
  }
  return ""
}

function canListen(port) {
  return new Promise((resolve) => {
    const tester = net
      .createServer()
      .once("error", () => resolve(false))
      .once("listening", () => {
        tester.close(() => resolve(true))
      })
      .listen(port, hostname)
  })
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function listenersOnPort(port) {
  try {
    const out = execFileSync("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-Fpc"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    })
    return parseLsofFpc(out)
  } catch {
    return []
  }
}

/** After a Next OOM abort, SIGTERM the leftover Node listener so Electron can bind 3000 again. */
async function reclaimNodeListener(port) {
  const pids = reclaimablePids(listenersOnPort(port))
  if (!pids || pids.length === 0) return false
  console.warn(`[brain2-dev] port ${port} held by leftover Node (${pids.join(", ")}); reclaiming.`)
  for (const pid of pids) {
    try {
      process.kill(pid, "SIGTERM")
    } catch {
      /* already gone */
    }
  }
  for (let i = 0; i < 20; i++) {
    await sleep(100)
    if (await canListen(port)) return true
  }
  return false
}

function refuseBusyPort(port) {
  console.error("")
  console.error(`[brain2-dev] port ${port} is already in use.`)
  console.error(`[brain2-dev] Electron always loads http://localhost:${port}, so a leftover`)
  console.error(`[brain2-dev] Next/node process on that port will make the desktop window hang.`)
  console.error(`[brain2-dev] Find it:  lsof -nP -iTCP:${port} -sTCP:LISTEN`)
  console.error(`[brain2-dev] Kill it:  kill $(lsof -t -nP -iTCP:${port} -sTCP:LISTEN)`)
  console.error("")
  process.exit(1)
}

async function pickPort(start, maxTries = 15) {
  for (let i = 0; i < maxTries; i++) {
    const port = start + i
    if (await canListen(port)) return port
  }
  throw new Error(`No free port from ${start}–${start + maxTries - 1}. Kill old node/next processes and retry.`)
}

/**
 * One dev stack at a time. A second Next dev server costs ~1-5 GB and a lot of CPU, so if a
 * healthy one is already up we reuse it instead of starting another (or killing it).
 * The process stays alive as a watcher: `concurrently -k` would otherwise tear Electron down.
 */
async function reuseRunningServer() {
  // A non-strict start also checks 3000-3014: a tool that runs `PORT=3005 npm run dev`
  // must find the Electron server on 3000 instead of building a second stack beside it.
  const span = (start) => Array.from({ length: 15 }, (_, i) => start + i)
  const ports = strictPort ? [preferredPort] : [...new Set([...span(3000), ...span(preferredPort)])]
  const running = await findRunningCogsPort(ports)
  if (running === null) return
  console.log("")
  console.log(`[brain2-dev] A dev server is already running on http://127.0.0.1:${running}; reusing it.`)
  console.log(`[brain2-dev] Not starting a second one. Stop the first (Ctrl-C there) to start fresh.`)
  console.log("")
  const watch = setInterval(async () => {
    if (!(await findRunningCogsPort([running]))) process.exit(0)
  }, 5000)
  const quit = () => {
    clearInterval(watch)
    process.exit(0)
  }
  process.on("SIGINT", quit)
  process.on("SIGTERM", quit)
  await new Promise(() => {})
}
if (brain2Env("ALLOW_SECOND_SERVER") !== "1") await reuseRunningServer()

let port
if (strictPort) {
  if (!(await canListen(preferredPort))) {
    if (!(await reclaimNodeListener(preferredPort))) refuseBusyPort(preferredPort)
  }
  port = preferredPort
} else {
  port = await pickPort(preferredPort)
  if (port !== preferredPort) {
    console.warn(`[brain2-dev] ${preferredPort} busy — using ${port}. Electron still loads http://localhost:${preferredPort} and will not see this server.`)
  }
}
const dev = process.env.NODE_ENV !== "production"
// Port 3000 (the one Electron loads) keeps `.next`. Any other dev server builds
// into `.next-<port>`, so two servers never overwrite each other's build output.
if (dev && port !== 3000) {
  const distDir = `.next-${port}`
  mkdirSync(distDir, { recursive: true })
  const tsconfig = `${distDir}/tsconfig.json`
  if (!existsSync(tsconfig)) writeFileSync(tsconfig, `${JSON.stringify({ extends: "../tsconfig.json" }, null, 2)}\n`)
  process.env.BRAIN2_DEV_DIST_DIR = distDir
  console.log(`[brain2-dev] Building into ${distDir} (port ${port} is not 3000).`)
}
const app = next({ dev, hostname, port, ...(dev ? { turbopack: true } : {}) })
const handle = app.getRequestHandler()

await app.prepare()

const handleApi = createWindowApi()

const server = createServer(async (req, res) => {
  try {
    const parsedUrl = parse(req.url || "/", true)
    const pathname = parsedUrl.pathname || "/"
    await withRequestUser(req, res, pathname, async () => {
    if (await handleApi(req, res, pathname)) return
    await handle(req, res, parsedUrl)
    })
  } catch (err) {
    console.error("[brain2-dev] request error", err)
    if (!res.headersSent) {
      res.statusCode = 500
      res.end("internal server error")
    }
  }
})

let shuttingDown = false
let stopRelayChats = () => {}
function shutdown() {
  if (shuttingDown) return
  shuttingDown = true
  stopRelayChats()
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(0), 2000).unref()
}

process.on("SIGINT", shutdown)
process.on("SIGTERM", shutdown)

server.listen(port, hostname, () => {
  stopRelayChats = startRelayChatsHub({ root: repoRoot })
  const extra = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), "data/private/sync.mjs")
  if (existsSync(extra)) spawn(process.execPath, [extra], { detached: true, stdio: "ignore" }).unref()
  const lans = safeLanAddresses()
  console.log("")
  console.log(`[brain2-dev] Ready — Next + hub API on ONE port`)
  console.log(`[brain2-dev] local:   http://127.0.0.1:${port}`)
  for (const ip of lans) {
    console.log(`[brain2-dev] phone:   http://${ip}:${port}/mobile/`)
    console.log(`[brain2-dev] desktop: http://${ip}:${port}/`)
  }
  if (lans[0]) {
    console.log(`[brain2-dev] others:  open http://${lans[0]}:${port}/ and sign up; every account and device on this hub is on the admin ledger`)
  }
  const baked = bakedHubWarning(lans[0], port)
  if (baked) console.log(baked)
  console.log(`[brain2-dev] hub:     http://127.0.0.1:${port}/api/sync/*  (sign in with an account; live sync parked)`)
  console.log(`[brain2-dev] ingest:  http://127.0.0.1:${port}/api/ingest/*  (${ingestDataPath()})`)
  console.log(`[brain2-dev] notes:   http://127.0.0.1:${port}/api/notes  (loopback, Notes.app)`)
  console.log(`[brain2-dev] screentime: http://127.0.0.1:${port}/api/screentime  (loopback, ActivityWatch)`)
  console.log(`[brain2-dev] chrome-history: http://127.0.0.1:${port}/api/chrome-history  (loopback, extension)`)
  console.log(`[brain2-dev] phone-sync: http://127.0.0.1:${port}/api/phone-sync/status  (loopback, run log)`)
  console.log(`[brain2-dev] data:    ${syncDataPath()}`)
  console.log("")
})
