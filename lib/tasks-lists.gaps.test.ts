import { describe, expect, it } from "vitest"
import { applyVaultPatch } from "./vault-guard.js"
import { applyDone } from "./inbox-bimby/apply"
import { nextReminderDate, reminderAnchorDay } from "./reminders"
import { repairStoredTaskStatus, storedCompletionStatus } from "./completion-status"
import type { Task } from "./types"

/**
 * Gaps found by profiling a real task vault by shape (2026-12-06): new lists
 * and folders from a phone patch, the Inbox BIMBY Done write, legacy status
 * words, and month-end reminders. Synthetic rows only.
 */

const vault = (state: Record<string, unknown>) =>
  JSON.stringify({ state: { tasks: [], lists: [], folders: [], removedTaskIds: [], removedListIds: [], ...state }, version: 19 })

describe("phone patch: a brand-new list or folder", () => {
  it("lands in lists and folders, not in tasks", () => {
    const tasks = Array.from({ length: 12 }, (_, i) => ({ id: `t${i}`, title: `Task ${i}`, stage: "clarified" }))
    const stored = vault({ tasks, lists: [{ id: "L1", name: "Books" }], folders: [{ id: "F1", name: "Home", listIds: ["L1"] }] })
    const result = applyVaultPatch("brain2-task-storage", stored, {
      upserts: [
        { id: "L2", name: "Films", color: "#222222" },
        { id: "F2", name: "Monroe archive", listIds: ["L2"] },
      ],
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const state = JSON.parse(result.value).state
    const ids = (rows: { id: string }[]) => rows.map((r) => r.id)
    expect(ids(state.lists)).toEqual(["L1", "L2"])
    expect(ids(state.folders)).toEqual(["F1", "F2"])
    expect(ids(state.tasks)).not.toContain("L2")
    expect(ids(state.tasks)).not.toContain("F2")
  })
})

describe("Inbox BIMBY Done", () => {
  it("keeps done and completed in step, and writes completedDate", () => {
    const now = new Date(2026, 11, 6, 10)
    const task = { id: "s", title: "Call Ada Lovelace", stage: "inbox", status: "active", completed: false } as unknown as Task
    const done = applyDone([task], "s", now)[0]!
    expect(done).toMatchObject({ completed: true, status: "done" })
    expect(new Date(done.completedDate as unknown as string).getTime()).toBe(now.getTime())
    expect(done).not.toHaveProperty("completedAt")
  })
})

describe("legacy status words", () => {
  it("maps old spellings and drops a stage word", () => {
    expect(storedCompletionStatus(" Completed ")).toBe("done")
    expect(storedCompletionStatus("canceled")).toBe("cancelled")
    expect(storedCompletionStatus("clarified")).toBeUndefined()
    expect(repairStoredTaskStatus({ status: "inbox", completed: false })).not.toHaveProperty("status")
  })
})

describe("monthly and yearly reminders at month end", () => {
  const chain = (repeat: "monthly" | "yearly", first: Date, n: number) => {
    const out: string[] = []
    let at = first
    for (let i = 0; i < n; i++) {
      // The callers keep the first day as `reminder.anchorDay`.
      const day = nextReminderDate(repeat, at, new Date(at.getTime() + 60_000), reminderAnchorDay(first))
      at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), first.getHours(), first.getMinutes())
      out.push(`${at.getMonth() + 1}/${at.getDate()}`)
    }
    return out
  }
  it("a 31st reminder comes back to the 31st after a short month", () => {
    expect(chain("monthly", new Date(2027, 0, 31, 9), 4)).toEqual(["2/28", "3/31", "4/30", "5/31"])
  })
  it("a Feb 29 reminder returns to Feb 29 in the next leap year", () => {
    expect(chain("yearly", new Date(2028, 1, 29, 9), 4)).toEqual(["2/28", "2/28", "2/28", "2/29"])
  })
})
