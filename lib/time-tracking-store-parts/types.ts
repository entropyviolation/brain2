import { type PenFace } from "@/lib/pen-merge"
import { type GridSpan, type GridStep, type PaintRangeInput, type TimeEntry, type TrackingPrecision, type WeekStep } from "@/lib/time-entries"
import { type DisplayDepth } from "@/lib/pen-tree"
import { type PenSortMode } from "@/lib/pen-sort"
import { type DetailWindow, type CompanionTarget, type PenLink } from "@/lib/entry-links"
import { type ScopeLevel } from "@/lib/pen-levels"
import type { PenField } from "@/lib/pen-fields"
import { type PenPlace } from "@/lib/pen-place"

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
   * a neighborhood is a Neighborhood, its city a City. `""` clears a built-in one.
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


export interface TimeTrackingState {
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
