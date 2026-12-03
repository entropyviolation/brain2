import { describe, expect, it } from "vitest"
import { goalOn, reviseProposal } from "./compute"
import { readHabitLog } from "./auto"
import { starterFlow } from "./flow"
import { runHabitsBimby } from "./run"
import { EMPTY_MEMORY, normTitle, readSubjects } from "./subject"
import type { BimbyContext, HabitBrief } from "./types"

const LINE = "did at least required reading today and yesterday (hard days write)"
const read: HabitBrief = { id: "read", name: "Read at least 5 pages per day (+1/week)", kind: "goal", unit: "page", words: [], days: {}, goals: { "2026-11-29": 5, "2026-11-30": 5 } }
const write: HabitBrief = { id: "write", name: "Write at least 3 pages per day", kind: "goal", goal: 3, unit: "page", words: [], days: {} }
const ctx = (books = [{ id: "b1", title: "Hard Days Write" }]): BimbyContext => ({ now: new Date("2026-11-30T22:50:00"), habits: [read, write], books })
const run = (text: string, c = ctx(), memory = EMPTY_MEMORY) => runHabitsBimby({ text, flow: starterFlow(), ctx: c, call: null, ladder: [], memory })

describe("reading lens: “did at least required reading today and yesterday (hard days write)”", () => {
  it("reads the goal words as the day's goal, on both days, and never the Write habit", async () => {
    const r = await run(LINE)
    expect(r.proposals.map((p) => `${p.habitId} ${p.day} ${p.from} → ${p.to}`)).toEqual(["read 2026-11-30 0 pages → 5 pages", "read 2026-11-29 0 pages → 5 pages"])
    expect(r.proposals.every((p) => !p.needs)).toBe(true)
  })
  it("puts 5 pages on the Book for each day, time not known", async () => {
    const r = await run(LINE)
    expect(r.proposals.map((p) => [p.day, p.book?.itemId, p.book?.pages, p.book?.timeUnknown, p.book?.how])).toEqual([
      ["2026-11-30", "b1", 5, true, "title"],
      ["2026-11-29", "b1", 5, true, "title"],
    ])
  })
  it("still hands the line over from BIM chat", () => {
    expect(readHabitLog(LINE, ctx())).not.toBeNull()
  })
  it("makes a new Book when none has the title, and uses a learned alias first", async () => {
    expect((await run(LINE, ctx([]))).proposals[0]!.book).toMatchObject({ title: "Hard Days Write", how: "new" })
    const r = await run(LINE, ctx([{ id: "b9", title: "Hard Day's Write: a memoir" }]), { aliases: { [normTitle("hard days write")]: "b9" }, notTitles: [] })
    expect(r.proposals[0]!.book).toMatchObject({ itemId: "b9", how: "alias" })
  })
  it("leaves words taught as not a book alone", () => {
    expect(readSubjects(LINE, ctx(), undefined, { aliases: {}, notTitles: ["hard days write"] }).hits).toEqual([])
  })
})

describe("reading lens: pages, notes and liking", () => {
  it("reads a page range as the amount and the page left off on", async () => {
    const r = await run("read pages 30-52 of Hard Days Write yesterday")
    const p = r.proposals[0]!
    expect([p.day, p.to, p.book?.pages, p.book?.startPage, p.book?.endPage]).toEqual(["2026-11-29", "23 pages", 23, 30, 52])
  })
  it("keeps a note and liking, and the left-off page, without counting it as pages", async () => {
    const r = await run("read 10 pages (hard days write), loved it, left off at page 52. notes: the chapter on drafts")
    const p = r.proposals.find((x) => x.habitId === "read")!
    expect([p.to, p.book?.endPage, p.book?.enjoyment, p.book?.note]).toEqual(["10 pages", 52, "liked", "the chapter on drafts"])
  })
  it("does not take a bracket as a title when reading is not the topic and no Book has it", () => {
    expect(readSubjects("wrote 3 pages (morning pages)", ctx([])).hits).toEqual([])
  })
})

describe("goals", () => {
  it("uses a climbing habit's own target that day, then its goal, then the number in its name", () => {
    expect(goalOn(read, "2026-11-30")).toBe(5)
    expect(goalOn({ ...read, goals: undefined }, "2026-11-30")).toBe(5)
    expect(goalOn(write, "2026-11-30")).toBe(3)
  })
  it("moves the Book's pages with an edited amount, and drops the Book on “not a book”", async () => {
    const p = (await run(LINE)).proposals[0]!
    expect(reviseProposal(p, { value: 8 }, ctx()).book?.pages).toBe(8)
    expect(reviseProposal(p, { book: null }, ctx()).book).toBeUndefined()
  })
})
