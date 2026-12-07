import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { openRowStore, closeRowStore, mirrorTaskVault, changesSince, rowSeqs } from "@/scripts/row-store.mjs"

/** Tombstone rules from the row-store header and `docs/STORAGE_MOVE_PLAN.md`. Synthetic rows only. */

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})
function store() {
  const d = mkdtempSync(path.join(tmpdir(), "rows-tomb-"))
  dirs.push(d)
  return openRowStore(path.join(d, "r.sqlite"))
}
const vault = (tasks: object[]) => JSON.stringify({ state: { tasks, lists: [], folders: [] }, version: 19 })

describe("row store tombstones", () => {
  it("keeps the last json, reports the tombstone's seq, and pages it without a row", () => {
    const s = store()
    const a = { id: "a", title: "Letter to Carl Jung", notes: "draft" }
    mirrorTaskVault(s, vault([a, { id: "b" }]))
    const before = changesSince(s, 0).cursor
    mirrorTaskVault(s, vault([{ id: "b" }]))

    const raw = s.db.prepare("SELECT json, seq, deleted FROM rows WHERE id = 'a'").get() as { json: string; seq: number; deleted: number }
    expect(raw.deleted).toBe(1)
    expect(JSON.parse(raw.json)).toEqual(a)
    expect(rowSeqs(s, ["a"]).get("a")).toBe(raw.seq)

    const page = changesSince(s, before)
    const tomb = page.rows.find((r: { id: string }) => r.id === "a")
    expect(tomb).toMatchObject({ id: "a", deleted: true, seq: raw.seq })
    expect(tomb).not.toHaveProperty("row")
    closeRowStore(s)
  })

  it("revives a tombstoned id with a fresh seq and its new json", () => {
    const s = store()
    mirrorTaskVault(s, vault([{ id: "a", title: "v1" }]))
    mirrorTaskVault(s, vault([]))
    const tombSeq = rowSeqs(s, ["a"]).get("a")
    mirrorTaskVault(s, vault([{ id: "a", title: "v2" }]))
    const revived = changesSince(s, tombSeq).rows.find((r: { id: string }) => r.id === "a")
    expect(revived).toMatchObject({ deleted: false, row: { id: "a", title: "v2" } })
    expect(revived.seq).toBeGreaterThan(tombSeq)
    closeRowStore(s)
  })
})
