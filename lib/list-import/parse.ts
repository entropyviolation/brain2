/**
 * lib/list-import/parse.ts — Turn an uploaded file into flat import records
 *
 * One record is one future item. Every value is a list of strings keyed by a
 * dotted path, so nested JSON (a LibraryThing export, an API dump) and a flat
 * spreadsheet row look the same to the rest of the import.
 *
 * JSON shapes read: an array of objects, an object of objects keyed by id
 * (LibraryThing), an object holding one array of objects (`{ items: [...] }`),
 * and JSON Lines. Spreadsheets go through `parseSpreadsheetFile`.
 */
import { parseSpreadsheetFile } from "@/lib/spreadsheet-file"

/** Dotted path → every string value found there. */
export type ImportRecord = Record<string, string[]>

export type ImportFormat = "json" | "jsonl" | "csv" | "tsv" | "xlsx"

export interface ImportSource {
  fileName: string
  format: ImportFormat
  records: ImportRecord[]
  /** Paths in first-seen order. */
  paths: string[]
}

/** File extensions and MIME types the import file input accepts. */
export const IMPORT_FILE_ACCEPT =
  ".json,.jsonl,.ndjson,.csv,.tsv,.txt,.xlsx,.xls,application/json,text/csv,text/tab-separated-values,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"

const JSON_EXT = /\.(json|jsonl|ndjson)$/i

/** The file name without its import extension. */
export function importBaseName(fileName: string): string {
  return fileName.replace(/\.(json|jsonl|ndjson|csv|tsv|txt|xlsx|xls)$/i, "")
}

export async function parseImportFile(file: File): Promise<ImportSource> {
  const text = JSON_EXT.test(file.name) || file.type === "application/json" ? await file.text() : null
  if (text !== null) return parseImportJsonText(text, file.name)
  const { headers, rows } = await parseSpreadsheetFile(file)
  const format: ImportFormat = /\.(xlsx|xls)$/i.test(file.name) ? "xlsx" : /\.tsv$/i.test(file.name) ? "tsv" : "csv"
  return fromTable(file.name, format, headers, rows)
}

/** Headers + rows → records. Blank headers become `Column N`. */
export function fromTable(fileName: string, format: ImportFormat, headers: string[], rows: string[][]): ImportSource {
  const keys = headers.map((h, i) => h.trim() || `Column ${i + 1}`)
  const records = rows.map((row) => {
    const record: ImportRecord = {}
    keys.forEach((key, i) => {
      const value = (row[i] ?? "").trim()
      if (value) record[key] = [value]
    })
    return record
  })
  return { fileName, format, records, paths: keys }
}

export function parseImportJsonText(text: string, fileName = "import.json"): ImportSource {
  let root: unknown
  let format: ImportFormat = "json"
  try {
    root = JSON.parse(text)
  } catch {
    // JSON Lines: one object per line.
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    root = lines.map((line) => JSON.parse(line) as unknown)
    format = "jsonl"
  }
  const objects = recordObjects(root)
  const paths: string[] = []
  const seen = new Set<string>()
  const records = objects.map((obj) => {
    const record: ImportRecord = {}
    flatten(obj, "", record)
    for (const key of Object.keys(record)) {
      if (!seen.has(key)) {
        seen.add(key)
        paths.push(key)
      }
    }
    return record
  })
  return { fileName, format, records, paths }
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v)
}

/** Find the array of item objects inside a parsed JSON root. */
function recordObjects(root: unknown): Record<string, unknown>[] {
  if (Array.isArray(root)) return root.filter(isPlainObject)
  if (!isPlainObject(root)) return []
  const values = Object.values(root)
  // `{ items: [...] }` style: the one (or largest) array of objects.
  const arrays = values.filter((v): v is unknown[] => Array.isArray(v) && v.some(isPlainObject))
  if (arrays.length > 0) {
    const biggest = arrays.reduce((a, b) => (b.length > a.length ? b : a))
    if (values.length <= 3 || biggest.length >= values.length) return biggest.filter(isPlainObject)
  }
  // `{ "id1": {...}, "id2": {...} }` (LibraryThing).
  if (values.length > 0 && values.every(isPlainObject)) return values as Record<string, unknown>[]
  // A single object is one record.
  return [root]
}

function push(record: ImportRecord, path: string, value: string) {
  const v = value.trim()
  if (!v) return
  const key = path || "value"
  ;(record[key] ??= []).push(v)
}

function flatten(value: unknown, path: string, record: ImportRecord) {
  if (value === null || value === undefined) return
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    push(record, path, String(value))
    return
  }
  if (Array.isArray(value)) {
    // Objects in an array share paths: authors[].fl → authors.fl.
    for (const entry of value) flatten(entry, path, record)
    return
  }
  if (isPlainObject(value)) {
    const keys = Object.keys(value)
    // `{ "0": "x", "2": "y" }` is an array in disguise.
    if (keys.length > 0 && keys.every((k) => /^\d+$/.test(k))) {
      for (const k of keys) flatten(value[k], path, record)
      return
    }
    for (const k of keys) flatten(value[k], path ? `${path}.${k}` : k, record)
  }
}
