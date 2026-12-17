import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { peekUndoLabel, undoLastAction } from "@/lib/action-history"
import { useEventStore } from "@/lib/event-store"
import { itemTitle } from "@/lib/item-utils"
import { deadlineItems } from "@/lib/operation-deadlines"
import { OPERATION_ATTR } from "@/lib/operation-types"
import { readPartInstances } from "@/lib/operation-parts"
import { getOperationTaskTree, getParts, getPhases } from "@/lib/operations"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { askOperationBimby } from "@/lib/operation-bimby/run"
import { applyPlanPaste } from "./apply"
import { readBlocks } from "./blocks"
import { datesIn } from "./dates"
import { readPlan } from "./extract"
import { checkPolish, norm, polishPlan } from "./polish"
import { looksLikePlanPaste } from "./run"

// Fiction. A plan copied out of a doc editor: tables come out one cell a line.
const PLAN = `Lighthouse Film premiere: launch plan
Mar 2, 2027 · @ada
Summary
Premiere the short film by Friday Mar 12 and sell tickets through Mar 20, then switch to streaming rentals through Mar 31. Treat the budget as a guess to check against real sales by Mar 9.
The film: twelve minutes about a keeper and a storm.
Guardrails
1. Credit every crew member. Never use a still without the photographer's permission.
2. Describe the music. Don't name the bands.
Other rules that apply this month:
• Refunds: offer a full refund before Mar 15. That keeps chargebacks low.
• Captions: only use captions we wrote ourselves.
Tickets
Sell two kinds of ticket.
Kind
Price
What's in it
Seat
$12
One seat and a printed program
Patron
$40
Two seats, the program, and a signed poster
Screening night, step by step:
1.  Doors: open at 7 with a short loop of stills.
2.  Welcome: Hedy Lamarr says a few words.
3.  Film: twelve minutes, no break.
Poster kit (print it Mar 3-4, hang it in 10 cafes): pick two of the four mockups.
Posting rules (check twice a day):
• Sales under 20 a day: post a new clip.
• Make 3 new clips a day. Attention fades fast.
Free channels: post the trailer on the town board daily. Send personal invites to 40 neighbours. Ask 2 local writers for a review.
Rollout
If the print is not back by Thursday night, screen the digital file.
Date
Goal
Tasks
Wed Mar 3
Decide and book
Pick the venue · open the ticket shop · write the press note
Thu Mar 4 to Fri Mar 5
Build
Cut the trailer · print the posters
Fri Mar 12
Premiere
Doors by 7 pm ET · watch the door list · thank the crew
After Mar 31: decide whether to tour it.
Numbers
Dashboard to check twice a day: tickets sold, refunds, and the clip views.
`

function seed() {
  const op: Task = {
    id: "op1",
    description: "Lighthouse Film",
    type: "operation",
    stage: "clarified",
    createdAt: new Date(2027, 1, 1),
    completed: false,
    lists: [],
    links: [],
    attributes: { stage: "active" },
  }
  useTaskStore.setState({ tasks: [op], lists: [] })
}

const titles = (kind: string) => readPlan(PLAN).items.filter((i) => i.kind === kind)

describe("Plan Paste BIMBY: reading", () => {
  it("puts a flattened doc back into sections and tables", () => {
    const doc = readBlocks(PLAN)
    expect(doc.title).toBe("Lighthouse Film premiere: launch plan")
    expect(doc.author).toBe("ada")
    expect(doc.sections.map((s) => s.title)).toEqual(["Summary", "Guardrails", "Tickets", "Rollout", "Numbers"])
    const tables = doc.sections.flatMap((s) => s.blocks.filter((b) => b.kind === "table"))
    expect(tables).toHaveLength(2)
    const tickets = tables[0]!.kind === "table" ? tables[0]!.table : null
    expect(tickets?.headers).toEqual(["Kind", "Price", "What's in it"])
    expect(tickets?.rows).toHaveLength(2)
  })

  it("reads days on the plan's clock, ranges included", () => {
    const ref = new Date(2027, 2, 2)
    expect(datesIn("Thu Mar 4 to Fri Mar 5", ref)[0]).toMatchObject({ start: "2027-03-04", end: "2027-03-05" })
    expect(datesIn("print it Mar 3-4", ref)[0]).toMatchObject({ start: "2027-03-03", end: "2027-03-04" })
    expect(datesIn("Jan 5", new Date(2026, 11, 16))[0]!.start).toBe("2027-01-05")
  })

  it("makes a phase of each dated row, with its tasks as dated steps", () => {
    const plan = readPlan(PLAN)
    expect(plan.day).toBe("2027-03-02")
    const phases = plan.items.filter((i) => i.kind === "phase")
    expect(phases.map((p) => [p.title, p.start, p.due])).toEqual([
      ["Decide and book", undefined, "2027-03-03"],
      ["Build", "2027-03-04", "2027-03-05"],
      ["Premiere", undefined, "2027-03-12"],
    ])
    const build = plan.items.filter((i) => i.kind === "step" && i.parent === phases[1]!.id)
    expect(build.map((s) => [s.title, s.due])).toEqual([
      ["Cut the trailer", "2027-03-05"],
      ["Print the posters", "2027-03-05"],
    ])
  })

  it("finds deadlines in the summary, a rule, and a timed step", () => {
    const deadlines = titles("deadline").map((d) => [d.title, d.due, d.time])
    expect(deadlines).toContainEqual(["Premiere the short film", "2027-03-12", undefined])
    expect(deadlines).toContainEqual(["Sell tickets", "2027-03-20", undefined])
    expect(deadlines).toContainEqual(["Switch to streaming rentals", "2027-03-31", undefined])
    expect(deadlines).toContainEqual(["Offer a full refund", "2027-03-15", undefined])
    expect(deadlines).toContainEqual(["Doors", "2027-03-12", "7 pm ET"])
  })

  it("reads orders as to-dos, repeats as checks, and keeps rules apart", () => {
    const todos = titles("todo").map((t) => [t.title, t.due])
    expect(todos).toContainEqual(["Treat the budget as a guess to check against real sales", "2027-03-09"])
    expect(todos).toContainEqual(["Print poster kit", "2027-03-04"])
    expect(todos).toContainEqual(["Send personal invites to 40 neighbours", undefined])
    expect(todos).toContainEqual(["Ask 2 local writers for a review", undefined])
    expect(todos.map(([t]) => t)).not.toContain("Offer a full refund before Mar 15")

    const checks = titles("check").map((c) => [c.title, c.every])
    expect(checks).toContainEqual(["Check posting rules", "twice a day"])
    expect(checks).toContainEqual(["Make 3 new clips a day", "a day"])
    expect(checks).toContainEqual(["Post the trailer on the town board daily", "daily"])
    expect(checks).toContainEqual(["Check dashboard", "twice a day"])

    const rules = titles("rule").map((r) => r.title)
    expect(rules.some((r) => r.startsWith("Credit every crew member"))).toBe(true)
    expect(rules.some((r) => r.startsWith("Describe the music"))).toBe(true)
    expect(rules.some((r) => r.startsWith("Sales under 20 a day"))).toBe(true)
    expect(rules.some((r) => r.startsWith("If the print is not back"))).toBe(true)
  })

  it("reads a labelled numbered list as parts of one kind", () => {
    const parts = titles("part").map((p) => [p.parent, p.title])
    expect(parts).toEqual([
      ["Screening night", "Doors"],
      ["Screening night", "Welcome"],
      ["Screening night", "Film"],
    ])
  })

  it("keeps every section as a note, tables as rows", () => {
    const notes = titles("note")
    expect(notes.map((n) => n.title)).toEqual(["Summary", "Guardrails", "Tickets", "Rollout", "Numbers"])
    expect(notes[2]!.detail).toContain("Patron · Price: $40 · What's in it: Two seats")
  })

  it("only takes a long, many-line message", () => {
    expect(looksLikePlanPaste(PLAN)).toBe(true)
    expect(looksLikePlanPaste("all drafts done, all mockups done (unknown times)")).toBe(false)
  })
})

describe("Plan Paste BIMBY: filing", () => {
  beforeEach(() => {
    resetAllStores()
    seed()
  })

  it("files the ticked items in one undo step, and a second paste adds nothing", () => {
    const plan = readPlan(PLAN)
    const all = new Set(plan.items.map((i) => i.id))
    const first = applyPlanPaste("op1", plan, all)
    expect(first.undoLabel).toBe("Plan Paste BIMBY: Lighthouse Film premiere: launch plan")
    expect(peekUndoLabel()).toBe(first.undoLabel)

    const tasks = () => useTaskStore.getState().tasks
    const op = () => tasks().find((t) => t.id === "op1")!
    const phases = getPhases("op1", tasks())
    expect(phases.map(itemTitle)).toEqual(["Decide and book", "Build", "Premiere"])
    const steps = getParts(phases[1]!.id, tasks())
    expect(steps.map((s) => [itemTitle(s), s.deadline?.getDate()])).toEqual([
      ["Cut the trailer", 5],
      ["Print the posters", 5],
    ])
    const tree = getOperationTaskTree("op1", tasks()).map(itemTitle)
    expect(tree).toContain("Send personal invites to 40 neighbours")
    expect(tree).toContain("Check dashboard")
    expect(deadlineItems(tasks(), "op1").map(itemTitle)).toContain("Premiere the short film")
    expect(useEventStore.getState().events.some((e) => e.title === "Premiere the short film")).toBe(true)
    expect(op().attributes?.[OPERATION_ATTR.operationBrief]).toMatch(/^Premiere the short film by Friday Mar 12/)
    expect(op().notes).toContain("- Credit every crew member.")
    expect(op().noteLog?.map((n) => n.text.split("\n")[0])).toEqual(["Summary", "Guardrails", "Tickets", "Rollout", "Numbers"])
    expect(readPartInstances(op().attributes?.[OPERATION_ATTR.partInstances]).map((p) => p.title)).toEqual(["Doors", "Welcome", "Film"])

    const count = tasks().length
    const again = applyPlanPaste("op1", readPlan(PLAN), new Set(readPlan(PLAN).items.map((i) => i.id)))
    expect(again.undoLabel).toBeUndefined()
    expect(tasks().length).toBe(count)

    undoLastAction()
    expect(getPhases("op1", tasks())).toHaveLength(0)
    expect(deadlineItems(tasks(), "op1")).toHaveLength(0)
  })

  it("files only what is ticked", () => {
    const plan = readPlan(PLAN)
    const phase = plan.items.find((i) => i.kind === "phase" && i.title === "Premiere")!
    const picked = new Set([phase.id, ...plan.items.filter((i) => i.parent === phase.id).map((i) => i.id)])
    const filed = applyPlanPaste("op1", plan, picked)
    expect(filed.wrote[0]).toBe("Filed 1 phase, 3 steps.")
    expect(deadlineItems(useTaskStore.getState().tasks, "op1")).toHaveLength(0)
  })

  it("the Operation BIMBY answers a paste with a card and writes nothing", async () => {
    const before = useTaskStore.getState().tasks.length
    const reply = await askOperationBimby({ operationId: "op1", thread: [], said: PLAN, model: { call: null, ladder: [] } })
    expect(reply.plan?.items.length).toBeGreaterThan(20)
    expect(reply.planPicked).toHaveLength(reply.plan!.items.length)
    expect(reply.text).toMatch(/Nothing is filed yet/)
    expect(reply.wrote).toBeUndefined()
    expect(useTaskStore.getState().tasks.length).toBe(before)
  })
})

describe("Plan Paste BIMBY: the model pass", () => {
  const plan = () => readPlan(PLAN)
  const find = (p: ReturnType<typeof readPlan>, kind: string, title: string) => p.items.find((i) => i.kind === kind && i.title === title)!

  it("keeps a backed retitle and a quoted addition; refuses invented words, numbers and quotes", async () => {
    const start = plan()
    const budget = find(start, "todo", "Treat the budget as a guess to check against real sales")
    const tour = find(start, "todo", "Decide whether to tour it")
    const sell = find(start, "todo", "Sell two kinds of ticket")
    const call = async (req: { user: string }) => {
      if (req.user.includes("Section: Summary")) {
        return {
          thought: "tidy",
          retitle: [
            { id: budget.id, title: "Check the budget against real sales" },
            { id: budget.id + "x", title: "Unknown id" },
          ],
          add: [{ kind: "deadline", title: "Premiere", quote: "made up words" }],
          drop: [],
        }
      }
      if (req.user.includes("Section: Rollout")) {
        return {
          thought: "",
          retitle: [{ id: tour.id, title: "Decide whether to tour it in 12 cities" }],
          add: [{ kind: "todo", title: "Screen the digital file if the print is late", quote: "screen the digital file" }],
          drop: [],
        }
      }
      if (req.user.includes("Section: Tickets")) return { thought: "", retitle: [], add: [], drop: [{ id: sell.id, why: "a pricing decision, not a task" }] }
      return { thought: "", retitle: [], add: [], drop: [] }
    }
    const steps: number[] = []
    const { plan: out, untick } = await polishPlan(start, { call, ladder: ["fake"] }, { onStep: (p) => steps.push(p.polish!.done) })

    expect(out.polish).toMatchObject({ state: "done", model: "fake", done: 5, total: 5 })
    expect(steps.at(-1)).toBe(5)
    const retitled = out.items.find((i) => i.id === budget.id)!
    expect(retitled).toMatchObject({ title: "Check the budget against real sales", codeTitle: budget.title, by: "model" })
    expect(out.items.find((i) => i.id === tour.id)!.title).toBe("Decide whether to tour it")
    expect(out.polish!.changes.some((c) => c.includes("says something the plan does not"))).toBe(true)
    expect(out.polish!.changes.some((c) => c.includes("its quote is not in the section"))).toBe(true)
    const added = out.items.find((i) => i.added)!
    expect(added).toMatchObject({ kind: "todo", title: "Screen the digital file if the print is late", section: "Rollout", by: "model" })
    expect(untick).toEqual([sell.id])
    expect(out.items.find((i) => i.id === sell.id)!.why).toBe("a pricing decision, not a task")
  })

  it("reads an added deadline's day from its quote, never from the model", async () => {
    const call = async (req: { user: string }) =>
      req.user.includes("Section: Summary")
        ? { thought: "", retitle: [], add: [{ kind: "deadline", title: "Budget checked against real sales", due: "2030-01-01", quote: "check against real sales by Mar 9" }], drop: [] }
        : { thought: "", retitle: [], add: [], drop: [] }
    const { plan: out } = await polishPlan(plan(), { call, ladder: ["fake"] })
    expect(out.items.find((i) => i.added)).toMatchObject({ kind: "deadline", due: "2027-03-09" })
  })

  it("a bad answer or no model leaves the rules' items as they were", async () => {
    const start = plan()
    const bad = await polishPlan(start, { call: async () => "not json", ladder: ["fake"] })
    expect(bad.plan.items.map((i) => i.title)).toEqual(start.items.map((i) => i.title))
    expect(bad.plan.polish!.changes[0]).toMatch(/answered badly/)
    const off = await polishPlan(start, { call: null, ladder: [] })
    expect(off.plan.polish!.state).toBe("off")
    expect(off.plan.items).toEqual(start.items)
  })

  it("stops when the card is answered", async () => {
    let calls = 0
    const call = async () => {
      calls++
      return { thought: "", retitle: [], add: [], drop: [] }
    }
    await polishPlan(plan(), { call, ladder: ["fake"] }, { stopped: () => calls >= 2 })
    expect(calls).toBe(2)
  })

  it("checkPolish wants the quote in the section, ignoring curly quotes and spacing", () => {
    const p = plan()
    const r = checkPolish(
      { thought: "", retitle: [], add: [{ kind: "check", title: "Post the trailer daily", quote: "post  the trailer on the town board daily" }], drop: [] },
      { plan: { ...p, items: [] }, section: "Tickets", text: "Free channels: post the trailer on the town board daily.", items: [], nextId: () => "m1", ref: new Date(2027, 2, 2) },
    )
    expect(r.ok && r.value.add[0]).toMatchObject({ kind: "check", every: "daily" })
    expect(norm("“Hi” — there")).toBe('"hi" - there')
  })
})
