import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { useEventStore } from "@/lib/event-store"
import { useTaskStore } from "@/lib/task-store"
import { isoOf, parseTell } from "./bim-tell"
import { readDayStream } from "./bim-grammar"
import { sendToBim, setBimTurnDelayForTests, useBimChatStore } from "./bim-chat"

// Saturday 2026-12-05, 06:47. Monday is 2026-12-07.
const NOW = new Date(2026, 11, 5, 6, 47)

describe("grammar: a to-do due before a day, with what that day is", () => {
  it("reads the to-do, the day, and the event in the brackets", () => {
    expect(readDayStream("need to go shopping before monday (hanukkah at our house)")).toEqual([
      { kind: "todo", what: "go shopping", dayOffset: null, before: "monday" },
      { kind: "plan", what: "hanukkah at our house", day: "monday" },
    ])
  })
  it("reads a due day with no brackets, and leaves a non-day 'before' alone", () => {
    expect(readDayStream("gotta clean the car by friday")).toEqual([{ kind: "todo", what: "clean the car", dayOffset: null, before: "friday", by: true }])
    expect(readDayStream("need to shower before carl gets home")).toEqual([{ kind: "todo", what: "shower before carl gets home", dayOffset: 0 }])
  })
})

describe("tell: what is happening on a day", () => {
  it("reads the day asked about", () => {
    expect(parseTell("what's happening monday?", NOW)).toEqual({ kind: "ask-day", date: "2026-12-07" })
    expect(parseTell("whats on friday", NOW)).toEqual({ kind: "ask-day", date: "2026-12-11" })
    expect(parseTell("what do i have going on dec 9?", NOW)).toEqual({ kind: "ask-day", date: "2026-12-09" })
    expect(parseTell("anything planned for tomorrow?", NOW)).toEqual({ kind: "ask-day", date: "2026-12-06" })
  })
})

describe("BIM Chat: need to go shopping before monday (hanukkah at our house)", () => {
  beforeEach(() => {
    resetAllStores()
    setBimTurnDelayForTests(0)
    useBimChatStore.setState({ lines: [], busy: false })
  })
  afterEach(() => setBimTurnDelayForTests(0))

  it("files a to-do due before Monday and plans Hanukkah on Monday; then answers what is happening Monday from them", async () => {
    const filed = await sendToBim("need to go shopping before monday (hanukkah at our house)", NOW, { llm: false })
    expect(filed.route).toMatch(/^GRAMMAR/)
    expect(filed.text).not.toMatch(/\(hanukkah/i)

    const task = useTaskStore.getState().tasks.find((t) => t.title === "go shopping")
    expect(task).toBeTruthy()
    // Due Sunday, the last day to do it; done before Monday.
    expect(isoOf(new Date(task!.deadline!))).toBe("2026-12-06")
    expect(isoOf(new Date(task!.schedulingConstraints!.mustBeDoneBefore!))).toBe("2026-12-07")

    const events = useEventStore.getState().events
    expect(events).toHaveLength(1)
    expect(events[0]!.title).toBe("Hanukkah at our house")
    expect(isoOf(new Date(events[0]!.date))).toBe("2026-12-07")

    expect(filed.text).toContain("go shopping")
    expect(filed.text).toMatch(/before Monday, December 7/)
    expect(filed.text).toBe("To do today: go shopping (before Monday, December 7)\nPlanned: Hanukkah at our house, December 7 (2 days away).")

    const asked = await sendToBim("what's happening monday?", NOW, { llm: false, lastBim: filed.text })
    expect(asked.route ?? "").not.toMatch(/ASK/)
    expect(asked.text).toMatch(/^Monday, December 7/)
    expect(asked.text).toContain("Hanukkah at our house")
    expect(asked.text).toContain("Before then: go shopping (on today's To Do)")
    expect(asked.text).not.toContain("To do that day")
    expect(asked.text).not.toMatch(/Carl|dinner|note from/i)
  })

  it("with LLM on, the day question is still answered in code, before any model lane", async () => {
    await sendToBim("need to go shopping before monday (hanukkah at our house)", NOW, { llm: false })
    const asked = await sendToBim("what's happening monday?", NOW, { llm: true })
    expect(asked.route).toBe("DAY · plan + to do · code")
    expect(asked.text).toBe("Monday, December 7 (in 2 days): Hanukkah at our house.\nBefore then: go shopping (on today's To Do).")
  })

  it("says plainly when nothing is on that day", async () => {
    const asked = await sendToBim("what's happening wednesday?", NOW, { llm: false })
    expect(asked.text).toMatch(/^Nothing planned for Wednesday, December 9/)
  })
})
