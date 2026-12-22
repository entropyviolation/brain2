/**
 * Dev-only shared persist hub so Chrome (localhost:3000) and Electron
 * (same URL, different Chromium profile) share Zustand localStorage keys.
 *
 * The live vault is Electron Application Support/`cogs`. Chrome dumps must
 * merge through shrink guards so a 15-item seed cannot replace 2455 lists
 * items. `lib/vault-guard.js` is the shared counter.
 *
 * Tracking (`brain2-timegrid-store` / `cogs-timegrid-store`), Sleep, Lists,
 * and Habits refuse a POST that would shrink the vault to less than half
 * its records. Habits also refuse a POST whose `contentRev` is older than
 * the stored copy, so a same-sized snapshot cannot put previous titles or
 * completion values back. A Lists dump that puts 20+ items back in Inbox without that
 * many new rows is refused. Friend-pic data URLs are never stored (IndexedDB
 * holds cutouts). Incoming dumps overlay this hub's Inbox clarifications and
 * plate / hue picks. Lists / Inbox / planned-actions / plan-text keys also
 * **union by id** before shrink checks, so a stale desktop Sync cannot drop a
 * Telegram Inbox capture or Plan log entry the phone hub just wrote
 * (`removedTaskIds` keeps a real delete deleted). Dedicated Tracking day notes (`brain2-tracking-day-notes`)
 * are shrink-protected the same way; a profile that already has the key
 * keeps it instead of taking a larger historical hub map.
 * Canonical keys are `brain2-*`; `cogs-*` is a lossless alias.
 * `GET /api/persist?canon=1` sends one key per vault: the `cogs-*` twin is
 * omitted when `brain2-*` is present. The file stores one copy per vault, under
 * `brain2-*`; a normal GET still answers to both names.
 * A phone write is `POST { name, patch, source: "phone" }`. `applyVaultPatch`
 * folds that patch onto the stored blob; the result then takes the same merge
 * and recovery journal as a desktop POST. `POST { name, value, source: "phone" }`
 * is refused. Desktop `{ name, value }` is unchanged.
 * Identical values are not rewritten, so a poll tick cannot bump the file mtime.
 * Empty plan-text values (`monthPlan-*` / `weekPlan-*` / `dayPlan-*` as `""`)
 * are deleted, not stored — they re-seeded a blank Month Plan on refresh.
 *
 * GET `/api/recovery-backups` is read-only listing of `data/recovery-backups/`
 * when that folder already exists. It never mkdir, never writes persist.
 *
 * `GET /api/persist/rows?since=<seq>` reads the task vault as rows with a change
 * cursor (`scripts/row-store.mjs`, a derived SQLite mirror; the blob stays the
 * source of truth). `docs/ORACLE_INTERIM_SYNC.md` → Row store.
 *
 * Storage: `BRAIN2_STORE=json|shadow|sqlite` (`scripts/vault-store.mjs`). Default
 * `shadow`: this JSON file is the truth and a SQLite copy follows it. `sqlite`:
 * SQLite is the truth and this file is a periodic export. Stage 4a in
 * `docs/ORACLE_INTERIM_SYNC.md`.
 *
 * Append-only logs (Tracking, Sleep, Reviews, Metrics, Points, Regret) only
 * *grow* in this file: `mergeIntoHub` refuses a write with fewer rows than the
 * stored copy. Reads are untouched, so deleting a block in the app still
 * sticks — the shared file just keeps the superset.
 *
 * Writes that *lose* records journal the previous copy into that folder as
 * `auto-<vault>-<hour>.json`, in the Settings → Restore shape: one file per
 * vault per hour, newest 12 kept, hand-made files never pruned. The guard only
 * sees a wipe at half the vault, but the day of tracking that went missing was
 * a 3% drop — an append-only log journals on *any* loss, a curated vault at
 * 10%. Whatever the merge decides, the older copy stays restorable.
 */
import fs from "node:fs"
import os from "node:os"
import zlib from "node:zlib"
import path from "node:path"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import { guardBrowserOrigin } from "../lib/ingest/request-origin.mjs"
import { guardVaultRequest, readHubToken, vaultRequestAllowed } from "../lib/ingest/lan-gate.mjs"
import { brain2Env, brain2EnvLine } from "../lib/brain2-env.mjs"
import { webSearch } from "../lib/bim-flow/web-search.mjs"
import { cloudChat, cloudKeys, cloudProviders, listCloudModels } from "../lib/bim-flow/cloud-llm.mjs"
import { AMBIENT_MAX_BODY, ambientFile, appendHeard, readHeard } from "../lib/ambient/store.mjs"
import { LEDGER_KINDS, LEDGER_MAX_BODY, appendLedger, readLedger } from "../lib/ledger/store.mjs"
import { phoneFeedFile, pushNotice, readSince as readPhoneFeedSince } from "../lib/phone-feed/store.mjs"
import { applyVaultPatch } from "../lib/vault-guard.js"
import { readBody } from "./local-api-json.mjs"
import { readTextsDay, reviewerJson } from "./reviewer-claude.mjs"
import { deviceOwnerId } from "./accounts.mjs"
import { currentUser, refuseUnlessOwner, runAsUser, userDataDir, userScopedFile } from "./user-scope.mjs"
import { handleTestRuns } from "./test-runs-api.mjs"
import { handleFolderWatchApi } from "./folder-watch-api.mjs"
import { handleSwarmLab, handleSwarmOllama } from "./swarm-lab-api.mjs"
import { handleBimLaneCoverage, handleBimTestComments, handleBimTestReplay } from "./bim-tests-replay-api.mjs"
import { handleBimChatTest } from "./bim-chat-test-api.mjs"
import { dispatchRoutes } from "./api/route-match.mjs"
import { openVaultStore, closeVaultStore, loadAll, writeKeys, replaceAll, storeRev, storeIsEmpty } from "./vault-store.mjs"
import { TASK_VAULT, openRowStore, closeRowStore, mirrorTaskVault, changesSince, rowOrder, patchApplied, recordPatch, rowSeqs } from "./row-store.mjs"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)
const {
  vaultRecordCount,
  shouldRejectVaultShrink,
  mergePersistSnapshots,
  isAppendOnlyVault,
  shouldRejectHubLogShrink,
} = require("../lib/vault-guard.js")

/** The stored copy, unless the incoming write is a legitimate step forward. */
function mergeIntoHub(existing, value, name) {
  if (shouldRejectHubLogShrink(name, value, existing)) return existing
  return mergePersistSnapshots(existing, value, name)
}

export { vaultRecordCount, shouldRejectVaultShrink, mergePersistSnapshots }

const ROOT = path.resolve(__dirname, "..")
const DEFAULT_DATA_FILE = path.join(ROOT, "data", "shared-persist.json")
/** Per user (`scripts/user-scope.mjs`): the owner keeps `data/…`. */
const recoveryDir = () => path.join(userDataDir(ROOT), "recovery-backups")
const bimFlowRunsDir = () => path.join(userDataDir(ROOT), "bim-flow-runs")
/** BIMBY chat turn rows (`lib/agents/bimby-misses.ts`), for `npm run bimby:misses`. Kept apart from the run archive. */
const bimbyMissesDir = () => path.join(userDataDir(ROOT), "bimby-misses")
const SAFE_RECOVERY_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*\.json$/

/** Debounce for the disk write. The in-memory copy is always current. */
const DEFAULT_FLUSH_MS = 1000

/**
 * The hub vault lives in memory. The file is read once (and again only if another
 * process changed it), writes are debounced and atomic, and exit flushes.
 *
 * Each vault is stored once, under its `brain2-*` name, in memory (`items`)
 * and on disk. The twin copy doubled the file (39 MB, 19 MB of it `cogs-*`),
 * and the hub rewrites the whole file about a second after each edit. A normal
 * GET still emits both `brain2-*` and `cogs-*`: clients look keys up by either
 * name. `?canon=1` drops the `cogs-*` twin on the wire too. Direct file readers
 * (Electron preload, `lib/bim-flow/store-snapshot.ts`, `scripts/bim.mjs`, the
 * Python screentime scripts) read `brain2-*` first. An old file with twin keys
 * still loads; if a pair disagrees, the `brain2-*` copy wins.
 */
function createHub(file, flushMs = DEFAULT_FLUSH_MS, storeMode = initialStoreMode(), rowMirror = process.env.BRAIN2_ROW_MIRROR !== "0") {
  return {
  file,
  flushMs,
  loaded: false,
  updatedAt: null,
  source: null,
  /** Like `updatedAt` / `source`, but heartbeat keys do not move it, so a watcher pulls only for data. */
  contentAt: null,
  contentSource: null,
  /**
   * Since the last write: each data key's value before it was touched, and the content stamp before
   * the first touch. A flush where every touched key ends where it began puts the stamp back
   * (`settleContentStamp`), so a write-then-write-back does not send the phone for the whole vault.
   */
  contentBase: new Map(),
  contentBefore: null,
  /** canonical key -> value */
  items: {},
  /** Canonical keys changed since the last successful write. */
  dirty: new Set(),
  version: 0,
  /** mtimeMs:size of the file as we last read or wrote it. */
  sig: null,
  timer: null,
  flushing: null,
  syncGen: 0,
  tmpSeq: 0,
  hooked: false,
  /** Row mirror (`scripts/row-store.mjs`). Derived from the blob; off with BRAIN2_ROW_MIRROR=0. */
  rowMirror,
  rows: null,
  /**
   * Vault store (`scripts/vault-store.mjs`). `json`: the file only. `shadow`
   * (default): the file is the truth and SQLite is kept in step and checked.
   * `sqlite`: SQLite is the truth and the file is an export.
   */
  storeMode,
  vaults: null,
  seeded: false,
  exportTimer: null,
  exportDirty: false,
  replaceAllNext: false,
  shadow: { checked: 0, fixed: 0, lastAt: null, error: null },
  }
}

/**
 * One hub per Brain2 user (`scripts/user-scope.mjs`). The device owner
 * (user 1, or the first account that kept an existing vault) is `ownerHub`
 * on `data/shared-persist.json`, as before. Another user's hub is the same
 * shape on `data/users/<id>/shared-persist.json`, opened on first request.
 * `hub` resolves to the requesting user's hub on every access, so the code
 * below did not change. Exit and signals flush every open hub.
 */
const ownerHub = createHub(DEFAULT_DATA_FILE)
const userHubs = new Map()

function activeHub() {
  const user = currentUser()
  if (user === deviceOwnerId()) return ownerHub
  let h = userHubs.get(user)
  if (!h) {
    h = createHub(userScopedFile(ownerHub.file, user), ownerHub.flushMs, ownerHub.storeMode === "json" ? "json" : initialStoreMode(), ownerHub.rowMirror)
    userHubs.set(user, h)
  }
  return h
}

const hub = new Proxy(
  {},
  {
    get: (_t, prop) => activeHub()[prop],
    set: (_t, prop, value) => {
      activeHub()[prop] = value
      return true
    },
    has: (_t, prop) => prop in activeHub(),
  },
)

/** Run `fn` once per open hub, in that user's scope. */
function forEachHub(fn) {
  runAsUser(deviceOwnerId(), fn)
  for (const user of userHubs.keys()) runAsUser(user, fn)
}

function initialStoreMode() {
  const v = String(process.env.BRAIN2_STORE || "").toLowerCase()
  return v === "json" || v === "sqlite" ? v : "shadow"
}

/** How long a changed vault waits before the JSON export is rewritten (sqlite mode). */
const EXPORT_MS = Number(process.env.BRAIN2_EXPORT_MS) > 0 ? Number(process.env.BRAIN2_EXPORT_MS) : 5000

/** The vault store's handle, opened on first use. Null in json mode. A failure drops to json mode: the file stays the truth. */
function vaultStore() {
  if (hub.storeMode === "json") return null
  if (hub.vaults) return hub.vaults
  try {
    hub.vaults = openVaultStore(`${hub.file}.vaults.sqlite`)
  } catch (err) {
    if (hub.storeMode === "sqlite") console.error("[persist-api] vault store did not open; using the JSON file:", err)
    hub.storeMode = "json"
  }
  return hub.vaults
}

function stamps() {
  return { updatedAt: hub.updatedAt, source: hub.source, contentAt: hub.contentAt, contentSource: hub.contentSource }
}

/** The mirror's SQLite handle, opened on first use. Null when disabled or it cannot open. */
function rowStore() {
  if (!hub.rowMirror) return null
  if (hub.rows) return hub.rows
  try {
    hub.rows = openRowStore(`${hub.file}.rows.sqlite`)
  } catch {
    hub.rowMirror = false
  }
  return hub.rows
}

/** Copy the task vault into rows. Never throws: the JSON file is what matters. */
function mirrorRows() {
  const store = rowStore()
  if (!store) return false
  try {
    const blob = hub.items[TASK_VAULT]
    if (typeof blob === "string") mirrorTaskVault(store, blob)
    return true
  } catch {
    return false
  }
}

function mirrorRowsSoon(keys) {
  if (!hub.rowMirror || !keys.includes(TASK_VAULT)) return
  const timer = setImmediate(mirrorRows)
  timer.unref?.()
}

export { expandAliases, collapseAliases, stripFriendPicItems }

export function sharedPersistPath() {
  return hub.file
}

function ensureDataDir() {
  const dir = path.dirname(hub.file)
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
}

function stripFriendPicItems(items) {
  if (!items || typeof items !== "object") return {}
  const next = { ...items }
  for (const key of Object.keys(next)) {
    if (key.includes("friend-pic:")) delete next[key]
  }
  return next
}

/** `cogs-x` and `brain2-x` are one vault; the canonical name is `brain2-x`. */
function canonKey(name) {
  if (typeof name !== "string") return name
  if (name.startsWith("cogs-")) return "brain2-" + name.slice(5)
  return name
}

/** One copy per vault. `brain2-*` beats a `cogs-*` twin that disagrees. */
function collapseAliases(items) {
  const out = {}
  for (const key of Object.keys(items)) {
    if (!key.startsWith("cogs-")) out[key] = items[key]
  }
  for (const key of Object.keys(items)) {
    if (!key.startsWith("cogs-")) continue
    const ck = canonKey(key)
    if (!(ck in out)) out[ck] = items[key]
  }
  return out
}

/** Both names for every vault: the shape of a normal GET (disk keeps one copy). */
function expandAliases(items) {
  const out = {}
  for (const key of Object.keys(items)) {
    out[key] = items[key]
    if (key.startsWith("brain2-")) out["cogs-" + key.slice(7)] = items[key]
  }
  return out
}

/** `?canon=1` wire shape. One key per vault; disk still stores both aliases. */
function omitCogsTwins(items) {
  const out = {}
  for (const key of Object.keys(items)) {
    if (key.startsWith("cogs-") && Object.prototype.hasOwnProperty.call(items, "brain2-" + key.slice(5))) continue
    out[key] = items[key]
  }
  return out
}

function persistQuery(req) {
  const raw = typeof req?.url === "string" ? req.url : ""
  const q = raw.indexOf("?")
  if (q < 0) return new URLSearchParams()
  return new URLSearchParams(raw.slice(q + 1))
}

function fileSig() {
  if (hub.storeMode === "sqlite") {
    const store = vaultStore()
    if (store) return `rev:${storeRev(store)}`
  }
  try {
    const st = fs.statSync(hub.file)
    return `${st.mtimeMs}:${st.size}`
  } catch {
    return null
  }
}

function parseDisk() {
  if (hub.storeMode === "sqlite") {
    const store = vaultStore()
    if (store) {
      const all = loadAll(store)
      return { ...all, items: collapseAliases(stripFriendPicItems(all.items)) }
    }
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(hub.file, "utf8"))
    return {
      updatedAt: parsed.updatedAt ?? null,
      source: parsed.source ?? null,
      contentAt: parsed.contentAt ?? null,
      contentSource: parsed.contentSource ?? null,
      items: collapseAliases(stripFriendPicItems(parsed.items && typeof parsed.items === "object" ? parsed.items : {})),
    }
  } catch {
    return { updatedAt: null, source: null, items: {} }
  }
}

/**
 * Bring memory up to date with the file. Reads the file only when it is not
 * loaded yet or another process (phone hub, Chrome dump) changed it. Unwritten
 * local changes are re-applied through the merge guards on top of the disk copy.
 */
function syncFromDisk() {
  ensureDataDir()
  seedVaultStore()
  const sig = fileSig()
  if (hub.loaded && sig === hub.sig) return
  if (hub.loaded && sig === null) return // file removed under us: keep memory, next flush recreates it
  const disk = sig === null ? { updatedAt: null, source: null, items: {} } : parseDisk()
  if (hub.loaded && hub.dirty.size) {
    for (const key of hub.dirty) {
      const ours = hub.items[key]
      if (typeof ours !== "string") {
        delete disk.items[key]
        continue
      }
      const theirs = disk.items[key]
      if (hub.contentBase.has(key)) hub.contentBase.set(key, theirs)
      if (typeof theirs === "string" && theirs !== ours) {
        const merged = mergeIntoHub(theirs, ours, key)
        disk.items[key] = typeof merged === "string" ? merged : ours
      } else {
        disk.items[key] = ours
      }
    }
    hub.updatedAt = new Date().toISOString()
    if (hub.contentBefore && disk.contentAt) hub.contentBefore = { at: disk.contentAt, source: disk.contentSource ?? null }
    if (disk.contentAt && (!hub.contentAt || disk.contentAt > hub.contentAt)) {
      hub.contentAt = disk.contentAt
      hub.contentSource = disk.contentSource
    }
  } else {
    hub.updatedAt = disk.updatedAt
    hub.source = disk.source
    hub.contentAt = disk.contentAt
    hub.contentSource = disk.contentSource
  }
  hub.items = disk.items
  hub.loaded = true
  hub.sig = sig
  shadowReconcile()
}

/** First run in sqlite mode: fill an empty store from the JSON file. The file is never deleted. */
function seedVaultStore() {
  if (hub.seeded || hub.storeMode !== "sqlite") return
  const store = vaultStore()
  if (!store || hub.storeMode !== "sqlite") return
  hub.seeded = true
  if (!storeIsEmpty(store) || fileSigOfJson() === null) return
  const disk = readJsonFile()
  replaceAll(store, collapseAliases(stripFriendPicItems(disk.items)), stamps2(disk))
}

function stamps2(disk) {
  return { updatedAt: disk.updatedAt, source: disk.source, contentAt: disk.contentAt, contentSource: disk.contentSource }
}

function fileSigOfJson() {
  try {
    const st = fs.statSync(hub.file)
    return `${st.mtimeMs}:${st.size}`
  } catch {
    return null
  }
}

function readJsonFile() {
  try {
    const parsed = JSON.parse(fs.readFileSync(hub.file, "utf8"))
    return {
      updatedAt: parsed.updatedAt ?? null,
      source: parsed.source ?? null,
      contentAt: parsed.contentAt ?? null,
      contentSource: parsed.contentSource ?? null,
      items: parsed.items && typeof parsed.items === "object" ? parsed.items : {},
    }
  } catch {
    return { updatedAt: null, source: null, contentAt: null, contentSource: null, items: {} }
  }
}

/**
 * Shadow mode: after the hub reads the file, make the store match it and count
 * what had drifted. Never throws; the file is the truth here.
 */
function shadowReconcile() {
  if (hub.storeMode !== "shadow") return
  const store = vaultStore()
  if (!store) return
  try {
    const diff = replaceAll(store, hub.items, stamps())
    hub.shadow.checked++
    hub.shadow.fixed += diff.missing.length + diff.differing.length + diff.extra.length
    hub.shadow.lastAt = new Date().toISOString()
    hub.shadow.error = null
  } catch (err) {
    hub.shadow.error = err instanceof Error ? err.message : String(err)
  }
}

/** After a file write in shadow mode: the keys just written go to the store too. */
function shadowWrite(keys) {
  if (hub.storeMode !== "shadow" || !keys.length) return
  const store = vaultStore()
  if (!store) return
  try {
    writeKeys(store, hub.items, keys, stamps())
    hub.shadow.error = null
  } catch (err) {
    hub.shadow.error = err instanceof Error ? err.message : String(err)
  }
}

/**
 * sqlite mode: commit the dirty keys in one transaction. False when the store
 * would not take them (they stay dirty and retry). Schedules the JSON export.
 */
function commitToStore() {
  const store = vaultStore()
  if (!store || hub.storeMode !== "sqlite") return false
  try {
    syncFromDisk()
    settleContentStamp()
    if (hub.replaceAllNext) {
      replaceAll(store, hub.items, stamps())
      hub.replaceAllNext = false
    } else if (hub.dirty.size) {
      writeKeys(store, hub.items, [...hub.dirty], stamps())
    }
    if (hub.dirty.size || hub.exportDirty) {
      hub.exportDirty = true
      scheduleExport()
    }
    hub.dirty.clear()
    hub.sig = fileSig()
    return true
  } catch (err) {
    console.error("[persist-api] vault store write failed; will retry:", err)
    return false
  }
}

/** sqlite mode: rewrite the JSON file for the readers that still open it. */
export function exportJsonSync() {
  if (hub.exportTimer) {
    clearTimeout(hub.exportTimer)
    hub.exportTimer = null
  }
  if (!hub.loaded || !hub.exportDirty) return false
  try {
    ensureDataDir()
    const tmp = hubTmpPath()
    fs.writeFileSync(tmp, serialize(), "utf8")
    fs.renameSync(tmp, hub.file)
    hub.exportDirty = false
    return true
  } catch {
    return false
  }
}

function scheduleExport() {
  hookProcessExit()
  if (hub.exportTimer) return
  hub.exportTimer = setTimeout(() => {
    hub.exportTimer = null
    exportJsonSync()
    if (hub.exportDirty) scheduleExport()
  }, EXPORT_MS)
  hub.exportTimer.unref?.()
}

function serialize() {
  return JSON.stringify({
    updatedAt: hub.updatedAt,
    source: hub.source ?? "hub",
    contentAt: hub.contentAt,
    contentSource: hub.contentSource,
    items: hub.items,
  })
}

function hubTmpPath() {
  return `${hub.file}.${process.pid}.${++hub.tmpSeq}.tmp`
}

function clearTimer() {
  if (hub.timer) {
    clearTimeout(hub.timer)
    hub.timer = null
  }
}

/** Write the file now, synchronously. For exit, signals, and the legacy `writeSharedPersist`. */
export function flushSharedPersistSync() {
  clearTimer()
  if (hub.storeMode === "sqlite" && hub.loaded) {
    const ok = hub.dirty.size || hub.replaceAllNext ? commitToStore() : true
    if (hub.exportDirty) exportJsonSync()
    return ok
  }
  if (!hub.loaded || !hub.dirty.size) return false
  const written = [...hub.dirty]
  try {
    syncFromDisk()
    settleContentStamp()
    ensureDataDir()
    const tmp = hubTmpPath()
    hub.syncGen++
    fs.writeFileSync(tmp, serialize(), "utf8")
    fs.renameSync(tmp, hub.file)
    hub.dirty.clear()
    hub.sig = fileSig()
    shadowWrite(written)
    return true
  } catch {
    return false
  }
}

/** Debounced async write: temp file + atomic rename. Resolves when the file is current. */
export function flushSharedPersist() {
  clearTimer()
  if (hub.flushing) return hub.flushing
  const run = (async () => {
    if (hub.storeMode === "sqlite") {
      if (hub.loaded && (hub.dirty.size || hub.replaceAllNext)) {
        const keys = [...hub.dirty]
        if (commitToStore()) mirrorRowsSoon(keys)
      }
      return
    }
    if (!hub.loaded || !hub.dirty.size) return
    syncFromDisk()
    settleContentStamp()
    const version = hub.version
    const gen = hub.syncGen
    const flushed = [...hub.dirty]
    const tmp = hubTmpPath()
    try {
      await fs.promises.writeFile(tmp, serialize(), "utf8")
      if (gen !== hub.syncGen) {
        // A sync flush (exit) wrote a newer copy meanwhile; do not rename an older one over it.
        await fs.promises.rm(tmp, { force: true })
        return
      }
      await fs.promises.rename(tmp, hub.file)
    } catch {
      await fs.promises.rm(tmp, { force: true }).catch(() => {})
      return // dirty keys stay; rescheduled below
    }
    hub.sig = fileSig()
    if (version === hub.version) hub.dirty.clear()
    shadowWrite(flushed)
    mirrorRowsSoon(flushed)
  })()
  // Clear after the promise settles (an async body with no await would otherwise clear first).
  // Anything still dirty (failed write, or edits made mid-write) gets the next debounce window.
  const tracked = run.finally(() => {
    if (hub.flushing === tracked) hub.flushing = null
    if (hub.dirty.size) scheduleFlush()
  })
  hub.flushing = tracked
  return tracked
}

function onProcessSignal(signal) {
  forEachHub(flushSharedPersistSync)
  // Only we listen: restore the default "die on signal" we suppressed.
  if (process.listenerCount(signal) <= 1) process.exit(128 + (signal === "SIGINT" ? 2 : signal === "SIGHUP" ? 1 : 15))
}

let exitHooked = false

function hookProcessExit() {
  if (exitHooked) return
  exitHooked = true
  process.on("exit", () => {
    forEachHub(() => {
      flushSharedPersistSync()
      exportJsonSync()
    })
  })
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => onProcessSignal(signal))
}

function scheduleFlush() {
  hookProcessExit()
  if (hub.timer || hub.flushing) return
  hub.timer = setTimeout(() => {
    hub.timer = null
    void flushSharedPersist()
  }, hub.flushMs)
  hub.timer.unref?.()
}

/**
 * Just before a write: when every data key touched since the last write ends with the value it
 * had then, nothing changed for a reader, so the content stamp goes back to what it was.
 * The phone hub re-saves stores after a disk rehydrate; those land equal to the disk copy.
 */
function settleContentStamp() {
  const before = hub.contentBefore
  if (before) {
    let same = true
    for (const [key, value] of hub.contentBase) {
      if (hub.items[key] !== value) {
        same = false
        break
      }
    }
    if (same) {
      hub.contentAt = before.at
      hub.contentSource = before.source
    }
  }
  hub.contentBase = new Map()
  hub.contentBefore = null
}

function touch(key, source, before) {
  hub.dirty.add(key)
  hub.version++
  hub.updatedAt = new Date().toISOString()
  hub.source = source ?? hub.source ?? "hub"
  if (!isHeartbeatKey(key)) {
    if (!hub.contentBefore) hub.contentBefore = { at: hub.contentAt, source: hub.contentSource }
    if (!hub.contentBase.has(key)) hub.contentBase.set(key, before)
    hub.contentAt = hub.updatedAt
    hub.contentSource = hub.source
  }
  scheduleFlush()
}

/**
 * Stamps a writer refreshes on its own; they say nothing changed in the vault.
 * `last-gps` is the GPS dedupe cursor: the phone hub rewrites it with every
 * fix (about every 10 s), and counting it made an open phone see a "desk edit"
 * each poll and re-download the whole vault once a minute.
 */
const HEARTBEAT_KEY_SUFFIXES = ["last-persist-ok", "last-gps"]
function isHeartbeatKey(key) {
  return typeof key === "string" && HEARTBEAT_KEY_SUFFIXES.some((suffix) => key.endsWith(suffix))
}

function expandedKeyCount() {
  const keys = Object.keys(hub.items)
  return keys.length + keys.filter((k) => k.startsWith("brain2-")).length
}

/** Result of a read or write: lazy `items` so a POST does not expand 12 MB it never uses. */
function view(extra) {
  return {
    updatedAt: hub.updatedAt,
    source: hub.source,
    keyCount: expandedKeyCount(),
    get items() {
      return expandAliases(hub.items)
    },
    ...extra,
  }
}

export function readSharedPersist() {
  syncFromDisk()
  return { updatedAt: hub.updatedAt, source: hub.source, items: expandAliases(hub.items) }
}

/** Replace the whole hub copy and write it now. Kept for scripts; the API paths use the merge functions. */
export function writeSharedPersist(next) {
  syncFromDisk()
  const items = collapseAliases(stripFriendPicItems(next.items && typeof next.items === "object" ? next.items : {}))
  hub.items = items
  hub.dirty = new Set(Object.keys(items))
  hub.replaceAllNext = true
  hub.version++
  hub.updatedAt = new Date().toISOString()
  hub.source = next.source ?? hub.source ?? "hub"
  flushSharedPersistSync()
  return { updatedAt: hub.updatedAt, source: hub.source, items: expandAliases(hub.items) }
}

/** Test hook: point the hub at another file, drop the in-memory copy. */
export function _resetSharedPersistForTests(file = DEFAULT_DATA_FILE, opts = {}) {
  clearTimer()
  for (const h of userHubs.values()) {
    if (h.timer) clearTimeout(h.timer)
    if (h.exportTimer) clearTimeout(h.exportTimer)
    if (h.rows) closeRowStore(h.rows)
    if (h.vaults) closeVaultStore(h.vaults)
  }
  userHubs.clear()
  hub.file = file
  hub.flushMs = opts.flushMs ?? DEFAULT_FLUSH_MS
  hub.loaded = false
  hub.updatedAt = null
  hub.source = null
  hub.items = {}
  hub.dirty = new Set()
  hub.contentBase = new Map()
  hub.contentBefore = null
  hub.contentAt = null
  hub.contentSource = null
  hub.sig = null
  if (hub.rows) closeRowStore(hub.rows)
  hub.rows = null
  hub.rowMirror = opts.rowMirror === true
  if (hub.exportTimer) clearTimeout(hub.exportTimer)
  hub.exportTimer = null
  if (hub.vaults) closeVaultStore(hub.vaults)
  hub.vaults = null
  hub.storeMode = opts.store === "shadow" || opts.store === "sqlite" ? opts.store : "json"
  hub.seeded = false
  hub.exportDirty = false
  hub.replaceAllNext = false
  hub.shadow = { checked: 0, fixed: 0, lastAt: null, error: null }
}

function isFriendPicPersistName(name) {
  return typeof name === "string" && name.includes("friend-pic:")
}

function isPlanTextPersistName(name) {
  const bare = name.startsWith("brain2-") ? name.slice(7) : name.startsWith("cogs-") ? name.slice(5) : name
  return /^(day|week|month)Plan-/.test(bare)
}

function existingVaultItem(name) {
  const v = hub.items[canonKey(name)]
  return typeof v === "string" ? v : undefined
}

/** Set or drop one vault in memory. Returns true when the stored copy changed. */
function writeVaultItem(name, value, source) {
  const key = canonKey(name)
  if (isFriendPicPersistName(name) || (isPlanTextPersistName(name) && typeof value === "string" && value === "")) {
    if (!(key in hub.items)) return false
    const before = hub.items[key]
    delete hub.items[key]
    touch(key, source, before)
    return true
  }
  if (hub.items[key] === value) return false
  const before = hub.items[key]
  hub.items[key] = value
  touch(key, source, before)
  return true
}

export function mergeSharedPersistItems(incoming, source) {
  syncFromDisk()
  let skipped = 0
  for (const [name, value] of Object.entries(incoming || {})) {
    if (typeof name !== "string" || typeof value !== "string") continue
    if (isFriendPicPersistName(name)) {
      writeVaultItem(name, value, source)
      skipped++
      continue
    }
    const existing = existingVaultItem(name)
    // The phone hub posts every key it holds on each flush, and nearly all of
    // them match disk. A union of a value with itself is that value, but it
    // parsed and walked 30 MB per Telegram text and kept the hub near 100% CPU.
    if (existing === value) continue
    const merged = mergeIntoHub(existing, value, name)
    if (typeof merged !== "string") {
      skipped++
      continue
    }
    if (merged === existing && existing !== value) {
      journalVaultDrop(name, existing, value, true)
      skipped++
      continue
    }
    journalVaultDrop(name, existing, merged, false)
    writeVaultItem(name, merged, source)
  }
  return view({ skipped })
}

export function upsertSharedPersistItem(name, value, source) {
  syncFromDisk()
  if (isFriendPicPersistName(name)) {
    writeVaultItem(name, value, source)
    return view({ skipped: "friend-pic" })
  }
  const existing = existingVaultItem(name)
  if (existing === value) return view()
  const merged = mergeIntoHub(existing, value, name)
  if (typeof merged !== "string") {
    return view({ skipped: "empty" })
  }
  if (merged === existing && existing !== value) {
    journalVaultDrop(name, existing, value, true)
    return view({ skipped: "shrink" })
  }
  journalVaultDrop(name, existing, merged, false)
  writeVaultItem(name, merged, source)
  return view()
}

function phonePatchReason(result) {
  if (result && typeof result.reason === "string" && result.reason) return result.reason
  if (result && typeof result.error === "string" && result.error) return result.error
  return "patch refused"
}

function rejectPhoneWrite(res, reason) {
  sendJson(res, 409, { ok: false, error: reason, reason })
}

/**
 * Phone saves are a patch, then the same merge a desktop POST uses.
 * A whole-store body is refused before that merge, so it cannot write.
 */
function handlePhonePersistPost(res, body) {
  if (Object.prototype.hasOwnProperty.call(body, "value")) {
    rejectPhoneWrite(res, "phone whole-store write refused")
    return
  }
  if (typeof body.name !== "string" || !body.patch || typeof body.patch !== "object" || Array.isArray(body.patch)) {
    sendJson(res, 400, { ok: false, error: "Expected { name, patch }" })
    return
  }
  syncFromDisk()
  const patchId = typeof body.patchId === "string" && body.patchId ? body.patchId : null
  const store = patchId || body.baseCursor != null ? rowStore() : null
  // A retry after a lost answer: already applied, so say so and do nothing.
  try {
    if (store && patchId && patchApplied(store, patchId)) {
      sendJson(res, 200, { ok: true, duplicate: true, skipped: false, updatedAt: hub.updatedAt })
      return
    }
  } catch {
    /* the mirror is optional; apply the patch */
  }
  const stale = staleRows(store, body)
  const patch = body.strict === true && stale.length ? withoutStale(body.patch, stale) : body.patch
  const storedJson = existingVaultItem(body.name)
  let result
  try {
    result = applyVaultPatch(body.name, storedJson, patch)
  } catch (err) {
    rejectPhoneWrite(res, err instanceof Error ? err.message : "patch refused")
    return
  }
  if (!result || result.ok !== true || typeof result.value !== "string") {
    rejectPhoneWrite(res, phonePatchReason(result))
    return
  }
  const stored = upsertSharedPersistItem(body.name, result.value, body.source)
  try {
    if (store && patchId && !stored.skipped) recordPatch(store, patchId)
  } catch {
    /* a missed record only means a retry applies twice, which a field merge tolerates */
  }
  sendJson(res, 200, {
    ok: true,
    skipped: stored.skipped ?? false,
    updatedAt: stored.updatedAt,
    ...(stale.length ? { stale, refused: body.strict === true } : {}),
  })
}

/**
 * Task-vault rows this patch touches that changed on the hub after the
 * writer's `baseCursor` (its last row pull). Other vaults and writers without a
 * cursor report none. A field patch merges onto the newer row anyway; `strict`
 * refuses those rows instead, which is what a second writer needs.
 */
function staleRows(store, body) {
  if (!store || body.name !== TASK_VAULT || !Number.isFinite(body.baseCursor)) return []
  const patch = body.patch
  const ids = []
  for (const row of Array.isArray(patch.upserts) ? patch.upserts : []) if (row && typeof row.id === "string") ids.push(row.id)
  for (const id of Array.isArray(patch.removedIds) ? patch.removedIds : []) if (typeof id === "string") ids.push(id)
  if (!ids.length) return []
  try {
    mirrorRows()
    const seqs = rowSeqs(store, ids)
    return [...new Set(ids)].filter((id) => (seqs.get(id) ?? 0) > body.baseCursor)
  } catch {
    return []
  }
}

function withoutStale(patch, stale) {
  const drop = new Set(stale)
  return {
    ...patch,
    upserts: (patch.upserts ?? []).filter((row) => !drop.has(row?.id)),
    removedIds: (patch.removedIds ?? []).filter((id) => !drop.has(id)),
  }
}

/** The vault read is ~16 MB of JSON; the phone gets it gzipped (about a tenth) when it asks. */
function acceptsGzip(req) {
  return /\bgzip\b/.test(String(req?.headers?.["accept-encoding"] ?? ""))
}

function sendJson(res, status, body, req) {
  const json = JSON.stringify(body)
  if (req && json.length > 256 * 1024 && acceptsGzip(req)) {
    zlib.gzip(json, { level: 1 }, (err, zipped) => {
      if (err) {
        res.writeHead(500)
        res.end()
        return
      }
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Encoding": "gzip",
        Vary: "Accept-Encoding",
        "Content-Length": zipped.length,
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, X-Brain2-User, X-Brain2-Session",
        "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
      })
      res.end(zipped)
    })
    return
  }
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(json),
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, X-Brain2-User, X-Brain2-Session",
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
  })
  res.end(json)
}

/** Newest auto snapshots kept. Hand-made files in the folder are never pruned. */
const AUTO_RECOVERY_KEEP = 12
const AUTO_RECOVERY_PREFIX = "auto-"

/** One file per vault per hour: the first copy of the hour is the pre-damage one. */
function autoRecoveryName(name, at) {
  const hour = at.toISOString().slice(0, 13).replace(/[:T]/g, "-")
  const vault = String(name).replace(/[^A-Za-z0-9._-]/g, "-")
  return `${AUTO_RECOVERY_PREFIX}${vault}-${hour}.json`
}

function pruneAutoRecoveryBackups(dir, keep = AUTO_RECOVERY_KEEP) {
  const files = fs
    .readdirSync(dir)
    .filter((n) => n.startsWith(AUTO_RECOVERY_PREFIX) && n.endsWith(".json"))
    .map((n) => ({ n, at: fs.statSync(path.join(dir, n)).mtimeMs }))
    .sort((a, b) => b.at - a.at)
  for (const stale of files.slice(keep)) fs.rmSync(path.join(dir, stale.n), { force: true })
}

/**
 * Keep the copy we are about to lose. Written in the Settings → Restore shape,
 * so a vault that shrank — or that something tried to wipe — is one click back
 * even when the guard's verdict was wrong. Best-effort: a hub write must never
 * fail because the journal could not be written.
 */
export function journalVaultSnapshot(name, previous, reason, dir = recoveryDir()) {
  if (typeof previous !== "string" || !previous) return null
  try {
    fs.mkdirSync(dir, { recursive: true })
    const at = new Date()
    const file = safeRecoveryBackupPath(autoRecoveryName(name, at), dir)
    if (!file) return null
    if (fs.existsSync(file)) return file
    // `version` and `planText` are what Settings → Restore requires (`backupSchema`). A snapshot without
    // them listed in Settings and then failed to load. `planText` stays empty, so Restore leaves plan text alone.
    const body = { app: "brain2", version: 1, exportedAt: at.toISOString(), reason, vault: name, stores: { [name]: previous }, planText: {} }
    fs.writeFileSync(file, JSON.stringify(body), "utf8")
    pruneAutoRecoveryBackups(dir)
    return file
  } catch {
    return null
  }
}

/**
 * `"refused"` — a write was turned away, so something out there holds a thin
 * copy of this vault. `"shrunk"` — the write went through but took records with
 * it. Either way the hub's current copy is worth keeping.
 */
export function vaultDropReason(name, existing, incoming, refused) {
  if (typeof existing !== "string" || !existing) return null
  const prev = vaultRecordCount(name, existing)
  if (prev == null || prev < 2) return null
  if (refused) return "refused"
  const next = vaultRecordCount(name, incoming)
  if (next == null) return null
  // A log only accumulates, so *any* loss is worth a copy — the day of tracking
  // that went missing was a 3% drop, nowhere near the shrink guard. A curated
  // vault loses rows on purpose, so only a real bite is journaled.
  const floor = isAppendOnlyVault(name) ? prev : prev * 0.9
  return next < floor ? "shrunk" : null
}

function journalVaultDrop(name, existing, incoming, refused) {
  const reason = vaultDropReason(name, existing, incoming, refused)
  if (reason) journalVaultSnapshot(name, existing, reason)
}

/** Safe filename only — never creates the folder, never writes a snapshot. */
export function safeRecoveryBackupPath(name, dir = recoveryDir()) {
  if (typeof name !== "string" || !SAFE_RECOVERY_NAME.test(name) || name.includes("..")) return null
  const root = path.resolve(dir)
  const resolved = path.resolve(root, name)
  const prefix = root.endsWith(path.sep) ? root : root + path.sep
  if (!resolved.startsWith(prefix)) return null
  return resolved
}

function summarizeRecoveryJson(name, raw, bytes) {
  try {
    const data = JSON.parse(raw)
    if (data.app !== "brain2" && data.app !== "cogs") return null
    if (!data.stores || typeof data.stores !== "object") return null
    return {
      name,
      exportedAt: typeof data.exportedAt === "string" ? data.exportedAt : null,
      storeKeys: Object.keys(data.stores).sort(),
      planTextKeys: data.planText && typeof data.planText === "object" ? Object.keys(data.planText).length : 0,
      bytes,
    }
  } catch {
    return null
  }
}

/** Read-only listing. Does not mkdir. Missing dir → `{ exists: false }`. */
export function listRecoveryBackupsFromDir(dir = recoveryDir()) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    return { exists: false, backups: [] }
  }
  const backups = []
  for (const name of fs.readdirSync(dir)) {
    const file = safeRecoveryBackupPath(name, dir)
    if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) continue
    const raw = fs.readFileSync(file, "utf8")
    const info = summarizeRecoveryJson(name, raw, Buffer.byteLength(raw))
    if (info) backups.push(info)
  }
  backups.sort((a, b) => String(b.exportedAt ?? "").localeCompare(String(a.exportedAt ?? "")))
  return { exists: true, backups }
}

function handleRecoveryBackupsApi(req, res, pathname) {
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Accept, X-Brain2-User, X-Brain2-Session",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
    })
    res.end()
    return true
  }
  if (req.method !== "GET") {
    sendJson(res, 405, { ok: false, error: "Method not allowed" })
    return true
  }
  if (pathname === "/api/recovery-backups" || pathname === "/api/recovery-backups/") {
    sendJson(res, 200, { ok: true, ...listRecoveryBackupsFromDir() })
    return true
  }
  const name = decodeURIComponent(pathname.slice("/api/recovery-backups/".length))
  const file = safeRecoveryBackupPath(name)
  if (!file || !fs.existsSync(file)) {
    sendJson(res, 404, { ok: false, error: "Recovery backup not found" })
    return true
  }
  const raw = fs.readFileSync(file, "utf8")
  res.writeHead(200, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(raw),
    "Access-Control-Allow-Origin": "*",
  })
  res.end(raw)
  return true
}

/**
 * BIM flow archive: every local-model call, flow run, and test result is
 * appended as one JSON line to `data/bim-flow-runs/YYYY-MM-DD.jsonl`. Append
 * only, so no run is ever lost to the browser's size cap or a cleared storage.
 * Kind `bimby-turn` rows go to `data/bimby-misses/YYYY-MM-DD.jsonl` instead.
 */
async function handleBimFlowArchive(req, res) {
  if (req.method === "OPTIONS") {
    res.writeHead(204, { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type, X-Brain2-User, X-Brain2-Session", "Access-Control-Allow-Methods": "POST, OPTIONS" })
    res.end()
    return true
  }
  if (req.method !== "POST") {
    sendJson(res, 405, { ok: false, error: "Method not allowed" })
    return true
  }
  try {
    const body = JSON.parse((await readBody(req)) || "{}")
    const rows = Array.isArray(body.rows) ? body.rows : [body]
    const day = new Date().toISOString().slice(0, 10)
    const line = (r) => JSON.stringify({ archivedAt: new Date().toISOString(), ...r }) + "\n"
    // A BIMBY turn row goes to its own folder; everything else to the run archive.
    for (const [dir, group] of [
      [bimbyMissesDir(), rows.filter((r) => r?.kind === "bimby-turn")],
      [bimFlowRunsDir(), rows.filter((r) => r?.kind !== "bimby-turn")],
    ]) {
      if (!group.length) continue
      fs.mkdirSync(dir, { recursive: true })
      fs.appendFileSync(path.join(dir, `${day}.jsonl`), group.map(line).join(""))
    }
    sendJson(res, 200, { ok: true, written: rows.length })
  } catch (err) {
    sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : "Invalid JSON" })
  }
  return true
}

/**
 * BIM chat test runs for the Test runs lab (`/lab/bim-tests`), read only. The scorecards are what
 * `npm run bim:scorecard` saves to `data/bim-scorecards/`; the line sets are `data/bim-test-sets/*.jsonl`.
 * No query: a list of both, each run cut to its head (no rows). `run=<file>`: one whole scorecard, rows and
 * neurons. `set=<file>`: one line set. `contents=1`: every test line and its last run (`bimTestContents`).
 * Owner only: the lines are the person's own words.
 */
const SCORECARDS_DIR = path.join(ROOT, "data", "bim-scorecards")
const TEST_SETS_DIR = path.join(ROOT, "data", "bim-test-sets")
async function handleBimTestRuns(req, res) {
  if (req.method !== "GET") {
    sendJson(res, 405, { ok: false, error: "Method not allowed" })
    return true
  }
  const url = new URL(req.url ?? "/", "http://x")
  const safe = (name, ext) => (name && /^[\w.-]+$/.test(name) && name.endsWith(ext) ? name : null)
  const run = safe(url.searchParams.get("run"), ".json")
  const set = safe(url.searchParams.get("set"), ".jsonl")
  try {
    if (run) {
      sendJson(res, 200, { ok: true, card: JSON.parse(fs.readFileSync(path.join(SCORECARDS_DIR, run), "utf8")) })
      return true
    }
    if (set) {
      const lines = fs.readFileSync(path.join(TEST_SETS_DIR, set), "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l))
      sendJson(res, 200, { ok: true, lines })
      return true
    }
    if (url.searchParams.get("contents") === "1") {
      sendJson(res, 200, { ok: true, ...bimTestContents() })
      return true
    }
    const list = (dir, ext) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(ext)).sort().reverse() : [])
    const runs = list(SCORECARDS_DIR, ".json").map((file) => {
      try {
        const c = JSON.parse(fs.readFileSync(path.join(SCORECARDS_DIR, file), "utf8"))
        return { file, variant: c.variant, at: c.at, source: c.source, llm: c.llm, n: c.n, totals: c.totals, runMs: c.runMs, set: c.file ? path.basename(c.file) : undefined, neurons: Array.isArray(c.rows) && c.rows.some((r) => Array.isArray(r.neurons)) }
      } catch {
        return { file, error: "unreadable" }
      }
    })
    const sets = list(TEST_SETS_DIR, ".jsonl").map((file) => ({ file, n: fs.readFileSync(path.join(TEST_SETS_DIR, file), "utf8").split("\n").filter((l) => l.trim()).length }))
    sendJson(res, 200, { ok: true, runs, sets })
  } catch (err) {
    sendJson(res, 404, { ok: false, error: err instanceof Error ? err.message : "Not found" })
  }
  return true
}

/**
 * Every BIM chat test line for the Test contents tab (`lib/bim-scorecard/contents.ts` reads it). `files`: the
 * labelled lines, each set in `data/bim-test-sets/` (regressions, loop and line checks named as such), the
 * unlabelled drafts and the real conversations, rows as stored. `last`: per line text, the newest scorecard row
 * that ran it (no neurons, reply cut to 4000 chars), with how many runs held it and got the lane right. The
 * scorecards are 30+ MB, so `last` is kept until a file in `data/bim-scorecards/` changes.
 */
let bimLastCache = { sig: "", last: {} }
function bimTestContents() {
  const readJsonl = (p) => fs.readFileSync(p, "utf8").split("\n").filter((l) => l.trim()).map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
  const jsonlIn = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".jsonl")).sort() : [])
  const files = []
  const labelled = path.join(ROOT, "data", "bim-log-export", "real-lines.labelled.jsonl")
  if (fs.existsSync(labelled)) files.push({ file: "bim-log-export/real-lines.labelled.jsonl", group: "labelled", rows: readJsonl(labelled) })
  for (const f of jsonlIn(TEST_SETS_DIR)) {
    const rows = readJsonl(path.join(TEST_SETS_DIR, f))
    const group = f === "regressions.jsonl" ? "regressions" : f === "loop.jsonl" ? "loop" : rows[0]?.case ? "line-checks" : "set"
    files.push({ file: `bim-test-sets/${f}`, group, rows })
  }
  for (const [sub, group] of [["drafts", "draft"], ["convos", "convo"]]) {
    const dir = path.join(TEST_SETS_DIR, sub)
    for (const f of jsonlIn(dir)) files.push({ file: `bim-test-sets/${sub}/${f}`, group, rows: readJsonl(path.join(dir, f)) })
  }
  const cards = fs.existsSync(SCORECARDS_DIR) ? fs.readdirSync(SCORECARDS_DIR).filter((f) => f.endsWith(".json")).sort().reverse() : []
  const sig = cards.map((f) => `${f}:${fs.statSync(path.join(SCORECARDS_DIR, f)).mtimeMs}`).join("|")
  if (sig !== bimLastCache.sig) {
    const last = {}
    for (const run of cards) {
      let c
      try {
        c = JSON.parse(fs.readFileSync(path.join(SCORECARDS_DIR, run), "utf8"))
      } catch {
        continue
      }
      for (const r of Array.isArray(c.rows) ? c.rows : []) {
        if (typeof r.text !== "string") continue
        const seen = last[r.text]
        if (seen) {
          seen.runs++
          if (r.laneRight) seen.right++
          continue
        }
        const { neurons: _n, stages: _s, social: _so, convo: _c, ...keep } = r
        last[r.text] = { ...keep, reply: typeof r.reply === "string" ? r.reply.slice(0, 4000) : r.reply, run, at: c.at, llm: c.llm, runs: 1, right: r.laneRight ? 1 : 0 }
      }
    }
    bimLastCache = { sig, last }
  }
  return { files, last: bimLastCache.last }
}

/**
 * Phone texts for the BIM flow lab, read only. Streams `data/phone-sync/messages.jsonl`
 * and returns compact rows for a recent window. Old texts are not relevant to
 * what the person is doing now, so the window is capped: `days` defaults to 14
 * and never exceeds 60. `day=YYYY-MM-DD` returns that one local day (it must
 * fall inside the cap). `index=1` returns text counts per local day instead.
 * `sample=1&h=` is the exception: one person's numbers, up to 400 days, counts
 * and a short sample (`lib/phone-sync/text-for-person.mjs`).
 */
const TEXTS_FILE = path.join(ROOT, "data", "phone-sync", "messages.jsonl")
const TEXTS_MAX_DAYS = 60
/** BIM chat's web search (`lib/bim-flow/web-ask.ts`): the query goes to the web, nothing from the vault does. */
async function handleWebSearch(req, res) {
  if (req.method !== "GET") {
    sendJson(res, 405, { ok: false, error: "Method not allowed" })
    return true
  }
  const q = persistQuery(req)
  const query = String(q.get("q") ?? "").trim()
  if (!query) {
    sendJson(res, 400, { ok: false, error: "q is required" })
    return true
  }
  try {
    const found = await webSearch(query, { read: Number(q.get("read")) || 3 })
    sendJson(res, 200, { ok: true, ...found })
  } catch (error) {
    sendJson(res, 502, { ok: false, error: error instanceof Error ? error.message : String(error) })
  }
  return true
}

async function handlePhoneTexts(req, res) {
  if (req.method !== "GET") {
    sendJson(res, 405, { ok: false, error: "Method not allowed" })
    return true
  }
  const q = persistQuery(req)
  // One person's texts for the Item Expert: `sample=1&h=+1555…&days=365` (optional `q`).
  // Counts, repeating words, a spread of lines, and a search. Up to 400 days.
  // The 60-day read below stays for everyone else.
  if (q.get("sample") === "1") {
    const { personHandleSet, messageMatchesPerson, summarizePersonTexts, personTextSince, PERSON_TEXT_MAX_DAYS } = await import(
      "../lib/phone-sync/text-for-person.mjs"
    )
    const wanted = personHandleSet(q.getAll("h"))
    if (!wanted.size) {
      sendJson(res, 400, { ok: false, error: "h is required" })
      return true
    }
    const days = Math.min(PERSON_TEXT_MAX_DAYS, Math.max(1, Number(q.get("days")) || 365))
    const now = Date.now()
    const since = personTextSince(days, now)
    const records = []
    if (fs.existsSync(TEXTS_FILE)) {
      const rl = (await import("node:readline")).createInterface({ input: fs.createReadStream(TEXTS_FILE), crlfDelay: Infinity })
      for await (const line of rl) {
        if (!line.includes('"type":"message"')) continue
        let r
        try {
          r = JSON.parse(line)
        } catch {
          continue
        }
        if (messageMatchesPerson(r, wanted)) records.push(r)
      }
    }
    sendJson(res, 200, { ok: true, summary: summarizePersonTexts(records, { wanted, since, now, days, query: String(q.get("q") ?? "") }) })
    return true
  }
  const days = Math.min(TEXTS_MAX_DAYS, Math.max(1, Number(q.get("days")) || 14))
  const startOfToday = new Date()
  startOfToday.setHours(0, 0, 0, 0)
  const floor = startOfToday.getTime() - (days - 1) * 86400000
  const dayParam = q.get("day")
  let from = floor
  let to = Infinity
  if (dayParam && /^\d{4}-\d\d-\d\d$/.test(dayParam)) {
    const d = new Date(`${dayParam}T00:00:00`)
    from = Math.max(floor, d.getTime())
    to = d.getTime() + 86400000
  }
  const index = q.get("index") === "1"
  const counts = {}
  const rows = []
  if (fs.existsSync(TEXTS_FILE)) {
    const rl = (await import("node:readline")).createInterface({ input: fs.createReadStream(TEXTS_FILE), crlfDelay: Infinity })
    for await (const line of rl) {
      if (!line.includes('"type":"message"')) continue
      let r
      try { r = JSON.parse(line) } catch { continue }
      if (typeof r.at !== "number" || r.at < from || r.at >= to) continue
      if (index) {
        const d = new Date(r.at)
        const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
        counts[k] = (counts[k] ?? 0) + 1
      } else {
        rows.push({ at: r.at, dir: r.direction, h: r.party?.handle ?? "", th: r.threadId ?? "", ...(r.members?.length ? { g: 1 } : {}), t: String(r.body ?? "").slice(0, 600) })
      }
    }
  }
  rows.sort((a, b) => a.at - b.at)
  if (index) {
    sendJson(res, 200, { ok: true, days, counts })
    return true
  }
  // Contacts names for the numbers in these rows, so a person item with no number saved still gets its texts.
  const { namesFor } = await import("../lib/phone-sync/contact-names.mjs")
  const names = await namesFor(rows.map((r) => r.h)).catch(() => ({}))
  sendJson(res, 200, { ok: true, days, rows, names })
  return true
}

/**
 * What the iPhone heard (the Ambient BIMBY, `lib/ambient/`). Owner only.
 * `GET ?from=<ms>&to=<ms>` → `{ rows }` (at most 31 days). `POST { rows }` → `{ added, refused }`; ids already kept are skipped.
 */
async function handleAmbient(req, res) {
  const file = ambientFile(ROOT)
  if (req.method === "GET") {
    const q = persistQuery(req)
    const to = Number(q.get("to")) || Date.now()
    const from = Math.max(Number(q.get("from")) || to - 86400000, to - 31 * 86400000)
    sendJson(res, 200, { ok: true, rows: readHeard(file, from, to) })
    return true
  }
  if (req.method === "POST") {
    const raw = await readBody(req).catch(() => "")
    if (raw.length > AMBIENT_MAX_BODY) {
      sendJson(res, 413, { ok: false, error: "Too big; send fewer rows at once." })
      return true
    }
    let body
    try {
      body = JSON.parse(raw || "{}")
    } catch {
      sendJson(res, 400, { ok: false, error: "Bad JSON" })
      return true
    }
    sendJson(res, 200, { ok: true, ...appendHeard(file, body.rows) })
    return true
  }
  sendJson(res, 405, { ok: false, error: "Method not allowed" })
  return true
}

/**
 * Never-trimmed ledgers (`lib/ledger/store.mjs`, graph integrity G2), per user.
 * `GET ?kind=&since=` → `{ ok, rows }`. `POST { kind, rows }` → `{ ok, written, skipped, refused }`.
 */
async function handleLedger(req, res) {
  const dataDir = userDataDir(ROOT)
  if (req.method === "GET") {
    const q = persistQuery(req)
    const kind = q.get("kind") ?? ""
    if (!LEDGER_KINDS.has(kind)) return sendJson(res, 400, { ok: false, error: "Unknown ledger" }), true
    sendJson(res, 200, { ok: true, rows: readLedger(dataDir, kind, q.get("since") ?? "") })
    return true
  }
  if (req.method === "POST") {
    const raw = await readBody(req).catch(() => "")
    if (raw.length > LEDGER_MAX_BODY) return sendJson(res, 413, { ok: false, error: "Too big; send fewer rows at once." }), true
    let body
    try {
      body = JSON.parse(raw || "{}")
    } catch {
      return sendJson(res, 400, { ok: false, error: "Bad JSON" }), true
    }
    if (!LEDGER_KINDS.has(body.kind)) return sendJson(res, 400, { ok: false, error: "Unknown ledger" }), true
    sendJson(res, 200, { ok: true, ...appendLedger(dataDir, body.kind, body.rows) })
    return true
  }
  sendJson(res, 405, { ok: false, error: "Method not allowed" })
  return true
}

/**
 * What BIM wants on the phone's lock screen (`lib/phone-feed/store.mjs`).
 * `GET ?after=<id>` → `{ ok, last, notices }`; the iPhone app's native poller shows each as a notification.
 * `POST { title, body, kind?, key? }` → `{ ok, notice }`; any BIMBY or script can text the phone this way.
 */
async function handlePhoneFeed(req, res) {
  const file = phoneFeedFile(ROOT)
  if (req.method === "GET") {
    const raw = persistQuery(req).get("after")
    const after = raw === null || raw === "" ? undefined : Number(raw)
    sendJson(res, 200, { ok: true, ...readPhoneFeedSince(file, after) })
    return true
  }
  if (req.method === "POST") {
    const raw = await readBody(req).catch(() => "")
    if (raw.length > 8000) {
      sendJson(res, 413, { ok: false, error: "Too big" })
      return true
    }
    let body
    try {
      body = JSON.parse(raw || "{}")
    } catch {
      sendJson(res, 400, { ok: false, error: "Bad JSON" })
      return true
    }
    const notice = pushNotice(file, body)
    sendJson(res, notice ? 200 : 400, notice ? { ok: true, notice } : { ok: false, error: "body required, or that key was sent already" })
    return true
  }
  sendJson(res, 405, { ok: false, error: "Method not allowed" })
  return true
}

/**
 * People you text back and forth with, read only: `?days=183` →
 * `{ rows: [{ handle, inbound, outbound, last }], names: { handle: "Contacts name" } }`.
 * One-to-one chats with at least one text each way in the window. Counts only, no bodies.
 * The Texts People BIMBY (`lib/texts-people-bimby.ts`) makes People I Know items from it.
 */
const TEXT_PEOPLE_MAX_DAYS = 400
async function handlePhoneTextPeople(req, res) {
  if (req.method !== "GET") {
    sendJson(res, 405, { ok: false, error: "Method not allowed" })
    return true
  }
  const days = Math.min(TEXT_PEOPLE_MAX_DAYS, Math.max(1, Number(persistQuery(req).get("days")) || 183))
  const since = Date.now() - days * 86400000
  const records = []
  if (fs.existsSync(TEXTS_FILE)) {
    const rl = (await import("node:readline")).createInterface({ input: fs.createReadStream(TEXTS_FILE), crlfDelay: Infinity })
    for await (const line of rl) {
      if (!line.includes('"type":"message"')) continue
      try {
        const r = JSON.parse(line)
        if (typeof r.at === "number" && r.at >= since) records.push({ type: r.type, at: r.at, direction: r.direction, party: r.party, members: r.members })
      } catch {}
    }
  }
  const { tallyTextPeople } = await import("../lib/phone-sync/text-people.mjs")
  const rows = tallyTextPeople(records, since)
  const { namesFor } = await import("../lib/phone-sync/contact-names.mjs")
  const names = await namesFor(rows.map((r) => r.handle)).catch(() => ({}))
  sendJson(res, 200, { ok: true, days, rows, names })
  return true
}

/**
 * Mac Contacts cards for a name, read only: `?name=Marilyn` → `{ cards: [{ name, first, last, phones, emails }] }`.
 * The Social BIMBY looks here before it asks you for someone's number (`lib/social-bimby/run.ts`).
 */
async function handlePhoneContacts(req, res) {
  if (req.method !== "GET") {
    sendJson(res, 405, { ok: false, error: "Method not allowed" })
    return true
  }
  const name = (persistQuery(req).get("name") ?? "").trim().slice(0, 80)
  if (!name) {
    sendJson(res, 400, { ok: false, error: "name is required" })
    return true
  }
  const { cardsNamed, contactCards } = await import("../lib/phone-sync/contact-names.mjs")
  const cards = cardsNamed(name, await contactCards().catch(() => [])).slice(0, 8)
  sendJson(res, 200, { ok: true, cards })
  return true
}

/**
 * File activity for the BIM flow lab, read only. Walks the home folder for files
 * created or modified in a recent window and returns `{ at, k: "new" | "mod", p }`
 * (`p` is relative to home). Bursts of 100+ files in one minute and one top
 * folder (a git checkout, an install, a sync) are collapsed to one event.
 * Folders that are machine-written or private are skipped. The walk takes
 * several seconds, so the result is cached for ten minutes. `days` defaults to
 * 14 and never exceeds 60.
 */
const FILES_MAX_DAYS = 60
const FILES_SKIP = new Set(["node_modules", ".git", ".next", "Library", ".Trash", ".cache", ".npm", ".claude", ".cursor", "Applications", "Applications (Parallels)", "Parallels", "Brain2Backups", "cogs-backups", "google-cloud-sdk", "Resilio Sync", "Creative Cloud Files", "__pycache__", "venv", ".venv", "dist", "build", "nltk_data"])
const FILES_CACHE_MS = 600_000
let filesCache = null
async function walkFiles(dir, since, out) {
  let items
  try { items = await fs.promises.readdir(dir, { withFileTypes: true }) } catch { return }
  await Promise.all(items.map(async (it) => {
    if (it.name.startsWith(".") || FILES_SKIP.has(it.name)) return
    const full = path.join(dir, it.name)
    if (it.isDirectory()) return walkFiles(full, since, out)
    if (!it.isFile()) return
    try {
      const st = await fs.promises.stat(full)
      if (st.mtimeMs >= since) out.push({ at: Math.round(st.mtimeMs), k: "mod", p: full })
      if (st.birthtimeMs >= since) out.push({ at: Math.round(st.birthtimeMs), k: "new", p: full })
    } catch {}
  }))
}
async function collectFileActivity(days) {
  const home = process.env.HOME || ""
  const startOfToday = new Date()
  startOfToday.setHours(0, 0, 0, 0)
  const since = startOfToday.getTime() - (days - 1) * 86400000
  if (filesCache && filesCache.days >= days && Date.now() - filesCache.at < FILES_CACHE_MS) return filesCache.rows.filter((r) => r.at >= since)
  const raw = []
  await walkFiles(home, since, raw)
  const bursts = new Map()
  for (const r of raw) {
    const top = path.relative(home, r.p).split(path.sep)[0]
    const key = `${Math.floor(r.at / 60000)}|${top}`
    bursts.set(key, (bursts.get(key) ?? 0) + 1)
  }
  const seen = new Set()
  const rows = []
  for (const r of raw.sort((a, b) => a.at - b.at)) {
    const rel = path.relative(home, r.p)
    const key = `${Math.floor(r.at / 60000)}|${rel.split(path.sep)[0]}`
    if ((bursts.get(key) ?? 0) > 100) {
      if (seen.has(key)) continue
      seen.add(key)
    }
    rows.push({ at: r.at, k: r.k, p: rel.slice(0, 200) })
  }
  filesCache = { days, at: Date.now(), rows: rows.slice(-40000) }
  return filesCache.rows
}
async function handleFileActivity(req, res) {
  if (req.method !== "GET") {
    sendJson(res, 405, { ok: false, error: "Method not allowed" })
    return true
  }
  const days = Math.min(FILES_MAX_DAYS, Math.max(1, Number(persistQuery(req).get("days")) || 14))
  sendJson(res, 200, { ok: true, days, rows: await collectFileActivity(days) })
  return true
}

/** `BRAIN2_OLLAMA_URL` (env or `.env.local`), else this Mac's daemon. Another host is a tailnet box, never a public port. */
const OLLAMA_DAEMON = readOllamaUrl()

function readOllamaUrl() {
  let url = brain2Env("OLLAMA_URL") || ""
  for (const name of [".env.local", ".env"]) {
    if (url) break
    try {
      url = brain2EnvLine(fs.readFileSync(path.join(ROOT, name), "utf8"), "OLLAMA_URL")
    } catch {
      /* no file */
    }
  }
  return (url || "http://127.0.0.1:11434").trim().replace(/\/+$/, "")
}
// `embed` is for the idea swarm (`lib/idea-swarm/embed.ts`); a batch of 32 texts of 2,000 chars fits the 256 KB body cap.
const OLLAMA_PATHS = new Set(["/api/ollama/api/chat", "/api/ollama/api/embed", "/api/ollama/api/tags", "/api/ollama/status"])

/**
 * Model calls in flight in this process: the proxy's, and the Mac's own through `modelFetch`
 * (`lib/bim-flow/ollama.ts` keeps the same `globalThis` key). The llm lamp in the iPhone's BIM Chat reads it.
 */
function modelActivity() {
  return (globalThis.__brain2ModelActivity ??= { inFlight: 0, lastAt: 0 })
}

let ollamaUpSeen = { at: 0, up: false, models: 0, error: "" }

/**
 * Is the daemon answering? One `/api/tags` with a 5 s cap, kept 2 s so several phones do not stack checks.
 * A busy Mac can take over 2 s to answer, so a timeout while a model call runs still counts as up.
 */
async function ollamaUp() {
  if (Date.now() - ollamaUpSeen.at < 2000) return ollamaUpSeen
  try {
    const res = await fetch(`${OLLAMA_DAEMON}/api/tags`, { signal: AbortSignal.timeout(5000) })
    const body = res.ok ? await res.json().catch(() => ({})) : {}
    ollamaUpSeen = { at: Date.now(), up: res.ok, models: Array.isArray(body?.models) ? body.models.length : 0, error: res.ok ? "" : `Ollama ${res.status}` }
  } catch (error) {
    const busy = modelActivity().inFlight > 0
    ollamaUpSeen = { at: Date.now(), up: busy, models: busy ? ollamaUpSeen.models : 0, error: busy ? "" : error instanceof Error ? error.message : String(error) }
  }
  return ollamaUpSeen
}

/** `GET /api/ollama/status`: is Ollama up on this Mac, and how many model calls are running now. */
async function sendOllamaStatus(res) {
  const seen = await ollamaUp()
  const a = modelActivity()
  const now = Date.now()
  sendJson(res, 200, {
    ok: true,
    up: seen.up,
    models: seen.models,
    busy: a.inFlight,
    idleMs: a.lastAt ? now - a.lastAt : null,
    ...(seen.error ? { error: seen.error.slice(0, 120) } : {}),
  })
}

/** Read once at load: the env, or the gitignored `.env.local`. Tests pass their own. */
let HUB_TOKEN = readHubToken()

/** Tests only: set the hub token the vault routes check. */
export function _setHubTokenForTests(token) {
  HUB_TOKEN = typeof token === "string" ? token : readHubToken()
}

/** The model proxy: a caller on this Mac, or a remote caller with the hub token. */
function ollamaProxyAuthorized(req) {
  return vaultRequestAllowed(req, HUB_TOKEN)
}

/**
 * Free-tier cloud models (`lib/bim-flow/cloud-llm.mjs`). The keys stay in this Mac's `.env.local`.
 * `GET /api/cloud-llm/models` lists the keyed providers' chat models; `POST /api/cloud-llm/chat` runs one
 * structured call. Same guard as the Ollama proxy: this Mac, or a remote caller with the hub token.
 */
async function handleCloudLlm(req, res, pathname) {
  if (req.method === "OPTIONS") {
    sendJson(res, 204, {})
    return true
  }
  if (!ollamaProxyAuthorized(req)) {
    sendJson(res, 401, { ok: false, error: "hub token required" })
    return true
  }
  if (pathname === "/api/cloud-llm/models") {
    if (req.method !== "GET") {
      sendJson(res, 405, { ok: false, error: "Method not allowed" })
      return true
    }
    const models = await listCloudModels({ fresh: persistQuery(req).get("fresh") === "1" })
    sendJson(res, 200, { ok: true, providers: cloudProviders(), models })
    return true
  }
  if (req.method !== "POST") {
    sendJson(res, 405, { ok: false, error: "Method not allowed" })
    return true
  }
  const raw = await readBody(req)
  if (raw.length > 256 * 1024) {
    sendJson(res, 413, { ok: false, error: "body too large" })
    return true
  }
  modelActivity().inFlight += 1
  modelActivity().lastAt = Date.now()
  try {
    const out = await cloudChat(JSON.parse(raw || "{}"))
    sendJson(res, 200, { ok: true, ...out })
  } catch (error) {
    const status = typeof error?.status === "number" && error.status >= 400 ? error.status : 502
    sendJson(res, status, { ok: false, error: error instanceof Error ? error.message : String(error) })
  } finally {
    modelActivity().inFlight = Math.max(0, modelActivity().inFlight - 1)
    modelActivity().lastAt = Date.now()
  }
  return true
}

/**
 * `GET /api/cloud-llm/keys`: this Mac's cloud keys, for the iPhone app to keep for when the Mac is off
 * (`lib/bim-flow/phone-cloud.ts`). Owner only. A remote caller needs the hub token; with no hub token set,
 * only this Mac may read them.
 */
/**
 * The Reviewer BIMBY (`lib/reviewer-bimby/`). `POST /api/reviewer/claude` runs one Claude API call that answers
 * in JSON (`scripts/reviewer-claude.mjs`); `GET /api/reviewer/texts?date=` reads one day's texts from the texts
 * report. Owner only: these carry whole conversations.
 */
async function handleReviewer(req, res, pathname) {
  if (req.method === "OPTIONS") {
    sendJson(res, 204, {})
    return true
  }
  if (pathname === "/api/reviewer/texts") {
    const date = persistQuery(req).get("date") ?? ""
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      sendJson(res, 400, { ok: false, error: "date=YYYY-MM-DD is required" })
      return true
    }
    sendJson(res, 200, readTextsDay(date))
    return true
  }
  if (pathname === "/api/reviewer/packet") return handleReviewerPacket(req, res)
  if (req.method !== "POST") {
    sendJson(res, 405, { ok: false, error: "Method not allowed" })
    return true
  }
  const raw = await readBody(req)
  if (raw.length > 6 * 1024 * 1024) {
    sendJson(res, 413, { ok: false, error: "body too large" })
    return true
  }
  modelActivity().inFlight += 1
  modelActivity().lastAt = Date.now()
  try {
    sendJson(res, 200, { ok: true, ...(await reviewerJson(JSON.parse(raw || "{}"))) })
  } catch (error) {
    const status = typeof error?.status === "number" && error.status >= 400 ? error.status : 502
    sendJson(res, status, { ok: false, error: error instanceof Error ? error.message : String(error) })
  } finally {
    modelActivity().inFlight = Math.max(0, modelActivity().inFlight - 1)
    modelActivity().lastAt = Date.now()
  }
  return true
}

/**
 * The Claude Code engine's mailbox (`lib/reviewer-bimby/packet.ts`): the app writes `inbox/<id>.md`, a scheduled
 * Claude Code task writes `outbox/<id>.json`, the app reads it and files both under `done/`.
 * GET ?id= → { status: "missing" | "waiting" | "answered", answer? }. POST {id, markdown} writes; POST {id, done} files.
 */
const reviewerBox = () => path.join(userDataDir(ROOT), "reviewer")
const PACKET_ID = /^review-(?:day|week)-\d{4}-\d{2}-\d{2}$/

async function handleReviewerPacket(req, res) {
  const box = reviewerBox()
  const file = (dir, id, ext) => path.join(box, dir, `${id}.${ext}`)
  if (req.method === "GET") {
    const id = persistQuery(req).get("id") ?? ""
    if (!PACKET_ID.test(id)) {
      sendJson(res, 400, { ok: false, error: "bad packet id" })
      return true
    }
    const out = file("outbox", id, "json")
    if (fs.existsSync(out)) sendJson(res, 200, { ok: true, status: "answered", answer: fs.readFileSync(out, "utf8") })
    else sendJson(res, 200, { ok: true, status: fs.existsSync(file("inbox", id, "md")) ? "waiting" : "missing", inbox: path.join(box, "inbox") })
    return true
  }
  if (req.method !== "POST") {
    sendJson(res, 405, { ok: false, error: "Method not allowed" })
    return true
  }
  const raw = await readBody(req)
  if (raw.length > 4 * 1024 * 1024) {
    sendJson(res, 413, { ok: false, error: "packet too large" })
    return true
  }
  let body
  try {
    body = JSON.parse(raw || "{}")
  } catch {
    sendJson(res, 400, { ok: false, error: "bad JSON" })
    return true
  }
  const id = String(body?.id ?? "")
  if (!PACKET_ID.test(id)) {
    sendJson(res, 400, { ok: false, error: "bad packet id" })
    return true
  }
  for (const dir of ["inbox", "outbox", "done"]) fs.mkdirSync(path.join(box, dir), { recursive: true })
  if (body.done) {
    for (const [dir, ext] of [["inbox", "md"], ["outbox", "json"]]) {
      const from = file(dir, id, ext)
      if (fs.existsSync(from)) fs.renameSync(from, file("done", id, ext))
    }
    sendJson(res, 200, { ok: true })
    return true
  }
  if (typeof body.markdown !== "string" || !body.markdown.trim()) {
    sendJson(res, 400, { ok: false, error: "markdown is required" })
    return true
  }
  // A fresh packet replaces an old answer, so a stale one is never read back.
  fs.rmSync(file("outbox", id, "json"), { force: true })
  fs.writeFileSync(file("inbox", id, "md"), body.markdown)
  sendJson(res, 200, { ok: true, path: file("inbox", id, "md") })
  return true
}

async function handleCloudKeys(req, res) {
  if (req.method === "OPTIONS") {
    sendJson(res, 204, {})
    return true
  }
  if (!ollamaProxyAuthorized(req)) {
    sendJson(res, 401, { ok: false, error: "hub token required" })
    return true
  }
  sendJson(res, 200, { ok: true, keys: cloudKeys() })
  return true
}

/**
 * BIM chat on the iPhone runs its flows on the phone and sends only model calls
 * here, to this Mac's Ollama. Two paths, no streaming, a body cap. Not used by Telegram.
 */
async function handleOllamaProxy(req, res, pathname) {
  if (req.method === "OPTIONS") {
    sendJson(res, 204, {})
    return true
  }
  if (!ollamaProxyAuthorized(req)) {
    sendJson(res, 401, { ok: false, error: "hub token required" })
    return true
  }
  if (pathname === "/api/ollama/status") {
    if (req.method !== "GET") {
      sendJson(res, 405, { ok: false, error: "Method not allowed" })
      return true
    }
    await sendOllamaStatus(res)
    return true
  }
  const target = `${OLLAMA_DAEMON}${pathname.slice("/api/ollama".length)}`
  const counted = pathname.endsWith("/chat")
  if (counted) {
    modelActivity().inFlight += 1
    modelActivity().lastAt = Date.now()
  }
  try {
    let upstream
    if (pathname.endsWith("/tags")) {
      if (req.method !== "GET") {
        sendJson(res, 405, { ok: false, error: "Method not allowed" })
        return true
      }
      upstream = await fetch(target)
    } else {
      if (req.method !== "POST") {
        sendJson(res, 405, { ok: false, error: "Method not allowed" })
        return true
      }
      const raw = await readBody(req)
      if (raw.length > 256 * 1024) {
        sendJson(res, 413, { ok: false, error: "body too large" })
        return true
      }
      const body = JSON.parse(raw || "{}")
      upstream = await fetch(target, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, stream: false }),
      })
    }
    const text = await upstream.text()
    let parsed
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = { ok: false, error: text.slice(0, 200) }
    }
    sendJson(res, upstream.status, parsed)
  } catch (error) {
    sendJson(res, 502, { ok: false, error: `Ollama: ${error instanceof Error ? error.message : String(error)}` })
  } finally {
    if (counted) {
      const a = modelActivity()
      a.inFlight = Math.max(0, a.inFlight - 1)
      a.lastAt = Date.now()
    }
  }
  return true
}

/** The phone's keycap deck reports each close nobody asked for here, so it can be read on the Mac (gitignored `data/`). */
async function handlePhoneKbLog(req, res) {
  if (req.method === "OPTIONS") {
    res.writeHead(204, { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type, Authorization", "Access-Control-Allow-Methods": "POST, OPTIONS" })
    res.end()
    return true
  }
  if (req.method !== "POST") {
    sendJson(res, 405, { ok: false, error: "Method not allowed" })
    return true
  }
  const raw = await readBody(req).catch(() => "")
  const line = String(raw || "").slice(0, 4000).replace(/\n/g, " ")
  if (line) fs.appendFileSync(path.join(ROOT, "data", "phone-kb-close-log.jsonl"), `${line}\n`)
  sendJson(res, 200, { ok: true }, req)
  return true
}

const LOCATION_UPLOAD_MAX = 1_000_000

function captureKeyFile() {
  return String(brain2Env("CAPTURE_PRIVATE_KEY_FILE") || "").trim() || path.join(os.homedir(), ".brain2", "capture-private.key")
}

/**
 * The phone's location relay. `GET /api/location-relay` returns the capture
 * public key. `POST /api/location-upload` opens a sealed batch into the inbox
 * the hub drains (`scripts/location-inbox.mjs`).
 */
async function handleLocationRelay(req, res, pathname) {
  const { acceptLocationUpload, inboxFile, relayStatus } = await import("./location-inbox.mjs")
  if (pathname === "/api/location-relay" && req.method === "GET") {
    sendJson(res, 200, relayStatus(captureKeyFile()))
    return true
  }
  if (pathname === "/api/location-upload" && req.method === "POST") {
    const raw = await readBody(req).catch(() => "")
    if (raw.length > LOCATION_UPLOAD_MAX) {
      sendJson(res, 413, { ok: false, error: "Too big" })
      return true
    }
    try {
      acceptLocationUpload(captureKeyFile(), inboxFile(userDataDir(ROOT)), raw)
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : "bad upload" })
      return true
    }
    sendJson(res, 200, { ok: true })
    return true
  }
  sendJson(res, 405, { ok: false, error: "Method not allowed" })
  return true
}

/**
 * Wraps a handler in the guards its `auth` names. Every persist route refuses a
 * public website `Origin`; `owner` then refuses anyone but user 1; `vault` checks the LAN hub token.
 */
function guarded(auth, handle) {
  return async (req, res, pathname) => {
    if (!guardBrowserOrigin(req, res)) return true
    if (auth === "owner" && refuseUnlessOwner(res)) return true
    if (auth === "vault" && !guardVaultRequest(req, res, HUB_TOKEN)) return true
    return handle(req, res, pathname)
  }
}

function persistRoute(name, paths, methods, auth, handle, match = "exact") {
  return { name, paths, match, methods, auth, surfaces: ["window", "hub"], handle: guarded(auth, handle) }
}

/**
 * Every route this file answers, as rows of the one `/api` table (`scripts/api/router.mjs`).
 * The phone hub mounts the same rows through `handlePersistApi`.
 * @type {import("./api/route-match.mjs").ApiRoute[]}
 */
export const PERSIST_ROUTES = [
  persistRoute("ollama", [...OLLAMA_PATHS], ["GET", "POST"], "user", handleOllamaProxy),
  persistRoute("cloud-llm", ["/api/cloud-llm/models", "/api/cloud-llm/chat"], ["GET", "POST"], "user", handleCloudLlm),
  persistRoute("cloud-keys", ["/api/cloud-llm/keys"], ["GET"], "owner", handleCloudKeys),
  persistRoute("reviewer", ["/api/reviewer/claude", "/api/reviewer/texts", "/api/reviewer/packet"], ["GET", "POST"], "owner", handleReviewer),
  persistRoute("phone-texts", ["/api/phone-texts"], ["GET"], "owner", handlePhoneTexts),
  persistRoute("ambient", ["/api/ambient"], ["GET", "POST"], "owner", handleAmbient),
  persistRoute("ledger", ["/api/ledger"], ["GET", "POST"], "user", handleLedger),
  persistRoute("phone-feed", ["/api/phone-feed"], ["GET", "POST"], "owner", handlePhoneFeed),
  persistRoute("phone-text-people", ["/api/phone-text-people"], ["GET"], "owner", handlePhoneTextPeople),
  persistRoute("phone-contacts", ["/api/phone-contacts"], ["GET"], "owner", handlePhoneContacts),
  persistRoute("file-activity", ["/api/file-activity"], ["GET"], "owner", handleFileActivity),
  // Folders an operation holds (`lib/operation-folders/`): watched on this Mac, file saves recorded as work evidence.
  persistRoute("folder-watch", ["/api/folder-watch"], ["GET", "POST"], "owner", handleFolderWatchApi),
  persistRoute("web-search", ["/api/web-search"], ["GET"], "user", handleWebSearch),
  persistRoute("bim-flow-archive", ["/api/bim-flow-archive"], ["POST"], "user", handleBimFlowArchive),
  persistRoute("test-runs", ["/api/test-runs"], ["GET"], "owner", (req, res) =>
    handleTestRuns(req, res, { archiveDir: bimFlowRunsDir(), scorecardDir: SCORECARDS_DIR, exportDir: path.join(ROOT, "data", "bim-log-export"), sendJson }),
  ),
  persistRoute("bim-test-runs", ["/api/bim-test-runs"], ["GET"], "owner", handleBimTestRuns),
  persistRoute("swarm-lab-ollama", ["/api/swarm-lab/ollama/api/chat", "/api/swarm-lab/ollama/api/tags"], ["GET", "POST"], "user", (req, res) => handleSwarmOllama(req, res, { sendJson, readBody })),
  persistRoute("swarm-lab", ["/api/swarm-lab"], ["GET", "POST"], "user", (req, res) =>
    handleSwarmLab(req, res, { dir: path.join(userDataDir(ROOT), "swarm-lab"), sendJson, readBody }),
  ),
  persistRoute("bim-test-replay", ["/api/bim-test-replay"], ["GET", "POST"], "owner", (req, res) =>
    handleBimTestReplay(req, res, { root: ROOT, archiveDir: bimFlowRunsDir(), sendJson, readBody }),
  ),
  // The BIM chat test page: reads chats, reruns in a sealed worker, writes only its own file.
  persistRoute("bim-chat-test", ["/api/bim-chat-test"], ["GET", "POST"], "owner", (req, res) =>
    handleBimChatTest(req, res, {
      root: ROOT,
      vaultFile: () => {
        exportJsonSync()
        return sharedPersistPath()
      },
      sendJson,
      readBody,
    }),
  ),
  persistRoute("bim-test-comments", ["/api/bim-test-comments"], ["GET", "POST"], "owner", (req, res) =>
    handleBimTestComments(req, res, { root: ROOT, sendJson, readBody }),
  ),
  persistRoute("bim-lane-coverage", ["/api/bim-lane-coverage"], ["GET"], "owner", (req, res) =>
    handleBimLaneCoverage(req, res, { root: ROOT, scorecardDir: SCORECARDS_DIR, testSetsDir: TEST_SETS_DIR, sendJson }),
  ),
  persistRoute("phone-kb-log", ["/api/phone-kb-log"], ["POST"], "vault", handlePhoneKbLog),
  persistRoute("location-relay", ["/api/location-relay", "/api/location-upload"], ["GET", "POST"], "vault", handleLocationRelay),
  persistRoute("recovery-backups", ["/api/recovery-backups"], ["GET"], "vault", handleRecoveryBackupsApi, "prefix"),
  persistRoute("persist", ["/api/persist", "/api/persist/health", "/api/persist/rows"], ["GET", "PUT", "POST"], "vault", handleSharedPersist),
]

/**
 * The persist rows on their own, for the phone hub (`scripts/phone-hub.ts`).
 * @returns {Promise<boolean>} true if handled
 */
export async function handlePersistApi(req, res, pathname) {
  return (await dispatchRoutes(PERSIST_ROUTES, req, res, pathname)) !== null
}

/** The vault body: `/api/persist`, `/api/persist/health`, `/api/persist/rows`. Guards ran in `PERSIST_ROUTES`. */
async function handleSharedPersist(req, res, pathname) {
  if (pathname !== "/api/persist" && pathname !== "/api/persist/health" && pathname !== "/api/persist/rows") return false

  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, X-Brain2-User, X-Brain2-Session",
      "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
    })
    res.end()
    return true
  }

  if (pathname === "/api/persist/health" && req.method === "GET") {
    syncFromDisk()
    const store = view()
    sendJson(res, 200, {
      ok: true,
      keyCount: store.keyCount,
      updatedAt: store.updatedAt,
      source: store.source,
      contentAt: hub.contentAt ?? store.updatedAt,
      contentSource: hub.contentSource ?? store.source,
      store: { mode: hub.storeMode, shadow: hub.shadow },
    })
    return true
  }

  if (pathname === "/api/persist/rows") {
    if (req.method !== "GET") {
      sendJson(res, 405, { ok: false, error: "Method not allowed" })
      return true
    }
    syncFromDisk()
    const store = rowStore()
    if (!store || !mirrorRows()) {
      sendJson(res, 503, { ok: false, error: "Row mirror is off" })
      return true
    }
    const q = persistQuery(req)
    try {
      const page = changesSince(store, q.get("since"), { limit: q.get("limit") })
      sendJson(res, 200, { ok: true, ...page, ...(q.get("order") === "1" ? { order: rowOrder(store) } : {}) }, req)
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : "Row read failed" })
    }
    return true
  }

  if (req.method === "GET") {
    const stored = readSharedPersist()
    if (persistQuery(req).get("canon") === "1") stored.items = omitCogsTwins(stored.items)
    // `skip=<vault>,…` leaves whole vaults out: a client that pulls them as rows does not download them twice.
    const skip = (persistQuery(req).get("skip") || "").split(",").map((n) => canonKey(n.trim())).filter(Boolean)
    if (skip.length) {
      const kept = {}
      for (const [k, v] of Object.entries(stored.items)) if (!skip.includes(canonKey(k))) kept[k] = v
      stored.items = kept
    }
    sendJson(res, 200, { ok: true, ...stored }, req)
    return true
  }

  if (req.method === "PUT") {
    try {
      const body = JSON.parse((await readBody(req)) || "{}")
      if (!body.items || typeof body.items !== "object") {
        sendJson(res, 400, { ok: false, error: "Expected { items }" })
        return true
      }
      const stored = mergeSharedPersistItems(body.items, body.source ?? "put")
      sendJson(res, 200, {
        ok: true,
        updatedAt: stored.updatedAt,
        keyCount: stored.keyCount,
        skipped: stored.skipped,
      })
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : "Invalid JSON" })
    }
    return true
  }

  if (req.method === "POST") {
    let body
    try {
      // A desktop save may send the vault string as the raw body, with its
      // name in a header, so neither side re-encodes an 8 MB string as JSON.
      const rawName = req.headers["x-brain2-persist-name"]
      if (typeof rawName === "string" && rawName) {
        const source = req.headers["x-brain2-persist-source"]
        body = {
          name: decodeURIComponent(rawName),
          value: await readBody(req),
          source: typeof source === "string" && source !== "phone" ? source : undefined,
        }
      } else body = JSON.parse((await readBody(req)) || "{}")
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : "Invalid JSON" })
      return true
    }
    if (body && body.source === "phone") {
      handlePhonePersistPost(res, body)
      return true
    }
    try {
      if (typeof body.name !== "string" || typeof body.value !== "string") {
        sendJson(res, 400, { ok: false, error: "Expected { name, value }" })
        return true
      }
      const stored = upsertSharedPersistItem(body.name, body.value, body.source)
      sendJson(res, 200, {
        ok: true,
        skipped: stored.skipped ?? false,
        updatedAt: stored.updatedAt,
      })
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : "Invalid JSON" })
    }
    return true
  }

  sendJson(res, 405, { ok: false, error: "Method not allowed" })
  return true
}
