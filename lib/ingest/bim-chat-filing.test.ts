/**
 * lib/ingest/bim-chat-filing.test.ts — To Dos and day-stream pieces BIM files as its own commands
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

// Node project: the store reset clears localStorage, so give it an in-memory one.
const ls = new Map<string, string>()
vi.stubGlobal("localStorage", {
  getItem: (k: string) => ls.get(k) ?? null,
  setItem: (k: string, v: string) => void ls.set(k, String(v)),
  removeItem: (k: string) => void ls.delete(k),
  clear: () => ls.clear(),
  key: (i: number) => [...ls.keys()][i] ?? null,
  get length() {
    return ls.size
  },
})

// The model is a true I/O boundary: no crew unless a test hands one in.
const crew = vi.hoisted(() => ({ value: null as null | { main: string }, out: null as unknown, fail: false }))
vi.mock("@/lib/bim-flow/chat-models", () => ({ chatCrew: async () => crew.value }))
vi.mock("@/lib/bim-flow/ollama", () => ({
  ollamaCall: () => async () => {
    if (crew.fail) throw new Error("offline")
    return crew.out
  },
}))

import { resetAllStores } from "@/tests/test-utils"
import { taskScheduledOnDay } from "@/lib/date-utils"
import { useHabitsStore } from "@/lib/habits-store"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { TaskType, type WeeklyTask } from "@/lib/types"
import { activityPenName, grammarCommand, grammarLine, keepTodos, matchActivityPen, tidyTodos } from "./bim-chat-filing"
import { useIngestStore } from "./ingest-store"

const NOW = new Date(2026, 9, 14, 10, 0, 0) // Wednesday
const tasks = () => useTaskStore.getState().tasks
const titled = (t: string) => tasks().find((x) => x.title === t)

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {})
  resetAllStores()
  useIngestStore.setState({ events: [], pendingByChat: {} } as never)
  crew.value = null
  crew.out = null
  crew.fail = false
})

describe("tidyTodos", () => {
  it("with no model keeps your words, first letter up", async () => {
    expect(await tidyTodos(["buy stamps", "call Carl Jung"], false)).toEqual(["Buy stamps", "Call Carl Jung"])
  })

  it("with no crew keeps your words", async () => {
    expect(await tidyTodos(["buy stmaps"], true)).toEqual(["Buy stmaps"])
  })

  it("takes the model's mended spelling", async () => {
    crew.value = { main: "m" }
    crew.out = { items: ["Buy stamps"] }
    expect(await tidyTodos(["buy stmaps"], true)).toEqual(["Buy stamps"])
  })

  it("a model error keeps your words", async () => {
    crew.value = { main: "m" }
    crew.fail = true
    expect(await tidyTodos(["buy stmaps"], true)).toEqual(["Buy stmaps"])
  })

  it("a model answer with the wrong count is ignored", async () => {
    crew.value = { main: "m" }
    crew.out = { items: ["Buy stamps", "extra"] }
    expect(await tidyTodos(["buy stmaps"], true)).toEqual(["Buy stmaps"])
  })
})

describe("keepTodos", () => {
  it("files each To Do on today and says so", async () => {
    const line = await keepTodos([{ what: "buy stamps", dayOffset: 0 }, { what: "water plants", dayOffset: 0 }], NOW, false)
    expect(line.text).toBe("Added 2 to your To Do:\n• Buy stamps\n• Water plants")
    expect(line.status).toBe("ok")
    expect(line.route).toBe("KEEP · to do ×2 · code")
    expect(taskScheduledOnDay(titled("Buy stamps")!, NOW)).toBe(true)
  })

  it("all tomorrow says tomorrow's To Do", async () => {
    const line = await keepTodos([{ what: "buy stamps", dayOffset: 1 }], NOW, false)
    expect(line.text).toBe("Added 1 to tomorrow's To Do:\n• Buy stamps (tomorrow)")
    expect(taskScheduledOnDay(titled("Buy stamps")!, new Date(2026, 9, 15))).toBe(true)
  })

  it("notes a spelling fix", async () => {
    crew.value = { main: "m" }
    crew.out = { items: ["Buy stamps"] }
    const line = await keepTodos([{ what: "buy stmaps", dayOffset: 0 }], NOW, true)
    expect(line.text.endsWith("Spelling fixed from what you typed.")).toBe(true)
    expect(line.route).toBe("KEEP · to do ×1 · code · spelling")
  })
})

describe("matchActivityPen / activityPenName", () => {
  it("an exact pen name", () => {
    expect(matchActivityPen("exercise")).toBe("Exercise")
  })

  it("a pen named inside the words, or a stem match", () => {
    expect(matchActivityPen("some light exercise")).toBe("Exercise")
    expect(matchActivityPen("did chore")).toBe("Chores")
  })

  it("no pen is null, and the name falls back to the words", () => {
    expect(matchActivityPen("knitting")).toBeNull()
    expect(activityPenName("knitting")).toBe("knitting")
    expect(activityPenName("exercise")).toBe("Exercise")
  })

  it("regex characters in a pen name do not throw", () => {
    useTimeTrackingStore.getState().addPen("activity", { name: "C++ (study)", color: "#000" })
    expect(() => matchActivityPen("anything")).not.toThrow()
  })

  it("no Activity scope is null", () => {
    useTimeTrackingStore.setState({ scopes: [] })
    expect(matchActivityPen("exercise")).toBeNull()
  })
})

describe("grammarCommand", () => {
  it("todo is today's or tomorrow's", () => {
    expect(grammarCommand({ kind: "todo", what: "x", dayOffset: 0 }, NOW)).toEqual({ text: "todo today: x", at: NOW })
    const tomorrow = grammarCommand({ kind: "todo", what: "x", dayOffset: 1 }, NOW)
    expect(tomorrow.at.getDate()).toBe(15)
    expect(grammarCommand({ kind: "todo", what: "x", dayOffset: null }, NOW).at.getTime()).toBe(NOW.getTime())
  })

  it("maps each kind to its command", () => {
    expect(grammarCommand({ kind: "want", what: "new boots" }, NOW).text).toBe("needed: new boots")
    expect(grammarCommand({ kind: "intake", what: "coffee", cls: "drink" as never }, NOW).text).toBe("intake drink: coffee")
    expect(grammarCommand({ kind: "start", what: "exercise" }, NOW)).toEqual({ text: "currently Exercise", at: NOW })
    expect(grammarCommand({ kind: "stop", what: "knitting" }, NOW).text).toBe("stopped knitting")
    expect(grammarCommand({ kind: "did", what: "walked" }, NOW).text).toBe("now: | walked")
    expect(grammarCommand({ kind: "did", what: "changed into a new outfit" }, NOW).text).toBe("log: changed into a new outfit")
    expect(grammarCommand({ kind: "did", what: "picked clothes" }, NOW).text).toBe("log: picked clothes")
    expect(grammarCommand({ kind: "habit", what: "skincare", note: "facemask" }, NOW).text).toBe("did: skincare -- facemask")
    expect(grammarCommand({ kind: "habit", what: "skincare", note: "" }, NOW).text).toBe("did: skincare")
    expect(grammarCommand({ kind: "rest", what: "hmm" }, NOW).text).toBe("log: hmm")
    expect(grammarCommand({ kind: "plan", what: "party", day: "someday" }, NOW).text).toBe("log: party")
  })

  it("a start since a clock is sent at that clock", () => {
    const cmd = grammarCommand({ kind: "start", what: "reading", since: { h: 9, m: 15 } }, NOW)
    expect(cmd.at.getHours()).toBe(9)
    expect(cmd.at.getMinutes()).toBe(15)
  })
})

describe("grammarLine", () => {
  it("a To Do with no day is not on today", async () => {
    const line = await grammarLine([{ kind: "todo", what: "call the bank", dayOffset: null }], NOW)
    expect(line.status).toBe("ok")
    expect(line.route).toBe("GRAMMAR · todo · code")
    const t = titled("call the bank")!
    expect(t.scheduledDate).toBeUndefined()
  })

  it("a far due day is a To Do with a deadline and a done-before day", async () => {
    const line = await grammarLine([{ kind: "todo", what: "renew passport", dayOffset: null, before: "monday" }], NOW)
    expect(line.text).toMatch(/^To do: renew passport \(before /)
    const t = titled("renew passport")!
    // Before Monday Oct 19: last day Sunday Oct 18.
    expect(new Date(t.deadline!).getDate()).toBe(18)
    expect(new Date(t.schedulingConstraints!.mustBeDoneBefore!).getDate()).toBe(19)
  })

  it("`by` keeps the named day", async () => {
    await grammarLine([{ kind: "todo", what: "renew passport", dayOffset: null, before: "monday", by: true }], NOW)
    const t = titled("renew passport")!
    expect(new Date(t.deadline!).getDate()).toBe(19)
    expect(new Date(t.schedulingConstraints!.mustBeDoneBefore!).getDate()).toBe(20)
  })

  it("a near due day goes on today's To Do", async () => {
    const line = await grammarLine([{ kind: "todo", what: "pack bag", dayOffset: null, before: "friday" }], NOW)
    expect(line.text).toMatch(/^To do today: pack bag \(before /)
  })

  it("a stop with nothing open falls back to a just-did event", async () => {
    const line = await grammarLine([{ kind: "stop", what: "shower" }], NOW)
    expect(line.status).toBe("ok")
    expect(line.route).toBe("GRAMMAR · did · code")
    expect(line.text).toContain("done with shower")
  })

  it("a stop of an open span stops it", async () => {
    await grammarLine([{ kind: "start", what: "knitting" }], NOW)
    const line = await grammarLine([{ kind: "stop", what: "knitting" }], new Date(2026, 9, 14, 11))
    expect(line.route).toBe("GRAMMAR · stop · code")
  })

  it("a daily stop also checks the habit it names", async () => {
    useHabitsStore.setState({
      tasks: [{ id: "h", name: "Unfollow 50", type: TaskType.BOOLEAN, rewardValue: 1 } as WeeklyTask],
      weeklyData: {},
    })
    const line = await grammarLine([{ kind: "stop", what: "unfollow 50", daily: true }], NOW)
    expect(line.route).toContain("habit")
  })

  it("several pieces join their replies and lanes", async () => {
    const line = await grammarLine(
      [
        { kind: "did", what: "walked" },
        { kind: "rest", what: "nice day" },
      ],
      NOW,
    )
    expect(line.text.split("\n")).toHaveLength(2)
    expect(line.route).toMatch(/^GRAMMAR · did, (log|rest) · code$/)
  })
})
