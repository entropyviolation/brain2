/**
 * Keep a hub SQLite file (`scripts/vault-store.mjs`, `scripts/row-store.mjs`)
 * near the size of what it holds.
 *
 * Two things grew without bound. A WAL file stays at its largest size after a
 * checkpoint (67 MB beside 18 MB of vaults), so `journal_size_limit` truncates
 * it back after each one. Rewriting large values leaves free pages that SQLite
 * never returns (the vault store was 66 MB with 47 MB free), so a file that is
 * mostly free pages is compacted once when it opens.
 *
 * Never throws: a busy or read-only file just stays as it is.
 */

/** WAL kept after a checkpoint. A write past this still works; the file shrinks back. */
export const WAL_KEEP_BYTES = 8 * 1024 * 1024
/** Compact only when at least this much is free pages… */
export const VACUUM_MIN_FREE_BYTES = 16 * 1024 * 1024
/** …and free pages are at least this share of the file. */
export const VACUUM_MIN_FREE_SHARE = 0.5

function pragmaNumber(db, name) {
  const row = db.prepare(`PRAGMA ${name}`).get()
  return row ? Number(Object.values(row)[0]) || 0 : 0
}

/** Returns what it did, for tests and logs. */
export function tidySqlite(db) {
  const out = { walLimit: false, vacuumed: false, freedBytes: 0 }
  try {
    db.exec(`PRAGMA journal_size_limit = ${WAL_KEEP_BYTES}`)
    out.walLimit = true
  } catch {
    /* older SQLite: the WAL just keeps its size */
  }
  try {
    const pageSize = pragmaNumber(db, "page_size")
    const pages = pragmaNumber(db, "page_count")
    const free = pragmaNumber(db, "freelist_count")
    const freeBytes = free * pageSize
    if (pages > 0 && freeBytes >= VACUUM_MIN_FREE_BYTES && free / pages >= VACUUM_MIN_FREE_SHARE) {
      db.exec("VACUUM")
      db.exec("PRAGMA wal_checkpoint(TRUNCATE)")
      out.vacuumed = true
      out.freedBytes = freeBytes
    }
  } catch {
    /* another connection is busy: try again next open */
  }
  return out
}
