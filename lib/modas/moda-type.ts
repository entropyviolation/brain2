/**
 * lib/modas/moda-type.ts — The `moda` item type: what Brain2 believes about one subject (pure)
 *
 * M2 (`docs/MODELS_AND_SENSORS_PLAN.md`, `docs/brain-model/modas.md`). A moda is a map of what Brain2 holds about one
 * subject: the Self-image (kind `self`), a person, a place, a project, an item type. Claims carry `modaId`; a claim
 * with none reads as the person's `self` moda, so old rows need no migration. Items stay free: nothing here blocks a
 * save. The word "moda" stays out of what a person reads; the UI says "what Brain2 knows about …".
 */
import type { AttributeValue, ItemTypeDefinition, AttributeDefinition } from "@/lib/types"
import { withSensorTypes } from "@/lib/modas/sensors/sensor-type"

export const MODA_TYPE_ID = "moda"

export const MODA_ATTR = {
  kind: "modaKind",
  /** Item id or item type id the moda is about. Unset for `self`. */
  subject: "modaSubject",
  status: "modaStatus",
  /** `seeded` (code made it) or `named` (a person did). */
  by: "modaBy",
  /** True when a model wrote it. A machine moda is never evidence (law 11). */
  machine: "machine",
} as const

export const MODA_KINDS = ["self", "person", "place", "project", "operation", "itemtype", "topic", "custom"] as const
/** `dormant` (M8, Planned): sensors still run, readers do not. `archived` is a person's key only. */
export const MODA_STATUSES = ["active", "dormant", "archived"] as const
export const MODA_BY = ["seeded", "named"] as const

export type ModaKind = (typeof MODA_KINDS)[number]
export type ModaStatus = (typeof MODA_STATUSES)[number]
export type ModaBy = (typeof MODA_BY)[number]

export interface Moda {
  id: string
  title: string
  kind: ModaKind
  subject?: string
  status: ModaStatus
  by: ModaBy
  machine: boolean
}

export interface ModaItemLike {
  id: string
  title?: string
  type?: string
  attributes?: Record<string, AttributeValue>
}

const select = (id: string, name: string, options: readonly string[]): AttributeDefinition => ({
  id,
  name,
  type: "selection",
  optionSource: "manual",
  options: [...options],
})

const MODA_ATTRIBUTES: AttributeDefinition[] = [
  select(MODA_ATTR.kind, "Kind", MODA_KINDS),
  { id: MODA_ATTR.subject, name: "About", type: "string" },
  select(MODA_ATTR.status, "Status", MODA_STATUSES),
  select(MODA_ATTR.by, "Made by", MODA_BY),
  { id: MODA_ATTR.machine, name: "Model-written", type: "boolean" },
]

export function getModaTypeDefinition(): ItemTypeDefinition {
  return {
    id: MODA_TYPE_ID,
    name: "Moda",
    pluralName: "Modas",
    itemLabel: "moda",
    description: "What Brain2 believes about one subject: you, a person, a place, a project, a kind of thing. Its claims say what was seen.",
    builtin: false,
    color: "#6f8fa8",
    attributes: MODA_ATTRIBUTES,
    defaultAttributeValues: { [MODA_ATTR.status]: "active", [MODA_ATTR.by]: "named" },
    displayedAttributes: [MODA_ATTR.kind, MODA_ATTR.subject, MODA_ATTR.status],
    detailPanels: ["details"],
    capabilities: { completable: false },
  }
}

/** Adds the `moda` and `sensor` types when missing and appends fields a saved one lacks. Idempotent; user types are kept. */
export function withModaTypes(existing: ItemTypeDefinition[]): ItemTypeDefinition[] {
  return withSensorTypes(withModaType(existing))
}

function withModaType(existing: ItemTypeDefinition[]): ItemTypeDefinition[] {
  const at = existing.findIndex((t) => t.id === MODA_TYPE_ID)
  if (at < 0) return [...existing, getModaTypeDefinition()]
  const have = new Set((existing[at]!.attributes ?? []).map((a) => a.id))
  const missing = MODA_ATTRIBUTES.filter((a) => !have.has(a.id))
  if (!missing.length) return existing
  const next = [...existing]
  next[at] = { ...existing[at]!, attributes: [...(existing[at]!.attributes ?? []), ...missing] }
  return next
}

const str = (v: AttributeValue | undefined): string => (typeof v === "string" ? v : v == null ? "" : String(v))
const oneOf = <T extends string>(list: readonly T[], v: string, fallback: T): T => ((list as readonly string[]).includes(v) ? (v as T) : fallback)

export function isModaItem(item: Pick<ModaItemLike, "type">): boolean {
  return item.type === MODA_TYPE_ID
}

export function readModa(item: ModaItemLike): Moda | null {
  if (!isModaItem(item)) return null
  const a = item.attributes ?? {}
  const kind = oneOf(MODA_KINDS, str(a[MODA_ATTR.kind]), "custom")
  return {
    id: item.id,
    title: (item.title ?? "").trim() || (kind === "self" ? "You" : "Untitled"),
    kind,
    subject: str(a[MODA_ATTR.subject]).trim() || undefined,
    status: oneOf(MODA_STATUSES, str(a[MODA_ATTR.status]), "active"),
    by: oneOf(MODA_BY, str(a[MODA_ATTR.by]), "named"),
    machine: a[MODA_ATTR.machine] === true || str(a[MODA_ATTR.machine]) === "true",
  }
}

/** Every moda among the items, `self` first, then by title. */
export function listModas(items: readonly ModaItemLike[]): Moda[] {
  const out = items.map(readModa).filter((m): m is Moda => !!m)
  return out.sort((a, b) => Number(b.kind === "self") - Number(a.kind === "self") || a.title.localeCompare(b.title))
}

/** The person's `self` moda: the oldest by id order if more than one was ever seeded. */
export function selfModa(modas: readonly Moda[]): Moda | null {
  return modas.filter((m) => m.kind === "self").sort((a, b) => a.id.localeCompare(b.id))[0] ?? null
}

/** The modas about one Item or item type. */
export function modasAbout(modas: readonly Moda[], subject: string): Moda[] {
  return modas.filter((m) => m.subject === subject)
}

/**
 * The moda a claim belongs to. An empty `modaId`, or one that names the `self` moda, reads as `self`. Returns the
 * id to compare against, with `self` as the stable sentinel so old rows and new rows agree.
 */
export const SELF = "self"
export function claimModaKey(modaId: string | undefined, modas: readonly Moda[]): string {
  if (!modaId) return SELF
  const me = selfModa(modas)
  return me && me.id === modaId ? SELF : modaId
}

/** Attributes for a new moda. */
export function modaFields(m: { kind: ModaKind; subject?: string; by: ModaBy; machine?: boolean }): Record<string, AttributeValue> {
  const out: Record<string, AttributeValue> = {
    [MODA_ATTR.kind]: m.kind,
    [MODA_ATTR.status]: "active",
    [MODA_ATTR.by]: m.by,
    [MODA_ATTR.machine]: m.machine === true,
  }
  if (m.subject) out[MODA_ATTR.subject] = m.subject
  return out
}
