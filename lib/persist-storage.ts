/**
 * lib/persist-storage.ts — Guarded localStorage adapter for Zustand persist
 *
 * Every persisted store writes through this adapter so a QuotaExceeded (or any
 * other setItem failure) cannot fail silently. Memory state is left as-is;
 * callers subscribe to persist status to show a visible error and an export nudge.
 * A failure is remembered **per vault** (`persistKeyFailed`): the next store to
 * save something else no longer clears the banner for a key that is still
 * unsaved, which is how a submitted day note looked filed and was not.
 *
 * `localStorage` origin quota is typically 5–10MB. Attachments no longer live
 * in the JSON blob (`lib/attachments.ts`); this guard is the backstop for the
 * remaining JSON and for restore.
 *
 * On `localhost` in Electron, missing or seed-sized keys wait on the hub
 * (`/api/persist`, ~800ms cap) so a reboot cannot leave the desktop shell stuck
 * on an empty Chromium profile while Chrome has the live vault. A *rich* local
 * snapshot returns immediately — waiting on the 2MB hub JSON froze Daily Habits
 * (blank grid, seed habits, then a late swap). Plan-text keys still wait: the
 * hub file can hold a newer stamped entry (a month write-up appended on disk)
 * that this profile has not copied yet, and the open log unions those entries
 * by id. Chrome always reads and writes its own localStorage (never imported
 * from the hub). Electron seeds *missing* keys from the hub on first boot, then
 * keeps this profile's own snapshot so a refresh cannot clobber completions,
 * deletes, or new day to-dos. A *rich* Electron vault also POSTs (hub shrink /
 * Inbox-resurrection guards); seed-sized Electron POSTs still skip. Plan-text
 * keys (`monthPlan-*`, …) are the exception on POST: an empty hub tombstone
 * re-seeded a blank Month Plan on refresh.
 *
 * Electron `userData` is pinned to Application Support/`cogs` (`electron/user-data-path.js`).
 * Do not let package.json `name` or `productName` choose a new empty profile.
 * Demo profile (`brain2-data-profile=demo`) skips the hub entirely so stock
 * fiction cannot POST into the Live persist file.
 *
 * Identical `setItem` payloads are no-ops (no localStorage write, no hub POST).
 * Outside tests, the JSON write is coalesced (~48ms) and flushed on
 * `pagehide` / when the tab is hidden, so a burst of edits stringifies once.
 * A richer hub snapshot rehydrates on idle, not on the first paint turn.
 * so a 3-second ingest poll cannot thrash the hub file. The hub itself also
 * refuses Tracking/Sleep/Lists/Habits snapshots that shrink to less than half
 * the stored records (`scripts/persist-api.mjs`). When a richer hub vault wins,
 * `pickPersistItem` still overlays this profile’s defined color / PCB / chrome
 * prefs so an older hub JSON (or a seed POST of defaults) cannot reset them.
 * Electron preload never replaces a present theme blob or PCB / LED pin from
 * the hub; `appearanceRev` > 0 blobs stamp those pins instead of reading them.
 * Tracking `dayNotes` / `untrackedNotes` overlay the same way — a richer hub
 * vault of painted intervals must not erase this profile's scratch pad. The
 * jot itself lives in `brain2-tracking-day-notes` (`lib/day-notes-persist.ts`),
 * with a `cogs-tracking-day-notes` alias that is copied, never deleted,
 * so a timegrid rewrite with empty `dayNotes` still has something to overlay.
 * Electron does not wait on the hub for that key once local has it — a larger
 * historical hub map used to replace today's jot (1 local day vs N hub days).
 * Late hub copies re-read localStorage (the user may have picked a plate or
 * hue during the wait) and `appearanceRev` keeps that pick over an older blob.
 * `setItem` refuses a theme/habits write that would roll a saved plate or hue
 * back to seed defaults (Zustand persist can stringify those before rehydrate).
 * It also refuses a habits write whose `contentRev` is older than the copy
 * already on disk, so a late rehydrate cannot put yesterday's titles and
 * completion values back over an edit that just landed.
 * The same seed write was clearing Telegram `allowedChats` and unpairing the
 * bot; a lower `allowlistRev` or an empty ingest seed is refused.
 * Identical `cogs-*` twins of a large `brain2-*` vault are dropped on boot and
 * on QuotaExceeded so Inbox clarifications and desktop hues can save again.
 * On a phone that has opened the vault window (`lib/phone-window.ts`), a vault
 * key lives in memory. It is not written to localStorage and it is not posted
 * with `postHub`. A save of a store the hub can patch is queued in the phone
 * outbox instead. Until that window is open, a phone still stores the small
 * task and time-grid copy and does not POST it.
 * A successful habits/theme write stamps LED / tube / PCB pins from the new
 * blob; it does not re-apply an old pin onto that blob (that was resetting
 * Percent LED tint to a previous purple on refresh).
 */
import { createHubFocusPull, createHubStampWatch, msUntilInputQuiet, untilInputQuiet, watchInput } from "@/lib/hub-stamp-watch"
import { emitAppendLogChange } from "@/lib/append-log"
import { createJSONStorage, type PersistStorage, type StateStorage } from "zustand/middleware"
import { overlayHabitCompletionsParsed, overlayIngestAllowlistParsed, pickPersistItem as pickVaultItem, presentPersistValue, shouldRejectAppearanceDowngradeParsed, shouldRejectContentDowngradeParsed, shouldRejectIngestDowngradeParsed, stampAppearancePinsParsed, unionPersistSnapshots, unionPersistSnapshotsParsed, vaultNeedsParsedGuards, vaultRecordCount, vaultRecordCountRoot } from "@/lib/vault-guard.js"
import { isPhoneWebStorage } from "@/lib/phone-device"
import { applyPhoneWindowWrite, isPhonePinKey, phoneWindowEngaged, readPhoneWindowItemWhenReady, removePhoneWindowItem } from "@/lib/phone-window"
import { freePhoneWebStorage, slimPhonePersistValue } from "@/lib/phone-storage"
import {
  ensureLegacyPersistCopied,
  isPlanTextStorageKey,
  persistKey,
  persistKeyAliases,
  readAliasedLocal,
  twinPersistKey,
  writeAliasedLocal,
  releaseDuplicateLegacyTwins,
  releaseCopiedUnprefixedKeys,
  releaseFriendPicLocalKeys,
  isDemoProfile,
  isQuotaExceededError,
} from "@/lib/storage-keys"

type JsonStorageOptions = {
  reviver?: (key: string, value: unknown) => unknown
  replacer?: (key: string, value: unknown) => unknown
}

export const LAST_PERSIST_OK_KEY = persistKey("last-persist-ok")

export type PersistStatus = {
  ok: boolean
  lastOkAt: string | null
  error: string | null
  quotaExceeded: boolean
}

const listeners = new Set<() => void>()

/**
 * Vaults whose last write failed. A failure used to be cleared by the *next*
 * successful write of any other key, so the banner blinked away while the day
 * note it was warning about stayed unsaved.
 */
const failedKeys = new Set<string>()

let status: PersistStatus = {
  ok: true,
  lastOkAt: readLastOkAt(),
  error: null,
  quotaExceeded: false,
}

function readLastOkAt(): string | null {
  if (typeof localStorage === "undefined") return null
  try {
    return readAliasedLocal(LAST_PERSIST_OK_KEY)
  } catch {
    return null
  }
}

function emit() {
  for (const listener of listeners) listener()
}

export { isQuotaExceededError }

export function persistErrorMessage(error: unknown): string {
  if (isQuotaExceededError(error)) {
    return "Storage is full. New edits are only in memory and will be lost on reload. Export a backup now."
  }
  return error instanceof Error ? error.message : "Could not save data."
}

export function getPersistStatus(): PersistStatus {
  return status
}

export function subscribePersistStatus(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function recordPersistSuccess(name?: string): void {
  const lastOkAt = new Date().toISOString()
  if (typeof localStorage !== "undefined") {
    try {
      writeAliasedLocal(LAST_PERSIST_OK_KEY, lastOkAt)
    } catch {
      // Tiny key may also fail when quota is already exhausted; keep memory.
    }
  }
  if (name) failedKeys.delete(persistKey(name))
  else failedKeys.clear()
  if (failedKeys.size > 0) {
    status = { ...status, lastOkAt }
    emit()
    return
  }
  status = { ok: true, lastOkAt, error: null, quotaExceeded: false }
  emit()
}

export function recordPersistFailure(error: unknown, name?: string): void {
  if (name) failedKeys.add(persistKey(name))
  status = {
    ok: false,
    lastOkAt: status.lastOkAt,
    error: persistErrorMessage(error),
    quotaExceeded: isQuotaExceededError(error),
  }
  emit()
}

/**
 * Hub keys the desktop shell could not copy in at launch because storage was
 * full (`electron/preload.js`). Those vaults run on an older local copy, so the
 * banner says so until each one saves again.
 */
export function recordHubSeedSkipped(names: string[]): void {
  if (names.length === 0) return
  for (const name of names) failedKeys.add(persistKey(name))
  status = {
    ok: false,
    lastOkAt: status.lastOkAt,
    error: `Storage is full, so ${names.length} saved ${names.length === 1 ? "store" : "stores"} did not load from the Mac copy at launch (${names.join(", ")}). Those screens show an older copy. Export a backup now.`,
    quotaExceeded: true,
  }
  emit()
}

/** True while this vault's last write failed. Another vault saving cannot clear it. */
export function persistKeyFailed(name: string): boolean {
  return failedKeys.has(persistKey(name))
}

/** Test helper — resets in-memory status without touching store payloads. */
export function resetPersistStatus(): void {
  failedKeys.clear()
  status = { ok: true, lastOkAt: readLastOkAt(), error: null, quotaExceeded: false }
  emit()
}

function hasLocalStorage(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage != null
  } catch {
    return false
  }
}

function inVitest(): boolean {
  return typeof process !== "undefined" && !!process.env.VITEST
}

function isElectronRenderer(): boolean {
  return typeof navigator !== "undefined" && /Electron/i.test(navigator.userAgent)
}

function hubEnabled(): boolean {
  if (inVitest()) return false
  if (isDemoProfile()) return false
  if (typeof window === "undefined") return false
  try {
    const { protocol, hostname } = window.location
    return protocol === "http:" && (hostname === "localhost" || hostname === "127.0.0.1")
  } catch {
    return false
  }
}

type HubSnapshot = { items?: Record<string, string> } | null

let hubPromise: Promise<HubSnapshot> | null = null

/** `?canon=1`: one key per vault, half the bytes. `hubItem` finds a `cogs-*` name through its `brain2-*` twin. */
function loadHub(): Promise<HubSnapshot> {
  if (!hubEnabled()) return Promise.resolve(null)
  if (!hubPromise) {
    hubPromise = fetch("/api/persist?canon=1")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
  }
  return hubPromise
}

/**
 * Electron may seed empty keys from the hub, but once this profile has its own
 * snapshot it must win — unless that snapshot is a seed wipe vs the hub.
 */
export function pickPersistItem(local: string | null, hubValue: unknown, name?: string): string | null {
  return pickVaultItem(local, hubValue, name)
}

function presentLocal(value: string | null): string | null {
  return presentPersistValue(value)
}

/** 15-item Lists/Habits seed vs a live vault. Richer local snapshots must not wait. */
export const PERSIST_SEED_MAX_RECORDS = 20

/** Do not block first paint if `/api/persist` is slow (Next compiling, 2MB parse). */
export const PERSIST_HUB_WAIT_MS = 800

/**
 * True when Electron should wait on the hub: missing key, or a seed-sized
 * snapshot that might be an empty profile wiping Chrome's vault.
 */
export function shouldAwaitPersistHub(name: string, local: string | null): boolean {
  if (presentLocal(local) == null) return true
  // One or two day-notes keys look "seed sized" vs the 20-record cutoff.
  // Waiting on the hub then let a larger historical map replace today's jot.
  if (typeof name === "string" && name.endsWith("tracking-day-notes")) return false
  // A month log appended to the hub file is invisible while this profile's
  // older copy is non-empty: plan keys are not record-counted, so they used
  // to return immediately and never union the new entry.
  if (isPlanTextStorageKey(name)) return true
  const count = vaultRecordCount(name, local)
  if (count == null) return false
  return count <= PERSIST_SEED_MAX_RECORDS
}

const persistRehydrators = new Map<string, () => void | Promise<void>>()

/** Stores register so a late hub copy can replace a seed without a full reload. */
export function registerPersistRehydrator(name: string, rehydrate: () => void | Promise<void>): void {
  for (const key of persistKeyAliases(name)) persistRehydrators.set(key, rehydrate)
}

/** Test helper — drop the cached hub GET. */
export function resetPersistHubCache(): void {
  hubPromise = null
}

function writeChosenLocal(name: string, local: string | null, chosen: string | null): string | null {
  const next = presentLocal(chosen)
  if (next == null) return presentLocal(typeof local === "string" ? local : null)
  if (next !== local) {
    try {
      writeAliasedLocal(name, next)
    } catch {
      /* copy is best-effort; still return hub value */
    }
  }
  return next
}

function readLocalItem(name: string): string | null {
  if (!hasLocalStorage()) return null
  ensureLegacyPersistCopied()
  return readAliasedLocal(name)
}

/**
 * Prefer whatever is on disk now over the snapshot captured at getItem start.
 * A PCB / LED pick during the hub wait must not be merged from stale JSON.
 */
export function choosePersistSnapshot(
  name: string,
  fallbackLocal: string | null,
  hubValue: unknown,
): string | null {
  const fresh = readLocalItem(name)
  const local = typeof fresh === "string" ? fresh : fallbackLocal
  return pickPersistItem(local, hubValue, name)
}

function hubItem(hub: HubSnapshot, name: string): unknown {
  if (!hub?.items) return undefined
  const twin = twinPersistKey(name)
  return hub.items[name] ?? (twin ? hub.items[twin] : undefined)
}

function applyHubItem(name: string, local: string | null, hub: HubSnapshot): string | null {
  const fresh = readLocalItem(name)
  const from = typeof fresh === "string" ? fresh : local
  return writeChosenLocal(name, from, choosePersistSnapshot(name, from, hubItem(hub, name)))
}

/**
 * The store kept working while the hub GET was in flight, so this profile is
 * ahead of both the snapshot we started from and the hub. Tracking blocks typed
 * during that window were painted over by the older hub copy and then
 * rehydrated out of the live store — the rows were gone from disk and screen.
 */
export function wroteWhileHubLoaded(fresh: string | null, local: string | null, painted: string | null): boolean {
  return presentLocal(fresh) != null && fresh !== local && fresh !== painted
}

function followHubAfterPaint(name: string, local: string | null, painted: string | null): void {
  // A present theme blob is the last plate / hues. Do not let a late hub GET
  // paint an older snapshot over a pick made during this session.
  if (typeof name === "string" && name.endsWith("theme-store") && presentLocal(readLocalItem(name))) {
    return
  }
  void loadHub().then((hub) => {
    const fresh = readLocalItem(name)
    if (wroteWhileHubLoaded(fresh, local, painted)) return
    const chosen = choosePersistSnapshot(name, fresh ?? local, hubItem(hub, name))
    if (typeof chosen !== "string") return
    if (chosen === painted && chosen === fresh) return
    writeChosenLocal(name, fresh ?? local, chosen)
    if (chosen === painted) return
    if (isPlanTextStorageKey(name)) emitAppendLogChange()
    const rehydrate = persistRehydrators.get(name) ?? persistRehydrators.get(persistKey(name))
    if (!rehydrate) return
    const run = () => {
      void rehydrate()
    }
    if (typeof requestIdleCallback === "function") requestIdleCallback(run)
    else setTimeout(run, 0)
  })
}

/**
 * Merge a hub snapshot into stores that are already running. A rich local copy
 * wins at load (`getItem`, and the sandboxed Electron preload keeps any present
 * local value), so rows another writer added later — the phone hub's iPhone
 * Texts and Calls — never reached the screen, and this profile's saves of the
 * older copy were refused by the vault guard. Same pick as a load
 * (`choosePersistSnapshot`), and the store's own `merge` keeps live edits.
 * `names` limits it to those keys; otherwise every store with a rehydrator.
 * Returns the keys that changed.
 */
export async function mergeHubIntoStores(hub: HubSnapshot, names?: string[], between?: () => Promise<void>): Promise<string[]> {
  if (!hub?.items) return []
  const keys = names ?? [...persistRehydrators.keys(), ...Object.keys(hub.items).filter(isPlanTextStorageKey)]
  const changed: string[] = []
  const ran = new Set<() => void | Promise<void>>()
  let planTextChanged = false
  for (const name of keys) {
    const planText = isPlanTextStorageKey(name)
    const rehydrate = persistRehydrators.get(name) ?? persistRehydrators.get(persistKey(name))
    if (!rehydrate && !planText) continue
    if (rehydrate && ran.has(rehydrate)) continue
    const hubValue = hubItem(hub, name)
    if (typeof hubValue !== "string") continue
    const local = readLocalItem(name)
    // Same bytes on both sides: nothing to merge. The full pick re-parses a 7 MB task vault several
    // times, and this runs on every window focus.
    if (hubValue === local) continue
    // Each pick below can hold the page for seconds. Let typed keys paint first, and re-read what they changed.
    if (between) await between()
    const now = between ? readLocalItem(name) : local
    if (hubValue === now) continue
    const chosen = choosePersistSnapshot(name, now, hubValue)
    if (typeof chosen !== "string" || chosen === now) continue
    writeChosenLocal(name, now, chosen)
    changed.push(name)
    if (planText) planTextChanged = true
    if (rehydrate) {
      ran.add(rehydrate)
      await rehydrate()
    }
  }
  // Plan logs are dynamic keys (`dayPlan-<date>`) with no store to rehydrate.
  if (planTextChanged) emitAppendLogChange()
  return changed
}

/** Re-read the hub (no cache) and merge it into running stores. */
async function pullHubIntoStores(names?: string[]): Promise<string[]> {
  if (!hubEnabled()) return []
  // Never mid-sentence: the GET parses 18 MB and the merge re-parses the task vault, all on the main thread.
  await untilInputQuiet()
  resetPersistHubCache()
  const hub = await loadHub()
  return mergeHubIntoStores(hub, names, untilInputQuiet)
}

export { createHubFocusPull, HUB_FOCUS_PULL_MS } from "@/lib/hub-stamp-watch"

let hubFollowInstalled = false

/** Pull the hub when the window comes back, so rows added meanwhile appear without a reload. */
function installHubFollow(): void {
  if (hubFollowInstalled || !hubEnabled() || typeof window === "undefined") return
  hubFollowInstalled = true
  watchInput()
  const onFocus = createHubFocusPull(() => pullHubIntoStores().catch(() => []))
  window.addEventListener("focus", onFocus)
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") onFocus()
  })
  // Launch: the preload and getItem both kept the local copy, so merge once now.
  setTimeout(onFocus, 2000)
  // A phone edit lands while this window stays focused: watch the hub stamp.
  const onStamp = createHubStampWatch(
    createHubFocusPull(() => pullHubIntoStores().catch(() => []), HUB_FOREIGN_PULL_MS),
    (source) => !isForeignHubWrite(source),
  )
  setInterval(() => {
    if (document.visibilityState !== "visible") return
    void fetch("/api/persist/health")
      .then((r) => (r.ok ? r.json() : null))
      .then(onStamp)
      .catch(() => {})
  }, HUB_STAMP_POLL_MS)
}

/** How often a visible window reads the hub's write stamp. */
export const HUB_STAMP_POLL_MS = 5_000

/** A pull reads the whole vault, so another device's writes pull at most this often. */
export const HUB_FOREIGN_PULL_MS = 30_000

/** The phone, the phone hub, and scripts write the hub too; this desktop's own saves do not need a pull. */
export function isForeignHubWrite(source: string | undefined | null): boolean {
  return typeof source === "string" && source !== "electron" && source !== "chrome"
}

/**
 * The hub refused this save (`skipped: "shrink"` from `upsertSharedPersistItem`),
 * so this copy is behind the vault. Merge the vault in; the store's next save
 * then carries both and goes through. "friend-pic" and "empty" are not refusals.
 */
export function hubRefusedSave(response: unknown): boolean {
  if (!response || typeof response !== "object") return false
  return (response as { skipped?: unknown }).skipped === "shrink"
}

const hubPostTimers = new Map<string, ReturnType<typeof setTimeout>>()

/**
 * A second renderer (the module popout) or a store that rehydrated from an
 * older snapshot can send a thinner vault than this profile's own disk copy.
 * The hub takes it — the drop is far under the shrink guard — and the next
 * launch reads it back, which is how a day of tracking disappeared. A snapshot
 * that has already lost rows against our own localStorage never leaves.
 */
export function staleAgainstLocalVault(name: string, value: string, local: string | null): boolean {
  if (typeof local !== "string" || !local || local === value) return false
  const next = vaultRecordCount(name, value)
  const prev = vaultRecordCount(name, local)
  return next != null && prev != null && next < prev
}

function postHub(name: string, value: string, knownCount: number | null = null) {
  // Chrome and a rich Electron profile both POST. Seed-sized Electron
  // snapshots still skip so an empty desktop shell cannot wipe the hub.
  if (!hubEnabled()) return
  if (isElectronRenderer() && !isPlanTextStorageKey(name)) {
    // `knownCount` is a lower bound from setItem (a union only adds rows), so
    // only a count above the seed size can skip the 8 MB re-parse.
    const count =
      knownCount != null && knownCount > PERSIST_SEED_MAX_RECORDS ? knownCount : vaultRecordCount(name, value)
    if (count != null && count <= PERSIST_SEED_MAX_RECORDS) return
  }
  if (!value) return
  for (const key of hubPostKeys(name)) {
    const prev = hubPostTimers.get(key)
    if (prev) clearTimeout(prev)
    hubPostTimers.set(
      key,
      setTimeout(() => {
        hubPostTimers.delete(key)
        // Re-read at send time: another window may have saved a richer vault
        // while this POST waited. Its own POST carries the full copy.
        if (staleAgainstLocalVault(name, value, readLocalItem(name))) return
        void postHubValue(key, value, isElectronRenderer() ? "electron" : "chrome")
          .then((r) => (r.ok ? r.json() : null))
          .then((body) => {
            if (hubRefusedSave(body)) void pullHubIntoStores([name]).catch(() => [])
          })
          .catch(() => {})
      }, 250),
    )
  }
}

/** Set once a hub answers a raw save with 400 (an older hub build): use the JSON body from then on. */
let hubRawPostRefused = false

/**
 * POST one vault to the hub. The value goes as the raw body with its name in
 * `X-Brain2-Persist-Name`, so the 8 MB string is not escaped into a JSON
 * envelope on the main thread (about 40–60 ms per task / time grid save).
 * A hub that predates the raw form answers 400, and the JSON body is sent.
 */
export async function postHubValue(key: string, value: string, source: string): Promise<Response> {
  const jsonPost = () =>
    fetch("/api/persist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: key, value, source }),
    })
  if (hubRawPostRefused) return jsonPost()
  let res: Response
  try {
    res = await fetch("/api/persist", {
      method: "POST",
      headers: {
        "Content-Type": "text/plain;charset=UTF-8",
        "X-Brain2-Persist-Name": encodeURIComponent(key),
        "X-Brain2-Persist-Source": source,
      },
      body: value,
    })
  } catch {
    // A hub whose CORS list lacks the new headers fails the preflight.
    hubRawPostRefused = true
    return jsonPost()
  }
  if (res.status !== 400) return res
  hubRawPostRefused = true
  return jsonPost()
}

/** Mirrors `persistAliases` in `scripts/persist-api.mjs`: the keys one hub POST writes. */
function hubFanOut(key: string): string[] {
  if (key.includes("friend-pic:")) return [key]
  if (key.startsWith("brain2-")) return [key, "cogs-" + key.slice(7)]
  if (key.startsWith("cogs-")) return ["brain2-" + key.slice(5), key]
  return [key]
}

/**
 * Keys to POST for one edit. The hub's `writeVaultItem` writes both the
 * `brain2-` and `cogs-` twin from a single POST, so a prefixed vault needs one
 * request, not one per alias. A bare plan-text key has no twin on the hub, so
 * it keeps its own POST beside the prefixed one.
 */
export function hubPostKeys(name: string): string[] {
  const covered = new Set<string>()
  const out: string[] = []
  for (const key of persistKeyAliases(name)) {
    if (covered.has(key)) continue
    out.push(key)
    for (const twin of hubFanOut(key)) covered.add(twin)
  }
  return out
}

function parseRoot(text: string): unknown {
  try {
    const parsed = JSON.parse(text)
    return parsed && typeof parsed === "object" ? parsed : null
  } catch {
    return null
  }
}

/**
 * Last string this tab wrote per union-only vault, with its record count.
 * When localStorage still holds exactly that string, the stored copy is ours,
 * so `setItem` can skip parsing it and unioning against it (see `setItem`).
 * Any other writer changes the string and sends the next save down the full path.
 */
const lastWritten = new Map<string, { str: string; count: number }>()

/** Reset the in-memory last-written cache (tests). */
export function resetPersistWriteCache(): void {
  lastWritten.clear()
}

/** Vaults whose only `setItem` guard is the union, so the skip loses nothing else. */
const SKIP_UNION_IDS = new Set(["cogs-timegrid-store", "cogs-task-storage", "cogs-planned-actions", "cogs-telegram-feed"])

/** Vaults with a downgrade guard that compares against the stored copy. */
const PREVIOUS_GUARD_IDS = new Set(["cogs-habits-store", "cogs-theme-store", "cogs-ingest-store"])

function vaultKind(name: string): string {
  return name.startsWith("brain2-demo-")
    ? "cogs-" + name.slice("brain2-demo-".length)
    : name.startsWith("brain2-")
      ? "cogs-" + name.slice(7)
      : name
}

/** StateStorage that never throws out of setItem — quota becomes persist status. */
export function cogsStateStorage(): StateStorage {
  return {
    getItem: (name) => {
      if (phoneWindowEngaged() && !isPhonePinKey(name)) return readPhoneWindowItemWhenReady(name)
      if (!hasLocalStorage()) return null
      installHubFollow()
      ensureLegacyPersistCopied()
      const local = presentLocal(readLocalItem(name))
      if (local != null && !(hubEnabled() && isElectronRenderer())) return local
      if (hubEnabled() && isElectronRenderer()) {
        if (!shouldAwaitPersistHub(name, local)) return local
        return Promise.race([
          loadHub().then((hub) => applyHubItem(name, local, hub)),
          new Promise<string | null>((resolve) => {
            setTimeout(() => resolve(local), PERSIST_HUB_WAIT_MS)
          }),
        ]).then((painted) => {
          followHubAfterPaint(name, local, painted)
          return painted
        })
      }
      return local
    },
    setItem: (name, value) => {
      if (phoneWindowEngaged() && !isPhonePinKey(name)) {
        try {
          if (applyPhoneWindowWrite(name, value) === "same") return
          const lastOkAt = new Date().toISOString()
          failedKeys.delete(persistKey(name))
          if (failedKeys.size > 0) status = { ...status, lastOkAt }
          else status = { ok: true, lastOkAt, error: null, quotaExceeded: false }
          emit()
        } catch (error) {
          recordPersistFailure(error, name)
        }
        return
      }
      if (!hasLocalStorage()) {
        recordPersistFailure(new Error("localStorage is not available"), name)
        return
      }
      try {
        let previous: string | null = null
        try {
          previous = readAliasedLocal(name)
        } catch {
          previous = null
        }
        // Same bytes already stored: every guard below would return "no change".
        if (previous === value) return
        // Parse the incoming blob (and the stored one) at most once. Vaults
        // without a JSON guard (Sleep, Metrics, ...) are never parsed.
        const parsedGuards = vaultNeedsParsedGuards(name)
        let valueObj: any = null
        let previousObj: any = null
        let previousParsed = false
        const readPreviousObj = () => {
          if (!previousParsed) {
            previousParsed = true
            previousObj = previous ? parseRoot(previous) : null
          }
          return previousObj
        }
        // The live store already knows its record count (`countHints`). When
        // it shows this write as the next step of our own last write, the
        // 8 MB task / time grid blob is never parsed again here.
        const hint = countHints.get(name)
        countHints.delete(name)
        const cachedWrite = lastWritten.get(name)
        const skipByHint =
          parsedGuards &&
          hint != null &&
          SKIP_UNION_IDS.has(vaultKind(name)) &&
          cachedWrite != null &&
          cachedWrite.str === previous &&
          hint >= cachedWrite.count
        if (parsedGuards && value && !skipByHint) valueObj = parseRoot(value)
        if (skipByHint) {
          // Same outcome as the `unchanged` branch below, without the parse.
        } else if (previous && value) {
          if (!parsedGuards) {
            // Plan-text vaults union as strings; everything else returns null.
            const united = unionPersistSnapshots(value, previous, name)
            if (typeof united === "string") value = united
          } else if (previous !== value) {
            const cached = lastWritten.get(name)
            const count = vaultRecordCountRoot(name, valueObj)
            // This tab wrote `previous` itself and nothing has touched the key
            // since, so this write is the next step of the same store state.
            // The union can only matter if rows went missing: skip it when the
            // record count did not drop.
            const unchanged =
              cached != null && cached.str === previous && count != null && count >= cached.count
            if (!unchanged || !SKIP_UNION_IDS.has(vaultKind(name))) {
              const united = unionPersistSnapshotsParsed(value, previous, valueObj, readPreviousObj(), name)
              if (typeof united === "string") value = united
              const habits = overlayHabitCompletionsParsed(value, previous, valueObj, readPreviousObj(), name)
              if (typeof habits === "string") value = habits
            }
          }
        }
        if (previous === value) {
          return
        }
        if (!value) {
          for (const key of persistKeyAliases(name)) {
            try {
              localStorage.removeItem(key)
            } catch {
              /* ignore */
            }
          }
          lastWritten.delete(name)
          recordPersistSuccess(name)
          return
        }
        if (parsedGuards && previous && PREVIOUS_GUARD_IDS.has(vaultKind(name))) {
          if (shouldRejectAppearanceDowngradeParsed(name, valueObj, readPreviousObj())) return
          if (shouldRejectContentDowngradeParsed(name, valueObj, readPreviousObj())) return
          if (shouldRejectIngestDowngradeParsed(name, valueObj, readPreviousObj())) return
          const kept = overlayIngestAllowlistParsed(value, previous, valueObj, readPreviousObj(), name)
          if (typeof kept === "string") value = kept
        }
        if (parsedGuards && valueObj) stampAppearancePinsParsed(valueObj, name)
        const phone = isPhoneWebStorage()
        if (phone) {
          const slim = slimPhonePersistValue(name, value)
          if (typeof slim === "string") value = slim
        }
        if (previous === value) {
          recordPersistSuccess(name)
          return
        }
        const writePhone = () => {
          try {
            writeAliasedLocal(name, value)
            return true
          } catch (error) {
            if (!isQuotaExceededError(error)) throw error
            return false
          }
        }
        if (!writePhone()) {
          releaseDuplicateLegacyTwins()
          releaseCopiedUnprefixedKeys()
          releaseFriendPicLocalKeys()
          if (phone) freePhoneWebStorage(name)
          if (!writePhone()) {
            if (phone) freePhoneWebStorage(name, { dropTimegrid: true })
            writeAliasedLocal(name, value)
          }
        }
        let knownCount: number | null = null
        if (parsedGuards && SKIP_UNION_IDS.has(vaultKind(name))) {
          const count = skipByHint ? hint : vaultRecordCountRoot(name, valueObj)
          if (count != null) lastWritten.set(name, { str: value, count })
          else lastWritten.delete(name)
          knownCount = count ?? null
        }
        recordPersistSuccess(name)
        if (!phone) postHub(name, value, knownCount)
      } catch (error) {
        lastWritten.delete(name)
        recordPersistFailure(error, name)
      }
    },
    removeItem: (name) => {
      if (phoneWindowEngaged() && !isPhonePinKey(name)) {
        removePhoneWindowItem(name)
        return
      }
      if (!hasLocalStorage()) return
      for (const key of persistKeyAliases(name)) {
        try {
          localStorage.removeItem(key)
        } catch {
          /* ignore */
        }
      }
    },
  }
}

/**
 * Drop-in replacement for Zustand `createJSONStorage(() => localStorage)`.
 * Catches stringify failures (huge state) as well as QuotaExceeded on setItem.
 */
const pendingPersistWrites = new Map<string, () => void>()
let persistFlushTimer: ReturnType<typeof setTimeout> | null = null

/** Write queued Zustand persist jobs now. Phone hub calls this before it snapshots the vault. */
export function flushScheduledPersist() {
  flushPersistWrites()
}

function flushPersistWrites() {
  if (persistFlushTimer) {
    clearTimeout(persistFlushTimer)
    persistFlushTimer = null
  }
  persistHeldSince = null
  const jobs = [...pendingPersistWrites.values()]
  pendingPersistWrites.clear()
  for (const job of jobs) job()
}

/**
 * A save costs 0.2–0.9 s on the main thread (vault stringify, guards, localStorage). Accepting a BIM card files
 * one line after another, and a save fired between them froze the message box mid-word (2026-12-05). So the timer
 * save waits for a pause in typing, as the hub pull does, but never holds a write past `PERSIST_MAX_HOLD_MS`.
 * Leaving the page (pagehide, hidden) and `flushScheduledPersist` still write at once.
 */
const PERSIST_INPUT_QUIET_MS = 1_200
const PERSIST_MAX_HOLD_MS = 10_000
let persistHeldSince: number | null = null

function flushPersistWhenQuiet() {
  persistFlushTimer = null
  const held = persistHeldSince ?? Date.now()
  const wait = msUntilInputQuiet(PERSIST_INPUT_QUIET_MS)
  if (wait > 0 && Date.now() - held < PERSIST_MAX_HOLD_MS) {
    persistFlushTimer = setTimeout(flushPersistWhenQuiet, Math.min(wait, held + PERSIST_MAX_HOLD_MS - Date.now()))
    return
  }
  // One store per task: held saves together took 3.6 s in one block; split, a key typed between them gets in.
  const next = pendingPersistWrites.entries().next()
  if (next.done) {
    persistHeldSince = null
    return
  }
  const [name, job] = next.value
  pendingPersistWrites.delete(name)
  job()
  if (pendingPersistWrites.size) persistFlushTimer = setTimeout(flushPersistWhenQuiet, 0)
  else persistHeldSince = null
}

/**
 * A save of the task vault or the time grid costs a few hundred ms on the
 * main thread (8 MB stringify, localStorage write, hub POST body). At 48 ms,
 * each short pause while typing or dragging paid that cost, which read as the
 * screen freezing. While one of those is queued, wait for a longer quiet gap.
 */
const BIG_VAULT_FLUSH_MS = 600
const PERSIST_FLUSH_MS = 48

/** Record counts taken from the live store object, read once by the next `setItem` of that key. */
const countHints = new Map<string, number>()

function schedulePersistWrite(name: string, run: () => void) {
  pendingPersistWrites.set(name, run)
  if (persistFlushTimer) clearTimeout(persistFlushTimer)
  let wait = PERSIST_FLUSH_MS
  for (const key of pendingPersistWrites.keys()) {
    if (SKIP_UNION_IDS.has(vaultKind(key))) wait = BIG_VAULT_FLUSH_MS
  }
  persistHeldSince ??= Date.now()
  persistFlushTimer = setTimeout(flushPersistWhenQuiet, wait)
}

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", flushPersistWrites)
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushPersistWrites()
  })
}

export function createCogsJSONStorage<S>(options?: JsonStorageOptions): PersistStorage<S> {
  const inner = createJSONStorage<S>(() => cogsStateStorage(), options)
  if (!inner) {
    return {
      getItem: () => null,
      setItem: () => {
        recordPersistFailure(new Error("localStorage is not available"))
      },
      removeItem: () => {},
    }
  }
  return {
    getItem: (name) => inner.getItem(name),
    setItem: (name, value) => {
      const run = () => {
        try {
          if (SKIP_UNION_IDS.has(vaultKind(name))) {
            const count = vaultRecordCountRoot(name, value)
            if (typeof count === "number") countHints.set(name, count)
            else countHints.delete(name)
          }
          return inner.setItem(name, value)
        } catch (error) {
          recordPersistFailure(error, name)
        }
      }
      if (process.env.NODE_ENV === "test") {
        run()
        return
      }
      schedulePersistWrite(name, run)
    },
    removeItem: (name) => inner.removeItem(name),
  }
}
