import { describe, expect, it } from "vitest"
import { computeAll } from "./compute"
import { matchByRules } from "./match"
import { tagText } from "./tags"
import { habitUpdateDeed, readHabitLog, readsAsHabitLog } from "./auto"
import { FIXTURE, TEST_NOW, fixtureCtx } from "./tests"
import type { HabitBrief } from "./types"

const ctx = fixtureCtx("2026-11-11T18:00:00")
const yes = (text: string, opts?: { multiOnly?: boolean }) => readsAsHabitLog(text, ctx, opts)

describe("readsAsHabitLog", () => {
  it("takes a list of habits done", () => {
    expect(yes("drank water, stretched")).toBe(true)
    expect(yes("i did stretch and drank water and read the news")).toBe(true)
    expect(readHabitLog("stretched, drank water, called mom", ctx)).toMatchObject({ clauses: 3, named: 2, habits: ["stretch", "water"] })
  })
  it("takes one habit only with an amount and nothing else said", () => {
    expect(yes("read 10 pages")).toBe(true)
    expect(yes("walked 30 minutes")).toBe(true)
    expect(yes("stretched")).toBe(false)
    // "just" or "also" says it was done now: enough for a yes/no habit, not for one with a goal.
    expect(yes("also just stretched.")).toBe(true)
    expect(yes("just went outside")).toBe(true)
    expect(yes("also just cleaned")).toBe(false)
    expect(yes("didn't read 10 pages")).toBe(false)
    expect(yes("read 10 pages of the report for work")).toBe(false)
  })
  it("leaves a line that only brushes a habit's words", () => {
    expect(yes("bought water at the store, then drove home")).toBe(false)
    expect(yes("stretched, called mom, paid rent, emailed sam, booked flights")).toBe(false)
    expect(yes("feeling tired and sad")).toBe(false)
  })
  it("leaves questions, commands and clocks to their own lanes", () => {
    expect(yes("did i drink water, stretch?")).toBe(false)
    expect(yes("log: drank water, stretched")).toBe(false)
    expect(yes("drank water at 9:15, stretched")).toBe(false)
    expect(yes("drank water at 9pm, stretched")).toBe(false)
    expect(yes("drank water\nstretched")).toBe(false)
  })
  it("refuses a one-habit line when BIM's own did command would take it", () => {
    expect(yes("did read 10 pages", { multiOnly: true })).toBe(false)
    expect(yes("did stretch, drank water", { multiOnly: true })).toBe(true)
  })
  it("takes nothing when there are no daily habits", () => {
    expect(readsAsHabitLog("drank water, stretched", { now: ctx.now, habits: [] })).toBe(false)
  })
})

describe("update the daily habit", () => {
  const h = (o: Partial<HabitBrief> & Pick<HabitBrief, "id" | "name">): HabitBrief => ({ kind: "yesno", words: [], days: {}, ...o })
  const habits = [...FIXTURE, h({ id: "unf", name: "Unfollow 50 people on instagram", kind: "goal", goal: 50, unit: "people" })]
  const said = "finished and went even a little past goal on accident 2577 so unfollowed 54 people just now (update daily habit)"

  it("sends the unfollow count, not the earlier total", () => {
    expect(habitUpdateDeed(said, habits)).toBe("unfollowed 54 people")
    expect(habitUpdateDeed("drank water, stretched", habits)).toBeNull()
    const amounts = tagText(said, new Date(TEST_NOW)).tags.filter((t) => t.kind === "amount").map((t) => t.amount)
    expect(amounts[0]).toBe(2577)
    const deed = habitUpdateDeed(said, habits)!
    const at = fixtureCtx(TEST_NOW, habits)
    const tagged = tagText(deed, at.now)
    const out = computeAll(matchByRules(tagged, at), tagged, at)
    expect(out.proposals).toHaveLength(1)
    expect(out.proposals[0]).toMatchObject({ habitId: "unf", write: { value: 54 } })
  })

  it("keeps the day the instruction names, so the mark lands on that day", () => {
    // TEST_NOW is Sunday 2026-11-01; "wednesday" is 2026-10-28.
    const line = "ive been drinking a lot of water btw ( mark habit for wednesday)"
    const at = fixtureCtx(TEST_NOW, habits)
    const deed = habitUpdateDeed(line, habits, at.now)!
    expect(deed).toBe("drinking a lot of water wednesday")
    const tagged = tagText(deed, at.now)
    const out = computeAll(matchByRules(tagged, at), tagged, at)
    expect(out.proposals[0]).toMatchObject({ habitId: "water", day: "2026-10-28" })
    expect(habitUpdateDeed("drank water yesterday (update daily habit)", habits, at.now)).toBe("drank water yesterday")
  })
})
