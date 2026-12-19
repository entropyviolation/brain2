/**
 * lib/modules-store.ts — User-composed "Modules" dashboard
 *
 * Persists the user's pinned modules: small, configurable widgets that draw on
 * data from across the app (especially Lists) and present it in a chosen way —
 * a reading-list explorer, a writing-assignment generator, a cleaning picker, a
 * list summary, or an analytics stat. Each module is `{ id, type, title,
 * config }`; the Modules panel renders them and lets the user add/remove/
 * reconfigure.
 *
 * Storage: localStorage today; target MongoDB `modules` collection (§3).
 */
"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"
import { createCogsJSONStorage } from "@/lib/persist-storage"
import { persistKey } from "@/lib/storage-keys"
import { useModuleHtmlStore } from "@/lib/module-html-store"
import { useModulePackageAppStore } from "@/lib/module-package-app-store"
import { useDocsChatStore } from "@/lib/docschat/store"
import type { HouseCleaningState } from "@/lib/house-cleaning"
import type { SheetViewConfig } from "@/lib/spreadsheet-contract"
import type { TripItineraryData } from "@/lib/trip-itinerary"
import { registerPhoneWindowStore } from "@/lib/phone-window"

export type ModuleType =
  | "list-explorer"
  | "writing-prompt"
  | "list-summary"
  | "analytics-stat"
  | "random-task"
  | "rules"
  | "workspace"

/**
 * A "workspace" module is a full-screen mini-app the user composes from their
 * own lists/items. It bundles one or more bound **views** (each a way of seeing
 * a list: editable grid, checklist, agenda, rollup summary, gamified randomizer,
 * focus timer, headline stat, gallery, or notes). This is the platform behind
 * user-built modules like an Itinerary Creator, Cleaning system, or Budget.
 */
export type ModuleViewKind =
  | "spreadsheet"
  | "checklist"
  | "agenda"
  | "summary"
  | "randomizer"
  | "timer"
  | "stat"
  | "gallery"
  | "notes"
  | "decision-matrix"
  | "kanban"
  // ---- Workstream E specialized kinds --------------------------------------
  /** Batch-link items from a source list to candidates in another list. */
  | "matcher"
  /** A "taste it" guessing game over a source list's extracted text. */
  | "quiz"
  /** Summary cards binding multiple lists with optional-inclusion rollups. */
  | "dashboard"
  /** Day-by-day dated view of confirmed items (flights & activities). */
  | "timeline"
  /** Rich-text document bound to a Docs note (`docId`). */
  | "doc"
  /** Printable day-by-day trip itinerary document. */
  | "itinerary-doc"
  /** City-split map of places / activities for a trip. */
  | "trip-map"
  /** Film DNA Lab: Letterboxd taste map (DNA / Watch / Blend / Import). */
  | "film-dna"
  /** Tidy house-cleaning app (areas, stuck mode, plans) — self-contained. */
  | "house-cleaning"
  /** Sweep: caches, logs, Xcode leftovers, Trash, and duplicate files. Desktop only. */
  | "sweep"
  /** GradSearch program explorer (bundled catalog; personal marks in localStorage). */
  | "grad-search"
  /** Speed Read: any PDF page, one word at a time (RSVP) at an adjustable speed. */
  | "speed-read"
  /** Rewards desk: programs, points value, credits to verify, perks to use. */
  | "rewards"
  /** Language tutor: immersion practice for one studied language. */
  | "language-tutor"
  /** DocsChat: upload a .md or PDF, chat with it, and read the cited passages beside it. */
  | "docs-chat"
  /** An uploaded .html file run in a sandboxed frame with the `window.brain2` bridge. */
  | "html"
  /**
   * A downloaded package folder (html, css, js, assets) in a sandboxed frame.
   * For new packages. Not the renderer for Tidy, the trip, Film DNA, or GradSearch.
   */
  | "package-app"

/**
 * A weighted criterion for the `decision-matrix` view. Each criterion binds to a
 * numeric list attribute (`attrId`) and carries a relative `weight` and a
 * direction (`benefit`: higher-is-better vs. lower-is-better cost). Stored on the
 * view config so the matrix is self-describing and editable without code.
 */
export interface DecisionCriterion {
  /** AttributeDefinition.id supplying each option's value for this criterion. */
  attrId: string
  /** Relative importance; values ≤ 0 are ignored when scoring. */
  weight: number
  /** true (default) = higher is better; false = lower is better (a cost). */
  benefit?: boolean
}

/** Aggregation applied by a `dashboard` card over its numeric column. */
export type DashboardAggFn = "sum" | "avg" | "min" | "max" | "count"

/**
 * One headline card on a `dashboard` view. Rolls up a numeric attribute over a
 * source list, optionally gated by an "include in calculation" boolean column,
 * and may subtract a second list's rollup (e.g. assets − debts → net worth).
 */
export interface DashboardCard {
  id: string
  label: string
  /** Source list whose rows feed this card. */
  categoryId: string
  /** Numeric attribute id aggregated for the headline figure. */
  attrId: string
  /** How to aggregate (default "sum"). */
  fn?: DashboardAggFn
  /** Optional boolean attribute gating which rows count (optional inclusion). */
  includeAttrId?: string
  /** Optional unit/currency hint when the attribute carries none. */
  unit?: string
  /** Optional second-list rollup subtracted from this card (net-worth style). */
  subtract?: { categoryId: string; attrId: string; includeAttrId?: string }
}

export interface ModuleViewConfig {
  /** Source list (category) the view reads/writes. */
  categoryId?: string
  /** Optional attribute equality filter (e.g. Type = "Finalized"). */
  filterAttrId?: string
  filterValue?: string
  /** summary: group rows by this attribute, optionally summing `valueAttrId`. */
  groupAttrId?: string
  valueAttrId?: string
  /** agenda: order/group items by this date attribute. */
  dateAttrId?: string
  /** randomizer: how many items to surface; framing verb; optional countdown. */
  pickCount?: number
  framing?: string
  /** timer / randomizer countdown length in minutes. */
  timerMinutes?: number
  /** stat: which analytics stat to show. */
  stat?: string
  /** notes: localStorage key holding the free text. */
  notesKey?: string
  /** decision-matrix: weighted criteria (each bound to a numeric attribute). */
  criteria?: DecisionCriterion[]
  /** kanban: selection/status attribute whose values become the board columns. */
  statusAttrId?: string
  /** spreadsheet: persisted sort / filter / freeze / column-width state. */
  sheetConfig?: SheetViewConfig
  /** timeline: optional time attribute used to order items within a day. */
  timeAttrId?: string
  // ---- matcher ----
  /** matcher: candidate list whose items the source rows are linked to. */
  matchTargetCategoryId?: string
  /** matcher / quiz: attribute holding the text (or file) to match / quiz on. */
  matchTextAttrId?: string
  /** matcher: link relation written onto a source item when a match is chosen. */
  linkRelation?: string
  /** matcher: 0–1 confidence below which a source row is flagged "unmatched". */
  matchThreshold?: number
  // ---- quiz ----
  /** quiz: list supplying the prompt/source items (e.g. PDFs). */
  quizSourceCategoryId?: string
  /** quiz / matcher: file attribute whose `extractedText` is the prompt body. */
  fileAttrId?: string
  /** quiz: number of multiple-choice options to present (default 4). */
  quizChoiceCount?: number
  // ---- dashboard ----
  /** dashboard: headline cards, each an optional-inclusion rollup over a list. */
  cards?: DashboardCard[]
  // ---- doc ----
  /** doc: id of the `note` task whose body the DocumentEditor edits. */
  docId?: string
  // ---- checklist ----
  /** checklist: packing (grouped by packKind) or pretrip (progress + bulk paste). */
  checklistStyle?: "packing" | "pretrip" | "default"
  // ---- itinerary-doc / trip-map ----
  /** itinerary-doc / trip-map: Trip Plan (day spine) list id. */
  daysCategoryId?: string
  /** itinerary-doc: Flights list id. */
  flightsCategoryId?: string
  /** itinerary-doc / trip-map: Activities & Stays (entries) list id. */
  entriesCategoryId?: string
  /** trip-map: City Places wishlist list id (falls back to categoryId). */
  placesCategoryId?: string
  // ---- rewards ----
  /** rewards: Credits to verify list id (programs are `categoryId`). */
  creditsCategoryId?: string
  /** rewards: Perks to use list id. */
  perksCategoryId?: string
  // ---- language tutor ----
  /** language-tutor: Lessons list id (sentences are `categoryId`). */
  lessonsCategoryId?: string
  /** language-tutor: Exam sittings list id. */
  examsCategoryId?: string
  /** language-tutor: Conversation turns list id. */
  talkCategoryId?: string
  /** language-tutor: Score marks list id. */
  marksCategoryId?: string
  // ---- html ----
  /** html: key into `lib/module-html-store.ts` holding the uploaded file. */
  htmlDocId?: string
  /** html: lists the page may read (and write when `htmlCanWrite`). Empty = none. */
  htmlListIds?: string[]
  /** html: the user allowed the page to create and edit items on those lists. */
  htmlCanWrite?: boolean
  // ---- docs-chat ----
  /** docs-chat: key into `lib/docschat/store.ts` holding the uploaded document. */
  docsChatDocId?: string
  // ---- package-app ----
  /** package-app: key into `lib/module-package-app-store.ts` holding the folder. */
  packageAppId?: string
}

export interface ModuleView {
  id: string
  title: string
  kind: ModuleViewKind
  config: ModuleViewConfig
}

// A single cause→effect rule evaluated against an item's attribute value.
export type RuleOperator = ">" | ">=" | "<" | "<=" | "=" | "contains" | "is empty" | "is set"

export interface AttrRule {
  id: string
  attrId: string // AttributeDefinition.id to test
  op: RuleOperator
  value?: string // comparison value (number/text as string)
  label: string // shown when the rule matches (the "effect")
  color: string // badge color
}

export interface ModuleConfig {
  categoryId?: string // for list-explorer / list-summary / random-task / writing-prompt / rules source
  stat?: string // for analytics-stat
  framing?: string // optional verb/label, e.g. "Clean", "Read"
  pickCount?: number // list-explorer: how many random items to surface (default 1)
  rules?: AttrRule[] // for the rules module
  /** itinerary: linked Docs note id for the Plan tab. */
  planDocId?: string
  /** itinerary: UI migration version (2 = doc plan + printable itinerary + activities map). */
  itineraryUiVersion?: number
  /** itinerary: Trip Plan (days) list id — used by migration / itinerary-doc. */
  daysCategoryId?: string
  /** itinerary: Flights list id. */
  flightsCategoryId?: string
  /** itinerary: Activities & Stays (entries) list id. */
  entriesCategoryId?: string
  /** itinerary: City Places list id for the Activities map. */
  placesCategoryId?: string
  /** filmrecs: Films list id for Film DNA Lab. */
  filmsCategoryId?: string
  /** language-tutor: the language this room is open on. A preference, not a record. */
  tutorLang?: string
  /**
   * Trip itinerary day shell + schedule. Wave 10: schedule rows write to Items;
   * this blob is dual-written for one release (day meta + read shim).
   */
  tripItinerary?: TripItineraryData
  /** Activities: custom filter list names (restaurants, favorites, …). */
  activityListNames?: string[]
  /** Activities: pin/legend colors keyed by list name. */
  activityListColors?: Record<string, string>
  /** Activities: city chips the user removed (normalized keys). */
  removedActivityCities?: string[]
  /** Activities: last selected city chip label. */
  activitySelectedCity?: string
  /**
   * When set, this workspace is owned by an Operation and is shown under
   * Operations (Itinerary / Activities tabs) rather than the Modules list.
   */
  operationId?: string
  /**
   * Tidy mini-app state. Wave 10: chores/needed write to Items; this blob is
   * dual-written for one release (session chrome + read shim).
   */
  houseCleaning?: HouseCleaningState
  /**
   * Create-only package binding (`lib/module-package.ts`). The package id and
   * the slot-role → list-id map for this instance. Absent on template
   * instances. Not a record tree.
   */
  package?: ModulePackageConfig
}

/** Slot binding written by `installModulePackage` onto a new instance. */
export interface ModulePackageConfig {
  /** Package file `id` (not the instance id). */
  id: string
  version: string
  /** Slot role → list id minted for this instance. */
  slots: Record<string, string>
  /**
   * Slot role → what the module may do to that list. Written by
   * `installModuleManifest` from `capabilities.lists`. Absent on a plain package.
   */
  access?: Record<string, "read" | "write">
}

export interface ModuleInstance {
  id: string
  type: ModuleType
  title: string
  config: ModuleConfig
  // ---- Workspace ("mini-app") fields. Absent ⇒ classic dashboard widget. ----
  /** "widget" (a single card) or "workspace" (a full-screen multi-view app). */
  kind?: "widget" | "workspace"
  /** Custom icon (orb path or data URL). */
  icon?: string
  description?: string
  /** Template this workspace was created from (e.g. "itinerary"). */
  templateId?: string
  /** Bound views shown as tabs in the workspace. */
  views?: ModuleView[]
  /** Show a print/export action in the workspace header. */
  enablePrint?: boolean
  /** Push finalized, dated items from a source list into the Plan (day text). */
  planSync?: {
    categoryId: string
    /** datetime attribute that places the item on a day. */
    dateAttrId: string
    /** optional status attribute + value gating which items sync (e.g. Finalized). */
    statusAttrId?: string
    statusValue?: string
  }
  /**
   * Optional list + date gate kept for older persisted workspaces. Plan sync
   * (`lib/module-plan-sync.ts`) is the live path; this field is still read when
   * collecting bound list ids.
   */
  scheduleSync?: {
    categoryId: string
    /** datetime attribute that places the item on a day. */
    dateAttrId: string
    /** optional time-of-day attribute (datetime/time) for the scheduled time. */
    timeAttrId?: string
    /** optional status attribute + value gating which items sync (e.g. Finalized). */
    statusAttrId?: string
    statusValue?: string
    /** optional boolean attribute requiring the item be "booked"/confirmed. */
    bookedAttrId?: string
    /** also mirror each synced item into a CalendarEvent (default true). */
    toEvents?: boolean
  }
}

interface ModulesState {
  modules: ModuleInstance[]
  addModule: (m: Omit<ModuleInstance, "id">) => void
  /** Add a fully-formed instance (templates supply their own id). */
  addModuleInstance: (m: ModuleInstance) => void
  removeModule: (id: string) => void
  updateModule: (id: string, patch: Partial<ModuleInstance>) => void
}

const defaultModules = (): ModuleInstance[] => [
  { id: "mod-points", type: "analytics-stat", title: "Points this week", config: { stat: "points-week" } },
  { id: "mod-write", type: "writing-prompt", title: "Writing Assignment Generator", config: {} },
  { id: "mod-random", type: "random-task", title: "What should I do now?", config: {} },
]

export const useModulesStore = create<ModulesState>()(
  persist(
    (set) => ({
      modules: defaultModules(),
      addModule: (m) => set((state) => ({ modules: [...state.modules, { ...m, id: `mod-${Date.now()}` }] })),
      addModuleInstance: (m) =>
        set((state) => (state.modules.some((x) => x.id === m.id) ? state : { modules: [...state.modules, m] })),
      removeModule: (id) =>
        set((state) => {
          // An uploaded page is the module's own code: it goes with the module.
          for (const v of state.modules.find((m) => m.id === id)?.views ?? []) {
            if (v.config.htmlDocId) useModuleHtmlStore.getState().removeDoc(v.config.htmlDocId)
            if (v.kind === "package-app" && v.config.packageAppId) {
              useModulePackageAppStore.getState().removeApp(v.config.packageAppId)
            }
            if (v.config.docsChatDocId) useDocsChatStore.getState().removeDoc(v.config.docsChatDocId)
          }
          return { modules: state.modules.filter((m) => m.id !== id) }
        }),
      updateModule: (id, patch) =>
        set((state) => ({
          modules: state.modules.map((m) => {
            if (m.id !== id) return m
            // Deep-merge config so concurrent patches (itinerary days vs migrate)
            // don't wipe each other by replacing the whole config object.
            if (patch.config) {
              const { config: configPatch, ...rest } = patch
              return { ...m, ...rest, config: { ...m.config, ...configPatch } }
            }
            return { ...m, ...patch }
          }),
        })),
    }),
    {
      name: persistKey("modules-store"),
      storage: createCogsJSONStorage(),
      // v2: additive specialized view kinds (matcher/quiz/dashboard/timeline)
      // and optional view-config / scheduleSync fields. All new fields are
      // optional, so persisted v1 state is already valid — no-op migration.
      version: 2,
      migrate: (persisted) => persisted as ModulesState,
    },
  ),
)

registerPhoneWindowStore(useModulesStore)
