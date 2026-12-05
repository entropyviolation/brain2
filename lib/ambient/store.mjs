/**
 * lib/ambient/store.mjs — What the phone heard, on the Mac
 *
 * One append-only file, `data/private/ambient/heard.jsonl` (gitignored, in the encrypted nightly backup). A row
 * the phone sends twice is written once: ids already in the file are skipped. Rows are checked by shape only
 * here; `types.ts` has the full check on the way out. Node only. Served by `/api/ambient` in
 * `scripts/persist-api.mjs`.
 */
import fs from "node:fs"
import path from "node:path"

const KINDS = new Set(["speech", "sound", "song", "call", "gap"])
/** A body bigger than this is refused; the phone sends pages of 500 rows. */
export const AMBIENT_MAX_BODY = 5 * 1024 * 1024

/** @type {Map<string, Set<string>>} file → ids in it */
const idCache = new Map()

export function ambientFile(root) {
  return path.join(root, "data", "private", "ambient", "heard.jsonl")
}

function idsIn(file) {
  let ids = idCache.get(file)
  if (ids) return ids
  ids = new Set()
  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, "utf8").split("\n")) {
      if (!line) continue
      try {
        const r = JSON.parse(line)
        if (typeof r.id === "string") ids.add(r.id)
      } catch {
        /* a torn last line is skipped */
      }
    }
  }
  idCache.set(file, ids)
  return ids
}

const okRow = (r) => r && typeof r === "object" && KINDS.has(r.kind) && typeof r.id === "string" && r.id.length <= 120 && typeof r.at === "number" && Number.isFinite(r.at)

/** Append the rows not already kept. Returns how many were new and how many were refused. */
export function appendHeard(file, rows) {
  const ids = idsIn(file)
  let added = 0
  let refused = 0
  const lines = []
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!okRow(r)) {
      refused++
      continue
    }
    if (ids.has(r.id)) continue
    ids.add(r.id)
    lines.push(JSON.stringify(r))
    added++
  }
  if (lines.length) {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
    fs.appendFileSync(file, `${lines.join("\n")}\n`, { mode: 0o600 })
  }
  return { added, refused }
}

/** Rows whose time touches `[from, to)`, oldest first. */
export function readHeard(file, from, to) {
  if (!fs.existsSync(file)) return []
  const out = []
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line) continue
    let r
    try {
      r = JSON.parse(line)
    } catch {
      continue
    }
    if (!okRow(r)) continue
    const end = typeof r.end === "number" ? r.end : r.at
    if (end < from || r.at >= to) continue
    out.push(r)
  }
  return out.sort((a, b) => a.at - b.at)
}

/** For tests: forget the id cache. */
export function resetAmbientStoreForTests() {
  idCache.clear()
}
