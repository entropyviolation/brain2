import { describe, expect, it } from "vitest"
import type { Task } from "@/lib/types"
import { answerDuration, parseDurationAsk } from "./duration"

const task = (id: string, title: string, extra: Partial<Task> = {}): Task =>
  ({ id, title, lists: [], completed: false, createdAt: new Date(2026, 10, 1), ...extra }) as unknown as Task

describe("parseDurationAsk", () => {
  it("reads the shapes that name a thing", () => {
    expect(parseDurationAsk("how long will the laundry take?")).toEqual({ subject: "the laundry" })
    expect(parseDurationAsk("how many minutes will Foxtide rebuild take?")).toEqual({ subject: "Foxtide rebuild" })
    expect(parseDurationAsk("how long will it take to clean the kitchen?")).toEqual({ subject: "clean the kitchen" })
    expect(parseDurationAsk("how much time do I need to clean the kitchen?")).toEqual({ subject: "clean the kitchen" })
    expect(parseDurationAsk("how long does it usually take to shower?")).toEqual({ subject: "shower" })
  })

  it("leaves other lines alone", () => {
    expect(parseDurationAsk("how long until friday 5pm?")).toBeNull()
    expect(parseDurationAsk("how long will it take?")).toBeNull()
    expect(parseDurationAsk("how did the laundry go?")).toBeNull()
    expect(parseDurationAsk("what books do i own?")).toBeNull()
  })
})

describe("answerDuration", () => {
  it("answers from the item's typed estimate", () => {
    const a = answerDuration("how long will the laundry take?", [task("t1", "Laundry", { estimatedDuration: 45 })])
    expect(a).toMatchObject({ text: "About 45 minutes: the estimate on Laundry.", route: "TIME · estimate · code", minutes: 45, taskId: "t1" })
  })

  it("says when the estimate is rough", () => {
    const a = answerDuration("how long will the laundry take?", [task("t1", "Laundry", { estimatedDuration: 45, timeRough: true })])
    expect(a?.text).toBe("About 45 minutes: the rough estimate on Laundry.")
  })

  it("answers from the three-point estimate before the typed one", () => {
    const a = answerDuration("how long will the laundry take?", [
      task("t1", "Laundry", { estimatedDuration: 99, pertEstimate: { optimistic: 30, likely: 45, pessimistic: 90 } }),
    ])
    // (30 + 4×45 + 90) / 6 = 50
    expect(a).toMatchObject({ text: "About 50 minutes: the three-point estimate on Laundry.", route: "TIME · estimate · code", minutes: 50 })
  })

  it("falls back to your usual time on that title", () => {
    const tasks = [
      task("now", "Laundry"),
      task("a", "Laundry", { completed: true, actualDuration: 30 }),
      task("b", "Laundry", { completed: true, actualDuration: 50 }),
    ]
    const a = answerDuration("how long will the laundry take?", tasks)
    expect(a).toMatchObject({ route: "TIME · history · code", minutes: 40 })
    expect(a?.text).toBe("About 40 minutes: your usual on Laundry (2 sessions).")
  })

  it("is honest when the item has no time, and silent when no item is named", () => {
    expect(answerDuration("how long will the laundry take?", [task("t1", "Laundry")])?.text).toBe("Laundry has no time estimate yet.")
    expect(answerDuration("how long will the laundry take?", [task("t1", "Groceries")])).toBeNull()
  })

  it("matches words, not just the exact title", () => {
    const a = answerDuration("how much time do I need to clean the kitchen?", [task("t1", "Clean the kitchen", { estimatedDuration: 30 })])
    expect(a?.text).toBe("About 30 minutes: the estimate on Clean the kitchen.")
  })
})
