/**
 * lib/operation-panel-spec.ts — Serializable panel spec (instrument, title, binding)
 *
 * A custom panel is one instrument from a closed set, a title, and a binding.
 * The renderer already knows the instrument. An unknown instrument id is not a
 * component: `parseOperationPanelSpec` drops it.
 *
 * Today's twelve panels (`OPERATION_PANELS`) are specs with a fixed instrument
 * and a `panelId`. Library, Deadlines, People, and Shop are drawn by
 * `ExtraOperationPanel` when those ids are stored. They are not
 * `OperationPanelId`s. Waiting has no panel yet. Resources stays the house
 * stand-in for a library instrument that is still the Resources panel.
 *
 * `extraOperationPanels()` reads `lib/operation-extra-panels.ts` (Library,
 * Deadlines, People, Shop). It does not invent a component for an instrument
 * outside this file's closed set. Waiting has no extra panel yet.
 *
 * `operationPackPanelIds` writes `library`, `deadlines`, `people`, and `shop`
 * when a pack names them. Waiting and a second bound list are not written.
 *
 * _Last mapped: 2026-12-14_
 */
import {
  EXTRA_OPERATION_PANEL_IDS,
  EXTRA_OPERATION_PANELS as EXTRA_PANEL_DEFS,
  readExtraPanelIds,
  type ExtraOperationPanelId,
} from "@/lib/operation-extra-panels"
import {
  OPERATION_PANELS,
  canonicalOperationPanelId,
  getOperationPreset,
  resolveOperationPanels,
  sortOperationPanelIds,
  type OperationAttributeSource,
  type OperationPanelId,
} from "@/lib/operation-types"

/** Closed set. An id outside this list never grows a component. */
export const OPERATION_INSTRUMENT_IDS = [
  "brief",
  "bound-list",
  "library",
  "board",
  "people",
  "shop",
  "waiting",
  "deadlines",
  "days",
  "places",
  "prose",
  "clock",
  "docs",
  "chat",
  "queue",
] as const

export type OperationInstrumentId = (typeof OPERATION_INSTRUMENT_IDS)[number]

export type OperationBoardStageOrder = "ordered" | "any" | "none"

/**
 * What a panel is bound to. Every field is optional. A house panel may leave
 * this empty. Suggested bindings are never a vault row.
 */
export interface OperationPanelBinding {
  /** Backing Lists id, when the instrument is a bound list. */
  listId?: string
  /** Item type the rows are. */
  itemType?: string
  /** Bound-list grouping: tasks, phases, candidates, packing, client. */
  grouping?: string
  /** Library file kind: audio, image, pdf, or a class such as research. */
  fileKind?: string
  /** People board shows the gift facet. */
  gifts?: boolean
  /** Board stages: in order, any order, or none. */
  stageOrder?: OperationBoardStageOrder
}

/** One panel a BIMBY can propose. Serializable. No React. */
export interface OperationPanelSpec {
  instrument: OperationInstrumentId
  title: string
  binding: OperationPanelBinding
  /**
   * Set when this spec is one of the twelve house panels. Absent for a pack
   * instrument that has no renderer yet (People, Shop, Waiting, Deadlines).
   */
  panelId?: OperationPanelId
}

/**
 * House panel → instrument. Fixed. Resources is `library` so a spec can name
 * that instrument; the drop-target Library UI is **Planned** (the Resources
 * panel still draws). Desk is not an instrument.
 */
const HOUSE_INSTRUMENT: Record<OperationPanelId, OperationInstrumentId> = {
  home: "brief",
  tasks: "bound-list",
  phases: "bound-list",
  parts: "board",
  timeline: "days",
  locations: "places",
  plan: "prose",
  resources: "library",
  docs: "docs",
  log: "clock",
  bimby: "chat",
  queue: "queue",
}

const HOUSE_BINDING: Partial<Record<OperationPanelId, OperationPanelBinding>> = {
  tasks: { grouping: "tasks", itemType: "task" },
  phases: { grouping: "phases", itemType: "task" },
  parts: { stageOrder: "ordered" },
}

const INSTRUMENT_LABEL: Record<OperationInstrumentId, string> = {
  brief: "Brief",
  "bound-list": "List",
  library: "Library",
  board: "Board",
  people: "People",
  shop: "Shop",
  waiting: "Waiting",
  deadlines: "Deadlines",
  days: "Days",
  places: "Places",
  prose: "Prose",
  clock: "Clock",
  docs: "Docs",
  chat: "BIMBY",
  queue: "Queue",
}

const STAGE_ORDERS = new Set<OperationBoardStageOrder>(["ordered", "any", "none"])

export function operationInstrumentId(id: unknown): OperationInstrumentId | null {
  if (typeof id !== "string") return null
  const key = id.trim().toLowerCase()
  if (!(OPERATION_INSTRUMENT_IDS as readonly string[]).includes(key)) return null
  return key as OperationInstrumentId
}

/** The twelve panels, each with its fixed instrument. */
export function houseOperationPanelSpec(id: OperationPanelId): OperationPanelSpec {
  const panel = OPERATION_PANELS.find((entry) => entry.id === id)
  return {
    instrument: HOUSE_INSTRUMENT[id],
    title: panel?.label ?? INSTRUMENT_LABEL[HOUSE_INSTRUMENT[id]],
    binding: { ...(HOUSE_BINDING[id] ?? {}) },
    panelId: id,
  }
}

function cleanTitle(value: unknown): string | null {
  if (typeof value !== "string") return null
  const title = value.trim()
  return title || null
}

function cleanToken(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const token = value.trim()
  return token || undefined
}

export function parseOperationPanelBinding(value: unknown): OperationPanelBinding {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {}
  const raw = value as Record<string, unknown>
  const binding: OperationPanelBinding = {}
  const listId = cleanToken(raw.listId)
  const itemType = cleanToken(raw.itemType)
  const grouping = cleanToken(raw.grouping)
  const fileKind = cleanToken(raw.fileKind)
  if (listId) binding.listId = listId
  if (itemType) binding.itemType = itemType
  if (grouping) binding.grouping = grouping
  if (fileKind) binding.fileKind = fileKind
  if (typeof raw.gifts === "boolean") binding.gifts = raw.gifts
  if (typeof raw.stageOrder === "string" && STAGE_ORDERS.has(raw.stageOrder as OperationBoardStageOrder)) {
    binding.stageOrder = raw.stageOrder as OperationBoardStageOrder
  }
  return binding
}

/**
 * A house panel id, or `{ instrument, title, binding }`. An unknown instrument
 * returns null. A house `panelId` keeps its fixed instrument, so a spec cannot
 * retarget Home onto a component the renderer does not have.
 */
export function parseOperationPanelSpec(raw: unknown): OperationPanelSpec | null {
  if (typeof raw === "string") {
    const panelId = canonicalOperationPanelId(raw)
    return panelId ? houseOperationPanelSpec(panelId) : null
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const rec = raw as Record<string, unknown>
  const panelId = canonicalOperationPanelId(rec.panelId)
  const instrument = operationInstrumentId(rec.instrument)
  if (panelId) {
    const house = houseOperationPanelSpec(panelId)
    if (instrument && instrument !== house.instrument) return { ...house, binding: { ...house.binding } }
    const title = cleanTitle(rec.title) ?? house.title
    return {
      ...house,
      title,
      binding: { ...house.binding, ...parseOperationPanelBinding(rec.binding) },
    }
  }
  if (!instrument) return null
  return {
    instrument,
    title: cleanTitle(rec.title) ?? INSTRUMENT_LABEL[instrument],
    binding: parseOperationPanelBinding(rec.binding),
  }
}

export function parseOperationPanelSpecs(raw: unknown): OperationPanelSpec[] {
  if (!Array.isArray(raw)) return []
  const out: OperationPanelSpec[] = []
  for (const entry of raw) {
    const spec = parseOperationPanelSpec(entry)
    if (spec) out.push(spec)
  }
  return out
}

/** Specs for the panels an operation shows today. One spec per house panel id. */
export function resolveOperationPanelSpecs(
  operation: OperationAttributeSource | null | undefined,
): OperationPanelSpec[] {
  return resolveOperationPanels(operation).map(houseOperationPanelSpec)
}

/**
 * House panel this spec draws. A closed-set instrument with no `panelId`
 * (Shop, People, Waiting, Deadlines, a second bound list) does not invent one.
 */
export function housePanelForSpec(spec: OperationPanelSpec): OperationPanelId | null {
  return spec.panelId ?? null
}

/**
 * Specs for instruments the twelve panels do not cover, taken from
 * `lib/operation-extra-panels.ts`. No `panelId`: these are not
 * `OperationPanelId`s, and this function does not invent a component.
 * Waiting is not in that module.
 */
/** Instruments this file can draw. Lists is an extra panel with no instrument here yet. */
const EXTRA_INSTRUMENT: Partial<Record<ExtraOperationPanelId, OperationInstrumentId>> = {
  library: "library",
  deadlines: "deadlines",
  people: "people",
  shop: "shop",
}

export function extraOperationPanels(): readonly OperationPanelSpec[] {
  const out: OperationPanelSpec[] = []
  for (const panel of EXTRA_PANEL_DEFS) {
    const instrument = EXTRA_INSTRUMENT[panel.id]
    if (!instrument) continue
    out.push({ instrument, title: panel.label, binding: {} })
  }
  return out
}

/**
 * Pack instruments beyond the twelve house panels. `library`, `deadlines`,
 * `people`, and `shop` are written by `operationPackPanelIds`. Waiting and a
 * bound list (candidates, packing) are not panel ids and are not written.
 * Accepting a setup card stores titles and bindings as `operationPanelSpecs`
 * (`lib/operation-setup/`). The workspace still draws panel ids.
 */
const PACK_EXTRA_SPECS: Record<string, readonly OperationPanelSpec[]> = {
  "gift-run": [
    { instrument: "people", title: "People", binding: { gifts: true } },
    { instrument: "shop", title: "Shop", binding: {} },
    { instrument: "deadlines", title: "Deadlines", binding: {} },
  ],
  bureaucracy: [
    { instrument: "library", title: "Research", binding: { fileKind: "research" } },
    { instrument: "bound-list", title: "Candidates", binding: { grouping: "candidates" } },
    { instrument: "waiting", title: "Waiting", binding: {} },
  ],
  release: [
    { instrument: "library", title: "Library", binding: {} },
    { instrument: "deadlines", title: "Deadlines", binding: {} },
    { instrument: "people", title: "People", binding: {} },
  ],
  trip: [
    { instrument: "bound-list", title: "Packing", binding: { grouping: "packing" } },
    { instrument: "people", title: "People", binding: {} },
    { instrument: "waiting", title: "Waiting", binding: {} },
  ],
  merch: [
    { instrument: "shop", title: "Shop", binding: {} },
    { instrument: "library", title: "Mockups", binding: { fileKind: "image" } },
  ],
  paid: [
    { instrument: "library", title: "Library", binding: {} },
    { instrument: "deadlines", title: "Deadlines", binding: {} },
    { instrument: "people", title: "People", binding: { grouping: "client" } },
  ],
  rooms: [{ instrument: "library", title: "Photos", binding: { fileKind: "image" } }],
}

/**
 * Panel ids a pack writes: house panels (locked ones forced on), then
 * `library` / `deadlines` / `people` / `shop` in that order. Extras already
 * stored stay. Waiting, a bound list, and any other unknown id are dropped.
 * Null when the pack id is unknown. Old preset ids resolve (`job` → paid).
 */
export function operationPackPanelIds(
  presetId: string,
  storedPanels?: unknown,
): Array<OperationPanelId | ExtraOperationPanelId> | null {
  const preset = getOperationPreset(presetId)
  if (!preset) return null
  const canonical = sortOperationPanelIds(preset.panels)
  const house = new Set<string>(canonical)
  const fromPack = readExtraPanelIds((PACK_EXTRA_SPECS[preset.id] ?? []).map((spec) => spec.instrument))
  const kept = readExtraPanelIds(storedPanels)
  const extras = EXTRA_OPERATION_PANEL_IDS.filter(
    (id) => (fromPack.includes(id) || kept.includes(id)) && !house.has(id),
  )
  return extras.length ? [...canonical, ...extras] : canonical
}

/**
 * Full spec list for a pack, including old preset ids (`project` → software,
 * `job` → paid, `standard` → the default panels). Null when the id is unknown.
 * Rooms sets the board to `stageOrder: "none"`. The Parts panel does not read
 * that binding yet (**Planned**). Software has no desk instrument (**Planned**).
 */
export function operationPackSpecs(presetId: string): OperationPanelSpec[] | null {
  const preset = getOperationPreset(presetId)
  if (!preset) return null
  const house = preset.panels.map((id) => {
    const spec = houseOperationPanelSpec(id)
    if (preset.id === "rooms" && spec.instrument === "board") {
      return { ...spec, binding: { ...spec.binding, stageOrder: "none" as const } }
    }
    return spec
  })
  const extras = PACK_EXTRA_SPECS[preset.id] ?? []
  return [...house, ...extras.map((spec) => ({ ...spec, binding: { ...spec.binding } }))]
}
