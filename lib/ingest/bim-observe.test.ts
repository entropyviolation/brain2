/**
 * The Observe step: every BIM chat line read by every code reader after the reply, kept as one row linked to the
 * line, and shown on the turn's Trace. Example people only.
 */
import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { getTrace } from "@/lib/agents/trace-store"
import { observeLine, observationNote } from "./bim-observe"
import { dropObservations, loadObservations, observationFor, saveObservation } from "./bim-observations"
import { observationsSettled } from "./bim-chat-observe"
import { sendToBim, useBimChatStore } from "./bim-chat"
import { useBimLlmMode } from "./bim-switchboard"

const at = new Date(2026, 11, 4, 15, 0)
const read = (text: string) => observeLine({ text, lineId: "line-1", at })

describe("observeLine", () => {
  it("reads intake and items from a snack line, with the water still to come", () => {
    const o = read("just ate 4 mini snickers and some goat cheese, about to have water")
    expect(o.intake).toEqual([
      { what: "mini snickers", cls: "food", state: "had" },
      { what: "goat cheese", cls: "food", state: "had" },
      { what: "water", state: "soon" },
    ])
    expect(o.items.map((i) => i.name)).toEqual(["mini snickers", "goat cheese", "water"])
    expect(o.readers).toEqual(["intake", "items"])
    expect(o.id).toBe("obs-line-1")
    expect(o.lineId).toBe("line-1")
  })

  it("reads time, company, mood and a drink from one clause, and never takes “feeling” for a person", () => {
    const o = read("had a coffee at 9am with Carl, feeling so tired")
    expect(o.intake).toEqual([{ what: "coffee", cls: "drink", state: "had" }])
    expect(o.company).toEqual(["Carl"])
    expect(o.mood).toEqual(["tired"])
    expect(o.time).toEqual({ startMin: 540 })
  })

  it("reads a start with its clock, a spend, a to-do, a grocery item, and another day", () => {
    const start = read("started working on brain2 at 3")
    expect(start.activities).toEqual([{ what: "working on brain2", state: "start" }])
    expect(start.time?.startMin).toBe(900)
    expect(read("spent $12 on lunch at the cafe").money).toEqual([{ amount: 12, said: "$12" }])
    const todo = read("need to call Ada and add cinnamon to grocery list")
    expect(todo.todos.length).toBe(1)
    expect(todo.items).toEqual([{ name: "cinnamon", from: "grocery" }])
    expect(read("went to the gym a week ago").time).toEqual({ daysBack: 7 })
  })

  it("reads company, a room, what was going on and a wish from a told moment", () => {
    const o = read("Ada's been over for a while, and I've been mostly in the bedroom, I was scrolling now working on brain2. would realllly like to go get ice cream with Ada and Carl")
    expect(o.company).toEqual(expect.arrayContaining(["Ada", "Carl"]))
    expect(o.places).toContain("bedroom")
    expect(o.activities.some((a) => a.state === "doing" && a.what === "scrolling")).toBe(true)
    expect(o.wishes.length).toBe(1)
    expect(o.force).toBeGreaterThan(0)
  })

  it("keeps an empty row for a line with nothing in it", () => {
    const o = read("hi")
    expect(o.readers).toEqual([])
    expect(observationNote(o)).toBe("nothing read")
    expect(read("").clauses).toEqual([])
  })

  it("takes vault people as company and vault items as items, from the link reader", () => {
    const o = observeLine({
      text: "made the garlic confit for Marilyn",
      lineId: "line-2",
      at,
      link: () => [
        { label: "Marilyn Monroe", id: "p1", sub: "person" },
        { label: "Garlic confit", id: "i1", sub: "item" },
      ],
    })
    expect(o.company).toContain("Marilyn Monroe")
    expect(o.items).toContainEqual({ name: "Garlic confit", from: "vault", id: "i1" })
  })
})

describe("observation store", () => {
  beforeEach(() => resetAllStores())

  it("keeps one row per line, newest first, and drops rows for lines that are gone", () => {
    saveObservation(read("hi"))
    saveObservation({ ...read("just ate goat cheese"), lineId: "line-1" })
    saveObservation({ ...read("hi"), id: "obs-line-9", lineId: "line-9" })
    expect(loadObservations().map((o) => o.lineId)).toEqual(["line-9", "line-1"])
    expect(observationFor("line-1")?.intake[0]?.what).toBe("goat cheese")
    dropObservations(["line-1"])
    expect(observationFor("line-1")).toBeUndefined()
  })
})

describe("sendToBim keeps an observation for every line", () => {
  beforeEach(() => {
    resetAllStores()
    useBimChatStore.setState({ lines: [], busy: false })
  })

  it("the snack line: the reply is not held, then the row and the Trace event land", async () => {
    const line = await sendToBim("just ate 4 mini snickers and some goat cheese, about to have water", at, { llm: false, lineId: "you-1" })
    await observationsSettled()
    const row = observationFor("you-1")!
    expect(row.traceId).toBe(line.traceId)
    expect(row.route).toBe(line.route)
    expect(row.intake.map((i) => i.what)).toEqual(["mini snickers", "goat cheese", "water"])
    const event = getTrace(line.traceId!)!.events.find((e) => e.actor === "observe")!
    expect(event.kind).toBe("sense")
    expect(event.status).toBe("ok")
    expect(event.note).toContain("intake mini snickers, goat cheese, water (soon)")
  })

  it("a line no reader finds anything in still gets a row, and its Trace says so", async () => {
    const line = await sendToBim("hello there", at, { llm: false, lineId: "you-2" })
    await observationsSettled()
    expect(observationFor("you-2")?.readers).toEqual([])
    expect(getTrace(line.traceId!)!.events.find((e) => e.actor === "observe")?.note).toBe("after the reply: nothing read")
  })

  it("never keeps a secret span", async () => {
    await sendToBim(String.raw`had coffee with \secret Marilyn Monroe \secret at 9am`, at, { llm: false, lineId: "you-3" })
    await observationsSettled()
    expect(JSON.stringify(observationFor("you-3"))).not.toContain("Marilyn")
  })

  it("the store sends your line's id, so the row is found by the line", async () => {
    useBimLlmMode.setState({ on: false })
    useBimChatStore.setState({ lines: [], past: [], openId: `convo-${Math.random()}`, openStartedAt: "", openMeta: { title: "" }, busy: false, queued: 0 } as never)
    await useBimChatStore.getState().send("about to have a seltzer")
    await observationsSettled()
    const mine = useBimChatStore.getState().lines.find((l) => l.who === "you")!
    expect(observationFor(mine.id)?.intake).toEqual([{ what: "seltzer", state: "soon" }])
  })
})
