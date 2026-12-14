/**
 * lib/modas/sensors/sensor-type.ts — The `sensor` item type: a small cheap detector over one Stream row (pure)
 *
 * M4 of `docs/MODELS_AND_SENSORS_PLAN.md` (§30 of the plan). A sensor reads one row and returns a strength from 0 to
 * 1, or nothing. It is stored per person as an Item, never a constant in code (law 8). It never writes a claim and is
 * never evidence: a claim's evidence is the row. Counts live in their own store (`counters.ts`), keyed by sensor,
 * target and version, so firing never rewrites a synced Item.
 *
 * Targets are stored as one `multistring`, one entry per moda: `modaId|weight|a|b`. Counts are per target, so a
 * sensor right for one moda and wrong for another learns both (M6). `version` bumps on every change to `spec`,
 * `targets` or `polarity`, so a backtest and a live run with the same versions agree.
 */
import type { AttributeDefinition, AttributeValue, ItemTypeDefinition } from "@/lib/types"

export const SENSOR_TYPE_ID = "sensor"

export const SENSOR_ATTR = {
  kind: "sensorKind",
  /** The pattern source, the words (one per line), the entity id, the condition, the model ref, or composite ids. */
  spec: "sensorSpec",
  /** Regex flags for a `pattern` sensor. */
  flags: "sensorFlags",
  targets: "sensorTargets",
  family: "sensorFamily",
  polarity: "sensorPolarity",
  layer: "sensorLayer",
  /** Stream sources it reads. Empty reads every source. */
  scope: "sensorScope",
  by: "sensorBy",
  status: "sensorStatus",
  version: "sensorVersion",
  createdOn: "sensorCreatedOn",
  /** True when a model wrote it, until a person accepts it. A machine sensor is never evidence (law 11). */
  machine: "machine",
} as const

export const SENSOR_KINDS = ["pattern", "words", "entity", "source", "learned", "composite"] as const
export const SENSOR_POLARITIES = ["excite", "inhibit"] as const
/** L0 feature, L1 pattern, L2 concept (§30 Layers). */
export const SENSOR_LAYERS = ["feature", "pattern", "concept"] as const
export const SENSOR_BY = ["seed", "told", "proposed", "learned"] as const
export const SENSOR_STATUSES = ["proposed", "live", "retired"] as const

export type SensorKind = (typeof SENSOR_KINDS)[number]
export type SensorPolarity = (typeof SENSOR_POLARITIES)[number]
export type SensorLayer = (typeof SENSOR_LAYERS)[number]
export type SensorBy = (typeof SENSOR_BY)[number]
export type SensorStatus = (typeof SENSOR_STATUSES)[number]

/** Priors by who made the sensor (M6): seed and told carry the weight their author meant, the rest start neutral. */
export const SENSOR_PRIORS: Record<SensorBy, { a: number; b: number }> = {
  seed: { a: 4, b: 1 },
  told: { a: 4, b: 1 },
  proposed: { a: 2, b: 2 },
  learned: { a: 2, b: 2 },
}

export interface SensorTarget {
  /** A moda id, or `self` for the person's `self` moda. */
  modaId: string
  /** 0 to 1. */
  weight: number
  a: number
  b: number
}

export interface Sensor {
  id: string
  title: string
  kind: SensorKind
  spec: string
  flags: string
  targets: SensorTarget[]
  family: string
  polarity: SensorPolarity
  layer: SensorLayer
  scope: string[]
  by: SensorBy
  status: SensorStatus
  version: number
  createdOn: string
  machine: boolean
}

export interface SensorItemLike {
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

const SENSOR_ATTRIBUTES: AttributeDefinition[] = [
  select(SENSOR_ATTR.kind, "Kind", SENSOR_KINDS),
  { id: SENSOR_ATTR.spec, name: "Reads for", type: "string" },
  { id: SENSOR_ATTR.flags, name: "Flags", type: "string" },
  { id: SENSOR_ATTR.targets, name: "Votes for", type: "multistring" },
  { id: SENSOR_ATTR.family, name: "Family", type: "string" },
  select(SENSOR_ATTR.polarity, "Polarity", SENSOR_POLARITIES),
  select(SENSOR_ATTR.layer, "Layer", SENSOR_LAYERS),
  { id: SENSOR_ATTR.scope, name: "Reads sources", type: "multistring" },
  select(SENSOR_ATTR.by, "Made by", SENSOR_BY),
  select(SENSOR_ATTR.status, "Status", SENSOR_STATUSES),
  { id: SENSOR_ATTR.version, name: "Version", type: "number" },
  { id: SENSOR_ATTR.createdOn, name: "Made on", type: "string" },
  { id: SENSOR_ATTR.machine, name: "Model-written", type: "boolean" },
]

export function getSensorTypeDefinition(): ItemTypeDefinition {
  return {
    id: SENSOR_TYPE_ID,
    name: "Sensor",
    pluralName: "Sensors",
    itemLabel: "sensor",
    description: "A small detector that reads one row and says how strongly it points at a subject. It never writes a claim.",
    builtin: false,
    color: "#7d8c99",
    attributes: SENSOR_ATTRIBUTES,
    defaultAttributeValues: {
      [SENSOR_ATTR.polarity]: "excite",
      [SENSOR_ATTR.layer]: "pattern",
      [SENSOR_ATTR.status]: "live",
      [SENSOR_ATTR.by]: "told",
      [SENSOR_ATTR.version]: 1,
    },
    displayedAttributes: [SENSOR_ATTR.kind, SENSOR_ATTR.family, SENSOR_ATTR.status, SENSOR_ATTR.version],
    detailPanels: ["details"],
    capabilities: { completable: false },
  }
}

/** Adds the `sensor` type when missing and appends fields a saved one lacks. Idempotent; user types are kept. */
export function withSensorTypes(existing: ItemTypeDefinition[]): ItemTypeDefinition[] {
  const at = existing.findIndex((t) => t.id === SENSOR_TYPE_ID)
  if (at < 0) return [...existing, getSensorTypeDefinition()]
  const have = new Set((existing[at]!.attributes ?? []).map((a) => a.id))
  const missing = SENSOR_ATTRIBUTES.filter((a) => !have.has(a.id))
  if (!missing.length) return existing
  const next = [...existing]
  next[at] = { ...existing[at]!, attributes: [...(existing[at]!.attributes ?? []), ...missing] }
  return next
}

const str = (v: AttributeValue | undefined): string => (typeof v === "string" ? v : v == null ? "" : String(v))
const list = (v: AttributeValue | undefined): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : typeof v === "string" && v ? [v] : []
const oneOf = <T extends string>(options: readonly T[], v: string, fallback: T): T => ((options as readonly string[]).includes(v) ? (v as T) : fallback)
const unit = (n: number): number => (Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0)
const round = (n: number): number => Math.round(n * 1000) / 1000

/** One target from its stored form. A missing weight reads as the prior mean; a missing prior as `fallback`. */
export function parseTarget(raw: string, fallback: { a: number; b: number }): SensorTarget | null {
  const [modaId = "", w, a, b] = raw.split("|").map((s) => s.trim())
  if (!modaId) return null
  const pa = Number(a)
  const pb = Number(b)
  const prior = { a: Number.isFinite(pa) && pa > 0 ? pa : fallback.a, b: Number.isFinite(pb) && pb > 0 ? pb : fallback.b }
  const weight = w === undefined || w === "" || !Number.isFinite(Number(w)) ? prior.a / (prior.a + prior.b) : unit(Number(w))
  return { modaId, weight: round(weight), ...prior }
}

export function formatTarget(t: SensorTarget): string {
  return `${t.modaId}|${round(unit(t.weight))}|${t.a}|${t.b}`
}

export function isSensorItem(item: Pick<SensorItemLike, "type">): boolean {
  return item.type === SENSOR_TYPE_ID
}

export function readSensor(item: SensorItemLike): Sensor | null {
  if (!isSensorItem(item)) return null
  const a = item.attributes ?? {}
  const by = oneOf(SENSOR_BY, str(a[SENSOR_ATTR.by]), "told")
  const version = Number(a[SENSOR_ATTR.version])
  const seen = new Set<string>()
  const targets = list(a[SENSOR_ATTR.targets])
    .map((t) => parseTarget(t, SENSOR_PRIORS[by]))
    .filter((t): t is SensorTarget => !!t && !seen.has(t.modaId) && !!seen.add(t.modaId))
  return {
    id: item.id,
    title: (item.title ?? "").trim() || "Untitled sensor",
    kind: oneOf(SENSOR_KINDS, str(a[SENSOR_ATTR.kind]), "pattern"),
    spec: str(a[SENSOR_ATTR.spec]),
    flags: str(a[SENSOR_ATTR.flags]),
    targets,
    family: str(a[SENSOR_ATTR.family]).trim(),
    polarity: oneOf(SENSOR_POLARITIES, str(a[SENSOR_ATTR.polarity]), "excite"),
    layer: oneOf(SENSOR_LAYERS, str(a[SENSOR_ATTR.layer]), "pattern"),
    scope: list(a[SENSOR_ATTR.scope]).map((s) => s.trim()).filter(Boolean),
    by,
    status: oneOf(SENSOR_STATUSES, str(a[SENSOR_ATTR.status]), "live"),
    version: Number.isInteger(version) && version > 0 ? version : 1,
    createdOn: str(a[SENSOR_ATTR.createdOn]),
    machine: a[SENSOR_ATTR.machine] === true || str(a[SENSOR_ATTR.machine]) === "true",
  }
}

const STATUS_ORDER: Record<SensorStatus, number> = { live: 0, proposed: 1, retired: 2 }

/** Every sensor among the items: live first, then proposed, then retired; by family, then title. */
export function listSensors(items: readonly SensorItemLike[]): Sensor[] {
  return items
    .map(readSensor)
    .filter((s): s is Sensor => !!s)
    .sort((x, y) => STATUS_ORDER[x.status] - STATUS_ORDER[y.status] || x.family.localeCompare(y.family) || x.title.localeCompare(y.title))
}

/** True when the sensor reads rows from this Stream source. An empty scope reads every source. */
export function sensorReads(s: Pick<Sensor, "scope">, source: string): boolean {
  return !s.scope.length || s.scope.includes(source)
}

/** Attributes for a new sensor. `machine` follows `by` (proposed and learned) unless said. */
export function sensorFields(s: {
  kind: SensorKind
  spec: string
  flags?: string
  targets: readonly Pick<SensorTarget, "modaId">[] | readonly SensorTarget[]
  family?: string
  polarity?: SensorPolarity
  layer?: SensorLayer
  scope?: readonly string[]
  by: SensorBy
  status?: SensorStatus
  createdOn: string
  machine?: boolean
}): Record<string, AttributeValue> {
  const prior = SENSOR_PRIORS[s.by]
  const targets = s.targets.map((t) => {
    const full = t as Partial<SensorTarget> & { modaId: string }
    return formatTarget({
      modaId: full.modaId,
      a: full.a ?? prior.a,
      b: full.b ?? prior.b,
      weight: full.weight ?? (full.a ?? prior.a) / ((full.a ?? prior.a) + (full.b ?? prior.b)),
    })
  })
  const out: Record<string, AttributeValue> = {
    [SENSOR_ATTR.kind]: s.kind,
    [SENSOR_ATTR.spec]: s.spec,
    [SENSOR_ATTR.targets]: targets,
    [SENSOR_ATTR.polarity]: s.polarity ?? "excite",
    [SENSOR_ATTR.layer]: s.layer ?? (s.kind === "composite" ? "concept" : s.kind === "entity" || s.kind === "source" ? "feature" : "pattern"),
    [SENSOR_ATTR.scope]: [...(s.scope ?? [])],
    [SENSOR_ATTR.by]: s.by,
    [SENSOR_ATTR.status]: s.status ?? (s.by === "proposed" || s.by === "learned" ? "proposed" : "live"),
    [SENSOR_ATTR.version]: 1,
    [SENSOR_ATTR.createdOn]: s.createdOn,
    [SENSOR_ATTR.machine]: s.machine ?? (s.by === "proposed" || s.by === "learned"),
  }
  if (s.flags) out[SENSOR_ATTR.flags] = s.flags
  if (s.family?.trim()) out[SENSOR_ATTR.family] = s.family.trim()
  return out
}

/**
 * The attribute patch for an edit. A change to `spec`, `flags`, `targets` or `polarity` bumps `version`; a status
 * change does not (the trace keys by version, and switching off changes no answer a run gave).
 */
export function sensorEdit(
  s: Sensor,
  change: Partial<Pick<Sensor, "spec" | "flags" | "targets" | "polarity" | "status" | "family" | "scope">>,
): Record<string, AttributeValue> {
  const out: Record<string, AttributeValue> = {}
  let bump = false
  if (change.spec !== undefined && change.spec !== s.spec) ((out[SENSOR_ATTR.spec] = change.spec), (bump = true))
  if (change.flags !== undefined && change.flags !== s.flags) ((out[SENSOR_ATTR.flags] = change.flags), (bump = true))
  if (change.polarity !== undefined && change.polarity !== s.polarity) ((out[SENSOR_ATTR.polarity] = change.polarity), (bump = true))
  if (change.targets !== undefined) {
    const next = change.targets.map(formatTarget)
    if (next.join("\n") !== s.targets.map(formatTarget).join("\n")) ((out[SENSOR_ATTR.targets] = next), (bump = true))
  }
  if (change.status !== undefined && change.status !== s.status) out[SENSOR_ATTR.status] = change.status
  if (change.family !== undefined && change.family.trim() !== s.family) out[SENSOR_ATTR.family] = change.family.trim()
  if (change.scope !== undefined && change.scope.join("\n") !== s.scope.join("\n")) out[SENSOR_ATTR.scope] = [...change.scope]
  if (bump) out[SENSOR_ATTR.version] = s.version + 1
  return out
}
