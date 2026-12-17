/**
 * lib/ledger/store.mjs — Ledgers that are never trimmed, on the Mac
 *
 * Graph integrity G2 (`docs/GRAPH_INTEGRITY_PLAN.md`). The item history and the Gardener verdicts are what pruning
 * and every BIMBY's track record are judged from, so the browser copy (capped) is only a cache. The vault keeps every
 * row: `<user data>/private/ledgers/<kind>/<YYYY-MM>.jsonl`, append-only, one month per file. A row sent twice is
 * written once (ids already on disk are skipped), so a retry or a full backfill is safe. Node only. Served by
 * `/api/ledger` in `scripts/persist-api.mjs`.
 */
import fs from "node:fs"
import path from "node:path"

/** The ledgers the vault keeps. Anything else is refused. */
export const LEDGER_KINDS = new Set(["item-activity", "gardener-verdicts", "writer-verdicts"])
/** A body bigger than this is refused; the browser sends pages of 500 rows. */
export const LEDGER_MAX_BODY = 5 * 1024 * 1024

/** @type {Map<string, Set<string>>} folder → ids in it */
const idCache = new Map()

export function ledgerDir(dataDir, kind) {
  return path.join(dataDir, "private", "ledgers", kind)
}

function monthFiles(dir) {
  if (!fs.existsSync(dir)) return []
  return fs
    .readdirSync(dir)
    .filter((f) => /^\d{4}-\d{2}\.jsonl$/.test(f))
    .sort()
}

function eachRow(file, fn) {
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line) continue
    try {
      fn(JSON.parse(line))
    } catch {
      /* a torn last line is skipped */
    }
  }
}

function idsIn(dir) {
  let ids = idCache.get(dir)
  if (ids) return ids
  ids = new Set()
  for (const f of monthFiles(dir)) eachRow(path.join(dir, f), (r) => typeof r?.id === "string" && ids.add(r.id))
  idCache.set(dir, ids)
  return ids
}

/** Tests start from disk, not from a cache another test filled. */
export function resetLedgerCache() {
  idCache.clear()
}

/**
 * Appends rows with a string `id` and an ISO `at`. Returns counts. A row without both is refused, not guessed.
 * @returns {{ written: number, skipped: number, refused: number }}
 */
export function appendLedger(dataDir, kind, rows) {
  if (!LEDGER_KINDS.has(kind)) throw new Error(`unknown ledger ${kind}`)
  const dir = ledgerDir(dataDir, kind)
  const ids = idsIn(dir)
  /** @type {Map<string, string>} month → lines */
  const byMonth = new Map()
  let written = 0
  let skipped = 0
  let refused = 0
  for (const row of Array.isArray(rows) ? rows : []) {
    const month = typeof row?.at === "string" ? row.at.slice(0, 7) : ""
    if (typeof row?.id !== "string" || !row.id || !/^\d{4}-\d{2}$/.test(month)) {
      refused++
      continue
    }
    if (ids.has(row.id)) {
      skipped++
      continue
    }
    ids.add(row.id)
    byMonth.set(month, (byMonth.get(month) ?? "") + JSON.stringify(row) + "\n")
    written++
  }
  if (byMonth.size) fs.mkdirSync(dir, { recursive: true })
  for (const [month, lines] of byMonth) fs.appendFileSync(path.join(dir, `${month}.jsonl`), lines)
  return { written, skipped, refused }
}

/** Every row at or after `since` (ISO), oldest month first, in written order. */
export function readLedger(dataDir, kind, since = "") {
  if (!LEDGER_KINDS.has(kind)) throw new Error(`unknown ledger ${kind}`)
  const dir = ledgerDir(dataDir, kind)
  const fromMonth = since.slice(0, 7)
  const out = []
  for (const f of monthFiles(dir)) {
    if (fromMonth && f.slice(0, 7) < fromMonth) continue
    eachRow(path.join(dir, f), (r) => {
      if (!since || (typeof r?.at === "string" && r.at >= since)) out.push(r)
    })
  }
  return out
}
