import { describe, expect, it } from "vitest"
import { applyVaultPatch, unionPersistSnapshots } from "./vault-guard.js"

/**
 * Gaps found by profiling a real task vault by shape (2026-12-06): folder
 * deletes with no tombstone, a tombstone list sitting at its 4000-id cap, and
 * ids shared between a task and a list. Synthetic rows only.
 */

function taskVault(state: Record<string, unknown>) {
  return JSON.stringify({
    state: { tasks: [], lists: [], folders: [], removedTaskIds: [], removedListIds: [], ...state },
    version: 19,
  })
}

const someTasks = Array.from({ length: 30 }, (_, i) => ({ id: `t${i}`, title: `Task ${i}` }))

describe("task vault union: deletes that must stick", () => {
  it("a folder deleted on one copy does not come back from the other", () => {
    // `deleteFolder` writes this tombstone, like a list delete does.
    const incoming = taskVault({ tasks: someTasks, folders: [], removedFolderIds: ["f1"] })
    const existing = taskVault({ tasks: someTasks, folders: [{ id: "f1", name: "Jung papers", listIds: ["l1"] }] })
    const merged = JSON.parse(unionPersistSnapshots(incoming, existing, "brain2-task-storage") ?? incoming)
    expect(merged.state.folders).toEqual([])
  })

  it("at the 4000-id cap, keeps the newest tombstones and drops the oldest", () => {
    const ex = Array.from({ length: 4000 }, (_, i) => `old${i}`)
    const inc = [...ex.slice(5), "new0", "new1", "new2", "new3", "new4"]
    const incoming = taskVault({ tasks: someTasks, removedTaskIds: inc })
    const existing = taskVault({ tasks: someTasks, removedTaskIds: ex })
    const merged = JSON.parse(unionPersistSnapshots(incoming, existing, "brain2-task-storage") ?? incoming)
    const removed: string[] = merged.state.removedTaskIds
    expect(removed).toHaveLength(4000)
    for (const id of ["new0", "new4", "old5", "old9"]) expect(removed, id).toContain(id)
    for (const id of ["old0", "old4"]) expect(removed, id).not.toContain(id)
  })
})

describe("task vault patch: an id shared by a task and a list", () => {
  it("a task-shaped upsert edits the task, not the list with the same id", () => {
    const stored = taskVault({
      tasks: [{ id: "dup", title: "Read Ada Lovelace notes" }, ...someTasks],
      lists: [{ id: "dup", name: "Reading" }],
    })
    const result = applyVaultPatch("brain2-task-storage", stored, {
      upserts: [{ id: "dup", title: "Read Ada Lovelace notes, part 2" }],
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const state = JSON.parse(result.value).state
    expect(state.tasks.find((t: { id: string }) => t.id === "dup").title).toBe("Read Ada Lovelace notes, part 2")
    expect(state.lists.find((l: { id: string }) => l.id === "dup")).toEqual({ id: "dup", name: "Reading" })
  })
})
