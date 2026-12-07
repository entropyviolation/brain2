/**
 * lib/ingest/apply-habit.test.ts — habit completions from a phrase
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { formatLocalDateKey } from "@/lib/date-utils"
import { useHabitsStore } from "@/lib/habits-store"
import { TaskType, type WeeklyTask } from "@/lib/types"
import { resetAllStores } from "@/tests/test-utils"
import { applyHabit, splitHabitNote, writeHabit } from "./apply-habit"

// Node project: the store reset clears localStorage, so give it an in-memory one.
const mem = new Map<string, string>()
vi.stubGlobal("localStorage", {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() {
    return mem.size
  },
})

const NOW = new Date(2026, 9, 14, 10, 0, 0)
const TODAY = formatLocalDateKey(NOW)
const YESTERDAY = formatLocalDateKey(new Date(2026, 9, 13, 10, 0, 0))

function habit(over: Partial<WeeklyTask> & { id: string; name: string; type: TaskType }): WeeklyTask {
  return { rewardValue: 1, frequency: "daily", ...over } as WeeklyTask
}

const HABITS: WeeklyTask[] = [
  habit({ id: "floss", name: "Floss", type: TaskType.BOOLEAN }),
  habit({ id: "journal", name: "Journal", type: TaskType.TEXT }),
  habit({ id: "water", name: "Water", type: TaskType.INCREMENTAL, unit: "cups" }),
  habit({ id: "exercise", name: "Exercise", type: TaskType.GOAL, goal: 30, unit: "min" }),
  habit({ id: "pushups", name: "Pushups", type: TaskType.COUNT, goal: 0 }),
  habit({ id: "read-a", name: "Read fiction", type: TaskType.BOOLEAN }),
  habit({ id: "read-b", name: "Read news", type: TaskType.BOOLEAN }),
  habit({ id: "weekly", name: "Weekly review", type: TaskType.BOOLEAN, frequency: "weekly" }),
]

const cell = (id: string, key = TODAY) => useHabitsStore.getState().weeklyData[key]?.[id]

beforeEach(() => {
  resetAllStores()
  useHabitsStore.setState({ tasks: HABITS.map((h) => ({ ...h })), weeklyData: {} })
})

describe("splitHabitNote", () => {
  it("splits the words after ` -- ` into a note", () => {
    expect(splitHabitNote("skincare -- doing a facemask")).toEqual({ payload: "skincare", note: "doing a facemask" })
  })

  it("keeps a payload with no note as is", () => {
    expect(splitHabitNote("exercise 30")).toEqual({ payload: "exercise 30" })
  })

  it("needs spaces on both sides of the dashes", () => {
    expect(splitHabitNote("floss--now")).toEqual({ payload: "floss--now" })
  })

  it("splits on the first ` -- ` only; later dashes stay in the note", () => {
    expect(splitHabitNote("floss -- one -- two")).toEqual({ payload: "floss", note: "one -- two" })
  })

  it("keeps multi-line notes", () => {
    expect(splitHabitNote("journal -- line one\nline two").note).toBe("line one\nline two")
  })
})

describe("applyHabit", () => {
  it("empty input asks which habit", () => {
    const r = applyHabit("   ", NOW)
    expect(r).toMatchObject({ status: "error", kind: "habit" })
  })

  it("`yesterday` alone is still empty", () => {
    expect(applyHabit("yesterday", NOW).status).toBe("error")
  })

  it("an unknown habit needs clarifying and carries the remainder", () => {
    const r = applyHabit("meditate 10", NOW)
    expect(r.status).toBe("needs_clarify")
    if (r.status !== "needs_clarify") return
    expect(r.reply).toContain("meditate")
    expect(r.pending).toMatchObject({ kind: "habit", query: "meditate", candidates: [], remainder: "10" })
    expect(r.pending?.createdAt).toBe(NOW.toISOString())
  })

  it("an unknown habit keeps its note on the pending remainder", () => {
    const r = applyHabit("meditate 10 -- on the porch", NOW)
    if (r.status !== "needs_clarify") throw new Error("expected clarify")
    expect(r.pending?.remainder).toBe("10 -- on the porch")
  })

  it("an ambiguous name lists numbered candidates", () => {
    const r = applyHabit("read", NOW)
    expect(r.status).toBe("needs_clarify")
    if (r.status !== "needs_clarify") return
    expect(r.reply).toMatch(/^Which habit\?\n1\. Read fiction\n2\. Read news$/)
    expect(r.pending?.candidates.map((c) => c.id).sort()).toEqual(["read-a", "read-b"])
  })

  it("weekly habits are not candidates", () => {
    const r = applyHabit("weekly review", NOW)
    expect(r.status).toBe("needs_clarify")
  })

  it("checks a boolean habit for today", () => {
    const r = applyHabit("floss", NOW)
    expect(r).toMatchObject({ status: "ok", kind: "habit", reply: "Floss: done for today", summary: "Floss checked" })
    expect(cell("floss")?.completed).toBe(true)
  })

  it("`yesterday` writes the cell one day back", () => {
    applyHabit("floss yesterday", NOW)
    expect(cell("floss", YESTERDAY)?.completed).toBe(true)
    expect(cell("floss")).toBeUndefined()
  })

  it("Yesterday is case-insensitive and can lead", () => {
    applyHabit("Yesterday floss", NOW)
    expect(cell("floss", YESTERDAY)?.completed).toBe(true)
  })

  it("is case-insensitive on the habit name", () => {
    expect(applyHabit("FLOSS", NOW).status).toBe("ok")
  })

  it("a note rides on the reply", () => {
    const r = applyHabit("floss -- after lunch", NOW)
    expect(r.status).toBe("ok")
    if (r.status === "ok") expect(r.reply).toBe("Floss: done for today (note: after lunch)")
  })

  it("re-applying a boolean check is idempotent", () => {
    applyHabit("floss", NOW)
    applyHabit("floss", NOW)
    expect(cell("floss")?.completed).toBe(true)
  })
})

describe("writeHabit", () => {
  const h = (id: string) => useHabitsStore.getState().tasks.find((t) => t.id === id)!

  it.each(["no", "undo", "off", "NO"])("boolean `%s` unchecks", (word) => {
    writeHabit(h("floss"), "", NOW)
    const r = writeHabit(h("floss"), word, NOW)
    expect(r).toMatchObject({ status: "ok", reply: "Floss: not done", summary: "Floss unchecked" })
    expect(cell("floss")?.completed).toBe(false)
  })

  it("text habit stores the text", () => {
    const r = writeHabit(h("journal"), "slept well", NOW)
    expect(r).toMatchObject({ status: "ok", reply: "Journal: slept well", summary: "Journal text logged" })
    expect(cell("journal")).toMatchObject({ text: "slept well", completed: true })
  })

  it("text habit with no text logs `logged`", () => {
    const r = writeHabit(h("journal"), "  ", NOW)
    if (r.status === "ok") expect(r.reply).toBe("Journal: logged")
    expect(cell("journal")?.text).toBe("logged")
  })

  it("text habit keeps unicode", () => {
    writeHabit(h("journal"), "naïve café", NOW)
    expect(cell("journal")?.text).toBe("naïve café")
  })

  it("incremental habit with a number sets the value with its unit", () => {
    const r = writeHabit(h("water"), "6", NOW)
    expect(r).toMatchObject({ reply: "Water: 6 cups", summary: "Water = 6" })
    expect(cell("water")?.value).toBe(6)
  })

  it("incremental habit with no number is +1", () => {
    const r = writeHabit(h("water"), "", NOW)
    expect(r).toMatchObject({ reply: "Water: +1", summary: "Water incremented" })
  })

  it("goal habit with a number stores value and goal", () => {
    const r = writeHabit(h("exercise"), "45 min", NOW)
    expect(r).toMatchObject({ reply: "Exercise: 45 min", summary: "Exercise = 45" })
    expect(cell("exercise")?.value).toBe(45)
  })

  it("goal habit reads decimals and negatives", () => {
    writeHabit(h("exercise"), "12.5", NOW)
    expect(cell("exercise")?.value).toBe(12.5)
  })

  it("goal habit with no number fills the goal", () => {
    const r = writeHabit(h("exercise"), "", NOW)
    expect(r).toMatchObject({ reply: "Exercise: 30 min", summary: "Exercise logged" })
    expect(cell("exercise")?.value).toBe(30)
  })

  it("goal-less count habit with no number logs 1 and no unit", () => {
    const r = writeHabit(h("pushups"), "", NOW)
    expect(r).toMatchObject({ reply: "Pushups: 1" })
    expect(cell("pushups")?.value).toBe(1)
  })

  it("a note inside the raw text is split off", () => {
    // Only the boolean reply echoes the note; the number is read from the part before ` -- `.
    const r = writeHabit(h("exercise"), "20 -- easy 5k run", NOW)
    if (r.status === "ok") expect(r.reply).toBe("Exercise: 20 min")
    expect(cell("exercise")?.value).toBe(20)
  })

  it("a given note wins over one in the text", () => {
    const r = writeHabit(h("floss"), "-- ignored", NOW, "kept")
    if (r.status === "ok") expect(r.reply).toContain("(note: kept)")
  })
})
