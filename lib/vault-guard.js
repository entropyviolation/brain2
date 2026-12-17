/**
 * lib/vault-guard.js — Prefer the richer snapshot; never let a seed wipe a vault
 *
 * Shared by Electron preload (CJS), the persist hub (`scripts/persist-api.mjs`),
 * and Zustand `persist-storage`. Counts records in the live stores and rejects
 * a write that would drop them below half — the 2026-09-21 empty `brain2`
 * profile was 15 lists items vs 2455 in Application Support/`cogs`.
 *
 * `VAULT_RECORD_FIELDS` names the rows each vault holds, and every vault in it
 * is shrink-protected. It used to be a hand-picked five, so the friend gallery,
 * Goals, Reviews, Modules, Metrics, and item types could be replaced by a thin
 * snapshot with no guard at all. Counting stops below `MIN_GUARDED_RECORDS`
 * so deleting 1 of 2 cards is not mistaken for a wipe.
 *
 * Color / desktop prefs are not record counts. A richer hub blob that still
 * lacks `percentLedTint` / tube hues / `pcbMode` must not clobber this
 * profile's defined values (and a hub POST of seed defaults must not either).
 * `appearanceRev` is bumped whenever the user picks a plate or hue: a later
 * hub GET must not roll those picks back to an older snapshot. Habit
 * `contentRev` is the same stamp for titles, details, and completions: a
 * same-sized older snapshot must not replace a newer vault, and a newer
 * edit must not lose to a seed wipe (the shrink guard still wins that case).
 * Hub POST merge
 * keeps an *incoming* blob whose `appearanceRev` is higher (Electron just
 * saved a plate) instead of painting the previous hub plate back onto it.
 * Pins (`brain2-habit-led-tint`, tube keys, `brain2-pcb-mode`) are stamped from a
 * successful persist write (`stampAppearancePins`) and applied only when
 * *reading* a seed hub snapshot (`applyAppearancePins`). A blob with
 * `appearanceRev` > 0 is the user's last pick — stamp pins from it instead of
 * painting a stale pin back over the plate / hues (Electron preload was
 * rewriting localStorage that way on every launch). Tracking `dayNotes` / `untrackedNotes`
 * and the dedicated `cogs-tracking-day-notes` map overlay a richer hub vault
 * of painted intervals. Once this profile has the dedicated notes key, that
 * map is the source of truth — a hub with more historical days must not
 * replace today's jot (key-count shrink does not apply). Missing local still
 * seeds from the hub.
 * Today's-friend dismissals (`dismissedAnimalIds` + `cogs-friend-dismissed`)
 * never shrink. Hub snapshots merge gallery cards **by id** and keep a local
 * name when the hub copy is blank. Pack names do not dismiss catalog species.
 *
 * Inbox clarifications are not record counts. A same-sized snapshot that
 * puts 20+ items back in Inbox is a stale phone/hub dump, not a richer vault.
 * Overlay keeps a local row that already left Inbox when the chosen blob
 * still has it in Inbox. Telegram Inbox / Plan rows are not record counts
 * either: a desktop vault push that never saw the phone-hub write must not
 * drop those ids. `unionPersistSnapshots` folds task rows, planned actions,
 * and plan-text append logs by id (newer stamp / clarification wins;
 * `removedTaskIds` is how a real Inbox delete stays deleted). A writer that
 * put the row back lists it in `restoredTaskIds` and omits it from
 * `removedTaskIds`; that one-shot hint drops the tombstone. A stale copy
 * that still has the row, and never lists the hint, does not.
 *
 * Ordinary one-row edits still pass. This does not follow package.json `name`
 * or the git folder name (the checkout is `brain2`, formerly `cogs copy`);
 * those are not the vault.
 * Message ingest stays out of the shrink set (its event log is trimmed), but
 * a pre-hydration seed must not clear `allowedChats`. See
 * `shouldRejectIngestDowngrade`.
 *
 * Message ingest is not shrink-protected (the event log is trimmed on
 * purpose). Pairing is separate: `allowlistRev` plus `revokedChatIds`
 * tombstones. A seed written before rehydrate (empty `allowedChats`, no
 * tombstones, no events) must not replace a paired chat. Equal generations
 * union chats; a tombstone removes one. A lower `allowlistRev` is stale.
 */
function parseJson(value) {
  try {
    const parsed = JSON.parse(value)
    return parsed && typeof parsed === "object" ? parsed : null
  } catch {
    return null
  }
}

function parseState(value) {
  const parsed = typeof value === "string" ? parseJson(value) : null
  if (!parsed) return null
  return parsed.state && typeof parsed.state === "object" && !Array.isArray(parsed.state)
    ? parsed.state
    : parsed
}

function isDemoProfile() {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem("brain2-data-profile") === "demo"
  } catch {
    return false
  }
}

function vaultId(name) {
  if (typeof name === "string" && name.startsWith("brain2-demo-")) return "cogs-" + name.slice("brain2-demo-".length)
  if (typeof name === "string" && name.startsWith("brain2-")) return "cogs-" + name.slice(7)
  return name
}

function pinAliases(key) {
  if (typeof key !== "string") return [key]
  if (key === "brain2-data-profile" || key === "brain2-demo-vault-ready") return [key]
  if (isDemoProfile()) {
    if (key.startsWith("brain2-demo-")) return [key]
    if (key.startsWith("brain2-")) return ["brain2-demo-" + key.slice(7)]
    if (key.startsWith("cogs-")) return ["brain2-demo-" + key.slice(5)]
    return ["brain2-demo-" + key]
  }
  if (key.startsWith("brain2-")) return [key, "cogs-" + key.slice(7)]
  if (key.startsWith("cogs-")) return ["brain2-" + key.slice(5), key]
  return [key]
}

function arrayLen(value) {
  return Array.isArray(value) ? value.length : null
}

function objectLen(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? Object.keys(value).length : null
}

/**
 * The user's content, per vault: arrays of rows and date-keyed maps. Losing
 * these is the damage this file exists to prevent, so every vault that holds
 * records is listed. Vaults that hold only prefs (theme, lists window, user
 * settings, screen-time, ingest, work session) are deliberately absent — a
 * pref legitimately empties (Deselect all), and `USER_PREF_KEYS` guards those.
 *
 * Add a store here when it starts holding rows. `vault-coverage.test.ts` fails
 * until every backup store is either listed or declared a pref-only vault, so
 * the next store cannot ship unguarded the way the friend gallery did.
 */
const VAULT_RECORD_FIELDS = {
  // Curated collections: the user deletes from these by hand, so a halving
  // needs `MIN_GUARDED_RECORDS` rows before it counts as a wipe.
  "cogs-task-storage": { arrays: ["tasks", "lists", "folders"] },
  "cogs-event-storage": { arrays: ["events"] },
  "cogs-planned-actions": { arrays: ["actions"] },
  "cogs-goals-store": { arrays: ["objectives", "goals"] },
  // What BIM knows about you (`lib/coach-bimby/me-store.ts`): notes you said or BIM learned; you delete them by hand.
  "cogs-coach-me": { arrays: ["notes"] },
  // The geniuses (`lib/geniuses/store.ts`): each genius, its talks, and the council minutes; you delete them by hand.
  "cogs-geniuses": { arrays: ["geniuses", "talks", "meetings"] },
  // Day Logs (`lib/day-log-bimby/store.ts`): one record per built day, and every amendment in the person's words.
  "cogs-day-logs": { arrays: ["logs", "amendments"] },
  // Week Logs (`lib/week-log-bimby/store.ts`): one record per built week, and every amendment in the person's words.
  "cogs-week-logs": { arrays: ["logs", "amendments"] },
  "cogs-habits-store": { arrays: ["tasks"], maps: ["weeklyData"] },
  "cogs-modules-store": { arrays: ["modules"] },
  "cogs-module-definitions": { arrays: ["definitions"] },
  // Uploaded `.html` files for `html` module views, keyed by doc id.
  "cogs-module-html": { maps: ["docs"] },
  // Downloaded package folders for `package-app` views, keyed by app id.
  "cogs-module-package-app": { maps: ["apps"] },
  "cogs-workflows-store": { arrays: ["workflows"] },
  "cogs-item-types-store": { arrays: ["types"] },
  "cogs-baby-animals-store": { arrays: ["photos", "friendHistory"] },
  // Pharmacy bottles, and what each source key took from them (`lib/pharmacy-store.ts`).
  "cogs-pharmacy": { arrays: ["items"], maps: ["ledger"] },
  // Append-only logs: these only accumulate, so *any* real drop is suspect.
  "cogs-timegrid-store": { arrays: ["entries"], maps: ["dayNotes", "untrackedNotes"], log: true },
  "cogs-tracking-day-notes": { log: true }, // counted as a bare date→note map above
  "cogs-sleep-store": { maps: ["nights"], log: true },
  // Day flags can be cleared, so this map is curated — not an append-only log.
  "cogs-cycle-marks": { maps: ["marks"] },
  "cogs-reviews-store": { arrays: ["reviews", "operationReviews"], log: true },
  "cogs-star-lord-store": { arrays: ["reports"], log: true },
  // Life Design: Good Time entries and life gauges. A person may delete a row.
  "cogs-life-design": { arrays: ["goodTime", "dashboards"] },
  // Reframe BIMBY: kept reframes. Cancel removes a row.
  "cogs-reframe-bimby": { arrays: ["reframes"] },
  "cogs-metrics-store": { arrays: ["datapoints"], log: true },
  "points-store": { arrays: ["pointsHistory"], log: true },
  "regret-store": { arrays: ["regretHistory"], log: true },
  // To Do sessions: `open` (drafts, parked, live) is curated; closed `history`
  // only accumulates, so the hub-write rule counts `logArrays` alone.
  "cogs-session-plans": { arrays: ["history", "open"], logArrays: ["history"] },
  // Affirmation recitations only accumulate (Undo drops one row).
  "cogs-affirmation-log": { arrays: ["recitations"], log: true },
  // Every text BIM received. Never edited down; the hub unions by id.
  "cogs-telegram-feed": { arrays: ["rows"], log: true },
  // Foods, stock, and plates. A person deletes these; a blank day is an edit.
  "cogs-kitchen": { arrays: ["foods", "recipes", "orders", "stock", "plates", "plan", "grocery", "pinnedIds"] },
  "cogs-kitchen-day-note": { maps: ["notes"] },
}

const SHRINK_PROTECTED = new Set(Object.keys(VAULT_RECORD_FIELDS))

/**
 * Below this, a halving of a *curated* vault is an ordinary edit (delete 1 of 2
 * friend cards), not a wipe. The guard would otherwise refuse the write *and*
 * hand the old copy back on the next read, resurrecting rows the user just
 * removed. A drop to *zero* is still refused from two rows up, and append-only
 * logs are guarded at any size — see `shouldRejectVaultShrink`.
 */
const MIN_GUARDED_RECORDS = 8

function minGuardedRecords(name) {
  const spec = VAULT_RECORD_FIELDS[name]
  return spec && spec.log ? 2 : MIN_GUARDED_RECORDS
}

/** Tracking, Sleep, Reviews, Metrics, Points, Regret: rows only accumulate. */
function isAppendOnlyVault(name) {
  const spec = VAULT_RECORD_FIELDS[vaultId(name)]
  return !!(spec && (spec.log || spec.logArrays))
}

/** Appearance keys that must survive a hub vault upgrade. */
const USER_PREF_KEYS = {
  "cogs-habits-store": ["percentLedTint", "gradeTubeColor", "outputGradeTubeColor"],
  "cogs-theme-store": ["colors", "chromeFace", "pcbMode"],
}

/** Dedicated appearance pins — never replaced from the hub once this profile has them. */
const APPEARANCE_PIN_IDS = new Set([
  "cogs-pcb-mode",
  "cogs-habit-led-tint",
  "cogs-habit-grade-tube",
  "cogs-habit-output-tube",
])

/**
 * Electron preload: a present theme blob or appearance pin is this profile's
 * last pick. Habits still merge (task counts), but the plate / hue pins and
 * the theme store must not be rewritten from a stale hub dump on launch.
 */
function shouldSkipHubAppearanceCopy(name, local) {
  if (typeof local !== "string" || !local) return false
  const id = vaultId(name)
  if (id === "cogs-theme-store") return true
  return APPEARANCE_PIN_IDS.has(id)
}

/** Known seed defaults — overlaying these would wipe a customized hub. */
const PREF_DEFAULTS = {
  percentLedTint: "#aacdb8",
  gradeTubeColor: "#508b51",
  outputGradeTubeColor: "#25366a",
  chromeFace: 50,
  pcbMode: "mint",
}

/** Earlier seed defaults. A device still holding one has not picked it. */
const PREF_OLD_DEFAULTS = {
  percentLedTint: ["#7d6bb8"],
}

function isPrefDefault(key, value) {
  const def = PREF_DEFAULTS[key]
  if (def === undefined) return false
  if (prefEqual(value, def)) return true
  return (PREF_OLD_DEFAULTS[key] || []).some((old) => prefEqual(value, old))
}

const DEFAULT_THEME_COLORS = {
  pointsAllTime: "#ca8a04",
  pointsToday: "#16a34a",
  pointsWeek: "#2563eb",
  pointsMonth: "#9333ea",
  habitBoolean: "#22c55e",
  habitGoal: "#3b82f6",
  habitText: "#a855f7",
  habitIncremental: "#06b6d4",
}

/** `.state` of a persist wrapper, or the object itself. Same rule as `parseState`. */
function stateOfRoot(root) {
  if (!root || typeof root !== "object") return null
  return root.state && typeof root.state === "object" && !Array.isArray(root.state) ? root.state : root
}

function vaultRecordCount(name, value) {
  if (typeof value !== "string") return null
  return vaultRecordCountRoot(name, parseJson(value))
}

/** `vaultRecordCount` for a blob that is already parsed (`root` is the JSON.parse result). */
function vaultRecordCountRoot(name, root) {
  name = vaultId(name)
  const state = stateOfRoot(root)
  if (!state) return null
  if (name === "cogs-timegrid-store") {
    const entries = arrayLen(state.entries) ?? 0
    const notes = objectLen(state.dayNotes) ?? 0
    const gaps = objectLen(state.untrackedNotes) ?? 0
    return entries + notes + gaps
  }
  if (name === "cogs-tracking-day-notes") {
    const parsed = root
    if (parsed.state && typeof parsed.state === "object" && !Array.isArray(parsed.state)) {
      return objectLen(parsed.state)
    }
    return objectLen(parsed)
  }
  const spec = VAULT_RECORD_FIELDS[name]
  if (!spec) return null
  let total = 0
  let counted = false
  for (const field of spec.arrays ?? []) {
    const n = arrayLen(state[field])
    if (n == null) continue
    total += n
    counted = true
  }
  for (const field of spec.maps ?? []) {
    const n = objectLen(state[field])
    if (n == null) continue
    total += n
    counted = true
  }
  return counted ? total : null
}

/**
 * Reject when incoming is thinner than half of what is already stored.
 * `<= prev * 0.5` so a 15-habit seed cannot replace a 30-habit vault.
 */
function isActiveInboxTask(task) {
  if (!task || typeof task !== "object" || task.completed) return false
  return task.stage === "inbox" || task.category === "inbox"
}

function inboxRecordCount(name, value) {
  if (typeof value !== "string") return null
  return inboxRecordCountRoot(name, parseJson(value))
}

function inboxRecordCountRoot(name, root) {
  if (vaultId(name) !== "cogs-task-storage") return null
  const state = stateOfRoot(root)
  if (!state || !Array.isArray(state.tasks)) return null
  let n = 0
  for (let i = 0; i < state.tasks.length; i++) {
    if (isActiveInboxTask(state.tasks[i])) n++
  }
  return n
}

/** Inbox grew a lot without that many new rows — stale dump, not new captures. */
function shouldRejectInboxResurrection(name, incoming, existing) {
  if (vaultId(name) !== "cogs-task-storage") return false
  if (typeof existing !== "string" || typeof incoming !== "string") return false
  return shouldRejectInboxResurrectionRoot(name, parseJson(incoming), parseJson(existing))
}

function shouldRejectInboxResurrectionRoot(name, incomingRoot, existingRoot) {
  if (vaultId(name) !== "cogs-task-storage") return false
  const nextInbox = inboxRecordCountRoot(name, incomingRoot)
  const prevInbox = inboxRecordCountRoot(name, existingRoot)
  if (nextInbox == null || prevInbox == null) return false
  const inboxDelta = nextInbox - prevInbox
  if (inboxDelta < 20) return false
  const next = vaultRecordCountRoot(name, incomingRoot)
  const prev = vaultRecordCountRoot(name, existingRoot)
  if (next == null || prev == null) return false
  const extraTasks = next - prev
  return inboxDelta > extraTasks + 5
}

function shouldRejectVaultShrink(name, incoming, existing) {
  name = vaultId(name)
  if (typeof existing !== "string" || typeof incoming !== "string") return false
  if (name !== "cogs-task-storage" && !SHRINK_PROTECTED.has(name)) return false
  return shouldRejectVaultShrinkRoot(name, parseJson(incoming), parseJson(existing), incoming.length, existing.length)
}

/** `shouldRejectVaultShrink` on parsed blobs. The lengths feed the byte-size backstop. */
function shouldRejectVaultShrinkRoot(name, incomingRoot, existingRoot, incomingLen, existingLen) {
  name = vaultId(name)
  if (shouldRejectInboxResurrectionRoot(name, incomingRoot, existingRoot)) return true
  if (!SHRINK_PROTECTED.has(name)) return false
  const next = vaultRecordCountRoot(name, incomingRoot)
  let prev = vaultRecordCountRoot(name, existingRoot)
  if (next == null || prev == null || prev === 0) return false
  // Instagram account copies are not records: a write that folded them is not a shrink.
  const copies = name === "cogs-task-storage" ? instagramCopyCountRoot(existingRoot) : 0
  if (copies > 0) {
    prev -= copies
    return prev >= minGuardedRecords(name) && next < prev && next <= prev * 0.5
  }
  // Nothing at all, over something: a seed profile or a dropped parse, never an
  // edit. Emptying a single-row vault by hand still goes through.
  if (next === 0 && prev >= 2) return true
  if (prev < minGuardedRecords(name)) return false
  if (next < prev && next <= prev * 0.5) return true
  // Byte-size backstop if JSON counts are missing but the blob is clearly a wipe.
  if (existingLen > 200000 && incomingLen <= existingLen * 0.5) return true
  return false
}

/**
 * Hub-write rule for append-only logs: the shared file only grows. A launch
 * POST of 173 tracking rows over 216 is 80% — nowhere near the shrink guard —
 * and the next profile to seed from the file inherits the loss.
 *
 * Deliberately *not* used when reading: a profile that deleted a block is
 * ahead, and handing it the fuller hub copy would put the block back every
 * launch. The app deletes freely; the shared file keeps the superset.
 */
function generatedBatch(entry) {
  const stamp = entry && entry.generatedBy
  if (!stamp || typeof stamp !== "object") return null
  if (typeof stamp.kind !== "string" || typeof stamp.id !== "string") return null
  return stamp.kind + "\0" + stamp.id
}

/** `older` first, `newer` last: at the 4000-id cap the oldest ids drop. */
function unionEntryIds(older, newer) {
  const a = older
  const b = newer
  const out = []
  const seen = new Set()
  for (const id of [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])]) {
    if (typeof id !== "string" || seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  return out.length > 4000 ? out.slice(out.length - 4000) : out
}

/**
 * A hand-painted block is protected. A generated row (Screen Time, sleep) may
 * disappear only when the incoming snapshot refreshed that same batch — the
 * sync owns those ids. Anything else missing is a stale window, not an edit,
 * and the hub must refuse it. Count is the wrong test: a Screen Time replace
 * drops ids while a new manual block is in the same payload, the count falls
 * by one, and refusing the payload throws the block away.
 */
function timegridLosesProtectedEntry(incoming, existing) {
  const next = parseState(incoming)
  const prev = parseState(existing)
  if (!next || !prev || !Array.isArray(prev.entries)) return false
  const incEntries = Array.isArray(next.entries) ? next.entries : []
  const removed = new Set(Array.isArray(next.removedEntryIds) ? next.removedEntryIds : [])
  const refreshed = new Set()
  const incIds = new Set()
  for (let i = 0; i < incEntries.length; i++) {
    const entry = incEntries[i]
    if (!entry || typeof entry.id !== "string") continue
    incIds.add(entry.id)
    const batch = generatedBatch(entry)
    if (batch) refreshed.add(batch)
  }
  for (let i = 0; i < prev.entries.length; i++) {
    const entry = prev.entries[i]
    if (!entry || typeof entry.id !== "string") continue
    if (incIds.has(entry.id) || removed.has(entry.id)) continue
    const batch = generatedBatch(entry)
    if (batch && refreshed.has(batch)) continue
    return true
  }
  return false
}

function shouldRejectHubLogShrink(name, incoming, existing) {
  if (!isAppendOnlyVault(name)) return false
  if (typeof existing !== "string" || typeof incoming !== "string") return false
  if (vaultId(name) === "cogs-timegrid-store") return timegridLosesProtectedEntry(incoming, existing)
  const spec = VAULT_RECORD_FIELDS[vaultId(name)]
  const only = spec && spec.logArrays ? spec.logArrays : null
  const next = only ? logArrayCount(incoming, only) : vaultRecordCount(name, incoming)
  const prev = only ? logArrayCount(existing, only) : vaultRecordCount(name, existing)
  if (next == null || prev == null) return false
  return next < prev
}

/** Rows in just the append-only arrays of a vault that also has curated ones. */
function logArrayCount(value, fields) {
  const state = parseState(value)
  if (!state || typeof state !== "object") return null
  let total = 0
  let counted = false
  for (const field of fields) {
    if (!Array.isArray(state[field])) continue
    total += state[field].length
    counted = true
  }
  return counted ? total : null
}

function cellStamp(cell) {
  const n = cell && cell.updatedAt
  return typeof n === "number" && Number.isFinite(n) ? n : 0
}

/** Keep every completion either side holds. The newer stamp wins a conflict. */
function mergeCompletionMaps(incomingMap, existingMap, incomingRev, existingRev) {
  const inc = incomingMap && typeof incomingMap === "object" && !Array.isArray(incomingMap) ? incomingMap : {}
  const ex = existingMap && typeof existingMap === "object" && !Array.isArray(existingMap) ? existingMap : {}
  const out = { ...ex }
  for (const bucketKey of Object.keys(inc)) {
    const cells = inc[bucketKey]
    if (!cells || typeof cells !== "object" || Array.isArray(cells)) continue
    const prevBucket = out[bucketKey] && typeof out[bucketKey] === "object" ? { ...out[bucketKey] } : {}
    for (const taskId of Object.keys(cells)) {
      const incomingCell = cells[taskId]
      const existingCell = prevBucket[taskId]
      if (!existingCell) {
        prevBucket[taskId] = incomingCell
        continue
      }
      const incAt = cellStamp(incomingCell)
      const exAt = cellStamp(existingCell)
      if (incAt !== exAt) prevBucket[taskId] = incAt > exAt ? incomingCell : existingCell
      else if (incAt === 0 && existingRev > incomingRev) prevBucket[taskId] = existingCell
      else prevBucket[taskId] = incomingCell
    }
    out[bucketKey] = prevBucket
  }
  return out
}

/**
 * Copy completion cells onto `chosen` from `other`. Titles stay with `chosen`
 * (contentRev already picked that snapshot). A cell the winner lacks is kept,
 * and a newer `updatedAt` beats a gem-stamp that bumped the snapshot rev
 * without touching the checklist.
 */
function overlayHabitCompletions(chosen, other, name) {
  if (vaultId(name) !== "cogs-habits-store") return chosen
  if (typeof chosen !== "string" || typeof other !== "string" || chosen === other) return chosen
  return overlayHabitCompletionsParsed(chosen, other, parseJson(chosen), parseJson(other), name)
}

/** `overlayHabitCompletions` for parsed blobs. `chosenObj` is mutated; `otherObj` is only read. */
function overlayHabitCompletionsParsed(chosen, other, chosenObj, otherObj, name) {
  if (vaultId(name) !== "cogs-habits-store") return chosen
  if (typeof chosen !== "string" || typeof other !== "string" || chosen === other) return chosen
  if (!chosenObj || !otherObj) return chosen
  const chosenWrapped = chosenObj.state && typeof chosenObj.state === "object" && !Array.isArray(chosenObj.state)
  const otherWrapped = otherObj.state && typeof otherObj.state === "object" && !Array.isArray(otherObj.state)
  const chosenState = chosenWrapped ? chosenObj.state : chosenObj
  const otherState = otherWrapped ? otherObj.state : otherObj
  const chosenRev = contentRevOf(chosenState)
  const otherRev = contentRevOf(otherState)
  chosenState.weeklyData = mergeCompletionMaps(otherState.weeklyData, chosenState.weeklyData, otherRev, chosenRev)
  chosenState.weeklyHabitData = mergeCompletionMaps(
    otherState.weeklyHabitData,
    chosenState.weeklyHabitData,
    otherRev,
    chosenRev,
  )
  chosenState.monthlyHabitData = mergeCompletionMaps(
    otherState.monthlyHabitData,
    chosenState.monthlyHabitData,
    otherRev,
    chosenRev,
  )
  try {
    return JSON.stringify(chosenObj)
  } catch {
    return chosen
  }
}

/**
 * GPS pins stay on the location grid. They must not fill the 200-row ingest
 * log. Keep errors and unpaired refusals. Mirror `isGpsTrackingLogEvent`
 * in lib/ingest/gps-log.ts.
 */
function isGpsTrackingLogEvent(event) {
  if (!event || event.kind !== "gps") return false
  if (event.status === "error" || event.status === "clarify") return false
  if (event.summary === "Unpaired sender") return false
  return true
}

function unionIngestEvents(incoming, existing) {
  const byId = new Map()
  const rows = [...(Array.isArray(existing) ? existing : []), ...(Array.isArray(incoming) ? incoming : [])]
  for (let i = 0; i < rows.length; i++) {
    const event = rows[i]
    if (!event || typeof event.id !== "string") continue
    if (isGpsTrackingLogEvent(event)) continue
    byId.set(event.id, event)
  }
  return [...byId.values()]
    .sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")))
    .slice(0, 200)
}

/** Union by id; a row keeps an outcome either side learned. No cap beyond the store's own. */
function unionTelegramFeedRows(incoming, existing) {
  const byId = new Map()
  const rows = [...(Array.isArray(existing) ? existing : []), ...(Array.isArray(incoming) ? incoming : [])]
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    if (!row || typeof row.id !== "string") continue
    const held = byId.get(row.id)
    if (!held) byId.set(row.id, row)
    else byId.set(row.id, { ...held, ...row, outcome: row.outcome || held.outcome })
  }
  return [...byId.values()].sort((a, b) => String(a.at || "").localeCompare(String(b.at || "")))
}

function isPlanTextVault(name) {
  if (typeof name !== "string") return false
  let bare = name
  if (bare.indexOf("brain2-demo-") === 0) bare = bare.slice("brain2-demo-".length)
  else if (bare.indexOf("brain2-") === 0) bare = bare.slice(7)
  else if (bare.indexOf("cogs-") === 0) bare = bare.slice(5)
  return /^(day|week|month)Plan-/.test(bare)
}

function rowStamp(row) {
  if (!row || typeof row !== "object") return 0
  const c = row.createdAt
  if (typeof c === "number" && Number.isFinite(c)) return c
  if (typeof c === "string") {
    const t = Date.parse(c)
    return Number.isFinite(t) ? t : 0
  }
  if (c instanceof Date) {
    const t = c.getTime()
    return Number.isFinite(t) ? t : 0
  }
  return 0
}

function rowEditStamp(row) {
  if (!row || typeof row !== "object") return 0
  const m = row.modifiedAt
  if (typeof m === "number" && Number.isFinite(m)) return m
  if (typeof m === "string") {
    const t = Date.parse(m)
    return Number.isFinite(t) ? t : 0
  }
  if (m instanceof Date) {
    const t = m.getTime()
    return Number.isFinite(t) ? t : 0
  }
  return 0
}

function preferTaskRow(incoming, existing) {
  // A row that already left Inbox beats a stale dump that still has it there.
  if (isActiveInboxTask(incoming) && !isActiveInboxTask(existing)) return existing
  if (isActiveInboxTask(existing) && !isActiveInboxTask(incoming)) return incoming
  // A later edit wins, including a link the person accepted off. An unstamped copy
  // does not put that link back. Created-at still breaks a tie when neither was edited.
  const incEdit = rowEditStamp(incoming)
  const exEdit = rowEditStamp(existing)
  if (incEdit !== exEdit) return incEdit > exEdit ? incoming : existing
  const incAt = rowStamp(incoming)
  const exAt = rowStamp(existing)
  if (incAt !== exAt) return incAt > exAt ? incoming : existing
  return incoming
}

/** Keep every id either side holds. `prefer(incoming, existing)` resolves a clash.
 * Order follows `incoming`, then ids only `existing` has — so a read that already
 * picked the richer local snapshot does not reshuffle into hub order.
 */
function penStamp(pen) {
  const edited = pen && typeof pen.editedAt === "number" ? pen.editedAt : 0
  const used = pen && typeof pen.lastUsedAt === "number" ? pen.lastUsedAt : 0
  return edited > used ? edited : used
}

/** Newer edit or stroke wins. A stale copy must not paint an old color back. */
function preferPen(incoming, existing) {
  if (penStamp(existing) > penStamp(incoming)) {
    return { ...incoming, ...existing, id: incoming.id }
  }
  return { ...existing, ...incoming, id: incoming.id }
}

/**
 * Pens live on the scope, entries live beside it. Unioning only entries kept a
 * painted block and threw away the new pen, so the grid went blank and the
 * footer showed a nameless color. Keep every pen either side still has.
 */
function unionScopeList(incoming, existing) {
  const inc = Array.isArray(incoming) ? incoming : []
  const ex = Array.isArray(existing) ? existing : []
  const exById = new Map()
  for (let i = 0; i < ex.length; i++) {
    const scope = ex[i]
    if (scope && typeof scope.id === "string") exById.set(scope.id, scope)
  }
  const seen = new Set()
  const out = []
  for (let i = 0; i < inc.length; i++) {
    const scope = inc[i]
    if (!scope || typeof scope.id !== "string" || seen.has(scope.id)) continue
    seen.add(scope.id)
    const prev = exById.get(scope.id)
    if (!prev) {
      out.push(scope)
      continue
    }
    out.push({
      ...prev,
      ...scope,
      pens: unionRowsById(scope.pens, prev.pens, preferPen),
    })
  }
  for (let i = 0; i < ex.length; i++) {
    const scope = ex[i]
    if (!scope || typeof scope.id !== "string" || seen.has(scope.id)) continue
    seen.add(scope.id)
    out.push(scope)
  }
  return out
}

/**
 * Plain-JS twin of `mergeDuplicateInstagramAccounts` (`lib/instagram-lists.ts`).
 * One Instagram username is one item. Rows that carry the same `ig-username`
 * (or `ig-profile`) and are ours (typed `instagram-account`, an `ig-` id, or on
 * an Instagram list) fold into the oldest: lists and tags unioned, newer
 * attributes win, links re-aimed. Survivors are typed `instagram-account`.
 */
function igUsernameOfRow(task) {
  const attrs = task && task.attributes
  if (!attrs || typeof attrs !== "object") return ""
  for (const key of ["ig-username", "ig-profile"]) {
    const raw = attrs[key]
    if (typeof raw !== "string" || !raw.trim()) continue
    const name = raw
      .trim()
      .replace(/^(www\.)?instagram\.com\//i, "")
      .replace(/^@+/, "")
      .replace(/^https?:\/\/(www\.)?instagram\.com\//i, "")
      .replace(/\/.*$/, "")
      .toLowerCase()
    if (name) return name
  }
  return ""
}

function igListIdsOf(lists) {
  const ids = new Set()
  if (!Array.isArray(lists)) return ids
  for (const l of lists) {
    if (l && typeof l.id === "string" && (l.instagramFollowingList || l.instagramFollowersList || l.instagramAnalysisList)) {
      ids.add(l.id)
    }
  }
  return ids
}

function igAccountGroups(tasks, lists) {
  const igLists = igListIdsOf(lists)
  const groups = new Map()
  if (!Array.isArray(tasks)) return groups
  for (const task of tasks) {
    if (!task || typeof task.id !== "string") continue
    const name = igUsernameOfRow(task)
    if (!name) continue
    const ours =
      task.type === "instagram-account" ||
      task.id.startsWith("ig-") ||
      (Array.isArray(task.lists) && task.lists.some((id) => igLists.has(id)))
    if (!ours) continue
    const group = groups.get(name)
    if (group) group.push(task)
    else groups.set(name, [task])
  }
  return groups
}

function foldInstagramAccountCopies(tasks, lists) {
  const groups = igAccountGroups(tasks, lists)
  const replace = new Map()
  const gone = new Map()
  for (const group of groups.values()) {
    if (group.length < 2) continue
    const ordered = [...group].sort(
      (a, b) => +new Date(a.createdAt) - +new Date(b.createdAt) || (a.id < b.id ? -1 : 1),
    )
    const keep = ordered[0]
    const lists = [...new Set(ordered.flatMap((t) => (Array.isArray(t.lists) ? t.lists : [])))]
    const tags = [...new Set(ordered.flatMap((t) => (Array.isArray(t.tags) ? t.tags : [])))]
    const attributes = Object.assign({}, ...ordered.map((t) => t.attributes || {}))
    const type = !keep.type || keep.type === "item" ? "instagram-account" : keep.type
    replace.set(keep.id, { ...keep, lists, tags, attributes, type })
    for (let i = 1; i < ordered.length; i++) gone.set(ordered[i].id, keep.id)
  }
  if (gone.size === 0) return { tasks, folded: 0 }
  const out = []
  for (const task of tasks) {
    if (!task || gone.has(task.id)) continue
    const row = replace.get(task.id) || task
    out.push(
      Array.isArray(row.links) && row.links.some((l) => l && gone.has(l.targetId))
        ? { ...row, links: row.links.map((l) => (l && gone.has(l.targetId) ? { ...l, targetId: gone.get(l.targetId) } : l)) }
        : row,
    )
  }
  return { tasks: out, folded: gone.size }
}

/** How many task rows are extra copies of an Instagram account (0 when none). */
function instagramCopyCountRoot(root) {
  const state = root && root.state && typeof root.state === "object" ? root.state : root
  if (!state || !Array.isArray(state.tasks)) return 0
  let copies = 0
  for (const group of igAccountGroups(state.tasks, state.lists).values()) copies += group.length - 1
  return copies
}

function unionRowsById(incoming, existing, prefer) {
  const byId = new Map()
  const ex = Array.isArray(existing) ? existing : []
  const inc = Array.isArray(incoming) ? incoming : []
  for (let i = 0; i < ex.length; i++) {
    const row = ex[i]
    if (row && typeof row.id === "string") byId.set(row.id, row)
  }
  for (let i = 0; i < inc.length; i++) {
    const row = inc[i]
    if (!row || typeof row.id !== "string") continue
    const prev = byId.get(row.id)
    byId.set(row.id, prev ? prefer(row, prev) : row)
  }
  const out = []
  const seen = new Set()
  for (let i = 0; i < inc.length; i++) {
    const row = inc[i]
    if (!row || typeof row.id !== "string" || seen.has(row.id)) continue
    const kept = byId.get(row.id)
    if (!kept) continue
    seen.add(row.id)
    out.push(kept)
  }
  for (let i = 0; i < ex.length; i++) {
    const row = ex[i]
    if (!row || typeof row.id !== "string" || seen.has(row.id)) continue
    const kept = byId.get(row.id)
    if (!kept) continue
    seen.add(row.id)
    out.push(kept)
  }
  return out
}

function readPlanLog(raw) {
  const parsed = parseJson(raw)
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && parsed.v === 1 && Array.isArray(parsed.entries)) {
    return {
      entries: parsed.entries.filter(
        (entry) => entry && typeof entry.id === "string" && typeof entry.text === "string",
      ),
      draft: typeof parsed.draft === "string" ? parsed.draft : "",
    }
  }
  if (Array.isArray(parsed)) {
    return {
      entries: parsed.filter((entry) => entry && typeof entry.id === "string" && typeof entry.text === "string"),
      draft: "",
    }
  }
  if (typeof raw === "string" && raw) {
    return { entries: [{ id: "legacy", createdAt: null, text: raw }], draft: "" }
  }
  return { entries: [], draft: "" }
}

function planDraftTrim(draft) {
  return typeof draft === "string" ? draft.replace(/^\s+/, "").replace(/\s+$/, "") : ""
}

function formatPlanStampJs(iso, now) {
  if (!iso) return "earlier"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return "earlier"
  const sameYear = d.getFullYear() === now.getFullYear()
  const datePart = sameYear
    ? `${d.getMonth() + 1}/${d.getDate()}`
    : `${d.getMonth() + 1}/${d.getDate()}/${String(d.getFullYear()).slice(-2)}`
  const h = d.getHours()
  const mins = d.getMinutes()
  const h12 = h % 12 || 12
  const ampm = h < 12 ? "am" : "pm"
  const timePart = mins === 0 ? `${h12}${ampm}` : `${h12}:${String(mins).padStart(2, "0")}${ampm}`
  return `${datePart} ${timePart}`
}

function formatPlanEntryJs(entry, now) {
  const stamp = formatPlanStampJs(entry && entry.createdAt, now)
  const suffix =
    entry && entry.stampSuffix && String(entry.stampSuffix).trim() ? ` ${String(entry.stampSuffix).trim()}` : ""
  const body = entry && typeof entry.text === "string" ? entry.text.replace(/\s+$/, "") : ""
  const lines = body.split("\n")
  return [`${stamp}${suffix} - ${lines[0] || ""}`, ...lines.slice(1)].join("\n")
}

function formatPlanLogJs(entries, mode, now) {
  const ordered = entries.slice().sort((a, b) => {
    if (!a || !b) return 0
    if (a.createdAt === b.createdAt) return 0
    if (!a.createdAt) return 1
    if (!b.createdAt) return -1
    return b.createdAt.localeCompare(a.createdAt)
  })
  const slice = mode === "latest" ? ordered.slice(0, 1) : ordered
  return slice.map((entry) => formatPlanEntryJs(entry, now)).join("\n\n")
}

/** True when the composer text is only a paragraph, or the stamped list of paragraphs, already in the log. */
function planDraftIsSubmitted(draft, entries) {
  const trimmed = planDraftTrim(draft)
  if (!trimmed) return false
  const now = new Date()
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]
    if (!entry) continue
    if (entry.text === trimmed || formatPlanEntryJs(entry, now) === trimmed) return true
  }
  if (!entries.length) return false
  return formatPlanLogJs(entries, "all", now) === trimmed || formatPlanLogJs(entries, "latest", now) === trimmed
}

function incomingHasEveryEntry(incomingEntries, existingEntries) {
  const ids = new Set()
  for (let i = 0; i < incomingEntries.length; i++) {
    const entry = incomingEntries[i]
    if (entry && typeof entry.id === "string") ids.add(entry.id)
  }
  for (let i = 0; i < existingEntries.length; i++) {
    const entry = existingEntries[i]
    if (!entry || typeof entry.id !== "string") continue
    if (!ids.has(entry.id)) return false
  }
  return true
}

function unionPlanTextSnapshots(incoming, existing) {
  const inc = readPlanLog(incoming)
  const ex = readPlanLog(existing)
  const entries = unionRowsById(inc.entries, ex.entries, (row) => row)
  // Submit writes the new entry and omits `draft`. Keeping the previous draft
  // put that same paragraph back in the composer. A forward write that cleared
  // the draft wins. A stale copy must not resurrect text that is already an entry.
  let draft = !inc.draft && incomingHasEveryEntry(inc.entries, ex.entries) ? "" : inc.draft || ex.draft
  if (planDraftIsSubmitted(draft, entries)) draft = ""
  const out = { v: 1, entries }
  if (draft) out.draft = draft
  try {
    return JSON.stringify(out)
  } catch {
    return null
  }
}

/**
 * Fold two snapshots of the same vault so a stale writer cannot drop rows the
 * other one added. `incoming` wins an edit of a row both sides have, except
 * where a habit cell carries a newer `updatedAt`, or a Lists row already left
 * Inbox. Returns null when this vault is not unioned (the caller keeps its
 * old pick).
 */
function unionPersistSnapshots(incoming, existing, name) {
  if (typeof incoming !== "string" || typeof existing !== "string" || incoming === existing) return null
  if (isPlanTextVault(name)) return unionPlanTextSnapshots(incoming, existing)
  if (!isUnionedVaultId(vaultId(name))) return null
  return unionPersistSnapshotsParsed(incoming, existing, parseJson(incoming), parseJson(existing), name)
}

function isUnionedVaultId(id) {
  return (
    id === "cogs-timegrid-store" ||
    id === "cogs-ingest-store" ||
    id === "cogs-telegram-feed" ||
    id === "cogs-task-storage" ||
    id === "cogs-planned-actions" ||
    id === "cogs-bim-quick-keys"
  )
}

/** Quick key rows from two copies, one per id: the later `at` wins, ties keep `incoming`. Order: incoming, then new ones. */
function unionQuickKeys(incoming, existing) {
  const inc = Array.isArray(incoming) ? incoming : []
  const ex = Array.isArray(existing) ? existing : []
  const byId = new Map()
  const order = []
  for (const row of [...inc, ...ex]) {
    if (!row || typeof row.id !== "string") continue
    const had = byId.get(row.id)
    if (!had) {
      byId.set(row.id, row)
      order.push(row.id)
    } else if (String(row.at || "") > String(had.at || "")) byId.set(row.id, row)
  }
  return order.map((rowId) => byId.get(rowId))
}

/**
 * Stores whose `setItem` guards need the value (and the stored copy) parsed:
 * the unioned vaults plus habits, theme, and the friend gallery. Anything else
 * (Sleep, Metrics, ...) has no JSON guard, so the adapter never parses it.
 */
function vaultNeedsParsedGuards(name) {
  const id = vaultId(name)
  return (
    isUnionedVaultId(id) ||
    id === "cogs-habits-store" ||
    id === "cogs-theme-store" ||
    id === "cogs-baby-animals-store"
  )
}

/**
 * `unionPersistSnapshots` for blobs the caller already parsed. `incObj` is
 * mutated into the union (and matches the returned string); `exObj` is only
 * read. Returns null when nothing changed or this vault is not unioned.
 * Not for plan-text vaults: those go through the string function.
 */
function unionPersistSnapshotsParsed(incoming, existing, incObj, exObj, name) {
  if (typeof incoming !== "string" || typeof existing !== "string" || incoming === existing) return null
  const id = vaultId(name)
  if (!isUnionedVaultId(id)) return null
  if (!incObj || !exObj) return null
  const incWrapped = incObj.state && typeof incObj.state === "object" && !Array.isArray(incObj.state)
  const exWrapped = exObj.state && typeof exObj.state === "object" && !Array.isArray(exObj.state)
  const inc = incWrapped ? incObj.state : incObj
  const ex = exWrapped ? exObj.state : exObj

  if (id === "cogs-timegrid-store") {
    const incEntries = Array.isArray(inc.entries) ? inc.entries : []
    const exEntries = Array.isArray(ex.entries) ? ex.entries : []
    const removed = unionEntryIds(ex.removedEntryIds, inc.removedEntryIds)
    const removedSet = new Set(removed)
    const refreshed = new Set()
    // A Set, not `incEntries.some` per row: that was O(n²) on every Tracking save.
    const incIds = new Set()
    for (let i = 0; i < incEntries.length; i++) {
      const batch = generatedBatch(incEntries[i])
      if (batch) refreshed.add(batch)
      if (incEntries[i] && typeof incEntries[i].id === "string") incIds.add(incEntries[i].id)
    }
    const byId = new Map()
    for (let i = 0; i < exEntries.length; i++) {
      const entry = exEntries[i]
      if (entry && typeof entry.id === "string") byId.set(entry.id, entry)
    }
    for (let i = 0; i < incEntries.length; i++) {
      const entry = incEntries[i]
      if (entry && typeof entry.id === "string") byId.set(entry.id, entry)
    }
    for (const [entryId, entry] of byId) {
      if (removedSet.has(entryId)) {
        byId.delete(entryId)
        continue
      }
      const batch = generatedBatch(entry)
      if (!batch || !refreshed.has(batch)) continue
      if (!incIds.has(entryId)) byId.delete(entryId)
    }
    inc.entries = [...byId.values()]
    inc.removedEntryIds = removed
    if (Array.isArray(inc.scopes) || Array.isArray(ex.scopes)) {
      inc.scopes = unionScopeList(inc.scopes, ex.scopes)
    }
    if (Array.isArray(inc.tags) || Array.isArray(ex.tags)) {
      inc.tags = unionRowsById(inc.tags, ex.tags, (row) => row)
    }
  } else if (id === "cogs-ingest-store") {
    inc.events = unionIngestEvents(inc.events, ex.events)
  } else if (id === "cogs-telegram-feed") {
    inc.rows = unionTelegramFeedRows(inc.rows, ex.rows)
  } else if (id === "cogs-task-storage") {
    // A seed / resurrection dump must not absorb the rich vault via union and
    // then look "whole" — shrink still needs to hand the stored copy back.
    if (shouldRejectVaultShrinkRoot(name, incObj, exObj, incoming.length, existing.length)) return null
    if (tombstonesReplayMass(inc, ex)) {
      inc.removedTaskIds = Array.isArray(ex.removedTaskIds) ? ex.removedTaskIds : []
      inc.removedListIds = Array.isArray(ex.removedListIds) ? ex.removedListIds : []
    }
    let removed = unionEntryIds(ex.removedTaskIds, inc.removedTaskIds)
    const restoredIds = Array.isArray(inc.restoredTaskIds) ? inc.restoredTaskIds : []
    if (restoredIds.length > 0) {
      const incomingRemoved = new Set(Array.isArray(inc.removedTaskIds) ? inc.removedTaskIds : [])
      const incomingIds = new Set()
      const incomingTasks = Array.isArray(inc.tasks) ? inc.tasks : []
      for (let i = 0; i < incomingTasks.length; i++) {
        const row = incomingTasks[i]
        if (row && typeof row.id === "string") incomingIds.add(row.id)
      }
      const drop = new Set()
      for (let i = 0; i < restoredIds.length; i++) {
        const id = restoredIds[i]
        if (typeof id === "string" && incomingIds.has(id) && !incomingRemoved.has(id)) drop.add(id)
      }
      if (drop.size > 0) removed = removed.filter((id) => !drop.has(id))
    }
    delete inc.restoredTaskIds
    const removedSet = new Set(removed)
    inc.tasks = unionRowsById(inc.tasks, ex.tasks, preferTaskRow).filter(
      (row) => row && typeof row.id === "string" && !removedSet.has(row.id),
    )
    const removedLists = unionEntryIds(ex.removedListIds, inc.removedListIds)
    const removedListSet = new Set(removedLists)
    // Do not invent empty lists/folders arrays — that reshapes a tasks-only
    // blob and breaks identity with the snapshot we already chose.
    if (Array.isArray(inc.lists) || Array.isArray(ex.lists)) {
      inc.lists = unionRowsById(inc.lists, ex.lists, (row) => row).filter(
        (row) => row && typeof row.id === "string" && !removedListSet.has(row.id),
      )
    }
    const removedFolders = unionEntryIds(ex.removedFolderIds, inc.removedFolderIds)
    const removedFolderSet = new Set(removedFolders)
    if (Array.isArray(inc.folders) || Array.isArray(ex.folders)) {
      inc.folders = unionRowsById(inc.folders, ex.folders, (row) => row).filter(
        (row) => row && typeof row.id === "string" && !removedFolderSet.has(row.id),
      )
    }
    if (removedFolders.length > 0) inc.removedFolderIds = removedFolders
    // Copies of one Instagram account are folded here, not by tombstone: there
    // were ~37k, far past the 4000-id cap, so the union kept bringing them back.
    const folded = foldInstagramAccountCopies(inc.tasks, inc.lists ?? ex.lists)
    if (folded.folded > 0) inc.tasks = folded.tasks
    if (removed.length > 0 || Array.isArray(inc.removedTaskIds) || Array.isArray(ex.removedTaskIds)) {
      inc.removedTaskIds = removed
    } else {
      delete inc.removedTaskIds
    }
    if (
      removedLists.length > 0 ||
      Array.isArray(inc.removedListIds) ||
      Array.isArray(ex.removedListIds)
    ) {
      inc.removedListIds = removedLists
    } else {
      delete inc.removedListIds
    }
  } else if (id === "cogs-planned-actions") {
    inc.actions = unionRowsById(inc.actions, ex.actions, (row) => row)
  } else if (id === "cogs-bim-quick-keys") {
    // BIM chat's quick keys (`lib/bim-quick-keys.ts`), added or hidden on either device: the row edited last wins.
    inc.keys = unionQuickKeys(inc.keys, ex.keys)
  }

  try {
    const out = JSON.stringify(incObj)
    return out === incoming ? null : out
  } catch {
    return null
  }
}

function overlayClarifiedTasks(chosen, local, name) {
  if (vaultId(name) !== "cogs-task-storage") return chosen
  if (typeof chosen !== "string" || typeof local !== "string" || chosen === local) return chosen
  const chosenObj = parseJson(chosen)
  const localObj = parseJson(local)
  if (!chosenObj || !localObj) return chosen
  const chosenState =
    chosenObj.state && typeof chosenObj.state === "object" && !Array.isArray(chosenObj.state)
      ? chosenObj.state
      : chosenObj
  const localState =
    localObj.state && typeof localObj.state === "object" && !Array.isArray(localObj.state)
      ? localObj.state
      : localObj
  if (!Array.isArray(chosenState.tasks) || !Array.isArray(localState.tasks)) return chosen
  const localById = new Map()
  for (let i = 0; i < localState.tasks.length; i++) {
    const row = localState.tasks[i]
    if (row && typeof row.id === "string") localById.set(row.id, row)
  }
  let changed = false
  const nextTasks = chosenState.tasks.map((row) => {
    if (!row || typeof row.id !== "string") return row
    const mine = localById.get(row.id)
    if (!mine) return row
    if (isActiveInboxTask(row) && !isActiveInboxTask(mine)) {
      changed = true
      return mine
    }
    return row
  })
  if (!changed) return chosen
  chosenState.tasks = nextTasks
  try {
    return JSON.stringify(chosenObj)
  } catch {
    return chosen
  }
}

function isDefinedPref(value) {
  return value !== undefined && value !== null
}

function prefEqual(a, b) {
  if (typeof a === "string" && typeof b === "string") return a.trim().toLowerCase() === b.trim().toLowerCase()
  return a === b
}

function appearanceRevOf(state) {
  const n = state && state.appearanceRev
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0
}

function contentRevOf(state) {
  const n = state && state.contentRev
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0
}

/** Same wall-clock stamp as `nextContentRev` in `lib/appearance-rev.ts`. */
function nextContentRev(prev) {
  const last = typeof prev === "number" && Number.isFinite(prev) ? prev : 0
  return Math.max(last + 1, Date.now())
}

function contentRevOfBlob(value) {
  return contentRevOf(parseState(value))
}

/**
 * A habits write whose `contentRev` is behind the copy already stored.
 * Titles, details, and completion values live in that blob; record counts
 * stay the same when the user renames a habit or types a cell, so the shrink
 * guard never sees the loss.
 */
function shouldRejectContentDowngrade(name, incoming, existing) {
  if (vaultId(name) !== "cogs-habits-store") return false
  if (typeof incoming !== "string" || typeof existing !== "string") return false
  if (contentRevOfBlob(existing) <= contentRevOfBlob(incoming)) return false
  return shouldRejectContentDowngradeParsed(name, parseJson(incoming), parseJson(existing))
}

/** `shouldRejectContentDowngrade` on parsed roots (`JSON.parse` results). */
function shouldRejectContentDowngradeParsed(name, incomingRoot, existingRoot) {
  if (vaultId(name) !== "cogs-habits-store") return false
  const ex = stateOfRoot(existingRoot)
  const inc = stateOfRoot(incomingRoot)
  if (contentRevOf(ex) <= contentRevOf(inc)) return false
  // A newer stamp on a copy that lost most of the habits is a replayed wipe.
  return !rowsMissingMass(inc && inc.tasks, ex && ex.tasks)
}

/** Overlay a local pick when the chosen blob lacks it, or when local is not the seed default. */
function shouldTakeLocalPref(key, localVal, chosenVal, localWinsRev) {
  if (localWinsRev) {
    if (localVal === undefined) return false
    return !prefEqual(localVal, chosenVal)
  }
  if (!isDefinedPref(localVal)) return false
  if (!isDefinedPref(chosenVal)) return true
  if (isPrefDefault(key, localVal)) return false
  return !prefEqual(localVal, chosenVal)
}

/**
 * Copy defined local appearance onto the chosen snapshot. Hub-missing keys
 * (and hub seed defaults written after hydrate) must not replace a present
 * local pick. Seed-default local values do not clobber a customized hub.
 * A higher local `appearanceRev` always wins, including an explicit reset
 * back to seed hues / ceramic.
 */
function overlayLocalUserPrefs(chosen, local, name) {
  if (typeof chosen !== "string" || typeof local !== "string" || chosen === local) return chosen
  const keys = name ? USER_PREF_KEYS[vaultId(name)] : null
  if (!keys) return chosen
  const chosenObj = parseJson(chosen)
  const localObj = parseJson(local)
  if (!chosenObj || !localObj) return chosen
  const chosenState =
    chosenObj.state && typeof chosenObj.state === "object" && !Array.isArray(chosenObj.state)
      ? chosenObj.state
      : chosenObj
  const localState =
    localObj.state && typeof localObj.state === "object" && !Array.isArray(localObj.state)
      ? localObj.state
      : localObj
  const chosenRev = appearanceRevOf(chosenState)
  const localRev = appearanceRevOf(localState)
  // A newer incoming pick (Electron POST of a plate / LED hue) must not be
  // painted over with the previous hub snapshot. `localWinsRev` still copies
  // this profile onto a *stale* dump.
  if (chosenRev > localRev) return chosen
  const localWinsRev = localRev > chosenRev
  let changed = false
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(localState, key)) continue
    const lv = localState[key]
    if (!localWinsRev && !isDefinedPref(lv)) continue
    if (key === "colors" && lv && typeof lv === "object" && !Array.isArray(lv)) {
      const cv =
        chosenState.colors && typeof chosenState.colors === "object" && !Array.isArray(chosenState.colors)
          ? { ...chosenState.colors }
          : {}
      for (const [ck, cvv] of Object.entries(lv)) {
        if (!isDefinedPref(cvv) || cvv === "") continue
        const chosenColor = cv[ck]
        const colorDefault = DEFAULT_THEME_COLORS[ck]
        const localIsDefault = colorDefault !== undefined && prefEqual(cvv, colorDefault)
        if (!localWinsRev && isDefinedPref(chosenColor) && localIsDefault) continue
        if (!isDefinedPref(chosenColor) || !prefEqual(chosenColor, cvv)) {
          cv[ck] = cvv
          changed = true
        }
      }
      chosenState.colors = cv
      continue
    }
    if (!shouldTakeLocalPref(key, lv, chosenState[key], localWinsRev)) continue
    if (chosenState[key] !== lv) {
      chosenState[key] = lv
      changed = true
    }
  }
  if (localWinsRev && appearanceRevOf(chosenState) !== localRev) {
    chosenState.appearanceRev = localRev
    changed = true
  }
  if (!changed) return chosen
  try {
    return JSON.stringify(chosenObj)
  } catch {
    return chosen
  }
}

function allowlistRevOf(state) {
  const n = Number(state && state.allowlistRev)
  return Number.isFinite(n) && n > 0 ? n : 0
}

function allowedChatRows(state) {
  if (!state || !Array.isArray(state.allowedChats)) return []
  const out = []
  for (let i = 0; i < state.allowedChats.length; i++) {
    const row = state.allowedChats[i]
    if (!row || typeof row !== "object") continue
    const chatId = row.chatId != null ? String(row.chatId) : ""
    if (!chatId) continue
    const userId = row.userId != null && String(row.userId) !== "" ? String(row.userId) : undefined
    out.push({
      chatId,
      userId,
      username: typeof row.username === "string" ? row.username : undefined,
      pairedAt: typeof row.pairedAt === "string" ? row.pairedAt : "",
    })
  }
  return out
}

function revokedChatIdsOf(state) {
  if (!state || !Array.isArray(state.revokedChatIds)) return []
  const out = []
  for (let i = 0; i < state.revokedChatIds.length; i++) {
    const id = state.revokedChatIds[i]
    if (id == null || String(id) === "") continue
    out.push(String(id))
  }
  return out
}

/**
 * Union paired chats. Tombstones win. The higher allowlistRev is kept.
 * `primary` supplies overlapping row fields; `extra` still contributes chats
 * the primary forgot (a pre-hydration seed, or a second window).
 */
function mergeIngestAllowlistFields(primary, extra) {
  const revoked = new Set([...revokedChatIdsOf(primary), ...revokedChatIdsOf(extra)])
  const byId = new Map()
  const rows = [...allowedChatRows(extra), ...allowedChatRows(primary)]
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    if (revoked.has(row.chatId)) continue
    if (row.userId && revoked.has(row.userId)) continue
    const prev = byId.get(row.chatId)
    if (!prev) {
      byId.set(row.chatId, row)
      continue
    }
    byId.set(row.chatId, {
      chatId: row.chatId,
      userId: row.userId || prev.userId,
      username: row.username || prev.username,
      pairedAt: row.pairedAt > prev.pairedAt ? row.pairedAt : prev.pairedAt,
    })
  }
  return {
    allowedChats: [...byId.values()],
    revokedChatIds: [...revoked],
    allowlistRev: Math.max(allowlistRevOf(primary), allowlistRevOf(extra)),
  }
}

/**
 * True when `incoming` must not replace `existing` for Message ingest.
 * Zustand persist writes seed defaults before rehydrate finishes; that empty
 * allowlist was unpairing Telegram at random, whenever the poll tick won the
 * race against hydration.
 */
function shouldRejectIngestDowngrade(name, incoming, existing) {
  if (vaultId(name) !== "cogs-ingest-store") return false
  if (typeof incoming !== "string" || typeof existing !== "string") return false
  return shouldRejectIngestDowngradeParsed(name, parseJson(incoming), parseJson(existing))
}

/** `shouldRejectIngestDowngrade` on parsed roots (`JSON.parse` results). */
function shouldRejectIngestDowngradeParsed(name, incomingRoot, existingRoot) {
  if (vaultId(name) !== "cogs-ingest-store") return false
  const next = stateOfRoot(incomingRoot)
  const prev = stateOfRoot(existingRoot)
  if (!next || !prev) return false
  if (allowlistRevOf(next) < allowlistRevOf(prev)) return true
  const prevChats = allowedChatRows(prev).length
  const nextChats = allowedChatRows(next).length
  const nextEvents = arrayLen(next.events) ?? 0
  const prevEvents = arrayLen(prev.events) ?? 0
  const nextRevoked = revokedChatIdsOf(next).length
  const nextShortcuts =
    next.shortcuts && typeof next.shortcuts === "object" && !Array.isArray(next.shortcuts)
      ? Object.keys(next.shortcuts).length
      : 0
  const seed = nextChats === 0 && nextRevoked === 0 && nextEvents === 0 && nextShortcuts === 0
  if (!seed || allowlistRevOf(next) > allowlistRevOf(prev)) return false
  return prevChats > 0 || prevEvents > 0
}

/** Keep every paired chat that neither side has revoked. */
function overlayIngestAllowlist(chosen, other, name) {
  if (vaultId(name) !== "cogs-ingest-store") return chosen
  if (typeof chosen !== "string") return chosen
  if (typeof other !== "string" || other === chosen) return chosen
  return overlayIngestAllowlistParsed(chosen, other, parseJson(chosen), parseJson(other), name)
}

/** `overlayIngestAllowlist` for parsed blobs. `chosenObj` is mutated; `otherObj` is only read. */
function overlayIngestAllowlistParsed(chosen, other, chosenObj, otherObj, name) {
  if (vaultId(name) !== "cogs-ingest-store") return chosen
  if (typeof chosen !== "string") return chosen
  if (typeof other !== "string" || other === chosen) return chosen
  if (!chosenObj || !otherObj) return chosen
  const chosenState =
    chosenObj.state && typeof chosenObj.state === "object" && !Array.isArray(chosenObj.state)
      ? chosenObj.state
      : chosenObj
  const otherState =
    otherObj.state && typeof otherObj.state === "object" && !Array.isArray(otherObj.state)
      ? otherObj.state
      : otherObj
  const merged = mergeIngestAllowlistFields(chosenState, otherState)
  const prevIds = allowedChatRows(chosenState)
    .map((row) => row.chatId)
    .sort()
    .join("\n")
  const nextIds = merged.allowedChats
    .map((row) => row.chatId)
    .sort()
    .join("\n")
  const prevRevoked = revokedChatIdsOf(chosenState).slice().sort().join("\n")
  const nextRevoked = merged.revokedChatIds.slice().sort().join("\n")
  if (prevIds === nextIds && prevRevoked === nextRevoked && allowlistRevOf(chosenState) === merged.allowlistRev) {
    return chosen
  }
  chosenState.allowedChats = merged.allowedChats
  chosenState.revokedChatIds = merged.revokedChatIds
  chosenState.allowlistRev = merged.allowlistRev
  try {
    return JSON.stringify(chosenObj)
  } catch {
    return chosen
  }
}

/** Empty string is a tombstone, not a vault. Plan month keys were stored as "". */
function presentPersistValue(value) {
  return typeof value === "string" && value !== "" ? value : null
}

/**
 * Local wins once this profile has a snapshot, unless that snapshot is a seed
 * wipe compared with the hub. Missing local still takes the hub. When the hub
 * vault wins, local color / PCB / chrome prefs still overlay if they are defined.
 */
function pickPersistItem(local, hubValue, name) {
  const hub = presentPersistValue(typeof hubValue === "string" ? hubValue : null)
  local = presentPersistValue(typeof local === "string" ? local : null)
  // Day notes are a tiny map. A hub with more historical days is not "richer
  // vault of entries" — treating it that way wiped today's jot on Electron
  // refresh (1 local key vs N hub keys). Once this profile has the key, it
  // is the source of truth; missing local still seeds from the hub.
  if (vaultId(name) === "cogs-tracking-day-notes") {
    if (typeof local === "string") return local
    return hub
  }
  const united = typeof local === "string" && hub && name ? unionPersistSnapshots(local, hub, name) : null
  if (typeof united === "string") local = united
  let chosen = null
  if (typeof local === "string" && hub && name && shouldRejectContentDowngrade(name, local, hub)) {
    // This profile's copy is an older habit snapshot than the hub.
    chosen = shouldRejectVaultShrink(name, hub, local) ? local : hub
  } else if (typeof local === "string" && hub && name && shouldRejectContentDowngrade(name, hub, local)) {
    // Hub is older. Keep this profile unless it is a seed wipe of the hub.
    chosen = shouldRejectVaultShrink(name, local, hub) ? hub : local
  } else if (typeof local === "string" && hub && name && shouldRejectVaultShrink(name, local, hub)) {
    chosen = hub
  } else if (typeof local === "string") {
    chosen = local
  } else {
    chosen = hub
  }
  if (vaultId(name) === "cogs-ingest-store" && typeof local === "string" && hub && typeof chosen === "string") {
    const other = chosen === local ? hub : local
    if (shouldRejectIngestDowngrade(name, chosen, other)) chosen = other
  }
  const otherSnap = typeof local === "string" && hub ? (chosen === local ? hub : local) : null
  return overlayHabitCompletions(
    overlayIngestAllowlist(
    overlayLocalFriendDismissals(
    overlayLocalTrackingNotes(
      applyAppearancePins(
        overlayLocalUserPrefs(overlayClarifiedTasks(chosen, local, name), local, name),
        name,
      ),
      local,
      name,
    ),
    local,
    name,
  ),
    otherSnap,
    name,
  ),
    otherSnap,
    name,
  )
}

/**
 * Hub PUT/POST merge: take the incoming snapshot as the edit, but keep this
 * profile's Inbox clarifications and plate / hue picks when the dump is stale.
 * Friend-pic data URLs never belong in the hub file (they blow Chromium quota).
 */
function mergePersistSnapshots(existing, incoming, name) {
  if (typeof name === "string" && name.indexOf("friend-pic:") >= 0) {
    return presentPersistValue(typeof existing === "string" ? existing : null)
  }
  let inc = presentPersistValue(typeof incoming === "string" ? incoming : null)
  const cur = presentPersistValue(typeof existing === "string" ? existing : null)
  if (!inc) return cur
  if (!cur) return inc
  if (cur === inc) return inc
  const united = unionPersistSnapshots(inc, cur, name)
  if (typeof united === "string") inc = united
  if (shouldRejectContentDowngrade(name, inc, cur)) return overlayHabitCompletions(cur, inc, name)
  if (shouldRejectVaultShrink(name, inc, cur)) return overlayHabitCompletions(cur, inc, name)
  if (shouldRejectIngestDowngrade(name, inc, cur)) return cur
  return overlayHabitCompletions(
    overlayIngestAllowlist(
    overlayLocalFriendDismissals(
      overlayLocalTrackingNotes(
        applyAppearancePins(
          overlayLocalUserPrefs(overlayClarifiedTasks(inc, cur, name), cur, name),
          name,
        ),
        cur,
        name,
      ),
      cur,
      name,
    ),
    cur,
    name,
  ),
    cur,
    name,
  )
}

function readDedicatedDayNotes() {
  try {
    if (typeof localStorage === "undefined") return null
    const raw = localStorage.getItem("brain2-tracking-day-notes") || localStorage.getItem("cogs-tracking-day-notes")
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null
    return parsed
  } catch {
    return null
  }
}

/**
 * Day notes / untracked-gap notes are not entry counts. A richer hub vault
 * must not wipe this profile's scratch pad when Electron seeds from Chrome.
 * The dedicated `cogs-tracking-day-notes` map is the jot that survives even
 * when the timegrid blob itself was rewritten without `dayNotes`.
 */
function overlayLocalTrackingNotes(chosen, local, name) {
  if (vaultId(name) !== "cogs-timegrid-store") return chosen
  if (typeof chosen !== "string") return chosen
  const dedicated = readDedicatedDayNotes()
  const hasLocal = typeof local === "string"
  if ((!hasLocal || chosen === local) && !dedicated) return chosen
  const chosenObj = parseJson(chosen)
  if (!chosenObj) return chosen
  const localObj = hasLocal ? parseJson(local) : null
  const chosenState =
    chosenObj.state && typeof chosenObj.state === "object" && !Array.isArray(chosenObj.state)
      ? chosenObj.state
      : chosenObj
  const localState =
    localObj && localObj.state && typeof localObj.state === "object" && !Array.isArray(localObj.state)
      ? localObj.state
      : localObj && typeof localObj === "object"
        ? localObj
        : {}
  let changed = false
  function mergeMap(field, extra) {
    const fromLocal = localState[field]
    const fromChosen =
      chosenState[field] && typeof chosenState[field] === "object" && !Array.isArray(chosenState[field])
        ? { ...chosenState[field] }
        : {}
    let fieldChanged = false
    function take(source) {
      if (!source || typeof source !== "object" || Array.isArray(source)) return
      for (const key of Object.keys(source)) {
        const val = source[key]
        if (typeof val !== "string" || !val) continue
        if (fromChosen[key] !== val) {
          fromChosen[key] = val
          fieldChanged = true
        }
      }
    }
    take(fromLocal)
    take(extra)
    if (fieldChanged) {
      chosenState[field] = fromChosen
      changed = true
    }
  }
  // The store saves the time grid without `dayNotes` (they live in their own key). Putting the
  // dedicated map back into a blob that has none made every later save differ from the stored copy:
  // a full union guard, a 6 MB hub POST and another pull, each time. Only fill a blob that has the field.
  if (Object.prototype.hasOwnProperty.call(chosenState, "dayNotes")) mergeMap("dayNotes", dedicated)
  mergeMap("untrackedNotes")
  if (!changed) return chosen
  try {
    return JSON.stringify(chosenObj)
  } catch {
    return chosen
  }
}

function slugFriendId(name) {
  const slug = String(name || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
  return slug && slug !== "friend" ? slug : ""
}

const FRIEND_CATALOG_IDS = new Set([
  "crow",
  "otter",
  "hedgehog",
  "fox",
  "owl",
  "seal",
  "duckling",
  "lamb",
  "fawn",
  "chick",
  "puppy",
  "bunny",
  "kitten",
  "piglet",
  "penguin",
  "capybara",
  "raccoon",
  "mouse",
  "goat",
  "axolotl",
  "cub",
  "foal",
  "gosling",
  "wolf",
  "skunk",
])

function isPackFriend(photo) {
  return (
    photo &&
    (photo.via === "pack" ||
      String(photo.id || "").indexOf("pack-") === 0 ||
      String(photo.animalId || "").indexOf("pack-") === 0)
  )
}

function friendIdentityKeys(animalId, displayName) {
  const animal = String(animalId || "").trim().toLowerCase()
  if (!animal) return []
  if (animal.indexOf("pack-") === 0) return [animal]
  const nameSlug = slugFriendId(displayName)
  return [...new Set([animal, nameSlug].filter(Boolean))]
}

function photoDismissKeys(photo) {
  if (!photo || typeof photo !== "object") return []
  const keys = [photo.id, photo.animalId, photo.sourceUrl]
  if (!isPackFriend(photo)) keys.push(slugFriendId(photo.displayName))
  return unionIdList(keys)
}

function mergeSameFriendCard(preferred, other) {
  const preferName = String(preferred.displayName || "").trim()
  return {
    ...other,
    ...preferred,
    id: preferred.id,
    animalId: preferred.animalId || other.animalId,
    displayName: preferName ? preferred.displayName : other.displayName || "",
    uri: preferred.uri || other.uri,
    sourceUrl: preferred.sourceUrl || other.sourceUrl,
    via: preferred.via || other.via,
    namedAt: preferName ? preferred.namedAt : other.namedAt,
  }
}

function reconcileFriendPhotos(preferred, other, dismissed, urls) {
  const byId = new Map()
  function add(photo) {
    if (!photo || !photo.id || photoIsDismissed(photo, dismissed, urls)) return
    const prev = byId.get(photo.id)
    byId.set(photo.id, prev ? mergeSameFriendCard(prev, photo) : photo)
  }
  ;(Array.isArray(preferred) ? preferred : []).forEach(add)
  ;(Array.isArray(other) ? other : []).forEach(add)
  return Array.from(byId.values())
}

function unionIdList() {
  const seen = new Set()
  const out = []
  for (let i = 0; i < arguments.length; i++) {
    const group = arguments[i]
    if (!Array.isArray(group)) continue
    for (const id of group) {
      const key = typeof id === "string" ? id.trim().toLowerCase() : ""
      if (!key || seen.has(key)) continue
      seen.add(key)
      out.push(key)
    }
  }
  return out
}

function readDismissedFriendPin() {
  const raw = readLocalPin("brain2-friend-dismissed")
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? unionIdList(parsed) : []
  } catch {
    return []
  }
}

function writeDismissedFriendPin(ids) {
  writeLocalPin("brain2-friend-dismissed", JSON.stringify(unionIdList(ids)))
}

function photoIsDismissed(photo, dismissed, urls) {
  if (!photo || typeof photo !== "object") return false
  const keys = photoDismissKeys(photo)
  if (dismissed.some((id) => keys.indexOf(id) >= 0)) return true
  const url = typeof photo.sourceUrl === "string" ? photo.sourceUrl.trim().toLowerCase() : ""
  return Boolean(url) && Array.isArray(urls) && urls.indexOf(url) >= 0
}

function scrubFalseCatalogDismissals(photos, dismissed) {
  const present = new Set()
  const packBorrowed = new Set()
  ;(Array.isArray(photos) ? photos : []).forEach((photo) => {
    if (!photo) return
    if (isPackFriend(photo)) {
      String(photo.displayName || "")
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .forEach((token) => {
          if (FRIEND_CATALOG_IDS.has(token)) packBorrowed.add(token)
        })
      return
    }
    const id = String(photo.animalId || "").trim().toLowerCase()
    if (FRIEND_CATALOG_IDS.has(id)) present.add(id)
  })
  return dismissed.filter((id) => !(FRIEND_CATALOG_IDS.has(id) && present.has(id) && packBorrowed.has(id)))
}

/**
 * Removed friends stay gone. Union dismissals from the chosen blob, this
 * profile, and the dedicated pin, then strip matching photos. Never shrink
 * the pin (Gallery reset is the only explicit clear).
 */
function overlayLocalFriendDismissals(chosen, local, name) {
  if (vaultId(name) !== "cogs-baby-animals-store") return chosen
  if (typeof chosen !== "string") return chosen
  const chosenObj = parseJson(chosen)
  if (!chosenObj) return chosen
  const localObj = typeof local === "string" ? parseJson(local) : null
  const chosenState =
    chosenObj.state && typeof chosenObj.state === "object" && !Array.isArray(chosenObj.state)
      ? chosenObj.state
      : chosenObj
  const localState =
    localObj && localObj.state && typeof localObj.state === "object" && !Array.isArray(localObj.state)
      ? localObj.state
      : localObj && typeof localObj === "object"
        ? localObj
        : {}
  const pin = readDismissedFriendPin()
  const combinedPhotos = [].concat(
    Array.isArray(localState.photos) ? localState.photos : [],
    Array.isArray(chosenState.photos) ? chosenState.photos : [],
  )
  const dismissed = scrubFalseCatalogDismissals(
    combinedPhotos,
    unionIdList(chosenState.dismissedAnimalIds, localState.dismissedAnimalIds, pin),
  )
  const urls = unionIdList(chosenState.dismissedSourceUrls, localState.dismissedSourceUrls)
  const photos = reconcileFriendPhotos(localState.photos, chosenState.photos, dismissed, urls)
  const localCurrent = photos.find((photo) => photo && photo.id === localState.currentPhotoId)
  const chosenCurrent = photos.find((photo) => photo && photo.id === chosenState.currentPhotoId)
  const worn = localCurrent || chosenCurrent || photos[photos.length - 1]
  let changed = false
  if (dismissed.length !== unionIdList(chosenState.dismissedAnimalIds).length) {
    chosenState.dismissedAnimalIds = dismissed
    changed = true
  }
  if (urls.length !== unionIdList(chosenState.dismissedSourceUrls).length) {
    chosenState.dismissedSourceUrls = urls
    changed = true
  }
  const prevPhotos = Array.isArray(chosenState.photos) ? chosenState.photos : []
  if (JSON.stringify(prevPhotos) !== JSON.stringify(photos)) {
    chosenState.photos = photos
    changed = true
  }
  if (worn) {
    if (chosenState.currentPhotoId !== worn.id || chosenState.displayName !== worn.displayName || chosenState.animalId !== worn.animalId) {
      chosenState.currentPhotoId = worn.id
      chosenState.animalId = worn.animalId
      chosenState.displayName = worn.displayName || ""
      changed = true
    }
  } else if (chosenState.currentPhotoId) {
    chosenState.currentPhotoId = null
    chosenState.displayName = ""
    changed = true
  }
  if (pin.length !== dismissed.length) {
    writeDismissedFriendPin(dismissed)
    changed = true
  }
  if (!changed) return chosen
  try {
    return JSON.stringify(chosenObj)
  } catch {
    return chosen
  }
}

const PCB_MODES = ["teal", "ceramic", "mint", "ice", "xray", "fr4"]

function readLocalPin(key) {
  try {
    if (typeof localStorage === "undefined") return null
    for (const alias of pinAliases(key)) {
      const value = localStorage.getItem(alias)
      if (value != null) return value
    }
    return null
  } catch {
    return null
  }
}

function writeLocalPin(key, value) {
  try {
    if (typeof localStorage === "undefined") return
    for (const alias of pinAliases(key)) localStorage.setItem(alias, value)
  } catch {
    /* pin is best-effort */
  }
}

/**
 * Copy plate / hue fields from a blob the user just saved onto the tiny pins.
 * Skip seed defaults at appearanceRev 0 so first paint cannot pin instrument green
 * over a vault that still has a custom hex.
 */
function stampAppearancePins(blob, name) {
  if (typeof blob !== "string") return
  // Only these vaults stamp anything. Check before the (multi-MB) parse.
  if (!stampsAppearancePins(name)) return
  stampAppearancePinsParsed(parseJson(blob), name)
}

function stampsAppearancePins(name) {
  const id = vaultId(name)
  return id === "cogs-habits-store" || id === "cogs-theme-store" || id === "cogs-baby-animals-store"
}

/** `stampAppearancePins` for a parsed blob (`obj` is the `JSON.parse` result). */
function stampAppearancePinsParsed(obj, name) {
  if (!obj || !stampsAppearancePins(name)) return
  const state =
    obj.state && typeof obj.state === "object" && !Array.isArray(obj.state) ? obj.state : obj
  const rev = appearanceRevOf(state)
  function stampHex(storageKey, raw, def) {
    if (typeof raw !== "string") return
    const hex = raw.trim().toLowerCase()
    if (!/^#[0-9a-f]{6}$/.test(hex)) return
    if ((hex === def || (def === "#aacdb8" && hex === "#7d6bb8")) && !(rev > 0)) return
    writeLocalPin(storageKey, hex)
  }
  if (vaultId(name) === "cogs-habits-store") {
    stampHex("brain2-habit-led-tint", state.percentLedTint, "#aacdb8")
    stampHex("brain2-habit-grade-tube", state.gradeTubeColor, "#508b51")
    stampHex("brain2-habit-output-tube", state.outputGradeTubeColor, "#25366a")
  }
  if (vaultId(name) === "cogs-theme-store") {
    const mode = state.pcbMode
    if (typeof mode === "string" && PCB_MODES.indexOf(mode) >= 0) {
      if (mode !== "mint" || rev > 0) writeLocalPin("brain2-pcb-mode", mode)
    }
  }
  if (vaultId(name) === "cogs-baby-animals-store") {
    writeDismissedFriendPin(unionIdList(state.dismissedAnimalIds, readDismissedFriendPin()))
  }
}

/**
 * Dedicated pins survive a richer hub vault replacing a *seed* blob.
 * A blob with appearanceRev > 0 is the user's last pick — stamp pins from it
 * instead of painting a stale pin back over the plate / hues (Electron preload
 * was rewriting localStorage that way on every launch).
 */
function applyAppearancePins(blob, name) {
  if (typeof blob !== "string") return blob
  const obj = parseJson(blob)
  if (!obj) return blob
  const state =
    obj.state && typeof obj.state === "object" && !Array.isArray(obj.state) ? obj.state : obj
  if (appearanceRevOf(state) > 0) {
    stampAppearancePins(blob, name)
    return blob
  }
  let changed = false
  function pinHex(storageKey, field) {
    const raw = readLocalPin(storageKey)
    if (typeof raw !== "string") return
    const hex = raw.trim().toLowerCase()
    if (!/^#[0-9a-f]{6}$/.test(hex)) return
    if (state[field] !== hex) {
      state[field] = hex
      changed = true
    }
  }
  if (vaultId(name) === "cogs-habits-store") {
    pinHex("brain2-habit-led-tint", "percentLedTint")
    pinHex("brain2-habit-grade-tube", "gradeTubeColor")
    pinHex("brain2-habit-output-tube", "outputGradeTubeColor")
  }
  if (vaultId(name) === "cogs-theme-store") {
    const pin = readLocalPin("brain2-pcb-mode")
    if (typeof pin === "string" && PCB_MODES.indexOf(pin) >= 0 && state.pcbMode !== pin) {
      state.pcbMode = pin
      changed = true
    }
  }
  if (!changed) return blob
  try {
    return JSON.stringify(obj)
  } catch {
    return blob
  }
}

/**
 * Refuse a persist write that would roll plate / hue picks backward.
 * Zustand can stringify seed defaults before rehydrate finishes; that must
 * not replace a saved PCB plate or LED tint on refresh.
 */
function shouldRejectAppearanceDowngrade(name, incoming, existing) {
  name = vaultId(name)
  if (typeof incoming !== "string" || typeof existing !== "string") return false
  if (!name || !USER_PREF_KEYS[name]) return false
  return shouldRejectAppearanceDowngradeParsed(name, parseJson(incoming), parseJson(existing))
}

/** `shouldRejectAppearanceDowngrade` on parsed roots (`JSON.parse` results). */
function shouldRejectAppearanceDowngradeParsed(name, incomingRoot, existingRoot) {
  name = vaultId(name)
  if (!name || !USER_PREF_KEYS[name]) return false
  const next = stateOfRoot(incomingRoot)
  const prev = stateOfRoot(existingRoot)
  if (!next || !prev) return false
  const nextRev = appearanceRevOf(next)
  const prevRev = appearanceRevOf(prev)
  if (name === "cogs-theme-store") {
    if (prevRev > nextRev) return true
    const prevMode = typeof prev.pcbMode === "string" ? prev.pcbMode : null
    const nextMode = typeof next.pcbMode === "string" ? next.pcbMode : null
    if (prevMode && nextMode !== prevMode && nextRev <= prevRev) {
      if (nextMode === "teal") return true
      if (nextMode === "ceramic" && prevMode !== "ceramic") return true
    }
  }
  if (name === "cogs-habits-store") {
    const keys = USER_PREF_KEYS[name]
    for (const key of keys) {
      const def = PREF_DEFAULTS[key]
      if (def === undefined) continue
      const pv = prev[key]
      const nv = next[key]
      if (typeof pv === "string" && !isPrefDefault(key, pv) && (nv == null || isPrefDefault(key, nv)) && nextRev <= prevRev) {
        return true
      }
    }
  }
  return false
}

/**
 * Phone patch onto one stored blob. A field present on an upsert replaces
 * that field; a field left off stays, including notes, attributes, and body.
 * This path does not call `preferTaskRow` — that stamp ignores `modifiedAt`
 * and lets a slim row with the same `createdAt` replace the stored row.
 * Tombstones join the removed-id set the vault already honors. The result
 * then runs the hub shrink and downgrade checks. Desktop union of two full
 * snapshots is unchanged.
 *
 * @param {string} name persist key (brain2-* or cogs-*)
 * @param {string | undefined} storedJson current hub JSON blob
 * @param {{ upserts?: Array<Record<string, unknown>>, removedIds?: unknown[] } | null} patch
 * @returns {{ ok: true, value: string } | { ok: false, reason: string }}
 */
function applyVaultPatch(name, storedJson, patch) {
  const normalized = normalizeVaultPatch(patch)
  if (!normalized) return { ok: false, reason: "invalid patch" }
  const kind = vaultPatchKind(name)
  if (!kind) return { ok: false, reason: "patch not implemented" }
  // The first Health import has nothing on the Mac to patch. Every other store is seeded by the desktop.
  if (kind === "health" && (typeof storedJson !== "string" || !storedJson)) {
    storedJson = JSON.stringify({ state: { days: {}, nights: {} }, version: 1 })
  }
  // A quick key added on the phone before the Mac ever saved its own: start from no rows.
  if (kind === "quick" && (typeof storedJson !== "string" || !storedJson)) {
    storedJson = JSON.stringify({ state: { keys: [] }, version: 1 })
  }
  if (typeof storedJson !== "string" || !storedJson) return { ok: false, reason: "invalid stored" }
  const root = parseJson(storedJson)
  if (!root) return { ok: false, reason: "invalid stored" }

  const before = kind === "plan" ? null : rowIdsByField(stateOfRoot(root))
  let nextRoot = root
  let changed = false
  if (kind === "plan") {
    const applied = applyPlanTextPatch(root, normalized)
    changed = applied.changed
    if (applied.root) nextRoot = applied.root
  } else {
    changed = applyStorePatch(root, kind, normalized)
  }
  if (!changed) return { ok: true, value: storedJson }
  if (before && patchRemovesMass(before, rowIdsByField(stateOfRoot(nextRoot)))) {
    return { ok: false, reason: "mass removal" }
  }

  let next
  try {
    next = JSON.stringify(nextRoot)
  } catch {
    return { ok: false, reason: "invalid stored" }
  }
  const reason = vaultPatchRejectReason(name, next, storedJson)
  if (reason) return { ok: false, reason }
  return { ok: true, value: next }
}

/**
 * One phone save that drops this many rows of a collection, and this share of
 * it, is a seed store diffed against the real vault, not an edit. On Oct 30 a
 * phone launch did that: 881 of 882 lists and 25 of 53 habits went in single
 * patches, while the record-count shrink guard saw a 6% drop.
 */
const MASS_REMOVAL_MIN_ROWS = 10
const MASS_REMOVAL_SHARE = 0.25

/** `{ field: Set<id> }` for every top-level array of id rows in a store state. */
function rowIdsByField(state) {
  const out = {}
  if (!state || typeof state !== "object" || Array.isArray(state)) return out
  for (const field of Object.keys(state)) {
    const rows = state[field]
    if (!Array.isArray(rows) || rows.length === 0) continue
    const ids = new Set()
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]
      if (row && typeof row === "object" && typeof row.id === "string") ids.add(row.id)
    }
    if (ids.size > 0) out[field] = ids
  }
  return out
}

/**
 * A copy that still carries an old wipe's tombstones kills the rows again
 * through the union, with no row missing from the write itself. On Nov 1 an
 * Electron profile from before the Oct 30 restore did that: 872 lists and 727
 * items. New tombstones that hit this many live rows are a replay, not a
 * delete, so the write keeps the stored tombstones instead.
 */
const REPLAY_TASK_ROWS = 250

function tombstonesReplayMass(inc, ex) {
  const liveHits = (incIds, exIds, rows) => {
    if (!Array.isArray(incIds) || !Array.isArray(rows) || rows.length === 0) return 0
    const known = new Set(Array.isArray(exIds) ? exIds : [])
    const live = idSetOf(rows)
    let hits = 0
    for (const id of incIds) if (!known.has(id) && live.has(id)) hits++
    return hits
  }
  const lists = liveHits(inc.removedListIds, ex.removedListIds, ex.lists)
  if (lists >= MASS_REMOVAL_MIN_ROWS && lists >= ex.lists.length * MASS_REMOVAL_SHARE) return true
  return liveHits(inc.removedTaskIds, ex.removedTaskIds, ex.tasks) >= REPLAY_TASK_ROWS
}

/** `next` lacks at least `MASS_REMOVAL_MIN_ROWS` and a quarter of `prev`'s id rows. */
function rowsMissingMass(prev, next) {
  if (!Array.isArray(prev) || !Array.isArray(next)) return false
  const have = idSetOf(next)
  let gone = 0
  for (const row of prev) if (row && typeof row.id === "string" && !have.has(row.id)) gone++
  return gone >= MASS_REMOVAL_MIN_ROWS && gone >= prev.length * MASS_REMOVAL_SHARE
}

function patchRemovesMass(before, after) {
  for (const field of Object.keys(before)) {
    const prev = before[field]
    const next = after[field]
    let gone = 0
    for (const id of prev) if (!next || !next.has(id)) gone++
    if (gone >= MASS_REMOVAL_MIN_ROWS && gone >= prev.size * MASS_REMOVAL_SHARE) return true
  }
  return false
}

function normalizeVaultPatch(patch) {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return null
  const keys = Object.keys(patch)
  for (let i = 0; i < keys.length; i++) {
    if (keys[i] !== "upserts" && keys[i] !== "removedIds") return null
  }
  if (patch.upserts != null && !Array.isArray(patch.upserts)) return null
  if (patch.removedIds != null && !Array.isArray(patch.removedIds)) return null
  const upserts = []
  const rawUpserts = patch.upserts || []
  for (let i = 0; i < rawUpserts.length; i++) {
    const row = rawUpserts[i]
    if (!row || typeof row !== "object" || Array.isArray(row)) return null
    if (typeof row.id !== "string" || !row.id) return null
    upserts.push(row)
  }
  const removedIds = []
  const rawRemoved = patch.removedIds || []
  for (let i = 0; i < rawRemoved.length; i++) {
    const id = rawRemoved[i]
    if (typeof id !== "string" || !id) return null
    removedIds.push(id)
  }
  return { upserts, removedIds }
}

function vaultPatchKind(name) {
  if (typeof name !== "string" || !name) return null
  if (isPlanTextVault(name)) return "plan"
  const id = vaultId(name)
  if (id === "cogs-task-storage") return "tasks"
  if (id === "cogs-timegrid-store") return "timegrid"
  if (id === "cogs-planned-actions") return "actions"
  if (id === "cogs-ingest-store") return "ingest"
  if (id === "cogs-telegram-feed") return "feed"
  if (id === "cogs-habits-store") return "habits"
  if (id === "cogs-sleep-store") return "sleep"
  if (id === "cogs-goals-store") return "goals"
  if (id === "cogs-health-import") return "health"
  if (id === "cogs-bim-quick-keys") return "quick"
  return null
}

/** Hub-write guards, in the order `mergeIntoHub` applies them, plus the downgrade checks that wrap a write. */
function vaultPatchRejectReason(name, next, stored) {
  if (shouldRejectHubLogShrink(name, next, stored)) return "hub log shrink"
  if (shouldRejectContentDowngrade(name, next, stored)) return "content downgrade"
  if (shouldRejectVaultShrink(name, next, stored)) return "vault shrink"
  if (shouldRejectIngestDowngrade(name, next, stored)) return "ingest downgrade"
  if (shouldRejectAppearanceDowngrade(name, next, stored)) return "appearance downgrade"
  return null
}

function rowJsonEqual(a, b) {
  try {
    return JSON.stringify(a) === JSON.stringify(b)
  } catch {
    return false
  }
}

/** Present upsert fields replace. Absent fields stay. `id` is the row key. */
function mergeRowFields(stored, upsert) {
  const next =
    stored && typeof stored === "object" && !Array.isArray(stored) ? { ...stored } : { id: upsert.id }
  const keys = Object.keys(upsert)
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i]
    if (key === "id") continue
    if (upsert[key] === undefined) continue
    next[key] = upsert[key]
  }
  if (typeof upsert.id === "string") next.id = upsert.id
  return next
}

function idSetOf(rows) {
  const set = new Set()
  if (!Array.isArray(rows)) return set
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    if (row && typeof row.id === "string") set.add(row.id)
  }
  return set
}

/**
 * Field-merge `upserts` into `rows`. Ids in `block` are not written.
 * Ids in `drop` are removed. New ids append. Order of the stored rows stays.
 */
function patchRows(rows, upserts, block, drop) {
  const source = Array.isArray(rows) ? rows : []
  const list = source.slice()
  let changed = false
  const index = new Map()
  for (let i = 0; i < list.length; i++) {
    const row = list[i]
    if (!row || typeof row.id !== "string" || index.has(row.id)) continue
    index.set(row.id, i)
  }
  for (let i = 0; i < upserts.length; i++) {
    const upsert = upserts[i]
    if (block.has(upsert.id) || drop.has(upsert.id)) continue
    const at = index.get(upsert.id)
    if (at == null) {
      index.set(upsert.id, list.length)
      list.push(mergeRowFields(null, upsert))
      changed = true
      continue
    }
    const merged = mergeRowFields(list[at], upsert)
    if (!rowJsonEqual(list[at], merged)) {
      list[at] = merged
      changed = true
    }
  }
  if (drop.size === 0) return { rows: list, changed }
  const kept = []
  for (let i = 0; i < list.length; i++) {
    const row = list[i]
    if (row && typeof row.id === "string" && drop.has(row.id)) {
      changed = true
      continue
    }
    kept.push(row)
  }
  return { rows: kept, changed }
}

function tombstoneListChanged(prev, next, added) {
  if (!added) return false
  const before = Array.isArray(prev) ? prev : []
  if (next.length !== before.length) return true
  for (let i = 0; i < next.length; i++) if (next[i] !== before[i]) return true
  return false
}

/** Fields only an item row carries. Lists and folders have a `name`, never these. */
const TASK_ROW_FIELDS = ["title", "description", "stage", "completed", "status", "lists", "scheduledDate"]

/**
 * What a phone upsert is, by its fields: an id can be shared by a task and a
 * list, and a brand-new list or folder has no stored row to match. A slim
 * patch with none of these fields falls back to the stored row with that id.
 */
function taskPatchRowShape(upsert) {
  if (TASK_ROW_FIELDS.some((field) => field in upsert)) return "task"
  if (Array.isArray(upsert.listIds)) return "folder"
  if (typeof upsert.name === "string") return "list"
  return null
}

function applyTaskPatch(state, patch) {
  let changed = false
  const listIds = idSetOf(state.lists)
  const folderIds = idSetOf(state.folders)
  const taskIds = idSetOf(state.tasks)
  const hadRemovedLists = new Set(Array.isArray(state.removedListIds) ? state.removedListIds : [])
  const hadRemovedTasks = new Set(Array.isArray(state.removedTaskIds) ? state.removedTaskIds : [])

  const taskUpserts = []
  const listUpserts = []
  const folderUpserts = []
  for (let i = 0; i < patch.upserts.length; i++) {
    const upsert = patch.upserts[i]
    const shape = taskPatchRowShape(upsert)
    if (shape === "task") taskUpserts.push(upsert)
    else if (shape === "folder") folderUpserts.push(upsert)
    else if (shape === "list" && !taskIds.has(upsert.id)) listUpserts.push(upsert)
    else if (taskIds.has(upsert.id)) taskUpserts.push(upsert)
    else if (listIds.has(upsert.id) || hadRemovedLists.has(upsert.id)) listUpserts.push(upsert)
    else if (folderIds.has(upsert.id)) folderUpserts.push(upsert)
    else if (shape === "list") listUpserts.push(upsert)
    else taskUpserts.push(upsert)
  }

  const dropTaskIds = []
  const dropListIds = []
  const dropFolderIds = []
  for (let i = 0; i < patch.removedIds.length; i++) {
    const id = patch.removedIds[i]
    const isList = listIds.has(id) || hadRemovedLists.has(id)
    const isFolder = folderIds.has(id)
    const isTask = taskIds.has(id) || hadRemovedTasks.has(id)
    if (isList) dropListIds.push(id)
    if (isTask || (!isList && !isFolder)) dropTaskIds.push(id)
    if (isFolder) dropFolderIds.push(id)
  }

  const nextRemovedTasks = dropTaskIds.length
    ? unionEntryIds(state.removedTaskIds, dropTaskIds)
    : Array.isArray(state.removedTaskIds)
      ? state.removedTaskIds
      : []
  const nextRemovedLists = dropListIds.length
    ? unionEntryIds(state.removedListIds, dropListIds)
    : Array.isArray(state.removedListIds)
      ? state.removedListIds
      : []
  if (tombstoneListChanged(state.removedTaskIds, nextRemovedTasks, dropTaskIds.length > 0)) {
    state.removedTaskIds = nextRemovedTasks
    changed = true
  }
  if (tombstoneListChanged(state.removedListIds, nextRemovedLists, dropListIds.length > 0)) {
    state.removedListIds = nextRemovedLists
    changed = true
  }

  const tasks = patchRows(state.tasks, taskUpserts, new Set(nextRemovedTasks), new Set(nextRemovedTasks))
  if (tasks.changed) {
    state.tasks = tasks.rows
    changed = true
  }
  const lists = patchRows(state.lists, listUpserts, new Set(nextRemovedLists), new Set(nextRemovedLists))
  if (lists.changed) {
    state.lists = lists.rows
    changed = true
  }
  const folderDrop = new Set(dropFolderIds)
  const folders = patchRows(state.folders, folderUpserts, folderDrop, folderDrop)
  if (folders.changed) {
    state.folders = folders.rows
    changed = true
  }
  return changed
}

function applyNamedRows(state, arrayKey, tombstoneKey, patch) {
  let changed = false
  let tombstones = tombstoneKey && Array.isArray(state[tombstoneKey]) ? state[tombstoneKey] : []
  if (tombstoneKey && patch.removedIds.length) {
    const next = unionEntryIds(tombstones, patch.removedIds)
    if (tombstoneListChanged(tombstones, next, true)) {
      state[tombstoneKey] = next
      tombstones = next
      changed = true
    }
  }
  const drop = new Set(tombstoneKey ? tombstones : patch.removedIds)
  const patched = patchRows(state[arrayKey], patch.upserts, drop, drop)
  if (patched.changed) {
    state[arrayKey] = patched.rows
    changed = true
  }
  return changed
}

/** Present fields replace. `id` stays the map key and is not written onto the value. */
function mergeMapFields(stored, upsert) {
  const next =
    stored && typeof stored === "object" && !Array.isArray(stored) ? { ...stored } : {}
  const keys = Object.keys(upsert)
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i]
    if (key === "id") continue
    if (upsert[key] === undefined) continue
    next[key] = upsert[key]
  }
  return next
}

const HABIT_CELL_FIELDS = ["weeklyData", "weeklyHabitData", "monthlyHabitData", "quarterlyHabitData"]

function parseHabitCellId(id) {
  if (typeof id !== "string" || id.slice(0, 5) !== "cell:") return null
  const rest = id.slice(5)
  for (let i = 0; i < HABIT_CELL_FIELDS.length; i++) {
    const field = HABIT_CELL_FIELDS[i]
    const prefix = field + ":"
    if (rest.slice(0, prefix.length) !== prefix) continue
    const tail = rest.slice(prefix.length)
    const cut = tail.indexOf(":")
    if (cut <= 0 || cut >= tail.length - 1) return null
    return { field, bucket: tail.slice(0, cut), habitId: tail.slice(cut + 1) }
  }
  return null
}

/** A goals-store row is a goal when it carries a measure. Objectives do not. */
function goalShaped(row) {
  if (!row || typeof row !== "object") return false
  if ("objectiveIds" in row || "periodKind" in row || "target" in row || "current" in row) return true
  return row.type === "numerical" || row.type === "boolean" || row.type === "count"
}

/** Habit categories are `{ name, color }`. A habit row carries type or frequency. */
function categoryShaped(row) {
  if (!row || typeof row !== "object") return false
  if ("frequency" in row || "type" in row || "goal" in row || "rewardValue" in row) return false
  return typeof row.color === "string" && typeof row.name === "string"
}

function applyHabitCells(state, upserts, drops) {
  let changed = false
  for (let i = 0; i < drops.length; i++) {
    const drop = drops[i]
    const bucket = state[drop.field]
    if (!bucket || typeof bucket !== "object" || Array.isArray(bucket)) continue
    const day = bucket[drop.bucket]
    if (!day || typeof day !== "object" || Array.isArray(day)) continue
    if (!Object.prototype.hasOwnProperty.call(day, drop.habitId)) continue
    const nextDay = { ...day }
    delete nextDay[drop.habitId]
    state[drop.field] = { ...bucket, [drop.bucket]: nextDay }
    changed = true
  }
  for (let i = 0; i < upserts.length; i++) {
    const item = upserts[i]
    const cell = item.cell
    const bucket =
      state[cell.field] && typeof state[cell.field] === "object" && !Array.isArray(state[cell.field])
        ? { ...state[cell.field] }
        : {}
    const day =
      bucket[cell.bucket] && typeof bucket[cell.bucket] === "object" && !Array.isArray(bucket[cell.bucket])
        ? { ...bucket[cell.bucket] }
        : {}
    const prev = day[cell.habitId]
    const merged = mergeMapFields(prev, item.upsert)
    if (rowJsonEqual(prev, merged)) continue
    day[cell.habitId] = merged
    bucket[cell.bucket] = day
    state[cell.field] = bucket
    changed = true
  }
  return changed
}

/**
 * Habit rows live on `tasks`. Categories are `{ name, color }`. Completions
 * live in the four period maps; a cell id is `cell:<map>:<bucket>:<habitId>`.
 * The store deletes a habit by dropping the row — there is no tombstone list.
 * A real edit bumps `contentRev` with the same stamp `updateTask` uses.
 */
function applyHabitsPatch(state, patch) {
  let changed = false
  const taskIds = idSetOf(state.tasks)
  const categoryIds = idSetOf(state.categories)
  const taskUpserts = []
  const categoryUpserts = []
  const cellUpserts = []
  const removed = new Set(patch.removedIds)
  for (let i = 0; i < patch.upserts.length; i++) {
    const upsert = patch.upserts[i]
    if (removed.has(upsert.id)) continue
    const cell = parseHabitCellId(upsert.id)
    if (cell) {
      cellUpserts.push({ cell, upsert })
      continue
    }
    if (categoryIds.has(upsert.id) || (!taskIds.has(upsert.id) && categoryShaped(upsert))) categoryUpserts.push(upsert)
    else taskUpserts.push(upsert)
  }
  const dropTasks = []
  const dropCategories = []
  const dropCells = []
  for (let i = 0; i < patch.removedIds.length; i++) {
    const id = patch.removedIds[i]
    const cell = parseHabitCellId(id)
    if (cell) {
      dropCells.push(cell)
      continue
    }
    if (categoryIds.has(id)) dropCategories.push(id)
    else dropTasks.push(id)
  }
  const tasks = patchRows(state.tasks, taskUpserts, new Set(dropTasks), new Set(dropTasks))
  if (tasks.changed) {
    state.tasks = tasks.rows
    changed = true
  }
  const categories = patchRows(state.categories, categoryUpserts, new Set(dropCategories), new Set(dropCategories))
  if (categories.changed) {
    state.categories = categories.rows
    changed = true
  }
  if (applyHabitCells(state, cellUpserts, dropCells)) changed = true
  if (changed) state.contentRev = nextContentRev(state.contentRev)
  return changed
}

/** Nights are a date-keyed map. The patch id is the morning date. No tombstone list. */
function applySleepPatch(state, patch) {
  const drop = new Set(patch.removedIds)
  const source = state.nights && typeof state.nights === "object" && !Array.isArray(state.nights) ? state.nights : {}
  const map = { ...source }
  let changed = false
  for (let i = 0; i < patch.upserts.length; i++) {
    const upsert = patch.upserts[i]
    if (drop.has(upsert.id)) continue
    const prev = map[upsert.id]
    const merged = mergeMapFields(prev, upsert)
    if (typeof merged.date !== "string") merged.date = upsert.id
    if (rowJsonEqual(prev, merged)) continue
    map[upsert.id] = merged
    changed = true
  }
  for (let i = 0; i < patch.removedIds.length; i++) {
    const id = patch.removedIds[i]
    if (!Object.prototype.hasOwnProperty.call(map, id)) continue
    delete map[id]
    changed = true
  }
  if (!changed) return false
  state.nights = map
  return true
}

/** Health days are a date-keyed map of daily totals. The patch id is the date. */
function applyHealthPatch(state, patch) {
  const source = state.days && typeof state.days === "object" && !Array.isArray(state.days) ? state.days : {}
  const map = { ...source }
  let changed = false
  const drop = new Set(patch.removedIds)
  for (let i = 0; i < patch.upserts.length; i++) {
    const upsert = patch.upserts[i]
    if (drop.has(upsert.id)) continue
    const prev = map[upsert.id]
    const merged = mergeMapFields(prev, upsert)
    if (rowJsonEqual(prev, merged)) continue
    map[upsert.id] = merged
    changed = true
  }
  for (const id of patch.removedIds) {
    if (!Object.prototype.hasOwnProperty.call(map, id)) continue
    delete map[id]
    changed = true
  }
  if (!changed) return false
  state.days = map
  return true
}

/** Objectives and goals are two id arrays. The store drops a row; it does not keep a tombstone. */
function applyGoalsPatch(state, patch) {
  let changed = false
  const objectiveIds = idSetOf(state.objectives)
  const goalIds = idSetOf(state.goals)
  const objectiveUpserts = []
  const goalUpserts = []
  const removed = new Set(patch.removedIds)
  for (let i = 0; i < patch.upserts.length; i++) {
    const upsert = patch.upserts[i]
    if (removed.has(upsert.id)) continue
    if (goalIds.has(upsert.id) || (!objectiveIds.has(upsert.id) && goalShaped(upsert))) goalUpserts.push(upsert)
    else objectiveUpserts.push(upsert)
  }
  const dropGoals = []
  const dropObjectives = []
  for (let i = 0; i < patch.removedIds.length; i++) {
    const id = patch.removedIds[i]
    if (goalIds.has(id)) dropGoals.push(id)
    else if (objectiveIds.has(id)) dropObjectives.push(id)
    else {
      dropGoals.push(id)
      dropObjectives.push(id)
    }
  }
  const objectives = patchRows(state.objectives, objectiveUpserts, new Set(dropObjectives), new Set(dropObjectives))
  if (objectives.changed) {
    state.objectives = objectives.rows
    changed = true
  }
  const goals = patchRows(state.goals, goalUpserts, new Set(dropGoals), new Set(dropGoals))
  if (goals.changed) {
    state.goals = goals.rows
    changed = true
  }
  return changed
}

function applyStorePatch(root, kind, patch) {
  const state = stateOfRoot(root)
  if (!state || Array.isArray(state)) return false
  if (kind === "tasks") return applyTaskPatch(state, patch)
  if (kind === "timegrid") return applyNamedRows(state, "entries", "removedEntryIds", patch)
  if (kind === "actions") return applyNamedRows(state, "actions", null, patch)
  if (kind === "ingest") return applyNamedRows(state, "events", null, patch)
  if (kind === "feed") return applyNamedRows(state, "rows", null, patch)
  if (kind === "habits") return applyHabitsPatch(state, patch)
  if (kind === "sleep") return applySleepPatch(state, patch)
  if (kind === "health") return applyHealthPatch(state, patch)
  if (kind === "goals") return applyGoalsPatch(state, patch)
  if (kind === "quick") return applyNamedRows(state, "keys", null, patch)
  return false
}

function applyPlanTextPatch(root, patch) {
  const drop = new Set(patch.removedIds)
  if (Array.isArray(root)) {
    const patched = patchRows(root, patch.upserts, drop, drop)
    if (!patched.changed) return { changed: false }
    return { changed: true, root: { v: 1, entries: patched.rows } }
  }
  const wrapped =
    root.state && typeof root.state === "object" && !Array.isArray(root.state) && !Array.isArray(root.entries)
      ? root.state
      : root
  const current = Array.isArray(wrapped.entries) ? wrapped.entries : []
  const patched = patchRows(current, patch.upserts, drop, drop)
  if (!patched.changed) return { changed: false }
  wrapped.entries = patched.rows
  if (wrapped === root && wrapped.v == null) wrapped.v = 1
  return { changed: true, root }
}

module.exports = {
  foldInstagramAccountCopies,
  instagramCopyCountRoot,
  SHRINK_PROTECTED,
  rowsMissingMass,
  tombstonesReplayMass,
  USER_PREF_KEYS,
  VAULT_RECORD_FIELDS,
  MIN_GUARDED_RECORDS,
  isAppendOnlyVault,
  shouldRejectHubLogShrink,
  unionPersistSnapshots,
  unionPersistSnapshotsParsed,
  applyVaultPatch,
  vaultNeedsParsedGuards,
  isUnionedVaultId,
  vaultRecordCount,
  vaultRecordCountRoot,
  inboxRecordCount,
  shouldRejectVaultShrink,
  overlayHabitCompletions,
  overlayHabitCompletionsParsed,
  overlayLocalUserPrefs,
  overlayLocalTrackingNotes,
  overlayLocalFriendDismissals,
  appearanceRevOf,
  contentRevOf,
  shouldRejectContentDowngrade,
  shouldRejectContentDowngradeParsed,
  shouldRejectAppearanceDowngrade,
  shouldRejectAppearanceDowngradeParsed,
  applyAppearancePins,
  stampAppearancePins,
  stampAppearancePinsParsed,
  shouldSkipHubAppearanceCopy,
  pickPersistItem,
  mergePersistSnapshots,
  presentPersistValue,
  shouldRejectIngestDowngrade,
  shouldRejectIngestDowngradeParsed,
  overlayIngestAllowlist,
  overlayIngestAllowlistParsed,
  mergeIngestAllowlistFields,
}
