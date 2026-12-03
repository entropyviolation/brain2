import { mkdtempSync, rmSync, statSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { tidySqlite, VACUUM_MIN_FREE_BYTES } from "@/scripts/sqlite-tidy.mjs"

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite")

const dirs: string[] = []
function file() {
  const dir = mkdtempSync(path.join(tmpdir(), "brain2-sqlite-tidy-"))
  dirs.push(dir)
  return path.join(dir, "t.sqlite")
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function fill(f: string, bytes: number) {
  const db = new DatabaseSync(f)
  db.exec("PRAGMA journal_mode = WAL")
  db.exec("CREATE TABLE IF NOT EXISTS t (k INTEGER PRIMARY KEY, v TEXT)")
  const ins = db.prepare("INSERT INTO t (v) VALUES (?)")
  const chunk = "x".repeat(64 * 1024)
  db.exec("BEGIN")
  for (let n = 0; n < bytes; n += chunk.length) ins.run(chunk)
  db.exec("COMMIT")
  return db
}

describe("tidySqlite", () => {
  it("caps the WAL and leaves a mostly full file alone", () => {
    const db = fill(file(), 1024 * 1024)
    const out = tidySqlite(db)
    expect(out.walLimit).toBe(true)
    expect(out.vacuumed).toBe(false)
    expect(Number(Object.values(db.prepare("PRAGMA journal_size_limit").get())[0])).toBe(8 * 1024 * 1024)
    db.close()
  })

  it("compacts a file that is mostly free pages, and keeps the rows", () => {
    const f = file()
    const db = fill(f, VACUUM_MIN_FREE_BYTES + 4 * 1024 * 1024)
    db.exec("DELETE FROM t WHERE k > 2")
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)")
    const before = statSync(f).size
    const out = tidySqlite(db)
    expect(out.vacuumed).toBe(true)
    expect(out.freedBytes).toBeGreaterThanOrEqual(VACUUM_MIN_FREE_BYTES)
    expect(statSync(f).size).toBeLessThan(before / 4)
    expect(db.prepare("SELECT count(*) AS n FROM t").get().n).toBe(2)
    db.close()
  })
})
