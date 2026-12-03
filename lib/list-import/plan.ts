/**
 * lib/list-import/plan.ts — Fields, targets, matching, and the write plan
 *
 * Pure. The wizard (`components/Lists/dialogs/ImportWizardDialog.tsx`) keeps
 * the choices; `buildImportPlan` turns them into attributes to add, items to
 * create, and attribute patches for items to merge. The hook does the writes.
 */
import type { AttributeDefinition, AttributeType, AttributeValue } from "@/lib/types"
import type { ImportRecord, ImportSource } from "@/lib/list-import/parse"

// ---------------------------------------------------------------- fields

export interface ImportField {
  path: string
  /** Suggested attribute name. */
  label: string
  /** Records with a value here. */
  count: number
  /** Some record holds more than one value. */
  multi: boolean
  samples: string[]
  type: AttributeType
}

/** Where one file field goes. */
export type FieldTarget =
  | { kind: "skip" }
  | { kind: "name" }
  | { kind: "attr"; attrId: string }
  | { kind: "new"; name: string; type: AttributeType }

const KNOWN_LABELS: Record<string, string> = {
  books_id: "LibraryThing ID",
  primaryauthor: "Primary author",
  primaryauthorrole: "Primary author role",
  "authors.fl": "Authors",
  "authors.lf": "Authors (last, first)",
  "authors.role": "Author roles",
  secondaryauthor: "Secondary author",
  secondaryauthorroles: "Secondary author roles",
  originalisbn: "Original ISBN",
  isbn: "All ISBNs",
  asin: "ASIN",
  ean: "EAN",
  upc: "UPC",
  lcc: "LC call number",
  "lcc.code": "LC call number",
  "ddc.code": "Dewey number",
  "ddc.wording": "Dewey subjects",
  entrydate: "Date entered",
  originaltitle: "Original title",
  originallanguage: "Original language",
  physical_description: "Physical description",
  workcode: "LibraryThing work",
  "format.text": "Format",
  "format.code": "Format code",
}

/** Low-value fields that start as Skip (ids, codes, a duplicate author). */
const DEFAULT_SKIP = new Set([
  "sortcharacter",
  "public",
  "collections_idA",
  "language_codeA",
  "originallanguage_codeA",
  "genre_id",
  "tagidA",
  "primaryauthor",
  "primaryauthorrole",
  "authors.lf",
  "format.code",
])

const NAME_PATHS = ["title", "name", "item", "book", "product", "task", "description", "label"]

/** Existing attribute id → file paths that fill it, best first. */
const ATTR_ALIASES: Record<string, string[]> = {
  author: ["authors.fl", "author", "authors", "primaryauthor", "author l-f", "creator"],
  isbn: ["originalisbn", "isbn", "isbn13", "isbn_13", "isbn10"],
  pageCount: ["pages", "number of pages", "num_pages", "numberofpages", "page count", "pagecount"],
  heightCm: ["height"],
  widthCm: ["length", "width"],
  thicknessCm: ["thickness", "depth"],
  cover: ["cover", "coverurl", "cover_url", "image", "imageurl", "thumbnail"],
}

export function humanizePath(path: string): string {
  if (KNOWN_LABELS[path]) return KNOWN_LABELS[path]
  const spaced = path
    .replace(/\./g, " ")
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .trim()
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

const NUMERIC = /^-?\d+(\.\d+)?$/
const ISO_DATE = /^\d{4}-\d{2}-\d{2}([T ][\d:.]+Z?)?$/
const CODE_PATH = /(isbn|ean|upc|asin|(^|[._])id[A-Z]?$|code|zip|phone)/i

export function inferFieldType(path: string, values: string[], multi: boolean): AttributeType {
  if (multi) return "multistring"
  if (values.length === 0) return "string"
  if (values.every((v) => /^https?:\/\//i.test(v))) return "link"
  if (values.every((v) => /^(true|false)$/i.test(v))) return "boolean"
  if (values.every((v) => ISO_DATE.test(v))) return "datetime"
  const codeLike = CODE_PATH.test(path) || values.some((v) => /^0\d/.test(v))
  if (!codeLike && values.every((v) => NUMERIC.test(v.replace(/,/g, "")))) return "number"
  return "string"
}

export function inferImportFields(source: ImportSource): ImportField[] {
  return source.paths.map((path) => {
    const all: string[] = []
    let count = 0
    let multi = false
    for (const record of source.records) {
      const values = record[path]
      if (!values?.length) continue
      count += 1
      if (values.length > 1) multi = true
      all.push(...values)
    }
    const samples = [...new Set(all)].slice(0, 3)
    return { path, label: humanizePath(path), count, multi, samples, type: inferFieldType(path, all, multi) }
  })
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "")

/** Which field holds the item name. */
export function guessNamePath(fields: ImportField[]): string | null {
  for (const candidate of NAME_PATHS) {
    const hit = fields.find((f) => norm(f.path) === candidate)
    if (hit) return hit.path
  }
  for (const candidate of NAME_PATHS) {
    const hit = fields.find((f) => norm(f.path).includes(candidate) && !f.multi)
    if (hit) return hit.path
  }
  return fields.find((f) => !f.multi)?.path ?? fields[0]?.path ?? null
}

/**
 * First guess for every field: the name, an existing attribute (by alias or by
 * the same name), Skip for known noise, else a new attribute.
 */
export function suggestTargets(
  fields: ImportField[],
  schema: AttributeDefinition[],
  namePath: string | null,
): Record<string, FieldTarget> {
  const targets: Record<string, FieldTarget> = {}
  const claimed = new Set<string>()
  const byPath = new Map(fields.map((f) => [norm(f.path), f]))

  if (namePath) targets[namePath] = { kind: "name" }

  // Aliases first, best path wins each attribute.
  for (const attr of schema) {
    const aliases = ATTR_ALIASES[attr.id] ?? []
    for (const alias of aliases) {
      const field = byPath.get(norm(alias))
      if (!field || targets[field.path]) continue
      targets[field.path] = { kind: "attr", attrId: attr.id }
      claimed.add(attr.id)
      break
    }
  }
  // Same name or id.
  for (const field of fields) {
    if (targets[field.path]) continue
    const attr = schema.find(
      (a) => !claimed.has(a.id) && (norm(a.name) === norm(field.label) || norm(a.id) === norm(field.path) || norm(a.name) === norm(field.path)),
    )
    if (attr) {
      targets[field.path] = { kind: "attr", attrId: attr.id }
      claimed.add(attr.id)
    }
  }
  for (const field of fields) {
    if (targets[field.path]) continue
    const clash = schema.some((a) => norm(a.name) === norm(field.label))
    targets[field.path] = DEFAULT_SKIP.has(field.path) || field.count === 0
      ? { kind: "skip" }
      : { kind: "new", name: clash ? `${field.label} (import)` : field.label, type: field.type }
  }
  return targets
}

// ---------------------------------------------------------------- values

const INCH = /(inch|inches|in\.?|")\s*$/i
const MM = /\bmm\b/i
const POUND = /(pound|pounds|lb|lbs)\b/i

/** One file value list, shaped for an attribute definition. */
export function coerceImportValue(values: string[], def: Pick<AttributeDefinition, "type" | "unit" | "allowFloat">): AttributeValue {
  if (values.length === 0) return undefined
  const joined = values.join(", ")
  switch (def.type) {
    case "number": {
      const raw = values[0]
      const match = raw.replace(/,/g, "").match(/-?\d+(\.\d+)?/)
      if (!match) return undefined
      let n = Number(match[0])
      const unit = (def.unit ?? "").toLowerCase()
      if (unit === "cm" && INCH.test(raw.trim())) n = Math.round(n * 2.54 * 10) / 10
      else if (unit === "cm" && MM.test(raw)) n = Math.round(n) / 10
      else if (unit === "kg" && POUND.test(raw)) n = Math.round(n * 0.4536 * 100) / 100
      return def.allowFloat === false ? Math.round(n) : n
    }
    case "boolean":
      return /^(true|yes|y|1|x)$/i.test(values[0])
    case "multistring":
    case "phone":
      return [...new Set(values)]
    default:
      return joined
  }
}

export function isEmptyValue(v: AttributeValue): boolean {
  return v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0)
}

// ---------------------------------------------------------------- matching

export interface ExistingItem {
  id: string
  description: string
  attributes?: Record<string, AttributeValue>
}

export type RowAction = "new" | "merge" | "skip"

export interface ImportRow {
  index: number
  /** Name the new item gets (editable in the wizard). */
  name: string
  action: RowAction
  /** Existing item to merge into. */
  matchId: string | null
  /** How the match was found: "isbn", "title", "short title", or "" by hand. */
  matchedBy: string
}

/** Lowercase, `&` → and, drop a leading article and punctuation. */
export function normalizeTitle(s: string): string {
  return s
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/^\s*(the|a|an)\s+/, "")
    .replace(/[^a-z0-9]/g, "")
}

/** The title before a subtitle (`:` or ` - `). */
export function shortTitle(s: string): string {
  return normalizeTitle(s.split(/:| - | — /)[0] ?? s)
}

const digits = (s: string) => s.replace(/[^0-9xX]/g, "").toUpperCase()

function attrStrings(v: AttributeValue): string[] {
  if (typeof v === "string") return v.split(/[,;\s]+/)
  if (typeof v === "number") return [String(v)]
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === "string")
  return []
}

/** ISBN-ish paths in the file. */
function isbnPaths(paths: string[]): string[] {
  return paths.filter((p) => /isbn|ean/i.test(p))
}

/**
 * Pair each record with an existing item: ISBN first, then full title, then
 * the title before the subtitle. Each existing item is claimed once.
 */
export function matchRows(
  source: ImportSource,
  namePath: string | null,
  existing: ExistingItem[],
): ImportRow[] {
  const byTitle = new Map<string, ExistingItem>()
  const byShort = new Map<string, ExistingItem>()
  const byIsbn = new Map<string, ExistingItem>()
  for (const item of existing) {
    const t = normalizeTitle(item.description)
    if (t && !byTitle.has(t)) byTitle.set(t, item)
    const s = shortTitle(item.description)
    if (s && !byShort.has(s)) byShort.set(s, item)
    for (const [key, value] of Object.entries(item.attributes ?? {})) {
      if (!/isbn|ean/i.test(key)) continue
      for (const code of attrStrings(value).map(digits)) if (code.length >= 10 && !byIsbn.has(code)) byIsbn.set(code, item)
    }
  }
  const codePaths = isbnPaths(source.paths)
  const claimed = new Set<string>()

  return source.records.map((record, index) => {
    const name = (namePath ? record[namePath]?.[0] : undefined) ?? `Row ${index + 1}`
    let hit: ExistingItem | undefined
    let matchedBy = ""
    const tryHit = (item: ExistingItem | undefined, how: string) => {
      if (hit || !item || claimed.has(item.id)) return
      hit = item
      matchedBy = how
    }
    for (const p of codePaths) for (const code of (record[p] ?? []).map(digits)) tryHit(byIsbn.get(code), "isbn")
    tryHit(byTitle.get(normalizeTitle(name)), "title")
    tryHit(byShort.get(shortTitle(name)), "short title")
    if (hit) claimed.add(hit.id)
    return { index, name, action: hit ? "merge" : "new", matchId: hit?.id ?? null, matchedBy }
  })
}

// ---------------------------------------------------------------- plan

export type MergePolicy = "fill" | "overwrite"

export interface ImportPlan {
  newAttributes: AttributeDefinition[]
  creates: { name: string; attributes: Record<string, AttributeValue> }[]
  merges: { id: string; attributes: Record<string, AttributeValue>; changed: number }[]
  skipped: number
}

/** `attr_` slug unique against `taken`. */
export function uniqueAttrId(name: string, taken: Set<string>): string {
  const base = "attr_" + (name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "field")
  let id = base
  for (let n = 2; taken.has(id); n++) id = `${base}_${n}`
  taken.add(id)
  return id
}

export function buildImportPlan({
  source,
  targets,
  rows,
  schema,
  existing,
  policy,
}: {
  source: ImportSource
  targets: Record<string, FieldTarget>
  rows: ImportRow[]
  schema: AttributeDefinition[]
  existing: ExistingItem[]
  policy: MergePolicy
}): ImportPlan {
  const taken = new Set(schema.map((a) => a.id))
  const newAttributes: AttributeDefinition[] = []
  const now = new Date().toISOString()
  /** path → definition values land in. */
  const defs = new Map<string, AttributeDefinition>()
  for (const path of source.paths) {
    const target = targets[path]
    if (!target) continue
    if (target.kind === "attr") {
      const def = schema.find((a) => a.id === target.attrId)
      if (def) defs.set(path, def)
    } else if (target.kind === "new") {
      const name = target.name.trim() || humanizePath(path)
      const def: AttributeDefinition = { id: uniqueAttrId(name, taken), name, type: target.type, createdAt: now }
      if (target.type === "number" && source.records.some((r) => (r[path] ?? []).some((v) => /\d\.\d/.test(v)))) def.allowFloat = true
      if (target.type === "datetime") def.datetimeMode = "date"
      newAttributes.push(def)
      defs.set(path, def)
    }
  }

  const valuesFor = (record: ImportRecord) => {
    const out: Record<string, AttributeValue> = {}
    for (const [path, def] of defs) {
      const raw = record[path]
      if (!raw?.length) continue
      const value = coerceImportValue(raw, def)
      if (isEmptyValue(value)) continue
      // Two fields into one attribute: the first filled one wins.
      if (isEmptyValue(out[def.id])) out[def.id] = value
    }
    return out
  }

  const byId = new Map(existing.map((e) => [e.id, e]))
  const plan: ImportPlan = { newAttributes, creates: [], merges: [], skipped: 0 }
  for (const row of rows) {
    const record = source.records[row.index]
    if (!record || row.action === "skip") {
      plan.skipped += 1
      continue
    }
    const values = valuesFor(record)
    const target = row.action === "merge" && row.matchId ? byId.get(row.matchId) : undefined
    if (!target) {
      plan.creates.push({ name: row.name.trim() || `Row ${row.index + 1}`, attributes: values })
      continue
    }
    const merged: Record<string, AttributeValue> = { ...(target.attributes ?? {}) }
    let changed = 0
    for (const [id, value] of Object.entries(values)) {
      if (policy === "fill" && !isEmptyValue(merged[id])) continue
      if (JSON.stringify(merged[id]) === JSON.stringify(value)) continue
      merged[id] = value
      changed += 1
    }
    plan.merges.push({ id: target.id, attributes: merged, changed })
  }
  return plan
}
