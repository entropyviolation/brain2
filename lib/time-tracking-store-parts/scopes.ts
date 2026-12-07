import { TrackTag, TrackPen, TrackScope } from "@/lib/time-tracking-store-parts/types"
import { type TimeEntry } from "@/lib/time-entries"
import { DEFAULT_DEPTH_LABELS } from "@/lib/pen-tree"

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
export const DEFAULT_PEN_TAGS: Record<string, string[]> = {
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


export const normalizeName = (name: string) => name.trim().toLowerCase()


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
