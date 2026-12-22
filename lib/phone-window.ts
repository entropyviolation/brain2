/**
 * lib/phone-window.ts — The phone's memory window onto the Mac vault.
 *
 * After login the shell fetches `GET {hub}/api/persist?canon=1`, keeps one
 * `brain2-*` key in memory, and rehydrates the Zustand stores from that map.
 * Nothing vault-sized is written to localStorage. A later save of a store the
 * hub can patch is an outbox row, flushed only after the Mac has answered.
 * Demo profile never calls the hub. Electron and a desktop browser never
 * engage this module.
 */
import { createHubFocusPull, createHubStampWatch } from "@/lib/hub-stamp-watch"
import { isPhoneWebStorage } from "@/lib/phone-device"
import { TASK_VAULT_KEY, pullTaskVaultRows, readRowHead, rowBaseFrom, type RowBase } from "@/lib/phone-row-pull"
import {
  deleteOutbox,
  enqueueOutbox,
  listOutbox,
  readLaunchCache,
  writeLaunchCache,
  type PhoneOutboxRow,
  type PhonePatch,
  resetPhoneWindowCacheForTests,
} from "@/lib/phone-window-cache"
import { isDemoProfile, isPlanTextStorageKey, persistKey, readAliasedLocal, writeAliasedLocal } from "@/lib/storage-keys"

export type PhoneWindowStatus = "idle" | "loading" | "live" | "stale" | "offline"

const PIN_SUFFIXES = ["mobile-sync-url", "nfc-hub", "nfc-chips", "phone-hub-token"]

const PHONE_HUB_TOKEN_KEY = "phone-hub-token"

/**
 * The hub token typed on the phone. It has to live outside the vault: the vault
 * (which holds the ingest store) is behind this token, so the phone cannot read
 * it from there the first time.
 */
export function readPhoneHubTokenPin(): string {
  return readAliasedLocal(persistKey(PHONE_HUB_TOKEN_KEY))?.trim() ?? ""
}

export function writePhoneHubTokenPin(token: string): void {
  writeAliasedLocal(persistKey(PHONE_HUB_TOKEN_KEY), token.trim())
}

const PATCH_STORES = new Set([
  "task-storage",
  "timegrid-store",
  "planned-actions",
  "ingest-store",
  "telegram-feed",
  "habits-store",
  "sleep-store",
  "goals-store",
  "health-import",
  "bim-quick-keys",
])

/**
 * A store the Mac may not have saved yet: the phone's first save is diffed against this empty copy, so it still
 * goes to the Mac as a patch (the hub starts from the same empty copy, `lib/vault-guard.js`).
 */
const PATCH_SEEDS: Record<string, string> = {
  "bim-quick-keys": JSON.stringify({ state: { keys: [] }, version: 1 }),
}

type Collection = {
  field: string
  tombstone?: string
  /** `map` is a date-keyed object. `cells` is bucket → habit id → completion. */
  shape?: "rows" | "map" | "cells"
  /** New ids land here when this matches. Existing ids stay in the array that already holds them. */
  claim?: (row: Record<string, unknown>) => boolean
}

const HABIT_CELL_FIELDS = ["weeklyData", "weeklyHabitData", "monthlyHabitData", "quarterlyHabitData"] as const

function goalShaped(row: Record<string, unknown>): boolean {
  if ("objectiveIds" in row || "periodKind" in row || "target" in row || "current" in row) return true
  return row.type === "numerical" || row.type === "boolean" || row.type === "count"
}

function categoryShaped(row: Record<string, unknown>): boolean {
  if ("frequency" in row || "type" in row || "goal" in row || "rewardValue" in row) return false
  return typeof row.color === "string" && typeof row.name === "string"
}

const COLLECTIONS: Record<string, Collection[]> = {
  "task-storage": [
    { field: "tasks", tombstone: "removedTaskIds" },
    { field: "lists", tombstone: "removedListIds" },
    { field: "folders" },
  ],
  "timegrid-store": [
    { field: "entries", tombstone: "removedEntryIds" },
    { field: "tags" },
  ],
  "planned-actions": [{ field: "actions" }],
  "ingest-store": [{ field: "events" }],
  "telegram-feed": [{ field: "rows" }],
  "habits-store": [
    { field: "categories", claim: categoryShaped },
    { field: "tasks" },
    { field: "weeklyData", shape: "cells" },
    { field: "weeklyHabitData", shape: "cells" },
    { field: "monthlyHabitData", shape: "cells" },
    { field: "quarterlyHabitData", shape: "cells" },
  ],
  "sleep-store": [{ field: "nights", shape: "map" }],
  // Daily Health totals, keyed by date. The `nights` ledger stays on the phone: its ids are the same dates and would collide.
  "health-import": [{ field: "days", shape: "map" }],
  // BIM chat's quick keys (`lib/bim-quick-keys.ts`): every edit is a row upsert, a hidden key included.
  "bim-quick-keys": [{ field: "keys" }],
  "goals-store": [
    { field: "goals", claim: goalShaped },
    { field: "objectives", claim: (row) => !goalShaped(row) },
  ],
  plan: [{ field: "entries" }],
}

const REHYDRATE: Record<string, () => Promise<unknown>> = {
  "task-storage": () => import("@/lib/task-store").then((m) => m.useTaskStore.persist.rehydrate()),
  "habits-store": () => import("@/lib/habits-store").then((m) => m.useHabitsStore.persist.rehydrate()),
  "goals-store": () => import("@/lib/goals-store").then((m) => m.useGoalsStore.persist.rehydrate()),
  "sleep-store": () => import("@/lib/sleep-store").then((m) => m.useSleepStore.persist.rehydrate()),
  "user-settings": () => import("@/lib/user-settings-store").then((m) => m.useUserSettingsStore.persist.rehydrate()),
  "theme-store": () => import("@/lib/theme-store").then((m) => m.useThemeStore.persist.rehydrate()),
  "timegrid-store": () => import("@/lib/time-tracking-store").then((m) => m.useTimeTrackingStore.persist.rehydrate()),
  kitchen: () => import("@/lib/kitchen-store").then((m) => m.useKitchenStore.persist.rehydrate()),
  "item-types-store": () => import("@/lib/item-type-store").then((m) => m.useItemTypeStore.persist.rehydrate()),
  wardrobe: () => import("@/lib/wardrobe").then((m) => m.useWardrobeStore.persist.rehydrate()),
  "planned-actions": () => import("@/lib/planned-action-store").then((m) => m.usePlannedActionStore.persist.rehydrate()),
  "ingest-store": () => import("@/lib/ingest/ingest-store").then((m) => m.useIngestStore.persist.rehydrate()),
  "telegram-feed": () => import("@/lib/ingest/telegram-feed-store").then((m) => m.useTelegramFeedStore.persist.rehydrate()),
}

/** Running persisted stores outside `REHYDRATE`, by bare vault name. */
const refills = new Map<string, () => unknown>()

type RefillableStore = {
  persist: { getOptions: () => { name?: string }; rehydrate: () => unknown }
}

/**
 * A persisted store refills from the next window too (pull to refresh, the Mac
 * key). Before, only the 13 in `REHYDRATE` did, so points, reviews, modules,
 * lists UI and the rest kept the first copy until the app was relaunched.
 */
export function registerPhoneWindowStore(store: RefillableStore): void {
  const name = store.persist.getOptions().name
  if (name) refills.set(bareVault(name), () => store.persist.rehydrate())
}

const memory = new Map<string, string>()
const listeners = new Set<() => void>()
const inflight = new Set<string>()
const acked = new Set<string>()

let engaged = false
let macAnswered = false
let acceptPatches = true
/** True while the Mac's copy goes into memory and the stores rehydrate from it. */
let installingWindow = false
/** True once memory holds the Mac's copy or the saved copy. A seed save at boot does not count. */
let windowInstalled = false
/** Where memory came from. A key the saved copy lacks waits for the Mac. */
let installedFrom: "mac" | "cache" | null = null
/** True while a load is running, so a store's first read can wait for it. */
let loading = false
/** Store reads waiting for the window. Each re-checks itself on `wakeReaders`. */
const readers = new Set<() => boolean>()
let status: PhoneWindowStatus = "idle"
/** The step in flight, or why the last load missed. Shown on the phone so a failure names itself. */
let detail: string | null = null
let hubUrl = ""
/** When the Mac last answered a full load (ms), for the phone hub. */
let loadedAt: number | null = null
let loadGen = 0
let outboxTail: Promise<void> = Promise.resolve()

export function isPhonePinKey(name: string): boolean {
  if (name === "brain2-data-profile" || name === "data-profile") return true
  return PIN_SUFFIXES.some((suffix) => name === suffix || name.endsWith(`-${suffix}`))
}

export function engagePhoneWindow(): void {
  if (!isPhoneWebStorage() || isDemoProfile()) return
  engaged = true
}

export function phoneWindowEngaged(): boolean {
  return engaged && isPhoneWebStorage() && !isDemoProfile()
}

export function getPhoneWindowSnapshot(): { status: PhoneWindowStatus; detail: string | null } {
  return { status, detail }
}

/** What the phone hub shows: the Mac address that answered, when, and phone edits not yet sent. */
export async function getPhoneWindowReport(): Promise<{ hubUrl: string; loadedAt: number | null; outbox: number }> {
  let outbox = 0
  try {
    outbox = (await listOutbox()).length
  } catch {
    /* an unreadable outbox reads as empty */
  }
  return { hubUrl, loadedAt, outbox }
}

export function phoneWindowNote(next: PhoneWindowStatus = status): string | null {
  const why = detail ? ` ${detail}` : ""
  if (next === "offline") return `Can't reach the Mac.${why}`
  if (next === "stale") return `Saved copy. The Mac has not answered.${why}`
  if (next === "loading") return `Loading from the Mac…${why}`
  if (next === "idle" && detail) return detail
  return null
}

export function subscribePhoneWindow(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function emit() {
  for (const listener of listeners) listener()
}

function setStatus(next: PhoneWindowStatus) {
  status = next
  emit()
}

function setDetail(next: string | null) {
  detail = next
  emit()
}

function errorText(err: unknown): string {
  if (err instanceof Error) return err.message ? `${err.name}: ${err.message}` : err.name
  return String(err)
}

function hostOf(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

function canonicalWindowKey(name: string): string {
  if (name.startsWith("cogs-")) return `brain2-${name.slice(5)}`
  return name
}

function bareVault(name: string): string {
  const canon = canonicalWindowKey(name)
  if (canon.startsWith("brain2-demo-")) return canon.slice("brain2-demo-".length)
  if (canon.startsWith("brain2-")) return canon.slice("brain2-".length)
  return canon
}

export function readPhoneWindowItem(name: string): string | null {
  if (!name) return null
  const canon = canonicalWindowKey(name)
  const direct = memory.get(name) ?? memory.get(canon)
  if (direct != null && direct !== "") return direct
  if (canon.startsWith("brain2-")) {
    const legacy = memory.get(`cogs-${canon.slice(7)}`)
    if (legacy != null && legacy !== "") return legacy
  }
  return null
}

function windowReadyFor(name: string): boolean {
  if (installedFrom === "mac") return true
  if (installedFrom === "cache" && readPhoneWindowItem(name) != null) return true
  return !loading && status !== "idle"
}

function wakeReaders() {
  for (const ready of [...readers]) {
    if (ready()) readers.delete(ready)
  }
}

/**
 * A store's first read on the phone. Memory starts empty after a reload, so a
 * store that read it then would boot on its seed, and habit syncs would run on
 * that seed and on half-loaded neighbours. Wait for the saved copy (if it holds
 * this key) or the Mac. The first such read starts the load.
 */
export function readPhoneWindowItemWhenReady(name: string): string | null | Promise<string | null> {
  if (windowReadyFor(name)) return readPhoneWindowItem(name)
  if (!loading && status === "idle") void loadPhoneWindow()
  if (windowReadyFor(name)) return readPhoneWindowItem(name)
  return new Promise((resolve) => {
    readers.add(() => {
      if (!windowReadyFor(name)) return false
      resolve(readPhoneWindowItem(name))
      return true
    })
  })
}

export function removePhoneWindowItem(name: string): void {
  const canon = canonicalWindowKey(name)
  memory.delete(name)
  memory.delete(canon)
  if (canon.startsWith("brain2-")) memory.delete(`cogs-${canon.slice(7)}`)
}

function vaultPatchAllowed(name: string): boolean {
  const bare = bareVault(name)
  if (PATCH_STORES.has(bare)) return true
  return isPlanTextStorageKey(name) || isPlanTextStorageKey(bare)
}

function collectionsFor(name: string): Collection[] {
  const bare = bareVault(name)
  if (COLLECTIONS[bare]) return COLLECTIONS[bare]
  if (isPlanTextStorageKey(name) || isPlanTextStorageKey(bare)) return COLLECTIONS.plan
  return []
}

function unwrapState(parsed: unknown): Record<string, unknown> | null {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null
  const obj = parsed as Record<string, unknown>
  const state = obj.state
  if (state && typeof state === "object" && !Array.isArray(state)) return state as Record<string, unknown>
  return obj
}

function rowId(row: unknown): string | null {
  if (!row || typeof row !== "object" || Array.isArray(row)) return null
  const id = (row as { id?: unknown }).id
  return typeof id === "string" && id ? id : null
}

function sameJson(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== "object" || typeof b !== "object" || a == null || b == null) return false
  try {
    return JSON.stringify(a) === JSON.stringify(b)
  } catch {
    return false
  }
}

function indexRows(value: unknown): Map<string, Record<string, unknown>> {
  const out = new Map<string, Record<string, unknown>>()
  if (!Array.isArray(value)) return out
  for (const row of value) {
    const id = rowId(row)
    if (!id) continue
    out.set(id, row as Record<string, unknown>)
  }
  return out
}

function indexMap(value: unknown): Map<string, Record<string, unknown>> {
  const out = new Map<string, Record<string, unknown>>()
  if (!value || typeof value !== "object" || Array.isArray(value)) return out
  for (const [key, row] of Object.entries(value as Record<string, unknown>)) {
    if (!row || typeof row !== "object" || Array.isArray(row)) continue
    out.set(key, row as Record<string, unknown>)
  }
  return out
}

function habitCellId(field: string, bucket: string, habitId: string): string {
  return `cell:${field}:${bucket}:${habitId}`
}

function parseHabitCellId(id: string): { field: string; bucket: string; habitId: string } | null {
  if (!id.startsWith("cell:")) return null
  const rest = id.slice(5)
  for (const field of HABIT_CELL_FIELDS) {
    const prefix = `${field}:`
    if (!rest.startsWith(prefix)) continue
    const tail = rest.slice(prefix.length)
    const cut = tail.indexOf(":")
    if (cut <= 0 || cut >= tail.length - 1) return null
    return { field, bucket: tail.slice(0, cut), habitId: tail.slice(cut + 1) }
  }
  return null
}

function indexCells(value: unknown, field: string): Map<string, Record<string, unknown>> {
  const out = new Map<string, Record<string, unknown>>()
  if (!value || typeof value !== "object" || Array.isArray(value)) return out
  for (const [bucket, cells] of Object.entries(value as Record<string, unknown>)) {
    if (!cells || typeof cells !== "object" || Array.isArray(cells)) continue
    for (const [habitId, cell] of Object.entries(cells as Record<string, unknown>)) {
      if (!cell || typeof cell !== "object" || Array.isArray(cell)) continue
      out.set(habitCellId(field, bucket, habitId), cell as Record<string, unknown>)
    }
  }
  return out
}

function indexCollection(value: unknown, col: Collection): Map<string, Record<string, unknown>> {
  if (col.shape === "map") return indexMap(value)
  if (col.shape === "cells") return indexCells(value, col.field)
  return indexRows(value)
}

function changedFields(prev: Record<string, unknown>, next: Record<string, unknown>): Record<string, unknown> | null {
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)])
  const out: Record<string, unknown> = {}
  let any = false
  for (const key of keys) {
    if (key === "id") continue
    if (sameJson(prev[key], next[key])) continue
    out[key] = Object.prototype.hasOwnProperty.call(next, key) ? next[key] : null
    any = true
  }
  return any ? out : null
}

function diffPersist(previous: string, next: string, name: string): { patch: PhonePatch; nextValue: string } | null {
  let prevParsed: unknown
  let nextParsed: unknown
  try {
    prevParsed = JSON.parse(previous)
    nextParsed = JSON.parse(next)
  } catch {
    return null
  }
  const prevRoot = unwrapState(prevParsed)
  const nextRoot = unwrapState(nextParsed)
  if (!prevRoot || !nextRoot) return null
  const upserts: PhonePatch["upserts"] = []
  const removedIds: string[] = []
  const seenRemoved = new Set<string>()
  for (const col of collectionsFor(name)) {
    const prevRows = indexCollection(prevRoot[col.field], col)
    const nextRows = indexCollection(nextRoot[col.field], col)
    const gone: string[] = []
    for (const id of prevRows.keys()) {
      if (nextRows.has(id)) continue
      gone.push(id)
      if (!seenRemoved.has(id)) {
        seenRemoved.add(id)
        removedIds.push(id)
      }
    }
    for (const [id, row] of nextRows) {
      const before = prevRows.get(id)
      if (!before) {
        upserts.push({ ...row, id })
        continue
      }
      const changed = changedFields(before, row)
      if (changed) upserts.push({ id, ...changed })
    }
    if (col.tombstone && gone.length > 0) {
      const tomb = nextRoot[col.tombstone]
      const existing = Array.isArray(tomb)
        ? tomb.filter((id): id is string => typeof id === "string")
        : []
      const merged = [...existing]
      for (const id of gone) {
        if (!merged.includes(id)) merged.push(id)
      }
      nextRoot[col.tombstone] = merged
    }
  }
  if (upserts.length === 0 && removedIds.length === 0) return null
  return { patch: { upserts, removedIds }, nextValue: JSON.stringify(nextParsed) }
}

function newPatchId(): string {
  const cryptoApi = globalThis.crypto
  if (cryptoApi && typeof cryptoApi.randomUUID === "function") return cryptoApi.randomUUID()
  return `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function trackOutbox(work: Promise<void>) {
  outboxTail = outboxTail.then(() => work).catch(() => undefined)
}

export function phoneOutboxSettled(): Promise<void> {
  return outboxTail
}

/** Memory update for a phone vault key. Queues a patch when this store may write. */
export function applyPhoneWindowWrite(name: string, value: string): "same" | "wrote" {
  const canon = canonicalWindowKey(name)
  const previous = readPhoneWindowItem(name)
  if (!value) {
    if (previous == null) return "same"
    removePhoneWindowItem(name)
    return "wrote"
  }
  if (previous === value) return "same"
  // A store still on its seed must not paint over the copy the Mac just sent.
  if (installingWindow && previous != null) return "same"
  let stored = value
  const base = previous ?? PATCH_SEEDS[bareVault(name)] ?? null
  if (acceptPatches && base != null && vaultPatchAllowed(name)) {
    const diff = diffPersist(base, value, name)
    if (diff) {
      stored = diff.nextValue
      const row: PhoneOutboxRow = { id: newPatchId(), name: canon, source: "phone", patch: diff.patch }
      trackOutbox(
        (async () => {
          await enqueueOutbox(row)
          if (macAnswered) await flushPhoneOutbox()
        })(),
      )
    }
  }
  removePhoneWindowItem(name)
  memory.set(canon, stored)
  return stored === previous ? "same" : "wrote"
}

function tokenFromBlob(raw: string | null): string {
  if (!raw) return ""
  try {
    const parsed = JSON.parse(raw) as { state?: { phoneHubToken?: unknown }; phoneHubToken?: unknown }
    const state = parsed.state && typeof parsed.state === "object" ? parsed.state : parsed
    const token = state.phoneHubToken
    return typeof token === "string" ? token.trim() : ""
  } catch {
    return ""
  }
}

async function readPhoneHubToken(): Promise<string> {
  const pinned = readPhoneHubTokenPin()
  if (pinned) return pinned
  const fromMemory = tokenFromBlob(readPhoneWindowItem("brain2-ingest-store"))
  if (fromMemory) return fromMemory
  try {
    const mod = await import("@/lib/ingest/ingest-store")
    const token = mod.useIngestStore.getState().phoneHubToken
    return typeof token === "string" ? token.trim() : ""
  } catch {
    return ""
  }
}

async function authHeaders(): Promise<Record<string, string>> {
  const token = await readPhoneHubToken()
  if (!token) return {}
  return { Authorization: `Bearer ${token}` }
}

/** The Mac address that last answered and its auth header, for BIM chat's model calls. Empty url = no Mac yet. */
export async function phoneHubRoute(): Promise<{ url: string; headers: Record<string, string> }> {
  return { url: hubUrl, headers: await authHeaders() }
}

async function resolveHubCandidates(): Promise<string[]> {
  const { phoneHubCandidates } = await import("@/lib/mobile-sync")
  return phoneHubCandidates()
}

function asPersistString(value: unknown): string | null {
  if (typeof value === "string") return value === "" ? null : value
  if (value && typeof value === "object") {
    try {
      return JSON.stringify(value)
    } catch {
      return null
    }
  }
  return null
}

function collapseItems(items: Record<string, unknown>): Map<string, string> {
  const next = new Map<string, string>()
  const legacy: Array<[string, string]> = []
  for (const [key, raw] of Object.entries(items)) {
    const value = asPersistString(raw)
    if (value == null) continue
    if (key.startsWith("cogs-")) legacy.push([`brain2-${key.slice(5)}`, value])
    else next.set(key, value)
  }
  for (const [key, value] of legacy) {
    if (!next.has(key)) next.set(key, value)
  }
  return next
}

function installMap(next: Map<string, string>, from: "mac" | "cache") {
  memory.clear()
  for (const [key, value] of next) memory.set(key, value)
  windowInstalled = true
  installedFrom = from
}

/** How long derived syncs get to settle after the stores fill, before phone patches resume. */
const SETTLE_MS = 400

/**
 * Let the waiting stores hydrate and the habit syncs recompute, then flush their
 * saves into memory with patches still off. A recompute against a half-loaded
 * neighbour (habits filled, time grid not yet) once removed 45 habit Done rows
 * on the Mac; it now stays on the phone until the next load.
 */
async function settleWithoutPatches() {
  installingWindow = false
  wakeReaders()
  await new Promise((resolve) => setTimeout(resolve, SETTLE_MS))
  try {
    const { flushScheduledPersist } = await import("@/lib/persist-storage")
    flushScheduledPersist()
  } catch {
    /* tests without the adapter */
  }
}

/** Long enough for the whole vault over Wi-Fi; short enough that a dead socket names itself. */
const CANON_TIMEOUT_MS = 90_000

type CanonResult = { ok: true; items: Record<string, unknown>; base?: RowBase | null } | { ok: false; reason: string }

/** The whole task vault as the hub last sent it, plus a row cursor. Memory only; a miss means a whole download. */
let rowBase: RowBase | null = null

/**
 * Task vault as changed rows when a base is held for this hub, else the whole
 * download. Any doubt in the row path falls back to the whole download.
 */
async function fetchVault(url: string): Promise<CanonResult> {
  const headers: Record<string, string> = { Accept: "application/json", ...(await authHeaders()) }
  const get = async (path: string): Promise<unknown | null> => {
    try {
      const response = await fetch(`${url}${path}`, { cache: "no-store", headers })
      return response.ok ? await response.json() : null
    } catch {
      return null
    }
  }
  if (rowBase && rowBase.hub === url) {
    try {
      const [rest, rows] = await Promise.all([fetchCanon(url, TASK_VAULT_KEY), pullTaskVaultRows(get, rowBase)])
      if (rest.ok && rows) return { ok: true, items: { ...rest.items, [TASK_VAULT_KEY]: rows.blob }, base: rows.base }
    } catch {
      /* whole download below */
    }
  }
  const head = await readRowHead(get).catch(() => null)
  const whole = await fetchCanon(url)
  return whole.ok ? { ...whole, base: rowBaseFrom(url, head, whole.items) } : whole
}

async function fetchCanon(url: string, skip?: string): Promise<CanonResult> {
  const controller = typeof AbortController === "function" ? new AbortController() : null
  const timer = controller ? setTimeout(() => controller.abort(), CANON_TIMEOUT_MS) : null
  try {
    const headers: Record<string, string> = { Accept: "application/json", ...(await authHeaders()) }
    const response = await fetch(`${url}/api/persist?canon=1${skip ? `&skip=${encodeURIComponent(skip)}` : ""}`, { cache: "no-store", headers, signal: controller?.signal })
    if (!response.ok) {
      const hint = response.status === 401 ? " (hub token)" : ""
      return { ok: false, reason: `${hostOf(url)} answered ${response.status}${hint}.` }
    }
    const body = (await response.json()) as { items?: unknown }
    if (!body.items || typeof body.items !== "object" || Array.isArray(body.items)) {
      return { ok: false, reason: `${hostOf(url)} sent no vault.` }
    }
    return { ok: true, items: body.items as Record<string, unknown> }
  } catch (err) {
    if (controller?.signal.aborted) return { ok: false, reason: `${hostOf(url)} timed out.` }
    return { ok: false, reason: `${hostOf(url)}: ${errorText(err)}` }
  } finally {
    if (timer) clearTimeout(timer)
  }
}

function rowCollections(collections: Collection[]): Collection[] {
  return collections.filter((col) => !col.shape || col.shape === "rows")
}

function bestCollection(root: Record<string, unknown>, collections: Collection[], upsert: Record<string, unknown>): string | null {
  const rowsOnly = rowCollections(collections)
  let best: string | null = rowsOnly[0]?.field ?? null
  let score = -1
  for (const col of rowsOnly) {
    const rows = indexRows(root[col.field])
    const sample = rows.values().next().value as Record<string, unknown> | undefined
    let next = 0
    if (sample) {
      for (const key of Object.keys(upsert)) {
        if (key !== "id" && key in sample) next += 1
      }
    }
    if (next > score) {
      score = next
      best = col.field
    }
  }
  return best
}

function mergeStored(
  stored: Record<string, unknown> | undefined,
  upsert: Record<string, unknown>,
  keepId: boolean,
): Record<string, unknown> {
  const next: Record<string, unknown> = stored ? { ...stored } : {}
  for (const [key, value] of Object.entries(upsert)) {
    if (key === "id") continue
    next[key] = value
  }
  if (keepId) next.id = upsert.id
  return next
}

function placeField(root: Record<string, unknown>, collections: Collection[], upsert: Record<string, unknown>): string | null {
  for (const col of rowCollections(collections)) {
    if (col.claim?.(upsert)) return col.field
  }
  const unclaimed = rowCollections(collections).filter((col) => !col.claim)
  return bestCollection(root, unclaimed.length > 0 ? unclaimed : rowCollections(collections), upsert)
}

function applyPatch(name: string, raw: string, patch: PhonePatch): string {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return raw
  }
  const root = unwrapState(parsed)
  if (!root) return raw
  const collections = collectionsFor(name)
  const removed = new Set(patch.removedIds)
  const pending = new Map(patch.upserts.map((row) => [row.id, row]))
  for (const col of collections) {
    if (col.shape === "cells" || col.shape === "map") {
      const raw = root[col.field]
      const map =
        raw && typeof raw === "object" && !Array.isArray(raw) ? { ...(raw as Record<string, unknown>) } : {}
      if (col.shape === "cells") {
        for (const id of removed) {
          const cell = parseHabitCellId(id)
          if (!cell || cell.field !== col.field) continue
          const dayRaw = map[cell.bucket]
          if (!dayRaw || typeof dayRaw !== "object" || Array.isArray(dayRaw)) continue
          const day = { ...(dayRaw as Record<string, unknown>) }
          if (!(cell.habitId in day)) continue
          delete day[cell.habitId]
          map[cell.bucket] = day
        }
        for (const [id, upsert] of [...pending]) {
          const cell = parseHabitCellId(id)
          if (!cell || cell.field !== col.field || removed.has(id)) continue
          const dayRaw = map[cell.bucket]
          const day =
            dayRaw && typeof dayRaw === "object" && !Array.isArray(dayRaw)
              ? { ...(dayRaw as Record<string, unknown>) }
              : {}
          const prev = day[cell.habitId]
          const stored =
            prev && typeof prev === "object" && !Array.isArray(prev) ? (prev as Record<string, unknown>) : undefined
          day[cell.habitId] = mergeStored(stored, upsert, false)
          map[cell.bucket] = day
          pending.delete(id)
        }
      } else {
        for (const id of removed) {
          if (id in map) delete map[id]
        }
        for (const [id, upsert] of [...pending]) {
          if (removed.has(id) || parseHabitCellId(id)) continue
          const prev = map[id]
          const stored =
            prev && typeof prev === "object" && !Array.isArray(prev) ? (prev as Record<string, unknown>) : undefined
          const merged = mergeStored(stored, upsert, false)
          if (col.field === "nights" && typeof merged.date !== "string") merged.date = id
          map[id] = merged
          pending.delete(id)
        }
      }
      root[col.field] = map
      continue
    }
    const rows = Array.isArray(root[col.field]) ? [...(root[col.field] as unknown[])] : null
    if (!rows) continue
    const next: unknown[] = []
    for (const row of rows) {
      const id = rowId(row)
      if (id && removed.has(id)) continue
      if (id && pending.has(id) && row && typeof row === "object") {
        next.push({ ...(row as Record<string, unknown>), ...pending.get(id) })
        pending.delete(id)
      } else {
        next.push(row)
      }
    }
    root[col.field] = next
    if (col.tombstone && removed.size > 0) {
      const existing = Array.isArray(root[col.tombstone])
        ? (root[col.tombstone] as unknown[]).filter((id): id is string => typeof id === "string")
        : []
      const merged = [...existing]
      for (const id of removed) {
        if (!merged.includes(id)) merged.push(id)
      }
      root[col.tombstone] = merged
    }
  }
  for (const upsert of pending.values()) {
    const field = placeField(root, collections, upsert)
    if (!field) continue
    const rows = Array.isArray(root[field]) ? [...(root[field] as unknown[])] : []
    rows.push(upsert)
    root[field] = rows
  }
  return JSON.stringify(parsed)
}

async function replayOutbox() {
  const rows = await listOutbox()
  for (const row of rows) {
    const raw = readPhoneWindowItem(row.name)
    if (raw == null) continue
    memory.set(canonicalWindowKey(row.name), applyPatch(row.name, raw, row.patch))
  }
}

/** Stores whose memory copy differs from `before`: added, changed, or gone. */
function changedSuffixes(before: Map<string, string>): Set<string> {
  const out = new Set<string>()
  for (const [key, value] of memory) if (before.get(key) !== value) out.add(bareVault(key))
  for (const key of before.keys()) if (!memory.has(key)) out.add(bareVault(key))
  return out
}

/** Rehydrate every store in memory, or only `only`. */
async function rehydrateMemory(only?: Set<string>) {
  const suffixes = new Set<string>()
  for (const key of memory.keys()) suffixes.add(bareVault(key))
  if (only) for (const suffix of suffixes) if (!only.has(suffix)) suffixes.delete(suffix)
  await Promise.all(
    [...suffixes].map((suffix) => {
      const load = REHYDRATE[suffix] ?? refills.get(suffix)
      return load ? Promise.resolve().then(load).catch(() => undefined) : undefined
    }),
  )
}

/** Paint the saved copy plus unsent phone edits. True when memory now holds a window. */
async function paintCache(gen: number): Promise<boolean> {
  if (windowInstalled) return true
  const cached = await readLaunchCache()
  if (gen !== loadGen || windowInstalled) return windowInstalled
  if (cached.size === 0) return false
  installMap(cached, "cache")
  acceptPatches = false
  try {
    await replayOutbox()
    await rehydrateMemory()
    await settleWithoutPatches()
  } finally {
    acceptPatches = true
  }
  return true
}

let inflightLoad: Promise<PhoneWindowStatus> | null = null

/** Fetch the Mac file into memory. A miss paints the launch cache, or the offline line. A call during a load joins it. */
export function loadPhoneWindow(): Promise<PhoneWindowStatus> {
  if (inflightLoad) return inflightLoad
  const run = runPhoneWindowLoad().finally(() => {
    if (inflightLoad === run) inflightLoad = null
  })
  inflightLoad = run
  return run
}

async function runPhoneWindowLoad(): Promise<PhoneWindowStatus> {
  engagePhoneWindow()
  if (!phoneWindowEngaged()) {
    detail = isDemoProfile() ? "Demo profile: the Mac is not loaded." : null
    setStatus("idle")
    return "idle"
  }
  const gen = ++loadGen
  loading = true
  try {
    return await loadPhoneWindowSteps(gen)
  } catch (err) {
    // A throw would leave "loading" up forever with nothing to say.
    if (gen !== loadGen) return status
    macAnswered = false
    setDetail(`Stopped while ${detail?.replace(/^\(|\)$/g, "") ?? "loading"}: ${errorText(err)}`)
    setStatus(windowInstalled ? "stale" : "offline")
    return status
  } finally {
    if (gen === loadGen) {
      loading = false
      wakeReaders()
    }
  }
}

async function loadPhoneWindowSteps(gen: number): Promise<PhoneWindowStatus> {
  if (!windowInstalled) {
    // A reload starts with empty memory. Paint the saved copy now, not after
    // the Mac misses: a 30 MB vault over Wi-Fi leaves the screen blank otherwise.
    detail = "(opening the saved copy)"
    setStatus("loading")
    await paintCache(gen)
    if (gen !== loadGen) return status
  }
  // Edits during the fetch queue and replay onto the Mac's copy. A flush in
  // that gap sent them and dropped the row before the replay, so a refresh
  // hid an edit the Mac already had.
  macAnswered = false
  detail = "(finding the Mac)"
  if (!windowInstalled) setStatus("loading")
  else emit()
  let candidates: string[] = []
  let candidateError = ""
  try {
    candidates = await resolveHubCandidates()
  } catch (err) {
    candidates = []
    candidateError = errorText(err)
  }
  if (gen !== loadGen) return status
  let url = ""
  let first: Extract<CanonResult, { ok: true }> | null = null
  const misses: string[] = []
  for (const candidate of candidates) {
    if (gen !== loadGen) return status
    setDetail(`(asking ${hostOf(candidate)})`)
    // Past the first address, the saved sign-in hub is the one that missed.
    // Move it to this candidate so the session goes with the request.
    let movedFrom: string | null | undefined
    if (misses.length > 0) {
      const { moveSignedInHub } = await import("@/lib/auth")
      movedFrom = moveSignedInHub(candidate)
    }
    const attempt = await fetchVault(candidate)
    if (gen !== loadGen) return status
    if (!attempt.ok) {
      if (movedFrom !== undefined) {
        const { restoreSignedInHub } = await import("@/lib/auth")
        restoreSignedInHub(movedFrom)
      }
      misses.push(attempt.reason)
      continue
    }
    url = candidate
    first = attempt
    break
  }
  hubUrl = url
  // A later address answered: save it, so the next open does not wait on a
  // dead one first (the Mac's LAN address changes; the saved one goes stale).
  if (url && candidates[0] && url !== candidates[0]) {
    try {
      const { writeMobileSyncUrl } = await import("@/lib/mobile-sync")
      writeMobileSyncUrl(url)
    } catch {
      /* tests without the module */
    }
  }
  if (!first) {
    macAnswered = false
    detail = misses.length > 0 ? misses.join(" ") : `No Mac address saved${candidateError ? ` (${candidateError})` : ""}.`
    const painted = await paintCache(gen)
    if (gen !== loadGen) return status
    setStatus(painted ? "stale" : "offline")
    return status
  }
  setDetail("(sending phone edits)")
  await phoneOutboxSettled()
  const flushed = await flushPhoneOutbox({ force: true })
  if (gen !== loadGen) return status
  let items = first.items
  let base = first.base ?? null
  if (flushed > 0) {
    const second = await fetchVault(url)
    if (second.ok) {
      items = second.items
      base = second.base ?? null
    }
  }
  if (gen !== loadGen) return status
  // Stores still hold the seed until rehydrate. A save in this window would
  // diff that seed against the Mac's copy and patch the real rows away (the
  // launch-cache write is slow enough for list builders to save in it).
  acceptPatches = false
  installingWindow = true
  // A reload over a painted window re-reads only the stores whose copy moved.
  // Re-reading all of them on every desk save flashed Habits to its loading
  // line (and half-filled rows) about once a minute.
  const before = windowInstalled ? new Map(memory) : null
  try {
    installMap(collapseItems(items), "mac")
    rowBase = base
    setDetail("(saving the launch copy)")
    await writeLaunchCache(memory)
    await replayOutbox()
    setDetail("(drawing the vault)")
    await rehydrateMemory(before ? changedSuffixes(before) : undefined)
    await settleWithoutPatches()
  } finally {
    installingWindow = false
    acceptPatches = true
  }
  if (gen !== loadGen) return status
  macAnswered = true
  loadedAt = Date.now()
  detail = null
  setStatus("live")
  followMacStamp()
  if ((await listOutbox()).length > 0) await flushPhoneOutbox()
  return status
}

/**
 * POST each outbox row once, oldest first. Deletes it after a 2xx. No-op while
 * the Mac has not answered. A miss holds that store's later rows: sending them
 * past it let an older patch land last and undo a newer one on the Mac.
 */
/** How often the open phone reads the Mac's write stamp. */
export const PHONE_STAMP_POLL_MS = 15_000

/** A reload moves the whole vault over Wi-Fi, so another device's writes reload at most this often. */
export const PHONE_FOREIGN_RELOAD_MS = 60_000

let stampTimer: ReturnType<typeof setInterval> | null = null

/**
 * Reload the window when the desktop (or the phone hub) wrote, so a desk edit
 * reaches an open phone without pull-to-refresh. The phone's own patches do not.
 */
function followMacStamp(): void {
  if (stampTimer || typeof document === "undefined") return
  const reload = createHubFocusPull(() => void loadPhoneWindow(), PHONE_FOREIGN_RELOAD_MS)
  const onStamp = createHubStampWatch(reload, (source) => source === "phone")
  stampTimer = setInterval(() => {
    if (document.visibilityState !== "visible" || !hubUrl || loading) return
    void authHeaders()
      .then((headers) => fetch(`${hubUrl}/api/persist/health`, { cache: "no-store", headers: { Accept: "application/json", ...headers } }))
      .then((r) => (r.ok ? r.json() : null))
      .then(onStamp)
      .catch(() => {})
  }, PHONE_STAMP_POLL_MS)
}

export async function flushPhoneOutbox(opts?: { force?: boolean }): Promise<number> {
  if (!opts?.force && !macAnswered) return 0
  if (!hubUrl) return 0
  const rows = await listOutbox()
  const held = new Set<string>()
  let sent = 0
  for (const row of rows) {
    if (acked.has(row.id)) continue
    if (held.has(row.name) || inflight.has(row.id)) {
      held.add(row.name)
      continue
    }
    held.add(row.name)
    inflight.add(row.id)
    try {
      const headers: Record<string, string> = {
        Accept: "application/json",
        "Content-Type": "application/json",
        ...(await authHeaders()),
      }
      const response = await fetch(`${hubUrl}/api/persist`, {
        method: "POST",
        headers,
        // `patchId` lets the hub ignore a retry it already applied; `baseCursor` lets it name rows that moved since our last pull.
        body: JSON.stringify({
          name: row.name,
          source: row.source,
          patch: row.patch,
          patchId: row.id,
          ...(row.name === TASK_VAULT_KEY && rowBase ? { baseCursor: rowBase.cursor } : {}),
        }),
      })
      if (!response.ok) continue
      acked.add(row.id)
      held.delete(row.name)
      sent += 1
      try {
        await deleteOutbox(row.id)
      } catch {
        /* accepted once; a later flush must not send this id again */
      }
    } catch {
      /* the row stays until the Mac answers */
    } finally {
      inflight.delete(row.id)
    }
  }
  return sent
}

export function resetPhoneWindowForTests(): void {
  if (stampTimer) clearInterval(stampTimer)
  stampTimer = null
  memory.clear()
  engaged = false
  macAnswered = false
  acceptPatches = true
  installingWindow = false
  windowInstalled = false
  installedFrom = null
  rowBase = null
  loading = false
  readers.clear()
  inflightLoad = null
  status = "idle"
  detail = null
  hubUrl = ""
  loadGen += 1
  inflight.clear()
  acked.clear()
  listeners.clear()
  outboxTail = Promise.resolve()
  resetPhoneWindowCacheForTests()
}

engagePhoneWindow()
