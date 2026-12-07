import { rid } from "@/lib/time-tracking-store-parts/ids"
import { defaultTags, DEFAULT_PEN_TAGS, defaultCompanyScope, normalizeName, isScreenTimeScope, defaultScreenTimeScope, isIphoneScreenTimeScope, defaultIphoneScreenTimeScope, isIphoneCallsScope, defaultIphoneCallsScope, isIphoneTextsScope, defaultIphoneTextsScope } from "@/lib/time-tracking-store-parts/scopes"
import { TrackTag, TrackPen, TrackScope } from "@/lib/time-tracking-store-parts/types"
import { withWalkSourceNote } from "@/lib/phone-sync/walks"
import { DEFAULT_GRID_STEP, MINUTES_PER_DAY, normalizeIds, type GridStep, type TimeEntry } from "@/lib/time-entries"
import { assignParents, DEFAULT_DEPTH_LABELS, penParentIds } from "@/lib/pen-tree"
import { syncScopeDetails } from "@/lib/pen-detail-sync"
import { lastUsedFromEntries, type PenSortMode } from "@/lib/pen-sort"
import { type PenLink } from "@/lib/entry-links"

/** Drop links pointing at something that no longer exists. */
export function withoutLinksTo(pen: TrackPen, matches: (link: PenLink) => boolean): TrackPen {
  if (!pen.links?.some(matches)) return pen
  const kept = pen.links.filter((l) => !matches(l))
  return { ...pen, links: kept.length ? kept : undefined }
}


// ---- migration --------------------------------------------------------------

export const LEGACY_SLOT_MINUTES = 15


export interface LegacyBlockDetail {
  date: string
  scopeId: string
  penId: string
  startSlot: number
  endSlot: number
  notes?: string
  title?: string
  pages?: number
  project?: string
  books?: string
}


export interface LegacyState {
  scopes?: TrackScope[]
  tags?: TrackTag[]
  data?: Record<string, Record<string, (string | null)[]>>
  blockDetails?: LegacyBlockDetail[]
  entries?: TimeEntry[]
  dayNotes?: Record<string, string>
  untrackedNotes?: Record<string, string>
  hiddenPenIds?: Record<string, string[]>
  infiniteDay?: boolean
  infiniteWeek?: boolean
  infiniteScroll?: boolean
  confirmedEventIds?: string[]
  gridStep?: GridStep
  activeScopeId?: string
  selectedPenId?: string | null
  penSort?: PenSortMode
  enableCycleTracking?: boolean
}


/** Current `brain2-timegrid-store` persist version. */
export const TIME_TRACKING_PERSIST_VERSION = 16


/**
 * Version that introduced `enableCycleTracking`. Do not raise this when the
 * store version moves on. Only blobs older than this fill a missing flag
 * with true. A store created at v15 or later starts false and skips the fill.
 */
export const ENABLE_CYCLE_TRACKING_INTRODUCED_AT = 15


/**
 * v3 introduced the tag library. Stores written before it get the default tags
 * plus the seeded pen assignments, so an existing vault gains the habit link
 * without the user re-labeling their Activity pens. v5 adds `dayNotes`. v6 adds
 * the Company view (if the vault has no view named Company) and named depth
 * labels on the seeded scopes. v7 stamps `lastUsedAt` from existing paint.
 * v9 adds view prefs (hidden pens, infinite scroll) and untracked-gap notes.
 * v11 appends Screen Time without changing the active view. v12 appends
 * iPhone Screen Time the same way.
 */
export function migrateTags(state: LegacyState): LegacyState {
  if (Array.isArray(state.tags)) return state
  return {
    ...state,
    tags: defaultTags(),
    scopes: (state.scopes || []).map((scope) => ({
      ...scope,
      pens: scope.pens.map((pen) => (pen.tags ? pen : { ...pen, tags: DEFAULT_PEN_TAGS[pen.id] ?? [] })),
    })),
  }
}


/**
 * v4 replaced the 96-slot arrays with minute intervals. Each run of identical
 * neighbouring slots becomes one entry at 15-minute boundaries, so painted time
 * is preserved exactly; block details are re-attached to whichever entry they
 * overlap. Nothing is lost, and the grid is free to go finer from here on.
 */
export function migrateSlotsToEntries(state: LegacyState): LegacyState {
  if (Array.isArray(state.entries)) return state
  const entries: TimeEntry[] = []
  const details = state.blockDetails ?? []

  for (const [date, scopes] of Object.entries(state.data ?? {})) {
    for (const [scopeId, slots] of Object.entries(scopes ?? {})) {
      if (!Array.isArray(slots)) continue
      let runStart = -1
      let runPen: string | null = null

      const flush = (endSlot: number) => {
        if (runStart < 0 || !runPen) return
        const startMin = runStart * LEGACY_SLOT_MINUTES
        const endMin = Math.min(MINUTES_PER_DAY, (endSlot + 1) * LEGACY_SLOT_MINUTES)
        // Slots past 95 lie outside the day; never write an entry that ends before it starts.
        if (startMin >= endMin) {
          runStart = -1
          runPen = null
          return
        }
        const detail = details.find(
          (d) =>
            d.date === date &&
            d.scopeId === scopeId &&
            d.penId === runPen &&
            d.startSlot <= endSlot &&
            d.endSlot >= runStart,
        )
        entries.push({
          id: rid("te"),
          date,
          scopeId,
          penId: runPen,
          startMin,
          endMin,
          ...(detail
            ? {
                notes: detail.notes,
                title: detail.title,
                pages: detail.pages,
                project: detail.project,
                books: detail.books,
              }
            : {}),
        })
        runStart = -1
        runPen = null
      }

      slots.forEach((penId, index) => {
        if (penId && penId === runPen) return
        flush(index - 1)
        if (penId) {
          runStart = index
          runPen = penId
        }
      })
      flush(slots.length - 1)
    }
  }

  const { data: _data, blockDetails: _blockDetails, ...rest } = state
  return { ...rest, entries, gridStep: state.gridStep ?? DEFAULT_GRID_STEP }
}


export function migrateCompanyAndDepth(state: LegacyState): LegacyState {
  const scopes = [...(state.scopes ?? [])]
  const hasCompany = scopes.some((s) => s.id === "company" || normalizeName(s.name) === "company")
  if (!hasCompany) scopes.push(defaultCompanyScope())
  return {
    ...state,
    scopes: scopes.map((scope) => ({
      ...scope,
      depthLabels: scope.depthLabels?.length ? scope.depthLabels : DEFAULT_DEPTH_LABELS[scope.id],
    })),
  }
}


/**
 * v11 appends Screen Time when the vault has no view with that id or name.
 * Never switches `activeScopeId` — adding a machine grid must not hide Activity.
 */
export function migrateScreenTime(state: LegacyState): LegacyState {
  const scopes = [...(state.scopes ?? [])]
  const hasScreenTime = scopes.some(isScreenTimeScope)
  if (!hasScreenTime) scopes.push(defaultScreenTimeScope())
  return {
    ...state,
    scopes: scopes.map((scope) => ({
      ...scope,
      depthLabels: scope.depthLabels?.length ? scope.depthLabels : DEFAULT_DEPTH_LABELS[scope.id],
    })),
  }
}


/**
 * v12 appends iPhone Screen Time / Calls / Texts when missing (id or name).
 * Never switches `activeScopeId`. Never touches Mac `screentime`.
 */
export function migrateIphoneScreenTime(state: LegacyState): LegacyState {
  const scopes = [...(state.scopes ?? [])]
  if (!scopes.some(isIphoneScreenTimeScope)) scopes.push(defaultIphoneScreenTimeScope())
  if (!scopes.some(isIphoneCallsScope)) scopes.push(defaultIphoneCallsScope())
  if (!scopes.some(isIphoneTextsScope)) scopes.push(defaultIphoneTextsScope())
  return { ...state, scopes }
}


export function migrateRecentPens(state: LegacyState): LegacyState {
  const latest = lastUsedFromEntries(state.entries ?? [])
  return {
    ...state,
    penSort: state.penSort ?? "recent",
    scopes: (state.scopes ?? []).map((scope) => ({
      ...scope,
      pens: scope.pens.map((pen) =>
        pen.lastUsedAt || !latest[pen.id] ? pen : { ...pen, lastUsedAt: latest[pen.id] },
      ),
    })),
  }
}


/**
 * If the saved view has never been painted and another view has, open that one
 * instead. Adding a view used to switch to it immediately; a vault that last
 * looked at an empty "discrete events" (one Default pen) then showed 0% on
 * every date while Activity still held every hour.
 */
export function restoreOccupiedScope(state: LegacyState): LegacyState {
  const entries = state.entries ?? []
  const scopes = state.scopes ?? []
  if (entries.length === 0) return state
  if (entries.some((entry) => entry.scopeId === state.activeScopeId)) return state
  const fallback = scopes.find((scope) => entries.some((entry) => entry.scopeId === scope.id))
  if (!fallback) return state
  return {
    ...state,
    activeScopeId: fallback.id,
    selectedPenId: fallback.pens[0]?.id ?? state.selectedPenId,
  }
}


/** Keep detail chips and counts-as children the same set. See `lib/pen-detail-sync.ts`. */
export function scopesWithDetails(scopes: TrackScope[]): TrackScope[] {
  return scopes.map((scope) => ({
    ...scope,
    pens: syncScopeDetails(scope.pens, (kind) => rid(kind)).pens,
  }))
}


export function syncOneScope(scopes: TrackScope[], scopeId: string): { scopes: TrackScope[]; droppedVariantIds: string[] } {
  const droppedVariantIds: string[] = []
  const next = scopes.map((scope) => {
    if (scope.id !== scopeId) return scope
    const synced = syncScopeDetails(scope.pens, (kind) => rid(kind))
    droppedVariantIds.push(...synced.droppedVariantIds)
    return { ...scope, pens: synced.pens }
  })
  return { scopes: next, droppedVariantIds }
}


export function withoutVariantIds(entries: TimeEntry[], dropped: string[]): TimeEntry[] {
  if (!dropped.length) return entries
  const gone = new Set(dropped)
  return entries.map((entry) =>
    entry.variantIds?.some((id) => gone.has(id))
      ? { ...entry, variantIds: normalizeIds(entry.variantIds.filter((id) => !gone.has(id))) }
      : entry,
  )
}


export function migrate(persisted: unknown, version: number): LegacyState {
  let state = (persisted ?? {}) as LegacyState
  if (version < 3) state = migrateTags(state)
  if (version < 4) state = migrateSlotsToEntries(state)
  if (version < 5) state = { ...state, dayNotes: state.dayNotes ?? {} }
  if (version < 6) state = migrateCompanyAndDepth(state)
  if (version < 7) state = migrateRecentPens(state)
  if (version < 8) state = restoreOccupiedScope(state)
  if (version < 9) {
    state = {
      ...state,
      untrackedNotes: state.untrackedNotes ?? {},
      hiddenPenIds: state.hiddenPenIds ?? {},
      infiniteDay: state.infiniteDay ?? false,
      infiniteWeek: state.infiniteWeek ?? false,
      confirmedEventIds: state.confirmedEventIds ?? [],
    }
  }
  if (version < 10) {
    state = {
      ...state,
      infiniteScroll: state.infiniteScroll ?? Boolean(state.infiniteDay || state.infiniteWeek),
    }
  }
  if (version < 11) state = migrateScreenTime(state)
  if (version < 12) state = migrateIphoneScreenTime(state)
  if (version < 13) {
    const scopes = scopesWithDetails(state.scopes ?? [])
    state = { ...state, scopes }
  }
  if (version < 14) state = migrateParentLists(state)
  if (version < ENABLE_CYCLE_TRACKING_INTRODUCED_AT) state = fillEnableCycleTracking(state)
  if (version < 16 && state.entries) state = { ...state, entries: withWalkSourceNote(state.entries) }
  return state
}


/**
 * v15 only, and only when the key was absent. Leaves every other field as it
 * was. Does not touch `brain2-cycle-marks`. An explicit true or false stays.
 */
export function fillEnableCycleTracking(state: LegacyState): LegacyState {
  if (typeof state.enableCycleTracking === "boolean") return state
  return { ...state, enableCycleTracking: true }
}


/** Test seam for the persist migrate. Same function the store runs. */
export function migrateTimeTrackingState(persisted: unknown, version: number): LegacyState {
  return migrate(persisted, version)
}


/** Copy a lone `parentId` into `parentIds`. The display parent stays `parentId`. */
export function migrateParentLists(state: LegacyState): LegacyState {
  return {
    ...state,
    scopes: (state.scopes ?? []).map((scope) => ({
      ...scope,
      pens: (scope.pens ?? []).map((pen) => {
        const ids = penParentIds(pen)
        if (!ids.length) return pen
        return assignParents(pen, ids)
      }),
    })),
  }
}
