/** The jobs that bring things together: rewordings, dates, events, projects, homes. Demo fiction. */
import { describe, expect, it } from "vitest"
import type { CalendarEvent, List, Task } from "@/lib/types"
import { clockIn, datings, dayInWords, eventNamed } from "./dates"
import { filings } from "./file"
import { judgePrompt, pairsToJudge, verdictsFrom } from "./judge"
import { itemMerges } from "./merge"
import { runGardener } from "./pass"
import { gatherings, namesProject } from "./project"
import { comparePair, pairKey, rewordedPairs } from "./same"
import { isRealItem } from "./shared"

const NOW = new Date(2026, 11, 21, 9, 0)
const none = new Set<string>()
let n = 0
const todo = (title: string, extra: Partial<Task> = {}): Task => ({ id: `r${++n}`, title, description: title, type: "task", stage: "clarified", createdAt: new Date(2026, 11, 14), completed: false, lists: [], ...extra }) as Task
const list = (id: string, name: string): List => ({ id, name, color: "#666", createdAt: new Date(2026, 5, 1) }) as List
const event = (id: string, title: string, day: number, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({ id, title, startTime: "18:00", endTime: "19:00", date: new Date(2026, 11, day), type: "event", isScheduled: true, ...extra })

describe("the same to-do in different words", () => {
  it("reads a rewording as one", () => {
    expect(comparePair("Ada passport stuff", "Help Ada with the paperwork for her passport").reading).toBe("same")
    expect(comparePair("bookshop/ribbon order", "Buy ribbon/bookshop stuff").reading).toBe("same")
    expect(comparePair("zine cover", "finish redesigning the zine cvoer").reading).toBe("same")
  })
  it("keeps different people, stages, numbers, names and lists of chores apart", () => {
    expect(comparePair("text Ada back", "text Carl back").reading).toBe("no")
    expect(comparePair("Cover — draft", "Cover — upload").reading).toBe("no")
    expect(comparePair("print zine part 2", "print zine part 3").reading).toBe("no")
    expect(comparePair("Museum of Art Lisbon", "Museum of Modern Art Lisbon").reading).toBe("no")
    expect(comparePair("order ribbon paper", "order ribbon paper, wash the car and call Carl").reading).not.toBe("same")
  })
  it("two lines that only share a project's name are not one to-do", () => {
    expect(comparePair("paper moon", "Paper Moon: pick a printer", new Set(), ["Paper Moon"]).reading).toBe("no")
    expect(comparePair("paper moon", "Paper Moon: pick a printer", new Set(), ["PaperMoon"]).reading).toBe("no")
  })
  it("merges an open to-do said again weeks later, and folds three wordings into one card", () => {
    const a = todo("Ada passport stuff", { createdAt: new Date(2026, 10, 1) })
    const b = todo("Help Ada with her passport", { notes: "form is on the desk", lists: ["l1"] })
    const c = todo("passport for Ada!!")
    const [m, ...rest] = itemMerges([a, b, c, todo("call Marilyn", { createdAt: new Date(2026, 9, 1) }), todo("Call Marilyn")], none)
    expect(m).toMatchObject({ kind: "merge-items", survivorId: b.id })
    expect([...m!.discardedIds].sort()).toEqual([a.id, c.id].sort())
    expect(rest).toHaveLength(1)
  })
  it("leaves clashing dates, logged work, clashing sources, and steps of two projects alone", () => {
    const op = (id: string, child: Task) => ({ ...todo(`Project ${id}`), id, type: "operation", links: [{ id: `k${id}`, relation: "has-phase", targetId: child.id }] }) as Task
    const x = todo("Launch")
    const y = todo("Launch")
    expect(itemMerges([x, y, op("p1", x), op("p2", y)], none)).toEqual([])
    expect(itemMerges([todo("call bank", { deadline: new Date(2026, 11, 22) }), todo("call bank", { deadline: new Date(2026, 11, 29) })], none)).toEqual([])
    expect(itemMerges([todo("paint shed", { actualDuration: 30 }), todo("paint shed")], none)).toEqual([])
    expect(itemMerges([todo("read this", { attributes: { sourceUrl: "a" } }), todo("read this", { attributes: { sourceUrl: "b" } })], none)).toEqual([])
    expect(itemMerges([todo("Zine", { type: "operation" }), todo("Zine", { type: "operation" })], none)).toEqual([])
  })
})

describe("the Same-thing BIMBY", () => {
  const a = todo("pottery class at the harbour studio with someone")
  const b = todo("harbour studio pottery course")
  it("asks only about pairs it has not read, and keeps only checked answers", () => {
    const pairs = pairsToJudge([a, b], {})
    expect(pairs).toHaveLength(1)
    expect(judgePrompt(pairs)).toContain("harbour studio pottery course")
    const yes = verdictsFrom({ pairs: [{ n: 1, aDoesB: true, bDoesA: true, sameThing: true }, { n: 9, aDoesB: true, bDoesA: true }, { n: 1 }] }, pairs)
    expect(yes).toEqual({ [pairKey(a, b)]: "same" })
    expect(pairsToJudge([a, b], yes)).toEqual([])
    expect(verdictsFrom({ pairs: [{ n: 1, aDoesB: false, bDoesA: true, sameThing: true }] }, pairs)).toEqual({ [pairKey(a, b)]: "related" })
  })
  it("a yes merges only close wording, and a plain no takes a sure one off", () => {
    expect(rewordedPairs([a, b])[0]).toMatchObject({ reading: "maybe", close: true })
    expect(itemMerges([a, b], none)).toEqual([])
    expect(itemMerges([a, b], none, { [pairKey(a, b)]: "same" })).toHaveLength(1)
    const c = todo("order ribbon, glue and card")
    const d = todo("glue the ribbon to the shoes")
    expect(itemMerges([c, d], none, { [pairKey(c, d)]: "same" })).toEqual([])
    const e = todo("Ada passport stuff")
    const f = todo("Help Ada with her passport")
    expect(itemMerges([e, f], none, { [pairKey(e, f)]: "different" })).toEqual([])
  })
})

describe("Date job", () => {
  const run = (tasks: Task[], events: CalendarEvent[] = []) => datings({ tasks, events, now: NOW, dismissed: none })
  it("reads the day from when the words were written", () => {
    expect(dayInWords("renew the lease by jan 4", NOW)).toMatchObject({ iso: "2027-01-04", due: true })
    expect(dayInWords("tidy before friday", NOW)).toMatchObject({ iso: "2026-12-24", due: true })
    expect(run([todo("call Carl tomorrow")])).toEqual([])
  })
  it("puts a named day or a holiday on a to-do that has none", () => {
    expect(run([todo("renew the lease by jan 4")])[0]).toMatchObject({ kind: "set-date", field: "deadline", date: "2027-01-04" })
    expect(run([todo("knit christmas socks")])[0]).toMatchObject({ kind: "set-date", field: "deadline", date: "2026-12-25" })
    expect(run([todo("renew the lease by jan 4", { deadline: new Date(2027, 0, 4) })])).toEqual([])
  })
  it("puts a happening on the calendar, once, with its clock", () => {
    const party = todo("party at Marilyn's dec 28 7pm")
    expect(run([party])[0]).toMatchObject({ kind: "make-event", date: "2026-12-28", time: "19:00" })
    expect(run([party], [event("e1", "Marilyn's party", 28)]).map((t) => t.kind)).not.toContain("make-event")
    expect(clockIn("at 12am")).toBe("00:00")
  })
  it("ties a to-do to the event or flight it is for, and a note to the event it names", () => {
    const talk = event("e2", "Lovelace talk", 29)
    expect(run([todo("iron a shirt for the lovelace talk")], [talk])[0]).toMatchObject({ kind: "to-event", eventId: "e2" })
    expect(run([todo("lovelace talk is in room 4", { type: "note" })], [talk])[0]).toMatchObject({ kind: "event-note", eventId: "e2" })
    expect(run([todo("pack for the lake")], [event("flight-event-x", "SAN → TUL", 23)])[0]).toMatchObject({ kind: "to-event", eventId: "flight-event-x" })
    expect(eventNamed("lovelace talk", [talk, event("e3", "Lovelace talk", 30)])).toBeNull()
  })
})

describe("Project job", () => {
  const op = todo("PaperMoon", { type: "operation" })
  it("knows a project by its whole name, not by everyday words", () => {
    expect(namesProject("For paper moon: pick a printer", "PaperMoon")).toBe(true)
    expect(namesProject("launch papermoon in beta", "PaperMoon")).toBe(true)
    expect(namesProject("clean house before noon", "Clean house")).toBe(false)
  })
  it("gathers loose to-dos into one card and leaves the ones already there or about two projects", () => {
    const lists = [list("pm", "Paper Moon")]
    const other = todo("Lanterns", { type: "operation" })
    const a = todo("For paper moon: pick a printer")
    const b = todo("price papermoon posters")
    const [card, ...rest] = gatherings({ tasks: [op, other, a, b, todo("fold paper moon copies", { lists: ["pm"] }), todo("launch papermoon and lanterns")], lists, dismissed: none })
    expect(rest).toEqual([])
    expect(card).toMatchObject({ projectId: op.id, itemIds: [a.id, b.id] })
  })
})

describe("words with accents", () => {
  it("are one word, not the scraps around the accent", () => {
    const placed = [todo("id photo", { lists: ["p"] }), todo("bring id card", { lists: ["p"] })]
    expect(filings({ tasks: [...placed, todo("idées")], lists: [list("p", "Passport")], now: NOW, dismissed: none })).toEqual([])
  })
})

describe("what never reaches the card", () => {
  it("rows the app keeps, untitled items, chat sentences and sentence-named lists", () => {
    expect(isRealItem({ id: "na-sched-d-2026-12-21", name: "Mon Dec 21", listIds: [] } as unknown as Task)).toBe(false)
    expect(isRealItem({ id: "x", description: "Completed during this period.", name: "Done" } as unknown as Task)).toBe(false)
    expect(isRealItem(todo("Untitled"))).toBe(false)
    const placed = [todo("violet ink refill", { lists: ["s"] }), todo("violet ink pads", { lists: ["s"] })]
    const at = (name: string, item: Task) => filings({ tasks: [...placed, item], lists: [list("s", name)], now: NOW, dismissed: none })
    expect(at("Stationery", todo("violet ink bottle"))).toHaveLength(1)
    expect(at("Stationery", todo("lol yeah i spilled the violet ink again", { type: "item" }))).toEqual([])
    expect(at("Brush the tops gently and keep the violet ink off the edges so they dry", todo("violet ink bottle"))).toEqual([])
  })
  it("few archives, and they come last", () => {
    const old = new Date(2026, 3, 1)
    const lists = [1, 2, 3, 4].map((i) => ({ ...list(`q${i}`, `Quiet ${i}`), createdAt: old }))
    const tasks = [...lists.map((l, i) => todo(`resting ${i} ${"abcd"[i]}`, { type: "item", lists: [l.id], createdAt: old })), todo("Ada passport stuff"), todo("Help Ada with her passport")]
    const card = runGardener({ tasks, lists, now: NOW })
    expect(card.counts.retire).toBe(2)
    expect(card.tidyUps[0]!.job).toBe("merge")
    expect(card.tidyUps.at(-1)!.job).toBe("retire")
  })
})
