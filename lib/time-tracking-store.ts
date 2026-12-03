/**
 * lib/time-tracking-store.ts — TimeGrid-style life tracker
 *
 * A color-grid tracker modeled after the Brain2 "TimeGrid". The user paints the
 * day with a "pen"; pens are grouped into independent *scopes* (Activity,
 * Location, Mood) so the same minute can be labeled along several dimensions,
 * each viewed and edited separately. This is the primary capture surface — what
 * the header Now popup and the Home → Tracking tab render.
 *
 * Writes that change time, pens, or tags push onto `lib/action-history.ts` so
 * Cmd/Ctrl-Z can reverse a stroke. Selection and cell-size changes do not.
 *
 * ## Minutes, not slots
 *
 * Time is stored as **intervals** (`lib/time-entries.ts`), not a fixed array of
 * 15-minute slots. That buys minute-accurate tracking without paying for 1440
 * mostly-empty cells per scope per day, and it gives every painted block an
 * identity — so it can be listed, renamed, split, and deleted in the Activity Log
 * instead of being just a color. `gridStep` controls how coarsely the grid draws
 * and paints (1/5/10/15/30 min); it never changes what is stored.
 *
 * ## Three ways to label a minute
 *
 * - **Pen** — the label itself. One **primary** pen per minute per scope (grid
 *   color), plus optional **secondaries** that still feed tags/habits. A pen
 *   may sit under other pens in the same view (`parentIds`, display parent
 *   mirrored on `parentId`): "walk to the beach" can count as both Exercise
 *   and Out. Painting always writes the specific pen; `displayDepth` follows
 *   the first parent (`lib/pen-tree.ts`). A pen may also carry
 *   **actionFormats** that log a Done-today row when a block is painted.
 * - **Variant / detail** — a finer cut *within* a pen ("Exercise" → Walk, Gym).
 *   Several may be true at once. Each detail is also a pen that **counts as**
 *   this one (`PenVariant.penId` + `parentId`), so the chip list and the tree
 *   stay the same set. Overlapping labels stay on the block; the child pen is
 *   how that detail rolls up. A detail may instead point at a pen in **another
 *   view** (`PenVariant.scopeId`): Activity "Hanging out" broken down by Company
 *   people. That detail is a label only — no counts-as link crosses views, and
 *   its name and color follow the other view's pen.
 * - **Tag** — a cross-scope label from a shared library. Tags join Tracking to
 *   the Habits tab: a daily habit links tags and every minute painted with a
 *   matching pen counts toward its goal (`lib/tracked-time.ts` rolls up per tag,
 *   `lib/habit-tracking-sync.ts` writes the result).
 *
 * A stroke is **certain** unless the block is marked `precision: "estimated"`.
 * Data can drop assumed time. Done items and imports that are already
 * estimated confirm into a normal block; the hatch is the assumption.
 *
 * Persisted to localStorage under `brain2-timegrid-store`. Persist **v15**
 * turns on `enableCycleTracking` only when an older blob omitted the key.
 * A new store is created at v15 with the flag false and does not take that
 * branch. `cycleDetailsOpen` is the privacy latch on that same blob (default
 * closed). A missing key stays closed, so it does not take a persist version.
 * Persist **v14**
 * copies each `parentId` into `parentIds` and keeps `parentId` as the display
 * parent. Persist **v13**
 * links each detail to the pen that counts as its parent (`PenVariant.penId`),
 * so Walk under Exercise and a Walk pen are one fact. **v12**
 * appends **iPhone Screen Time**, **iPhone Calls**, and **iPhone Texts**
 * (Telegram / Shortcuts pings, not Apple export or CallKit) without switching
 * `activeScopeId`. **v11** appends the **Screen Time** view
 * (ActivityWatch meaning, not a window watcher) without switching
 * `activeScopeId`. **v10** folds infinite day/week into one
 * `infiniteScroll` flag. **v9** adds hidden pens, untracked-gap notes, and
 * confirmed Day Log events. **v8** snaps the active view back to one that
 * actually has paint when the current view is empty (a leftover "Add view" was
 * hiding every date). **v7** stamps `lastUsedAt` from existing paint so Recent
 * sort works on older vaults. v6 adds the Company view, pen parents, and
 * per-view display depth. v5 added `dayNotes`. Bottom notes live in
 * `lib/day-notes-persist.ts` (`brain2-tracking-day-notes`) as an append log so a
 * hub pick of this blob cannot wipe the scratch pad. This persist blob does not
 * rewrite `dayNotes` on every submit. Persist merge and `lib/vault-guard.js`
 * overlay that dedicated map onto a richer hub of entries. Screen Time prefs
 * live in `lib/screentime/prefs.ts` (`brain2-screentime-prefs`), not this blob.
 * Target: MongoDB `timeIntervals` collection (see docs/SPEC_MAPPING.md §12).
 */
"use client"

import { mergePenState, type PenFace } from "@/lib/pen-merge"
import { create } from "zustand"
import { persist } from "zustand/middleware"
import { createCogsJSONStorage, registerPersistRehydrator } from "@/lib/persist-storage"
import { persistKey } from "@/lib/storage-keys"
import { withWalkSourceNote } from "@/lib/phone-sync/walks"
import { getDayNotesPersist, hydrateDayNotesFromStorage, mergeDayNotes, seedDayNotesPersist, setDayNotePersist } from "@/lib/day-notes-persist"
import {
  DEFAULT_GRID_STEP,
  DEFAULT_WEEK_STEP,
  MINUTES_PER_DAY,
  clearWrappingRange,
  entriesForDay,
  mergeAdjacent,
  moveEntry,
  normalizeIds,
  normalizeSecondaryPenIds,
  paintWrappingRange,
  splitEntry,
  wrappingSlices,
  untrackedNoteKey,
  type GridSpan,
  type GridStep,
  type PaintRangeInput,
  type TimeEntry,
  type TimeEntryCreator,
  type TrackingPrecision,
  type WeekStep,
} from "@/lib/time-entries"
import { assignParents, DEFAULT_DEPTH_LABELS, penAtDepth, penParentIds, wouldCycle, type DisplayDepth } from "@/lib/pen-tree"
import { syncScopeDetails } from "@/lib/pen-detail-sync"
import { lastUsedFromEntries, type PenSortMode } from "@/lib/pen-sort"
import {
  applyPenLinks,
  attachCompanion as attachCompanionTo,
  mirrorCrossViewDetails,
  type DetailWindow,
  type CompanionTarget,
  type PenLink,
} from "@/lib/entry-links"
import { isRestoring, rememberWorld } from "@/lib/action-history"
import { BUILTIN_PEN_LEVELS, scopeLevels, type ScopeLevel } from "@/lib/pen-levels"
import type { PenField } from "@/lib/pen-fields"
import { keepCoordOnRename, type PenPlace } from "@/lib/pen-place"
import { scrubDeletedCatalogTag } from "@/lib/catalog-tag-scrub"
import { normalizeTag } from "@/lib/links"
import { compactMoodReading } from "@/lib/mood-reading"
import { compactNowObjectives } from "@/lib/now-objective"
import { compactSpend } from "@/lib/spend"
import { currentItemWriteClient, peekItemWriteAttribution } from "@/lib/item-write-source"

export type { PenLink, CompanionTarget } from "@/lib/entry-links"

export { MINUTES_PER_DAY, type GridSpan, type GridStep, type TimeEntry, type TimeEntryKind, type TrackingPrecision, type WeekStep } from "@/lib/time-entries"
export type { DisplayDepth } from "@/lib/pen-tree"
export type { PenSortMode } from "@/lib/pen-sort"

/**
 * A cross-scope label attached to pens. Tags are the join key between Tracking
 * and daily habits (`lib/tracked-time.ts`, `lib/habit-tracking.ts`).
 */
export interface TrackTag {
  id: string
  name: string
  color: string
  /**
   * Detail fields every block on a pen with this tag asks for (`lib/pen-fields.ts`).
   * Omitted on the Work tag means Project / context; `[]` turns that off.
   */
  fields?: PenField[]
}

/**
 * A finer cut within a pen, and the pen that cut *is*.
 * Several may be true over the same minutes — an hour of conversation can be
 * with Carl *and* Margaret — so they live on the entry as a list. The parent
 * block stays one span. `penId` is that option's own pen, which counts as this
 * one (`TrackPen.parentId`). Adding a detail creates that pen; nesting a pen
 * adds the detail. See `lib/pen-detail-sync.ts`.
 */
export interface PenVariant {
  id: string
  name: string
  /** Falls back to the pen's color when unset. */
  color?: string
  /** The pen this detail is. That pen's `parentId` is the pen that owns the detail. */
  penId?: string
  /**
   * Set only when `penId` lives in another view (a cross-view detail). Its
   * name and color mirror that pen; no counts-as link is made, and
   * `lib/pen-detail-sync.ts` leaves it alone.
   */
  scopeId?: string
}

export interface TrackPen {
  id: string
  name: string
  color: string
  /**
   * Another pen in this same view this one counts as. "Taking out the trash"
   * under Cleaning; "Balboa Park" under "At the park" under Out under Mexico.
   * Painting writes this pen. Display depth picks which ancestor you see.
   */
  parentId?: string
  /**
   * Every pen this one counts as, display parent first. Older vaults omit
   * this; readers treat `parentId` as a one-element list. Persist **v14**
   * fills it without dropping `parentId`.
   */
  parentIds?: string[]
  /** `TrackTag` ids. A pen may carry several tags. */
  tags?: string[]
  /**
   * A module whose active sessions are painted with this pen (`lib/module-session-apply.ts`).
   * "Speed Read" sessions land on the `speedreading` pen. Omitted on every other pen. No persist bump.
   */
  moduleFeed?: { moduleId: string }
  /** What the variants answer, e.g. "Who?". Shown as the picker's heading. */
  variantLabel?: string
  variants?: PenVariant[]
  /** Epoch ms of the last stroke (or creation). Drives Recent sort. */
  lastUsedAt?: number
  /**
   * Epoch ms of the last name, color, or settings edit. A persist merge keeps
   * the newer stamp so a stale snapshot cannot paint the old color back.
   */
  editedAt?: number
  /**
   * Standing cross-scope implications: "Hugh's House always means Social".
   * Applied on every stroke by `lib/entry-links.ts`, which only ever fills
   * minutes the other scope left blank.
   */
  links?: PenLink[]
  /**
   * Templates that turn a painted block into a Done-today action
   * (`lib/pen-action-format.ts`). Empty/omitted means this pen does not log.
   * Several templates can compete: the most specific whose variables are all
   * present wins. Separate from habit tag links.
   */
  actionFormats?: PenActionFormat[]
  /**
   * Optional photograph / orb used in place of the solid color on the grid.
   * The image tiles across that pen's cells as a mosaic. Color remains the
   * fallback (palette bead, totals, assumed hatch).
   */
  image?: string
  /**
   * Named level category in this view (`TrackScope.levels`, `lib/pen-levels.ts`):
   * Ocean Beach is a Neighborhood, San Diego a City. `""` clears a built-in one.
   */
  levelId?: string
  /** Detail fields every block on this pen asks for (`lib/pen-fields.ts`). */
  fields?: PenField[]
  /**
   * Location pens: an address, a zip, and attached coordinates
   * (`lib/pen-place.ts`). Another name for the same place, not "counts as";
   * a GPS fix inside one is this pen.
   */
  place?: PenPlace
  /**
   * iPhone Texts / iPhone Calls: the People I Know item this pen belongs to.
   * The pen shows that person's name (`lib/phone-sync/person-links.ts`).
   */
  personId?: string
  /** iPhone Texts / iPhone Calls: the number or email this pen was made for, normalized. */
  handle?: string
}

/**
 * One default-action template on a pen. `{minutes}`, `{hours}`, `{location}`,
 * `{project}`, `{name}` and kin are substituted from the block.
 */
export interface PenActionFormat {
  id: string
  /** e.g. "Went for a {minutes} minute walk at {location}" */
  template: string
}

export interface TrackScope {
  id: string
  name: string
  pens: TrackPen[]
  /**
   * Which ancestor of a painted pen this view currently shows. `null` / omitted
   * is Exact — the leaf that was painted. `0` is the root category.
   */
  displayDepth?: DisplayDepth
  /** Names for the depth buttons, last one being Exact. See `DEFAULT_DEPTH_LABELS`. */
  depthLabels?: string[]
  /**
   * Named level categories, broadest first (`lib/pen-levels.ts`). Omitted means
   * the built-in set for this view; `[]` means none.
   */
  levels?: ScopeLevel[]
}

interface TimeTrackingState {
  scopes: TrackScope[]
  /** Tag library shared by every scope. */
  tags: TrackTag[]
  /** Every tracked block, across all days and scopes. */
  entries: TimeEntry[]
  /**
   * Ids removed on purpose (delete, clear, split, a paint that ate a neighbor).
   * A union of two snapshots must not paint them back. Generated Screen Time
   * and sleep rows are not listed here — the sync that refreshes their batch
   * replaces them.
   */
  removedEntryIds: string[]
  /**
   * Plain-text scratch notes keyed by local calendar day (`YYYY-MM-DD`).
   * Mirrored to `cogs-tracking-day-notes` so the jot survives a hub pick
   * of this blob. Lives under every Tracking view so a jot on the grid is
   * still there on the Activity Log and Day Log for the same date.
   */
  dayNotes: Record<string, string>
  /** Dates (or period keys) whose day note is private (`lib/secrets.ts`). Kept in the timegrid blob, not with the note text. */
  secretDayNotes?: Record<string, true>
  /** Cell size the grid draws and paints with. Storage stays minute-accurate. */
  gridStep: GridStep
  /** Whether the grid shows one day or a whole week. Purely a way of looking. */
  gridSpan: GridSpan
  /** Cell size for the week grid, which cannot afford the day grid's finest. */
  weekStep: WeekStep
  activeScopeId: string
  selectedPenId: string | null
  /** Variants applied to the next painted block. */
  selectedVariantIds: string[]
  /** How the palette lists pens. Default Recent. */
  penSort: PenSortMode

  setActiveScope: (id: string) => void
  setSelectedPen: (id: string | null) => void
  setPenSort: (mode: PenSortMode) => void
  setGridStep: (step: GridStep) => void
  setGridSpan: (span: GridSpan) => void
  setWeekStep: (step: WeekStep) => void
  setSelectedVariants: (ids: string[]) => void
  toggleSelectedVariant: (id: string) => void

  addScope: (name: string) => void
  removeScope: (id: string) => void
  renameScope: (id: string, name: string) => void
  setScopeDisplayDepth: (scopeId: string, depth: DisplayDepth) => void
  setScopeDepthLabels: (scopeId: string, labels: string[]) => void
  /** Replace a view's level categories (broadest first). Pens on a removed level lose it. */
  setScopeLevels: (scopeId: string, levels: ScopeLevel[]) => void
  /** Put one pen on a level, or clear it with `undefined`. */
  setPenLevel: (scopeId: string, penId: string, levelId: string | undefined) => void

  /** Returns the new pen's id so callers can select it straight away. */
  addPen: (scopeId: string, pen: Omit<TrackPen, "id">) => string
  updatePen: (scopeId: string, pen: TrackPen) => void
  removePen: (scopeId: string, penId: string) => void
  /**
   * Fold `dropId` into `keepId` for good (`lib/pen-merge.ts`): its blocks,
   * children, details and links move over; `face` picks the surviving name,
   * color and photograph. Same view only. Returns blocks rewritten.
   */
  mergePens: (scopeId: string, keepId: string, dropId: string, face?: PenFace) => number
  /** Nest `penId` under one parent. `null` makes it a root. Display parent = that id. */
  setPenParent: (scopeId: string, penId: string, parentId: string | null) => void
  /**
   * Replace the counts-as list. The first id is the display parent (**Show as**
   * follows it). Ids that would cycle are dropped. `[]` makes the pen a root.
   */
  setPenParents: (scopeId: string, penId: string, parentIds: string[]) => void

  /** Returns the new variant's id. Re-uses an existing same-named one. */
  addVariant: (scopeId: string, penId: string, name: string, color?: string) => string
  updateVariant: (scopeId: string, penId: string, variant: PenVariant) => void
  removeVariant: (scopeId: string, penId: string, variantId: string) => void
  /**
   * A detail of `penId` that is a pen in another view (`targetScopeId`).
   * Returns the variant id; re-uses one already linked to that pen. "" when
   * either pen is missing or the views are the same.
   */
  addCrossViewDetail: (scopeId: string, penId: string, targetScopeId: string, targetPenId: string) => string
  /**
   * Name a set of pens in one view as a group: a new pen whose details are
   * those members (each member also counts as the group). One undo step.
   * Returns the group pen id, or "" when the name is empty or under two members.
   */
  addPenGroup: (scopeId: string, name: string, color: string, memberIds: string[]) => string

  /** Creates the tag (or returns the id of an existing same-named one). */
  addTag: (name: string, color?: string) => string
  updateTag: (tag: TrackTag) => void
  removeTag: (id: string) => void
  setPenTags: (scopeId: string, penId: string, tagIds: string[]) => void
  /** Standing "this pen also means that pen" rules — see `lib/entry-links.ts`. */
  setPenLinks: (scopeId: string, penId: string, links: PenLink[]) => void

  /** Paint a companion block across one block's window in another scope. */
  attachCompanion: (entryId: string, target: CompanionTarget, options?: { overwrite?: boolean }) => void
  /**
   * Agree cross-view details with the views they name over one window
   * (`mirrorCrossViewDetails` in `lib/entry-links.ts`): Hanging out · Carl
   * puts Carl in Company, and Company · Carl ticks Carl on Hanging out.
   */
  mirrorDetails: (window: DetailWindow) => void

  /** Replace the plaintext notes for one local calendar day. Empty text drops the key. */
  setDayNotes: (date: string, text: string) => void
  setDayNoteSecret: (date: string, secret: boolean) => void
  /**
   * Notes on an untracked gap (Activity Log). Keyed by date|scope|start|end.
   * Empty text drops the key.
   */
  untrackedNotes: Record<string, string>
  setUntrackedNote: (date: string, scopeId: string, startMin: number, endMin: number, text: string) => void
  /**
   * Per-view hidden pens. Hidden pens stay in the vault and keep their paint;
   * they just leave the well so the palette stays the pens you actually use.
   */
  hiddenPenIds: Record<string, string[]>
  toggleHiddenPen: (scopeId: string, penId: string) => void
  /** One continuous strip (time left-to-right, day rows + week bands). */
  infiniteScroll: boolean
  setInfiniteScroll: (value: boolean) => void
  /** Calendar events the Day Log has confirmed into tracked blocks. */
  confirmedEventIds: string[]
  confirmEventId: (id: string) => void
  /**
   * Tracking log cycle section. False on a new store. Persist v15 sets it
   * true only when an older blob had no such key. Marks stay in
   * `brain2-cycle-marks`; this flag does not read or write them.
   */
  enableCycleTracking: boolean
  setEnableCycleTracking: (value: boolean) => void
  /**
   * Privacy open for cycle details. False (concealed) on a new store and when
   * an older blob omitted the key. Independent of `enableCycleTracking`: the
   * feature can stay on while the phase line, marks, and reading stay hidden.
   * No persist bump — omitted means closed. Does not read `brain2-cycle-marks`.
   */
  cycleDetailsOpen: boolean
  setCycleDetailsOpen: (value: boolean) => void

  /** Paint `[startMin, endMin)`. A null pen erases. `endMin` earlier than `startMin` continues onto the next day. */
  paintMinutes: (
    date: string,
    scopeId: string,
    startMin: number,
    endMin: number,
    penId: string | null,
    variantIds?: string[],
    spanId?: string,
    precision?: TrackingPrecision,
    extras?: Partial<
      Pick<
        PaintRangeInput,
        | "title"
        | "notes"
        | "kind"
        | "startEventId"
        | "endEventId"
        | "tagIds"
        | "secondaryPenIds"
        | "endDate"
        | "estimateOf"
        | "moodReading"
        | "eventKind"
        | "intakeClass"
        | "clockCertainty"
        | "spendAmount"
        | "spendOn"
        | "spendSource"
        | "taskId"
        | "stepId"
        | "nowObjectives"
      >
    >,
  ) => void
  clearDay: (date: string, scopeId: string) => void

  updateEntry: (id: string, patch: Partial<Omit<TimeEntry, "id">>, wrapEndDate?: string) => void
  removeEntry: (id: string) => void
  /**
   * Adds blocks without clearing what they cover, and drops `removeIds`, in one step.
   * Only autodetected LLM blocks use it: two of them may overlap until someone sets the true bounds.
   * Returns the new ids.
   */
  layerEntries: (add: Omit<TimeEntry, "id">[], removeIds?: string[]) => string[]
  splitEntryAt: (id: string, atMin: number) => void
  moveEntryTo: (id: string, startMin: number, endMin: number) => void
  entriesFor: (date: string, scopeId: string) => TimeEntry[]
}

/** Who is writing right now: the open write frame (BIM, LLM Accept), else a hand stroke on this shell. */
function creatorNow(): TimeEntryCreator {
  const frame = peekItemWriteAttribution()
  const client = frame?.client ?? currentItemWriteClient()
  return { surface: frame?.surface ?? "user", ...(client ? { client } : {}) }
}

const rid = (p: string) => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

export const TAG_PALETTE = [
  "#2563eb",
  "#10b981",
  "#f59e0b",
  "#ec4899",
  "#8b5cf6",
  "#0ea5e9",
  "#ef4444",
  "#84cc16",
]

/** Offered when creating a pen, so new pens do not all come out indigo. */
export const PEN_PALETTE = [
  "#2563eb",
  "#0ea5e9",
  "#10b981",
  "#84cc16",
  "#eab308",
  "#f59e0b",
  "#f97316",
  "#ef4444",
  "#ec4899",
  "#a855f7",
  "#8b5cf6",
  "#64748b",
]

/** Stable palette color for a pen id. The same id always lands on the same swatch. */
export function stablePenColor(id: string): string {
  let hash = 0
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0
  return PEN_PALETTE[hash % PEN_PALETTE.length]
}

/**
 * A painted block whose pen was dropped from the scope still counts in the
 * footer and used to vanish from the grid. Put a pen back so the block has a
 * name and a stable color. The original color is gone; this only covers that hole.
 */
export function scopesWithRecoveredPens(
  scopes: TrackScope[] | undefined,
  entries: TimeEntry[] | undefined,
): TrackScope[] | undefined {
  if (!scopes) return scopes
  if (!entries?.length) return scopes
  const known = new Set<string>()
  for (const scope of scopes) {
    for (const pen of scope.pens) known.add(pen.id)
  }
  const additions = new Map<string, TrackPen[]>()
  for (const entry of entries) {
    const ids = [entry.penId, ...(entry.secondaryPenIds ?? [])]
    for (const penId of ids) {
      if (!penId || known.has(penId)) continue
      const scopeId = scopes.some((scope) => scope.id === entry.scopeId) ? entry.scopeId : scopes[0]?.id
      if (!scopeId) continue
      const pen: TrackPen = {
        id: penId,
        name: entry.title?.trim() || "Recovered pen",
        color: stablePenColor(penId),
      }
      const list = additions.get(scopeId) ?? []
      list.push(pen)
      additions.set(scopeId, list)
      known.add(penId)
    }
  }
  if (additions.size === 0) return scopes
  return scopes.map((scope) => {
    const add = additions.get(scope.id)
    return add ? { ...scope, pens: [...scope.pens, ...add] } : scope
  })
}

/** The seeded tag library. Exported so tests can restore a clean slate. */
export const defaultTags = (): TrackTag[] => [
  { id: "tag-work", name: "Work", color: "#2563eb" },
  { id: "tag-rest", name: "Rest", color: "#10b981" },
  { id: "tag-exercise", name: "Exercise", color: "#f59e0b" },
  { id: "tag-social", name: "Social", color: "#ec4899" },
  { id: "tag-cleaning", name: "Cleaning", color: "#8b5cf6" },
  { id: "tag-sleep", name: "Sleep", color: "#1e293b" },
]

/** Tags pre-attached to the seeded pens, so the habit link works out of the box. */
const DEFAULT_PEN_TAGS: Record<string, string[]> = {
  "act-work": ["tag-work"],
  "act-rest": ["tag-rest"],
  "act-exercise": ["tag-exercise"],
  "act-social": ["tag-social"],
  "act-chores": ["tag-cleaning"],
  "act-sleep": ["tag-sleep"],
}

/** Who you were with — a dimension of its own, not an Activity called "hanging out". */
export function defaultCompanyScope(): TrackScope {
  return {
    id: "company",
    name: "Company",
    depthLabels: DEFAULT_DEPTH_LABELS.company,
    pens: [
      { id: "co-alone", name: "Alone", color: "#64748b" },
      { id: "co-together", name: "Together", color: "#f59e0b" },
      {
        id: "co-talking",
        name: "In conversation",
        color: "#ec4899",
        parentId: "co-together",
        variantLabel: "Who?",
      },
    ],
  }
}

/** ActivityWatch meaning — apps under category roots. Not a window watcher. */
export const SCREENTIME_SCOPE_ID = "screentime"

export const SCREENTIME_CATEGORY_PENS: TrackPen[] = [
  { id: "st-cat-work", name: "Work", color: "#2563eb" },
  { id: "st-cat-communication", name: "Communication", color: "#ec4899" },
  { id: "st-cat-browsing", name: "Browsing", color: "#0ea5e9" },
  { id: "st-cat-media", name: "Media", color: "#8b5cf6" },
  { id: "st-cat-system", name: "System", color: "#64748b" },
  { id: "st-cat-other", name: "Other", color: "#f59e0b" },
]

const normalizeName = (name: string) => name.trim().toLowerCase()

export function isScreenTimeScope(scope: Pick<TrackScope, "id" | "name">): boolean {
  return scope.id === SCREENTIME_SCOPE_ID || normalizeName(scope.name) === "screen time"
}

export function findScreenTimeScope(scopes: TrackScope[]): TrackScope | undefined {
  return scopes.find(isScreenTimeScope)
}

export function defaultScreenTimeScope(): TrackScope {
  return {
    id: SCREENTIME_SCOPE_ID,
    name: "Screen Time",
    depthLabels: DEFAULT_DEPTH_LABELS.screentime,
    pens: SCREENTIME_CATEGORY_PENS.map((pen) => ({ ...pen })),
  }
}

/** Phone pings — Telegram / Shortcuts. Not Mac ActivityWatch. Distinct pen ids. */
export const IPHONE_SCREENTIME_SCOPE_ID = "iphone-screentime"

export const IPHONE_SCREENTIME_CATEGORY_PENS: TrackPen[] = [
  { id: "iphone-st-cat-work", name: "Work", color: "#2563eb" },
  { id: "iphone-st-cat-communication", name: "Communication", color: "#ec4899" },
  { id: "iphone-st-cat-browsing", name: "Browsing", color: "#0ea5e9" },
  { id: "iphone-st-cat-media", name: "Media", color: "#8b5cf6" },
  { id: "iphone-st-cat-system", name: "System", color: "#64748b" },
  { id: "iphone-st-cat-other", name: "Other", color: "#f59e0b" },
]

export function isIphoneScreenTimeScope(scope: Pick<TrackScope, "id" | "name">): boolean {
  return scope.id === IPHONE_SCREENTIME_SCOPE_ID || normalizeName(scope.name) === "iphone screen time"
}

export function findIphoneScreenTimeScope(scopes: TrackScope[]): TrackScope | undefined {
  return scopes.find(isIphoneScreenTimeScope)
}

export function defaultIphoneScreenTimeScope(): TrackScope {
  return {
    id: IPHONE_SCREENTIME_SCOPE_ID,
    name: "iPhone Screen Time",
    depthLabels: DEFAULT_DEPTH_LABELS["iphone-screentime"],
    pens: IPHONE_SCREENTIME_CATEGORY_PENS.map((pen) => ({ ...pen })),
  }
}

/** People you called — Telegram / Shortcuts. Not a CallKit watcher. */
export const IPHONE_CALLS_SCOPE_ID = "iphone-calls"

export function isIphoneCallsScope(scope: Pick<TrackScope, "id" | "name">): boolean {
  return scope.id === IPHONE_CALLS_SCOPE_ID || normalizeName(scope.name) === "iphone calls"
}

export function findIphoneCallsScope(scopes: TrackScope[]): TrackScope | undefined {
  return scopes.find(isIphoneCallsScope)
}

export function defaultIphoneCallsScope(): TrackScope {
  return {
    id: IPHONE_CALLS_SCOPE_ID,
    name: "iPhone Calls",
    depthLabels: DEFAULT_DEPTH_LABELS["iphone-calls"],
    pens: [],
  }
}

/** Texts you sent us — Telegram / Share Sheet. Not an iMessage interceptor. */
export const IPHONE_TEXTS_SCOPE_ID = "iphone-texts"

export function isIphoneTextsScope(scope: Pick<TrackScope, "id" | "name">): boolean {
  return scope.id === IPHONE_TEXTS_SCOPE_ID || normalizeName(scope.name) === "iphone texts"
}

/**
 * Screen Time, iPhone Screen Time, iPhone Calls, and iPhone Texts arrive from
 * a sync. The block editor shows a row only when one of those blocks already
 * covers the window. It does not offer Attach.
 */
export function isImportedCompanionScope(scope: Pick<TrackScope, "id" | "name">): boolean {
  return (
    isScreenTimeScope(scope) ||
    isIphoneScreenTimeScope(scope) ||
    isIphoneCallsScope(scope) ||
    isIphoneTextsScope(scope)
  )
}

export function findIphoneTextsScope(scopes: TrackScope[]): TrackScope | undefined {
  return scopes.find(isIphoneTextsScope)
}

export function defaultIphoneTextsScope(): TrackScope {
  return {
    id: IPHONE_TEXTS_SCOPE_ID,
    name: "iPhone Texts",
    depthLabels: DEFAULT_DEPTH_LABELS["iphone-texts"],
    pens: [],
  }
}

/** The seeded scopes and pens. Exported so tests can restore a clean slate. */
export const defaultScopes = (): TrackScope[] => [
  {
    id: "activity",
    name: "Activity",
    depthLabels: DEFAULT_DEPTH_LABELS.activity,
    pens: [
      { id: "act-work", name: "Work", color: "#2563eb", tags: ["tag-work"], variantLabel: "What on?" },
      { id: "act-rest", name: "Rest", color: "#10b981", tags: ["tag-rest"] },
      { id: "act-exercise", name: "Exercise", color: "#f59e0b", tags: ["tag-exercise"], variantLabel: "Which?" },
      { id: "act-social", name: "Social", color: "#ec4899", tags: ["tag-social"], variantLabel: "Who with?" },
      { id: "act-chores", name: "Chores", color: "#8b5cf6", tags: ["tag-cleaning"] },
      { id: "act-sleep", name: "Sleep", color: "#1e293b", tags: ["tag-sleep"] },
    ],
  },
  {
    id: "location",
    name: "Location",
    depthLabels: DEFAULT_DEPTH_LABELS.location,
    pens: [
      { id: "loc-home", name: "Home", color: "#16a34a" },
      { id: "loc-work", name: "Work", color: "#0ea5e9" },
      { id: "loc-out", name: "Outside", color: "#f97316" },
      { id: "loc-transit", name: "Transit", color: "#a855f7" },
    ],
  },
  {
    id: "mood",
    name: "Mood",
    depthLabels: DEFAULT_DEPTH_LABELS.mood,
    pens: [
      { id: "mood-great", name: "Great", color: "#22c55e" },
      { id: "mood-good", name: "Good", color: "#84cc16" },
      { id: "mood-meh", name: "Meh", color: "#eab308" },
      { id: "mood-low", name: "Low", color: "#ef4444" },
    ],
  },
  defaultCompanyScope(),
  defaultScreenTimeScope(),
  defaultIphoneScreenTimeScope(),
  defaultIphoneCallsScope(),
  defaultIphoneTextsScope(),
]

/** Drop links pointing at something that no longer exists. */
function withoutLinksTo(pen: TrackPen, matches: (link: PenLink) => boolean): TrackPen {
  if (!pen.links?.some(matches)) return pen
  const kept = pen.links.filter((l) => !matches(l))
  return { ...pen, links: kept.length ? kept : undefined }
}

// ---- migration --------------------------------------------------------------

const LEGACY_SLOT_MINUTES = 15

interface LegacyBlockDetail {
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

interface LegacyState {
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
const ENABLE_CYCLE_TRACKING_INTRODUCED_AT = 15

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
function migrateTags(state: LegacyState): LegacyState {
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

function syncOneScope(scopes: TrackScope[], scopeId: string): { scopes: TrackScope[]; droppedVariantIds: string[] } {
  const droppedVariantIds: string[] = []
  const next = scopes.map((scope) => {
    if (scope.id !== scopeId) return scope
    const synced = syncScopeDetails(scope.pens, (kind) => rid(kind))
    droppedVariantIds.push(...synced.droppedVariantIds)
    return { ...scope, pens: synced.pens }
  })
  return { scopes: next, droppedVariantIds }
}

function withoutVariantIds(entries: TimeEntry[], dropped: string[]): TimeEntry[] {
  if (!dropped.length) return entries
  const gone = new Set(dropped)
  return entries.map((entry) =>
    entry.variantIds?.some((id) => gone.has(id))
      ? { ...entry, variantIds: normalizeIds(entry.variantIds.filter((id) => !gone.has(id))) }
      : entry,
  )
}

function migrate(persisted: unknown, version: number): LegacyState {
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
function fillEnableCycleTracking(state: LegacyState): LegacyState {
  if (typeof state.enableCycleTracking === "boolean") return state
  return { ...state, enableCycleTracking: true }
}

/** Test seam for the persist migrate. Same function the store runs. */
export function migrateTimeTrackingState(persisted: unknown, version: number): LegacyState {
  return migrate(persisted, version)
}

/** Copy a lone `parentId` into `parentIds`. The display parent stays `parentId`. */
function migrateParentLists(state: LegacyState): LegacyState {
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

// ---- store ------------------------------------------------------------------

const REMOVED_ENTRY_CAP = 4000

/**
 * Persist merge: drop ids the live grid has tombstoned and no longer holds.
 * A stale blob from before Cmd+Z still contains the block; the tombstone is
 * the word that it stays gone.
 */
function mergeTrackedEntries(
  persisted: TimeEntry[] | undefined,
  currentEntries: TimeEntry[],
  currentRemoved: string[] | undefined,
  persistedRemoved: string[] | undefined,
): { entries: TimeEntry[]; removedEntryIds: string[] } {
  const live = new Set(currentEntries.map((entry) => entry.id))
  const tombstones = new Set((currentRemoved ?? []).filter((id) => !live.has(id)))
  const persistedGone = new Set(persistedRemoved ?? [])
  // The blob is the base, so a tombstoned undo stays gone even when the blob
  // still holds that block. A live row the blob has not heard of yet stays
  // too: a late rehydrate used to replace the grid with the older snapshot
  // and drop a text that had just been logged.
  const fromBlob = (persisted ?? currentEntries).filter((entry) => !tombstones.has(entry.id))
  const have = new Set(fromBlob.map((entry) => entry.id))
  const extras = currentEntries.filter(
    (entry) => !have.has(entry.id) && !tombstones.has(entry.id) && !persistedGone.has(entry.id),
  )
  const entries = extras.length === 0 ? fromBlob : [...fromBlob, ...extras]
  const kept = new Set(entries.map((entry) => entry.id))
  const removed = new Set<string>([...(persistedRemoved ?? []), ...(currentRemoved ?? [])])
  for (const id of tombstones) removed.add(id)
  for (const id of kept) removed.delete(id)
  const removedEntryIds =
    removed.size > REMOVED_ENTRY_CAP ? [...removed].slice(removed.size - REMOVED_ENTRY_CAP) : [...removed]
  return { entries, removedEntryIds }
}

/** Remember ids this edit dropped so a later union cannot paint the block back. */
function dropping(
  state: { entries: TimeEntry[]; removedEntryIds?: string[] },
  entries: TimeEntry[],
): { entries: TimeEntry[]; removedEntryIds: string[] } {
  const live = new Set(entries.map((entry) => entry.id))
  const removed = new Set(state.removedEntryIds ?? [])
  for (const entry of state.entries) {
    if (!live.has(entry.id)) removed.add(entry.id)
  }
  for (const id of live) removed.delete(id)
  const removedEntryIds = removed.size > REMOVED_ENTRY_CAP ? [...removed].slice(removed.size - REMOVED_ENTRY_CAP) : [...removed]
  return { entries, removedEntryIds }
}

export const useTimeTrackingStore = create<TimeTrackingState>()(
  persist(
    (set, get) => ({
      scopes: scopesWithDetails(defaultScopes()),
      tags: defaultTags(),
      entries: [],
      removedEntryIds: [],
      dayNotes: {},
      untrackedNotes: {},
      hiddenPenIds: {},
      infiniteScroll: false,
      confirmedEventIds: [],
      enableCycleTracking: false,
      cycleDetailsOpen: false,
      gridStep: DEFAULT_GRID_STEP,
      gridSpan: "day",
      weekStep: DEFAULT_WEEK_STEP,
      activeScopeId: "activity",
      selectedPenId: null,
      selectedVariantIds: [],
      penSort: "recent",

      setActiveScope: (id) => {
        const scope = get().scopes.find((s) => s.id === id)
        set({ activeScopeId: id, selectedPenId: scope?.pens[0]?.id ?? null, selectedVariantIds: [] })
      },
      // Variants belong to a pen, so switching pens drops the selection rather
      // than silently carrying Carl over onto "Work".
      setSelectedPen: (id) => set({ selectedPenId: id, selectedVariantIds: [] }),
      setPenSort: (mode) => set({ penSort: mode }),
      setGridStep: (step) => set({ gridStep: step }),
      setGridSpan: (span) => set({ gridSpan: span }),
      setWeekStep: (step) => set({ weekStep: step }),
      setSelectedVariants: (ids) => set({ selectedVariantIds: [...new Set(ids)] }),
      toggleSelectedVariant: (id) =>
        set((state) => ({
          selectedVariantIds: state.selectedVariantIds.includes(id)
            ? state.selectedVariantIds.filter((v) => v !== id)
            : [...state.selectedVariantIds, id],
        })),

      addScope: (name) => {
        rememberWorld("add scope")
        set((state) => {
          const penId = rid("pen")
          const scope: TrackScope = {
            id: rid("scope"),
            name,
            pens: [{ id: penId, name: "Default", color: "#6366f1" }],
          }
          // Stay on the current view. Switching here hid every painted date
          // behind an empty Default pen (see persist v8 / restoreOccupiedScope).
          return { scopes: [...state.scopes, scope] }
        })
      },
      removeScope: (id) => {
        rememberWorld("remove scope")
        set((state) => ({
          scopes: state.scopes
            .filter((s) => s.id !== id)
            .map((s) => ({ ...s, pens: s.pens.map((p) => withoutLinksTo(p, (l) => l.scopeId === id)) })),
          ...dropping(
            state,
            state.entries.filter((e) => e.scopeId !== id),
          ),
          activeScopeId: state.activeScopeId === id ? state.scopes[0]?.id ?? "" : state.activeScopeId,
        }))
      },
      renameScope: (id, name) => {
        rememberWorld("rename scope")
        set((state) => ({ scopes: state.scopes.map((s) => (s.id === id ? { ...s, name } : s)) }))
      },
      setScopeDisplayDepth: (scopeId, depth) => {
        set((state) => ({
          scopes: state.scopes.map((s) => (s.id === scopeId ? { ...s, displayDepth: depth } : s)),
        }))
      },
      setScopeDepthLabels: (scopeId, labels) => {
        set((state) => ({
          scopes: state.scopes.map((s) => (s.id === scopeId ? { ...s, depthLabels: labels } : s)),
        }))
      },

      setScopeLevels: (scopeId, levels) => {
        rememberWorld("edit levels")
        set((state) => ({
          scopes: state.scopes.map((s) => {
            if (s.id !== scopeId) return s
            const ids = new Set(levels.map((level) => level.id))
            return {
              ...s,
              levels,
              pens: s.pens.map((pen) => {
                if (!pen.levelId || ids.has(pen.levelId)) return pen
                const { levelId: _dropped, ...rest } = pen
                return rest
              }),
            }
          }),
        }))
      },

      setPenLevel: (scopeId, penId, levelId) => {
        rememberWorld("set pen level")
        set((state) => ({
          scopes: state.scopes.map((s) => {
            if (s.id !== scopeId) return s
            // Writing the built-in list down keeps a level the person picked from vanishing.
            const levels = s.levels ?? scopeLevels(s)
            return {
              ...s,
              levels,
              pens: s.pens.map((pen) => {
                if (pen.id !== penId) return pen
                if (levelId) return { ...pen, levelId, editedAt: Date.now() }
                const { levelId: _dropped, ...rest } = pen
                // A built-in level (Alone / Together) needs an explicit "none" to clear.
                return BUILTIN_PEN_LEVELS[pen.id] ? { ...rest, levelId: "", editedAt: Date.now() } : { ...rest, editedAt: Date.now() }
              }),
            }
          }),
        }))
      },

      // A nameless pen is invisible in the palette and unusable everywhere else,
      // so refuse to make one rather than leaving a blank swatch behind.
      addPen: (scopeId, pen) => {
        const name = String(pen?.name ?? "").trim()
        if (!name) return ""
        rememberWorld("add pen")
        const id = rid("pen")
        const at = Date.now()
        set((state) => ({
          scopes: state.scopes.map((s) =>
            s.id === scopeId ? { ...s, pens: [...s.pens, { ...pen, name, id, lastUsedAt: at }] } : s,
          ),
        }))
        return id
      },
      updatePen: (scopeId, pen) => {
        rememberWorld("update pen")
        // A renamed coordinate pen keeps its spot (`keepCoordOnRename`), so iPhone
        // visits and `gps:` there land on the new name from then on.
        const prev = get().scopes.find((s) => s.id === scopeId)?.pens.find((p) => p.id === pen.id)
        const next = { ...keepCoordOnRename(prev, pen), editedAt: Date.now() }
        set((state) => ({
          scopes: state.scopes.map((s) => {
            if (s.id !== scopeId) {
              // A cross-view detail in another view mirrors this pen's name and color.
              if (!s.pens.some((p) => p.variants?.some((v) => v.scopeId === scopeId && v.penId === pen.id))) return s
              return {
                ...s,
                pens: s.pens.map((p) =>
                  p.variants?.some((v) => v.scopeId === scopeId && v.penId === pen.id)
                    ? {
                        ...p,
                        variants: p.variants.map((v) =>
                          v.scopeId === scopeId && v.penId === pen.id ? { ...v, name: next.name, color: next.color } : v,
                        ),
                      }
                    : p,
                ),
              }
            }
            return {
              ...s,
              pens: s.pens.map((p) => {
                if (p.id === pen.id) return next
                if (!p.variants?.some((variant) => variant.penId === pen.id)) return p
                return {
                  ...p,
                  variants: p.variants.map((variant) =>
                    variant.penId === pen.id ? { ...variant, name: next.name, color: next.color } : variant,
                  ),
                }
              }),
            }
          }),
        }))
      },
      removePen: (scopeId, penId) => {
        rememberWorld("remove pen")
        set((state) => {
          const orphanParent = state.scopes.find((s) => s.id === scopeId)?.pens.find((p) => p.id === penId)?.parentId
          const stripped = state.scopes.map((s) => ({
            ...s,
            pens: (s.id === scopeId ? s.pens.filter((p) => p.id !== penId) : s.pens).map((p) => {
              const next = withoutLinksTo(p, (l) => l.penId === penId)
              const variants = next.variants?.filter((variant) => variant.penId !== penId)
              const withoutDetail = variants?.length ? { ...next, variants } : { ...next, variants: undefined }
              if (s.id !== scopeId) return withoutDetail
              const ids = penParentIds(withoutDetail).filter((id) => id !== penId)
              if (withoutDetail.parentId === penId && orphanParent && !ids.includes(orphanParent)) {
                return assignParents(withoutDetail, [orphanParent, ...ids])
              }
              return assignParents(withoutDetail, ids)
            }),
          }))
          const synced = syncOneScope(stripped, scopeId)
          const gone = new Set(synced.droppedVariantIds)
          return {
            scopes: synced.scopes,
            // Time painted with a deleted pen is time that did not happen
            // when it was the primary. A secondary mention is dropped, not the block.
            entries: withoutVariantIds(
              state.entries
                .filter((e) => e.penId !== penId)
                .map((e) =>
                  e.secondaryPenIds?.includes(penId)
                    ? { ...e, secondaryPenIds: normalizeIds(e.secondaryPenIds.filter((id) => id !== penId)) }
                    : e,
                ),
              synced.droppedVariantIds,
            ),
            selectedPenId: state.selectedPenId === penId ? null : state.selectedPenId,
            selectedVariantIds: state.selectedVariantIds.filter((id) => !gone.has(id)),
          }
        })
      },
      mergePens: (scopeId, keepId, dropId, face) => {
        if (keepId === dropId) return 0
        rememberWorld("merge pens")
        let moved = 0
        set((state) => {
          const result = mergePenState(
            {
              scopes: state.scopes,
              entries: state.entries,
              hiddenPenIds: state.hiddenPenIds,
              selectedPenId: state.selectedPenId,
              selectedVariantIds: state.selectedVariantIds,
            },
            scopeId,
            keepId,
            dropId,
            face,
          )
          moved = result.movedEntries
          const synced = syncOneScope(result.scopes, scopeId)
          return {
            scopes: synced.scopes,
            entries: withoutVariantIds(result.entries, synced.droppedVariantIds),
            hiddenPenIds: result.hiddenPenIds,
            selectedPenId: result.selectedPenId,
            selectedVariantIds: result.selectedVariantIds.filter((id) => !synced.droppedVariantIds.includes(id)),
          }
        })
        return moved
      },
      setPenParent: (scopeId, penId, parentId) => {
        get().setPenParents(scopeId, penId, parentId ? [parentId] : [])
      },
      setPenParents: (scopeId, penId, parentIds) => {
        const scope = get().scopes.find((s) => s.id === scopeId)
        if (!scope) return
        const clean: string[] = []
        for (const id of parentIds) {
          if (!id || id === penId || clean.includes(id)) continue
          if (!scope.pens.some((pen) => pen.id === id)) continue
          if (wouldCycle(scope.pens, penId, id)) continue
          clean.push(id)
        }
        rememberWorld("set pen parents")
        set((state) => {
          const nested = state.scopes.map((s) => {
            if (s.id !== scopeId) return s
            return {
              ...s,
              pens: s.pens.map((p) => (p.id === penId ? assignParents(p, clean) : p)),
            }
          })
          const synced = syncOneScope(nested, scopeId)
          const gone = new Set(synced.droppedVariantIds)
          return {
            scopes: synced.scopes,
            entries: withoutVariantIds(state.entries, synced.droppedVariantIds),
            selectedVariantIds: state.selectedVariantIds.filter((id) => !gone.has(id)),
          }
        })
      },

      addVariant: (scopeId, penId, name, color) => {
        const trimmed = name.trim()
        if (!trimmed) return ""
        const pen = get().scopes.find((s) => s.id === scopeId)?.pens.find((p) => p.id === penId)
        const existing = pen?.variants?.find((v) => normalizeName(v.name) === normalizeName(trimmed))
        if (existing) return existing.id
        rememberWorld("add variant")
        const id = rid("var")
        set((state) => {
          const withVariant = state.scopes.map((s) =>
            s.id !== scopeId
              ? s
              : {
                  ...s,
                  pens: s.pens.map((p) =>
                    p.id !== penId
                      ? p
                      : {
                          ...p,
                          variants: [
                            ...(p.variants ?? []),
                            {
                              id,
                              name: trimmed,
                              color: color || TAG_PALETTE[(p.variants?.length ?? 0) % TAG_PALETTE.length],
                            },
                          ],
                        },
                  ),
                },
          )
          const synced = syncOneScope(withVariant, scopeId)
          const gone = new Set(synced.droppedVariantIds)
          return {
            scopes: synced.scopes,
            entries: withoutVariantIds(state.entries, synced.droppedVariantIds),
            selectedVariantIds: state.selectedVariantIds.filter((variantId) => !gone.has(variantId)),
          }
        })
        return id
      },
      addCrossViewDetail: (scopeId, penId, targetScopeId, targetPenId) => {
        if (!scopeId || !targetScopeId || scopeId === targetScopeId) return ""
        const state = get()
        const owner = state.scopes.find((s) => s.id === scopeId)?.pens.find((p) => p.id === penId)
        const target = state.scopes.find((s) => s.id === targetScopeId)?.pens.find((p) => p.id === targetPenId)
        if (!owner || !target) return ""
        const existing = owner.variants?.find((v) => v.scopeId === targetScopeId && v.penId === targetPenId)
        if (existing) return existing.id
        rememberWorld("add cross-view detail")
        const id = rid("var")
        set((current) => ({
          scopes: current.scopes.map((s) =>
            s.id !== scopeId
              ? s
              : {
                  ...s,
                  pens: s.pens.map((p) =>
                    p.id !== penId
                      ? p
                      : {
                          ...p,
                          variants: [
                            ...(p.variants ?? []),
                            { id, name: target.name, color: target.color, penId: target.id, scopeId: targetScopeId },
                          ],
                        },
                  ),
                },
          ),
        }))
        return id
      },
      addPenGroup: (scopeId, name, color, memberIds) => {
        const trimmed = name.trim()
        const scope = get().scopes.find((s) => s.id === scopeId)
        if (!trimmed || !scope) return ""
        const members = [...new Set(memberIds)].filter((id) => scope.pens.some((p) => p.id === id))
        if (members.length < 2) return ""
        rememberWorld("name pen group")
        const groupId = rid("pen")
        const at = Date.now()
        set((state) => {
          const grouped = state.scopes.map((s) => {
            if (s.id !== scopeId) return s
            const pens = [...s.pens, { id: groupId, name: trimmed, color, lastUsedAt: at } as TrackPen]
            return {
              ...s,
              pens: pens.map((p) => {
                if (!members.includes(p.id) || wouldCycle(pens, p.id, groupId)) return p
                // Keep every existing counts-as parent; the group is one more.
                return assignParents(p, [...penParentIds(p), groupId])
              }),
            }
          })
          const synced = syncOneScope(grouped, scopeId)
          const gone = new Set(synced.droppedVariantIds)
          return {
            scopes: synced.scopes,
            entries: withoutVariantIds(state.entries, synced.droppedVariantIds),
            selectedVariantIds: state.selectedVariantIds.filter((id) => !gone.has(id)),
          }
        })
        return groupId
      },
      updateVariant: (scopeId, penId, variant) => {
        rememberWorld("update variant")
        const name = variant.name.trim()
        set((state) => ({
          scopes: state.scopes.map((s) => {
            if (s.id !== scopeId) return s
            return {
              ...s,
              pens: s.pens.map((p) => {
                if (p.id === penId) {
                  return {
                    ...p,
                    variants: (p.variants ?? []).map((v) => (v.id === variant.id ? { ...variant, name: variant.name } : v)),
                  }
                }
                if (variant.penId && p.id === variant.penId) {
                  return {
                    ...p,
                    name: name || p.name,
                    color: variant.color || p.color,
                    editedAt: Date.now(),
                  }
                }
                return p
              }),
            }
          }),
        }))
      },
      removeVariant: (scopeId, penId, variantId) => {
        rememberWorld("remove variant")
        set((state) => {
          const linkedPenId = state.scopes
            .find((s) => s.id === scopeId)
            ?.pens.find((p) => p.id === penId)
            ?.variants?.find((v) => v.id === variantId)?.penId
          return {
          scopes: state.scopes.map((s) => ({
            ...s,
            pens: s.pens.map((p) => {
              const unlinked =
                s.id === scopeId && linkedPenId && p.id === linkedPenId && penParentIds(p).includes(penId)
                  ? assignParents(p, penParentIds(p).filter((id) => id !== penId))
                  : p
              const base =
                s.id === scopeId && unlinked.id === penId
                  ? { ...unlinked, variants: (unlinked.variants ?? []).filter((v) => v.id !== variantId) }
                  : unlinked
              // Another pen's link may pre-tick this variant; that half of the
              // rule is gone, but the link itself still means something.
              if (!base.links?.some((l) => l.variantIds?.includes(variantId))) return base
              return {
                ...base,
                links: base.links.map((l) =>
                  l.variantIds?.includes(variantId)
                    ? { ...l, variantIds: l.variantIds.filter((v) => v !== variantId) }
                    : l,
                ),
              }
            }),
          })),
          // The time itself survives; it just loses that label.
          entries: state.entries.map((e) =>
            e.variantIds?.includes(variantId)
              ? { ...e, variantIds: normalizeIds(e.variantIds.filter((v) => v !== variantId)) }
              : e,
          ),
          selectedVariantIds: state.selectedVariantIds.filter((v) => v !== variantId),
        }
        })
      },

      addTag: (name, color) => {
        // Same normalize rule as edit / done-count: trim, collapse spaces, casefold.
        const trimmed = name.trim().replace(/\s+/g, " ")
        if (!trimmed) return ""
        const key = normalizeTag(trimmed)
        const existing = get().tags.find((t) => normalizeTag(t.name) === key)
        if (existing) return existing.id
        rememberWorld("add tag")
        const id = rid("tag")
        set((state) => ({
          tags: [
            ...state.tags,
            { id, name: trimmed, color: color || TAG_PALETTE[state.tags.length % TAG_PALETTE.length] },
          ],
        }))
        return id
      },
      updateTag: (tag) => {
        rememberWorld("update tag")
        set((state) => ({ tags: state.tags.map((t) => (t.id === tag.id ? tag : t)) }))
      },
      removeTag: (id) => {
        rememberWorld("remove tag")
        set((state) => ({
          tags: state.tags.filter((t) => t.id !== id),
          scopes: state.scopes.map((s) => ({
            ...s,
            pens: s.pens.map((p) => (p.tags?.includes(id) ? { ...p, tags: p.tags.filter((t) => t !== id) } : p)),
          })),
          // Blocks that carried the tag on their own keep their time; a deleted
          // tag must not linger as a dangling id on them either.
          entries: state.entries.map((e) =>
            e.tagIds?.includes(id) ? { ...e, tagIds: normalizeIds(e.tagIds.filter((t) => t !== id)) } : e,
          ),
        }))
        // Habits + operations: one scrub (lib/catalog-tag-scrub.ts).
        scrubDeletedCatalogTag(id)
      },
      setPenTags: (scopeId, penId, tagIds) => {
        rememberWorld("set pen tags")
        set((state) => ({
          scopes: state.scopes.map((s) =>
            s.id === scopeId
              ? { ...s, pens: s.pens.map((p) => (p.id === penId ? { ...p, tags: [...new Set(tagIds)] } : p)) }
              : s,
          ),
        }))
      },
      setPenLinks: (scopeId, penId, links) => {
        rememberWorld("set pen links")
        set((state) => ({
          scopes: state.scopes.map((s) =>
            s.id === scopeId
              ? { ...s, pens: s.pens.map((p) => (p.id === penId ? { ...p, links: links.length ? links : undefined } : p)) }
              : s,
          ),
        }))
      },

      attachCompanion: (entryId, target, options) => {
        rememberWorld("attach companion")
        set((state) => {
          const entry = state.entries.find((e) => e.id === entryId)
          if (!entry) return state
          return dropping(state, attachCompanionTo(state.entries, entry, target, options ?? {}, () => rid("te")))
        })
      },

      mirrorDetails: (window) => {
        set((state) => {
          const next = mirrorCrossViewDetails(state.entries, state.scopes, window, () => rid("te"), (scopeId, penId) => {
            const scope = state.scopes.find((s) => s.id === scopeId)
            const pen = scope?.pens.find((p) => p.id === penId)
            return penId === "co-alone" || (pen?.name.trim().toLowerCase() === "alone")
          })
          const same = next.length === state.entries.length && next.every((e, i) => e === state.entries[i])
          return same ? state : dropping(state, next)
        })
      },

      paintMinutes: (date, scopeId, startMin, endMin, penId, variantIds, spanId, precision, extras) => {
        // A restore is the last word for this stroke. A session tick or a
        // subscriber that paints again in the same turn would put the block back.
        if (isRestoring()) return
        rememberWorld(penId ? "paint" : "erase")
        set((state) => {
          if (!penId) {
            return dropping(state, clearWrappingRange(state.entries, date, scopeId, startMin, endMin, () => rid("te")))
          }
          const painted = paintWrappingRange(
            state.entries,
            {
              date,
              scopeId,
              penId,
              startMin,
              endMin,
              variantIds,
              spanId,
              precision: precision === "estimated" ? "estimated" : undefined,
              title: extras?.title,
              notes: extras?.notes,
              kind: extras?.kind,
              startEventId: extras?.startEventId,
              endEventId: extras?.endEventId,
              tagIds: extras?.tagIds,
              secondaryPenIds: extras?.secondaryPenIds,
              endDate: extras?.endDate,
              estimateOf: extras?.estimateOf,
              moodReading: extras?.moodReading,
              eventKind: extras?.eventKind,
              intakeClass: extras?.intakeClass,
              clockCertainty: extras?.clockCertainty,
              spendAmount: extras?.spendAmount,
              spendOn: extras?.spendOn,
              spendSource: extras?.spendSource,
              taskId: extras?.taskId,
              stepId: extras?.stepId,
              nowObjectives: extras?.nowObjectives,
              createdBy: creatorNow(),
            },
            () => rid("te"),
          )
          // Standing links fire on the stroke, not on the whole day: painting
          // one block must not reach back and fill in around older ones.
          // A discrete event is one minute, not "until midnight" — equal clocks
          // on an interval mean end of day, and that reading must not fan links
          // out from a point.
          const slices =
            extras?.kind === "instant" ? [] : wrappingSlices(date, startMin, endMin, extras?.endDate)
          let next = painted
          for (const entry of painted) {
            if (entry.scopeId !== scopeId) continue
            const hit = slices.some(
              (slice) =>
                entry.date === slice.date &&
                entry.endMin > slice.startMin &&
                entry.startMin < slice.endMin,
            )
            if (!hit) continue
            next = applyPenLinks(next, state.scopes, entry, () => rid("te"))
          }
          return { ...dropping(state, next), scopes: stampPenUse(state.scopes, scopeId, penId) }
        })
      },

      clearDay: (date, scopeId) => {
        rememberWorld("clear day")
        set((state) =>
          dropping(
            state,
            state.entries.filter((e) => e.date !== date || e.scopeId !== scopeId),
          ),
        )
      },

      updateEntry: (id, patch, wrapEndDate) => {
        rememberWorld("edit block")
        set((state) => {
          const target = state.entries.find((e) => e.id === id)
          if (!target) return state
          const next = { ...target, ...patch, id: target.id }
          if ("precision" in patch && patch.precision !== "estimated") delete next.precision
          if ("eventKind" in patch) {
            const slug = typeof patch.eventKind === "string" ? patch.eventKind.trim() : ""
            if (slug) next.eventKind = slug
            else delete next.eventKind
          }
          if ("intakeClass" in patch) {
            if (patch.intakeClass === "food" || patch.intakeClass === "drink" || patch.intakeClass === "drug") {
              next.intakeClass = patch.intakeClass
            } else delete next.intakeClass
          }
          if ("spanLock" in patch) {
            if (patch.spanLock === "start" || patch.spanLock === "end" || patch.spanLock === "duration") {
              next.spanLock = patch.spanLock
            } else delete next.spanLock
          }
          if ("durationEstimated" in patch) {
            if (patch.durationEstimated) next.durationEstimated = true
            else delete next.durationEstimated
          }
          if ("clockCertainty" in patch) {
            // Fuzzy edges (start/endCertainty) say how sure the clocks are. They never decide "assumed".
            const edges = "startCertainty" in patch || "endCertainty" in patch
            if (patch.clockCertainty === "estimated") {
              next.clockCertainty = "estimated"
              if (!edges) next.precision = "estimated"
            } else if (patch.clockCertainty === "unknown") {
              next.clockCertainty = "unknown"
              if (!("precision" in patch) && !edges) delete next.precision
            } else {
              delete next.clockCertainty
              if (!("precision" in patch) && !edges) delete next.precision
            }
          }
          if ("moodReading" in patch) {
            const packed = compactMoodReading(patch.moodReading)
            if (packed) next.moodReading = packed
            else delete next.moodReading
          }
          if ("nowObjectives" in patch) {
            const packed = compactNowObjectives(patch.nowObjectives)
            if (packed) next.nowObjectives = packed
            else delete next.nowObjectives
          }
          if ("spendAmount" in patch || "spendOn" in patch || "spendSource" in patch) {
            const packed = compactSpend({
              spendAmount: "spendAmount" in patch ? patch.spendAmount : next.spendAmount,
              spendOn: "spendOn" in patch ? patch.spendOn : next.spendOn,
              spendSource: "spendSource" in patch ? patch.spendSource : next.spendSource,
            })
            if (packed) {
              next.spendAmount = packed.spendAmount
              next.spendOn = packed.spendOn
              next.spendSource = packed.spendSource
              next.eventKind = "spend"
              next.title = packed.spendOn
            } else {
              delete next.spendAmount
              delete next.spendOn
              delete next.spendSource
            }
          }
          if (patch.variantIds !== undefined) next.variantIds = normalizeIds(patch.variantIds)
          if (patch.tagIds !== undefined) next.tagIds = normalizeIds(patch.tagIds)
          if (patch.secondaryPenIds !== undefined || patch.penId !== undefined) {
            next.secondaryPenIds = normalizeSecondaryPenIds(next.penId, next.secondaryPenIds)
          }
          // Bounds moved → go through moveEntry so it clears what it lands on.
          if (
            next.startMin !== target.startMin ||
            next.endMin !== target.endMin ||
            next.date !== target.date ||
            wrapEndDate
          ) {
            const wraps = wrappingSlices(next.date, next.startMin, next.endMin, wrapEndDate)
            const withoutSiblings =
              target.spanId
                ? state.entries.filter((e) => e.id === id || e.spanId !== target.spanId)
                : state.entries
            if (wraps.length > 1) {
              return dropping(
                state,
                paintWrappingRange(
                  withoutSiblings.filter((e) => e.id !== id),
                  {
                    date: next.date,
                    scopeId: next.scopeId,
                    penId: next.penId,
                    startMin: next.startMin,
                    endMin: next.endMin,
                    endDate: wrapEndDate,
                    variantIds: next.variantIds,
                    tagIds: next.tagIds,
                    secondaryPenIds: next.secondaryPenIds,
                    title: next.title,
                    notes: next.notes,
                    project: next.project,
                    books: next.books,
                    pages: next.pages,
                    fieldValues: next.fieldValues,
                    spanId: target.spanId,
                    precision: next.precision,
                    moodReading: next.moodReading,
                    eventKind: next.eventKind,
                    intakeClass: next.intakeClass,
                    clockCertainty: next.clockCertainty,
                  },
                  () => rid("te"),
                ),
              )
            }
            const moved = moveEntry(
              withoutSiblings.map((e) =>
                e.id === id ? { ...next, startMin: target.startMin, endMin: target.endMin } : e,
              ),
              id,
              next.startMin,
              next.endMin,
              () => rid("te"),
            )
            return dropping(
              state,
              moved.map((e) => (e.id === id ? { ...e, date: next.date } : e)),
            )
          }
          return {
            ...dropping(
              state,
              mergeAdjacent(
                state.entries.map((e) => (e.id === id ? next : e)),
                target.date,
                target.scopeId,
              ),
            ),
            ...(next.penId !== target.penId ? { scopes: stampPenUse(state.scopes, next.scopeId, next.penId) } : {}),
          }
        })
      },

      layerEntries: (add, removeIds = []) => {
        if (isRestoring() || (!add.length && !removeIds.length)) return []
        rememberWorld("paint")
        const added = add.map((entry) => ({ ...entry, id: rid("te"), createdBy: entry.createdBy ?? creatorNow() }))
        const drop = new Set(removeIds)
        set((state) => ({
          ...dropping(state, [...state.entries.filter((e) => !drop.has(e.id)), ...added]),
          scopes: added.reduce((scopes, e) => stampPenUse(scopes, e.scopeId, e.penId), state.scopes),
        }))
        return added.map((e) => e.id)
      },

      removeEntry: (id) => {
        rememberWorld("delete block")
        set((state) => {
          const target = state.entries.find((e) => e.id === id)
          if (!target) return state
          if (target.spanId) {
            return dropping(
              state,
              state.entries.filter((e) => e.spanId !== target.spanId),
            )
          }
          return dropping(
            state,
            state.entries.filter((e) => e.id !== id),
          )
        })
      },

      splitEntryAt: (id, atMin) => {
        rememberWorld("split block")
        set((state) => dropping(state, splitEntry(state.entries, id, atMin, () => rid("te"))))
      },

      moveEntryTo: (id, startMin, endMin) => {
        rememberWorld("move block")
        set((state) => dropping(state, moveEntry(state.entries, id, startMin, endMin, () => rid("te"))))
      },

      setDayNoteSecret: (date, secret) => {
        set((state) => {
          const { [date]: _was, ...rest } = state.secretDayNotes ?? {}
          return { secretDayNotes: secret ? { ...rest, [date]: true as const } : rest }
        })
      },

      setDayNotes: (date, text) => {
        // Dedicated key first — the timegrid blob can lose this jot on hub pick.
        setDayNotePersist(date, text)
        set((state) => {
          const current = state.dayNotes ?? {}
          if (!text) {
            if (!(date in current)) return state
            const { [date]: _dropped, ...rest } = current
            return { dayNotes: rest }
          }
          if (current[date] === text) return state
          return { dayNotes: { ...current, [date]: text } }
        })
      },

      setUntrackedNote: (date, scopeId, startMin, endMin, text) => {
        const key = untrackedNoteKey(date, scopeId, startMin, endMin)
        set((state) => {
          const current = state.untrackedNotes ?? {}
          if (!text.trim()) {
            if (!(key in current)) return state
            const { [key]: _dropped, ...rest } = current
            return { untrackedNotes: rest }
          }
          return { untrackedNotes: { ...current, [key]: text } }
        })
      },

      toggleHiddenPen: (scopeId, penId) => {
        set((state) => {
          const current = state.hiddenPenIds[scopeId] ?? []
          const hidden = current.includes(penId)
            ? current.filter((id) => id !== penId)
            : [...current, penId]
          return {
            hiddenPenIds: { ...state.hiddenPenIds, [scopeId]: hidden },
            selectedPenId: state.selectedPenId === penId ? null : state.selectedPenId,
          }
        })
      },

      setInfiniteScroll: (value) => set({ infiniteScroll: value }),
      setEnableCycleTracking: (value) => set({ enableCycleTracking: value }),
      setCycleDetailsOpen: (value) => set({ cycleDetailsOpen: value }),
      confirmEventId: (id) =>
        set((state) =>
          state.confirmedEventIds.includes(id) ? state : { confirmedEventIds: [...state.confirmedEventIds, id] },
        ),

      entriesFor: (date, scopeId) => entriesForDay(get().entries, date, scopeId),
    }),
    {
      name: persistKey("timegrid-store"),
      version: TIME_TRACKING_PERSIST_VERSION,
      storage: createCogsJSONStorage(),
      migrate: (persisted, version) => migrate(persisted, version) as TimeTrackingState,
      merge: (persistedState, currentState) => {
        const persisted = (persistedState ?? {}) as Partial<TimeTrackingState>
        // A late rehydrate (hub follow-up, popout) must not paint an id the live
        // grid just undid. Tombstones live on `removedEntryIds`; the blob may
        // still be the pre-undo copy.
        const tracked = mergeTrackedEntries(
          persisted.entries,
          currentState.entries,
          currentState.removedEntryIds,
          persisted.removedEntryIds,
        )
        const scopes = scopesWithRecoveredPens(persisted.scopes ?? currentState.scopes, tracked.entries)
        return {
          ...currentState,
          ...persisted,
          ...(scopes ? { scopes } : {}),
          entries: tracked.entries,
          removedEntryIds: tracked.removedEntryIds,
          // Dedicated `brain2-tracking-day-notes` wins over an empty hub blob.
          // In-memory notes (typed during a hub wait) still overlay an empty
          // persist snapshot. Empty current keys never wipe a stored jot.
          dayNotes: mergeDayNotes(persisted.dayNotes, currentState.dayNotes, getDayNotesPersist()),
          untrackedNotes: { ...(persisted.untrackedNotes ?? {}), ...(currentState.untrackedNotes ?? {}) },
        }
      },
      partialize: (state) => {
        const { dayNotes: _notes, ...rest } = state
        return rest
      },
      onRehydrateStorage: () => (state) => {
        if (!state) return
        void hydrateDayNotesFromStorage().then(() => {
          seedDayNotesPersist(state.dayNotes)
          const dedicated = getDayNotesPersist()
          if (Object.keys(dedicated).length === 0) return
          const merged = mergeDayNotes(state.dayNotes, undefined, dedicated)
          if (JSON.stringify(merged) === JSON.stringify(useTimeTrackingStore.getState().dayNotes ?? {})) return
          useTimeTrackingStore.setState({ dayNotes: merged })
        })
      },
    },
  ),
)

registerPersistRehydrator(persistKey("timegrid-store"), () => useTimeTrackingStore.persist.rehydrate())

// A restore tombstones the block, then a subscriber may setState the pre-undo
// entries back (sleep derive, screen time, a stale closure). The id is still
// in `removedEntryIds`, so that write is not the last word — drop it. Redo
// clears the tombstone in the same setState, so the block stays.
useTimeTrackingStore.subscribe((state) => {
  const removed = state.removedEntryIds
  if (!removed?.length) return
  const dead = new Set(removed)
  if (!state.entries.some((entry) => dead.has(entry.id))) return
  useTimeTrackingStore.setState({
    entries: state.entries.filter((entry) => !dead.has(entry.id)),
  })
})

// ---- helpers ----------------------------------------------------------------

function stampPenUse(scopes: TrackScope[], scopeId: string, penId: string, at = Date.now()): TrackScope[] {
  return scopes.map((scope) =>
    scope.id !== scopeId
      ? scope
      : {
          ...scope,
          pens: scope.pens.map((pen) => (pen.id === penId ? { ...pen, lastUsedAt: at } : pen)),
        },
  )
}

/**
 * Append instants in one store write and stamp each pen once.
 * Does not push undo — the caller already has a step, or does not want one.
 */
export function appendTrackingInstants(added: readonly TimeEntry[]): void {
  if (added.length === 0 || isRestoring()) return
  useTimeTrackingStore.setState((state) => {
    let scopes = state.scopes
    const seen = new Set<string>()
    for (const entry of added) {
      const key = `${entry.scopeId}:${entry.penId}`
      if (seen.has(key)) continue
      seen.add(key)
      scopes = stampPenUse(scopes, entry.scopeId, entry.penId)
    }
    return { ...dropping(state, state.entries.concat(added)), scopes }
  })
}

/** The pen behind an entry, wherever it lives. */
export function findPen(scopes: TrackScope[], penId: string): TrackPen | undefined {
  for (const scope of scopes) {
    const pen = scope.pens.find((p) => p.id === penId)
    if (pen) return pen
  }
  return undefined
}

/**
 * The pen to color and name at this view's current depth. Painting still wrote
 * the leaf; this is only how the grid, log, Day Log and totals present it.
 */
export function displayedPen(scope: TrackScope | undefined, penId: string): TrackPen | undefined {
  if (!scope) return undefined
  const shown = penAtDepth(scope.pens, penId, scope.displayDepth ?? null)
  if (!shown) return scope.pens.find((p) => p.id === penId)
  return scope.pens.find((p) => p.id === shown.id)
}

/** Hatch assumed blocks so they read as reconstructed rather than observed. */
export function entryFill(color: string | undefined, precision?: TrackingPrecision): string | undefined {
  if (!color) return undefined
  if (precision !== "estimated") return color
  return `repeating-linear-gradient(135deg, ${color} 0 5px, rgba(255,255,255,0.38) 5px 10px)`
}

/**
 * Grid cell paint: a pen's photograph tiles as a mosaic when set, otherwise
 * the solid (or hatched) color. `minute` offsets the tile so neighbouring
 * cells of the same pen read as one surface.
 */
export function penCellStyle(
  pen: { color: string; image?: string } | null | undefined,
  precision?: TrackingPrecision,
  minute = 0,
): { background?: string; backgroundImage?: string; backgroundSize?: string; backgroundPosition?: string } {
  if (!pen) return {}
  if (pen.image) {
    const hatch =
      precision === "estimated"
        ? `repeating-linear-gradient(135deg, transparent 0 5px, rgba(255,255,255,0.38) 5px 10px), `
        : ""
    return {
      backgroundImage: `${hatch}url("${pen.image}")`,
      backgroundSize: "48px 48px",
      backgroundPosition: `${-(minute % 48)}px ${-(Math.floor(minute / 60) % 48)}px`,
    }
  }
  return { background: entryFill(pen.color, precision) }
}

export function findVariant(pen: TrackPen | undefined, variantId: string): PenVariant | undefined {
  return pen?.variants?.find((v) => v.id === variantId)
}

/** "Carl + Margaret" for an entry's variants, or "" when it has none. */
export function variantNames(pen: TrackPen | undefined, variantIds: string[] | undefined): string {
  if (!pen || !variantIds?.length) return ""
  return variantIds
    .map((id) => findVariant(pen, id)?.name)
    .filter(Boolean)
    .join(" + ")
}
