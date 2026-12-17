/**
 * lib/shape-export.ts — Hand over the shape, not the life (idea 43)
 *
 * One JSON file of the vocabulary a person built: their own item types,
 * their custom relations with the phrases that write them, their workflows
 * (procedures), and their standing rules. No items, no lists, no days, no
 * logs. The next person grows their own rooms from their own lines on top of it.
 *
 * Every string that names one of this person's items or lists is cut, and
 * the words of kept-local items (`lib/keep-local.ts`) become the mark. Rules
 * and workflows arrive switched off, so nothing fires in a life it was not
 * written for until its new owner turns it on.
 *
 * Pure: the builder takes the stores' contents and returns the file. The
 * Settings card (`components/Settings/ShapeExport.tsx`) reads and writes stores.
 */
import { KEPT_LOCAL_MARK, keptLocalTexts, scrubKeptLocal, type MaybeKeptLocal } from "@/lib/keep-local"

export const SHAPE_KIND = "brain2-shape"
export const SHAPE_VERSION = 1

export interface ShapeFile {
  kind: typeof SHAPE_KIND
  version: number
  exportedAt: string
  types: Record<string, unknown>[]
  relations: Record<string, unknown>[]
  relationOverrides: Record<string, Record<string, unknown>>
  workflows: Record<string, unknown>[]
  rules: Record<string, unknown>[]
  /** What the scrub took out, so the giver can read it before sending. */
  cut: { references: number; keptLocal: number; runState: number }
}

export interface ShapeSources {
  types: readonly ({ id: string; builtin?: boolean; kind?: string } & Record<string, unknown>)[]
  relations: readonly ({ id: string } & Record<string, unknown>)[]
  relationOverrides: Readonly<Record<string, Record<string, unknown>>>
  workflows: readonly ({ id: string } & Record<string, unknown>)[]
  rules: readonly ({ id: string } & Record<string, unknown>)[]
  /** The person's items and lists, read only to know which ids and words to cut. */
  items: readonly ({ id: string } & MaybeKeptLocal)[]
  lists: readonly { id: string; name?: string }[]
}

/** Keys that hold what happened, not how things work. Cut from every rule and workflow. */
const RUN_STATE_KEYS = new Set(["seen", "createdAt", "updatedAt", "lastRunAt", "lastFiredAt", "firedAt", "runs", "runLog", "history", "lastError"])

interface Scrub {
  ids: ReadonlySet<string>
  texts: readonly string[]
  cut: ShapeFile["cut"]
}

function scrubValue(value: unknown, scrub: Scrub, dropRunState: boolean): unknown {
  if (typeof value === "string") {
    if (scrub.ids.has(value)) {
      scrub.cut.references += 1
      return undefined
    }
    const clean = scrubKeptLocal(value, scrub.texts)
    if (clean !== value) scrub.cut.keptLocal += 1
    return clean
  }
  if (Array.isArray(value)) {
    return value.map((part) => scrubValue(part, scrub, dropRunState)).filter((part) => part !== undefined)
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {}
    for (const [key, part] of Object.entries(value)) {
      if (dropRunState && RUN_STATE_KEYS.has(key)) {
        scrub.cut.runState += 1
        continue
      }
      const next = scrubValue(part, scrub, dropRunState)
      if (next !== undefined) out[key] = next
    }
    return out
  }
  return value
}

/** A type the person made or changed. System types re-seed on the other side and are left out. */
function isOwnType(type: { builtin?: boolean; kind?: string }): boolean {
  return type.builtin !== true && type.kind !== "system"
}

export function buildShapeFile(src: ShapeSources, now = new Date()): ShapeFile {
  const ids = new Set<string>()
  for (const item of src.items) if (item.id) ids.add(item.id)
  for (const list of src.lists) if (list.id) ids.add(list.id)
  // Type and relation ids are vocabulary, never cut, even if an item shares the string.
  for (const type of src.types) ids.delete(type.id)
  for (const rel of src.relations) ids.delete(rel.id)
  const scrub: Scrub = { ids, texts: keptLocalTexts(src.items), cut: { references: 0, keptLocal: 0, runState: 0 } }
  const each = <T>(rows: readonly T[], dropRunState: boolean) => rows.map((row) => scrubValue(row, scrub, dropRunState) as Record<string, unknown>)

  const overrides: Record<string, Record<string, unknown>> = {}
  for (const [id, patch] of Object.entries(src.relationOverrides)) overrides[id] = scrubValue(patch, scrub, false) as Record<string, unknown>

  return {
    kind: SHAPE_KIND,
    version: SHAPE_VERSION,
    exportedAt: now.toISOString(),
    types: each(src.types.filter(isOwnType), false),
    relations: each(src.relations, false),
    relationOverrides: overrides,
    workflows: each(src.workflows, true).map((row) => ({ ...row, enabled: false })),
    rules: each(src.rules, true).map((row) => ({ ...row, on: false, seen: [] })),
    cut: scrub.cut,
  }
}

/** The file, or an error sentence. Unknown keys are ignored; a missing part reads as empty. */
export function parseShapeFile(raw: string): ShapeFile | { error: string } {
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return { error: "Not a JSON file." }
  }
  if (!data || typeof data !== "object" || (data as { kind?: unknown }).kind !== SHAPE_KIND) return { error: "Not a Brain2 shape file." }
  const d = data as Partial<ShapeFile>
  const rows = (value: unknown) => (Array.isArray(value) ? value.filter((row): row is Record<string, unknown> => !!row && typeof row === "object" && typeof (row as { id?: unknown }).id === "string") : [])
  return {
    kind: SHAPE_KIND,
    version: typeof d.version === "number" ? d.version : SHAPE_VERSION,
    exportedAt: typeof d.exportedAt === "string" ? d.exportedAt : "",
    types: rows(d.types),
    relations: rows(d.relations),
    relationOverrides: d.relationOverrides && typeof d.relationOverrides === "object" ? (d.relationOverrides as ShapeFile["relationOverrides"]) : {},
    workflows: rows(d.workflows),
    rules: rows(d.rules),
    cut: d.cut ?? { references: 0, keptLocal: 0, runState: 0 },
  }
}

export interface ShapeImportPlan {
  types: Record<string, unknown>[]
  relations: Record<string, unknown>[]
  workflows: Record<string, unknown>[]
  rules: Record<string, unknown>[]
  /** Ids already on this side. They are kept as they are, never overwritten. */
  skipped: number
}

/** What a shape file would add here. Additive only: an id this person already has stays theirs. */
export function planShapeImport(
  file: ShapeFile,
  have: { typeIds: ReadonlySet<string>; relationIds: ReadonlySet<string>; workflowIds: ReadonlySet<string>; ruleIds: ReadonlySet<string> },
): ShapeImportPlan {
  let skipped = 0
  const fresh = (rows: Record<string, unknown>[], known: ReadonlySet<string>) =>
    rows.filter((row) => {
      const keep = !known.has(String(row.id))
      if (!keep) skipped += 1
      return keep
    })
  return {
    types: fresh(file.types, have.typeIds),
    relations: fresh(file.relations, have.relationIds),
    workflows: fresh(file.workflows, have.workflowIds).map((row) => ({ ...row, enabled: false })),
    rules: fresh(file.rules, have.ruleIds).map((row) => ({ ...row, on: false, seen: [] })),
    skipped,
  }
}

export { KEPT_LOCAL_MARK }
