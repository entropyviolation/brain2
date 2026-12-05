/**
 * The Fan-out step: one line, several readers, one merge. Each case is a kind of mixed line BIM chat got wrong
 * when the first lane to claim it took the whole line (Dec 2026), worded with example people only.
 */
import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { useTaskStore } from "@/lib/task-store"
import { fanoutReasons, planFanout, splitClauses } from "./bim-fanout"
import { sendToBim, useBimChatStore } from "./bim-chat"
import { getTrace } from "@/lib/agents/trace-store"
import { useThoughtPatternStore } from "@/lib/thought-patterns/store"
import { useDayLogStore } from "@/lib/day-log-bimby/store"

const aspects = (text: string) => planFanout(text)?.parts.map((p) => p.aspect) ?? null
const sends = (text: string) => planFanout(text)?.parts.map((p) => p.send) ?? null

describe("splitClauses", () => {
  it("cuts at sentences, connectors and a new intention, never inside brackets", () => {
    expect(splitClauses("the app is slow about to make a latte I need to add cinnamon to grocery list really need to start cleaning")).toEqual([
      "the app is slow",
      "about to make a latte",
      "I need to add cinnamon to grocery list",
      "really need to start cleaning",
    ])
    expect(splitClauses("need to enroll in the program ($99/year. Need to make more apps) then call Carl")).toEqual([
      "need to enroll in the program ($99/year. Need to make more apps)",
      "call Carl",
    ])
  })

  it("does not cut “the stuff I need to order” or “make me have to scroll”", () => {
    expect(splitClauses("order the stuff I need to order online")).toEqual(["order the stuff I need to order online"])
    expect(splitClauses("it should not make me have to scroll each line")).toEqual(["it should not make me have to scroll each line"])
  })

  it("keeps “so far” whole after a sentence", () => {
    expect(splitClauses("Need to help with 3 documents. so far almost done with 1")).toEqual(["Need to help with 3 documents.", "so far almost done with 1"])
  })
})

describe("planFanout", () => {
  it("app bug + about to cook + grocery + to-do: four parts, and grocery beats the plain to-do", () => {
    const text = "iOS app seems slow and unresponsive about to make a cinnamon brown sugar latte I need to add cinnamon to grocery list really really need to start cleaning house ASAP"
    const plan = planFanout(text)!
    expect(plan.parts.map((p) => p.aspect)).toEqual(["brain2", "activity", "grocery", "todo"])
    expect(plan.parts.map((p) => p.send)).toEqual([
      "brain2: iOS app seems slow and unresponsive",
      "starting cooking",
      "add to grocery list: cinnamon",
      "really really need to start cleaning house ASAP",
    ])
    expect(plan.dropped).toEqual([expect.objectContaining({ reader: "todo", lostTo: "grocery" })])
    expect(plan.rest).toBeNull()
    expect(fanoutReasons(plan).some((r) => r.includes("grocery is more specific"))).toBe(true)
  })

  it("a shower about to start, then a Brain2 flag that runs on to the end", () => {
    const text = "But im gonna hop in shower because i really need to. FLAG BRAIN2 : keyboard flickers and crashes when typing fast plus should follow what is being typed. Also general slowness"
    const plan = planFanout(text)!
    expect(plan.parts.map((p) => p.aspect)).toEqual(["activity", "brain2"])
    expect(plan.parts[0]!.send).toBe("starting shower")
    expect(plan.parts[1]!.send).toBe("brain2: keyboard flickers and crashes when typing fast. should follow what is being typed. general slowness")
    expect(plan.rest).toBeNull()
  })

  it("“add to christmas list” takes the lines before it, and a note beside it shares nothing", () => {
    const text = "really love the lavender candle I got at the market, amazing smell. maybe ask for that kind of oil? add to christmas list. AND note that i like lavender and I'm happy with that purchase"
    const plan = planFanout(text)!
    expect(plan.parts.map((p) => p.aspect)).toEqual(["list", "note"])
    expect(plan.parts[0]!.send).toContain("lavender candle")
    expect(plan.parts[0]!.send).toMatch(/add to christmas list$/)
    expect(plan.parts[1]!.via).toEqual({ lane: "mark" })
    expect(plan.rest).toBeNull()
  })

  it("a told day stays whole: one reader, so the ladder's report lane keeps it", () => {
    expect(planFanout("showered and then fell asleep and then woke up around 1 then went and got fish around 2 with Ada ate it and it was so good then some chilling and scrolling")).toBeNull()
  })

  it("a told day beside an app bug: the report keeps its meal, the bug is its own part", () => {
    const text = "woke up around 9 and went to the gym from 10 to 11 then had eggs and toast and coffee with Ada around noon. also the bim chat keyboard keeps crashing"
    const plan = planFanout(text)!
    expect(plan.parts.map((p) => p.aspect)).toEqual(["report", "brain2"])
    expect(plan.parts[0]!.send).toContain("eggs and toast")
    expect(plan.dropped.some((d) => d.reader === "food" && d.lostTo === "report")).toBe(true)
  })

  it("a meal and a to-do: food goes to the Food BIMBY, the to-do to the grammar", () => {
    expect(aspects("had eggs and toast and a coffee for breakfast. need to call Carl Jung back about the lease")).toEqual(["food", "todo"])
  })

  it("a spend and the food it bought share one clause; the to-do is its own", () => {
    const plan = planFanout("spent $12 on a burrito and a soda at lunch, ate it in the car. need to do laundry tonight")!
    expect(plan.parts.map((p) => p.aspect)).toEqual(["money", "food", "todo"])
    expect(plan.dropped).toEqual([])
  })

  it("the same words twice are sent once", () => {
    const plan = planFanout("the bim keyboard keeps crashing. need to mail the rent check today. the bim keyboard keeps crashing")!
    expect(plan.parts.map((p) => p.aspect)).toEqual(["brain2", "todo"])
    expect(plan.dropped).toEqual([expect.objectContaining({ reader: "brain2", lostTo: "same" })])
  })

  it("leaves one-kind lines, lists and pastes to the ladder", () => {
    // Only Brain2 in it, however long.
    expect(planFanout("UGH that keyboard collapse is annoying!!! Also change caps color also maybe make keyboard more cohesive also cant wait for autoscroll")).toBeNull()
    // A header names the list the whole line is for.
    expect(planFanout("cooking: want to make sparkling lemonade, also bao buns with pulled pork, need to try this week")).toBeNull()
    expect(planFanout("Plan for rn - make more coffee, take meds, book flights then clean for 15 min then finish the cds")).toBeNull()
    // A paste.
    expect(planFanout("Ingredients • 1 cup flour • 2 tbsp butter. need to buy flour. the app keyboard is broken")).toBeNull()
    // Short.
    expect(sends("need to call Carl. app crashed")).toBeNull()
  })
})

describe("BIM chat: the fanout lane", () => {
  beforeEach(() => {
    resetAllStores()
    useBimChatStore.setState({ lines: [], busy: false })
  })

  it("files each part through its own lane and says so, with every reader's reasons in the fold", async () => {
    useTaskStore.setState({ lists: [{ id: "groc", name: "grocery list" }, { id: "b2", name: "Brain2" }] as never })
    const line = await sendToBim(
      "iOS app seems slow and unresponsive about to make a cinnamon brown sugar latte I need to add cinnamon to grocery list really really need to start cleaning house ASAP",
      new Date(2026, 11, 3, 15, 0),
      { llm: false },
    )
    expect(line.route).toMatch(/^FAN-OUT · brain2 \+ activity \+ grocery \+ to do · code$/)
    expect(line.text.split("\n")[0]).toBe("That had 4 things in it, so each went its own way:")
    expect(line.evidence?.some((e) => e.includes("grocery is more specific"))).toBe(true)
    const titles = useTaskStore.getState().tasks.map((t) => `${t.title ?? ""} ${(t as { name?: string }).name ?? ""}`.toLowerCase())
    expect(titles.some((t) => t.includes("cinnamon"))).toBe(true)
    expect(titles.some((t) => t.includes("cleaning house"))).toBe(true)
    // The Trace shows every reader's claim and the lane each part went down.
    const trace = getTrace(line.traceId!)!
    expect(trace.events.some((e) => e.actor === "fanout:grocery")).toBe(true)
    expect(trace.events.some((e) => e.actor === "fanout" && e.status === "ok")).toBe(true)
  })
})

describe("planFanout: a list line takes the to-dos before it", () => {
  it("“need to help Carl … add this to the to do today list” is one thing, left to the list-add lane", () => {
    expect(planFanout("I need to help Carl with some paperwork ASAP. Need to help with 3 documents. so far almost done with 1 :/ add this to to do today list as well as the Carl asked list")).toBeNull()
  })
})

/**
 * Gather: a told moment with a wish, company, a room, a smoke and a snack (Dec 3). Every clause was one before,
 * so only the Food BIMBY read it and the wish, the people and the smoke were lost.
 */
const TOLD =
  "i would realllllly really really reallly like to go with ada and carl to go and get ice cream from ans omgggg (ada's been over for a while, and ive been mostly in the bedroom but briefly out there hanging with them (they're working) I was scrolling now working on brain2, we all smoked a cig a lil bit ago and a i had a snack (few bites of mac salad) and a beer (stella)"

describe("planFanout: gather everything a told moment says", () => {
  it("cuts at new subjects, a told aside, a mid-line “now” and “and a i had”", () => {
    expect(splitClauses(TOLD)).toEqual([
      "i would realllllly really really reallly like to go with ada and carl to go and get ice cream from ans omgggg",
      "ada's been over for a while",
      "ive been mostly in the bedroom but briefly out there hanging with them (they're working)",
      "I was scrolling",
      "now working on brain2",
      "we all smoked a cig a lil bit ago",
      "i had a snack (few bites of mac salad) and a beer (stella)",
    ])
  })

  it("files the wish, the work started, the smoke and the snack; the beer is one intake", () => {
    const plan = planFanout(TOLD)!
    expect(plan.parts.map((p) => [p.aspect, p.send])).toEqual([
      ["wish", "note: planned: go get ice cream from ans with Ada and Carl"],
      ["activity", "now working on brain2"],
      ["intake", "we all smoked a cig a lil bit ago"],
      ["food", "i had a snack (few bites of mac salad) and a beer (stella)"],
    ])
    expect(plan.dropped).toEqual([expect.objectContaining({ reader: "intake", lostTo: "food" })])
  })

  it("reads who, where, what was going on, the force, and the yearning", () => {
    const { context, patterns } = planFanout(TOLD)!
    expect(context.people).toEqual(["Ada", "Carl"])
    expect(context.places).toEqual(["bedroom"])
    expect(context.doing).toEqual([
      { what: "hanging out with Ada and Carl", when: "before" },
      { what: "scrolling", when: "before" },
      { what: "working on brain2", when: "now" },
    ])
    expect(context.force).toBe(3)
    expect(patterns.map((p) => p.pattern)).toContain("yearning")
  })

  it("readers with different homes both keep a clause: no merge needed", () => {
    // A spend and the meal it bought: money and intake are different homes.
    const plan = planFanout("spent $14 on lunch and had a burrito and chips, also need to call Carl about the lease tonight")!
    expect(plan.parts.map((p) => p.aspect)).toEqual(expect.arrayContaining(["money", "food", "todo"]))
  })
})

describe("BIM chat: a gathered line answers, files, and keeps the picture", () => {
  beforeEach(() => {
    resetAllStores()
    useBimChatStore.setState({ lines: [], busy: false })
    useThoughtPatternStore.setState({ observations: [] })
    useDayLogStore.setState({ amendments: [] })
  })

  it("answers the wish first, files each part, and puts patterns and one Day Log row away", async () => {
    const line = await sendToBim(TOLD, new Date(2026, 11, 3, 18, 55), { llm: false })
    const lines = line.text.split("\n")
    expect(lines[0]).toBe("You really want to go get ice cream from ans with Ada and Carl. Kept as a plan, so I can ask later whether it happened.")
    expect(lines[1]).toBe("That had 5 things in it, so each went its own way:")
    expect(line.text).toContain("• Kept:")
    expect(line.text).toContain("Context: with Ada and Carl · in the bedroom")
    expect(line.text).toContain("Thought pattern: Yearning (proposed).")
    expect(useThoughtPatternStore.getState().observations.map((o) => [o.pattern, o.source])).toContainEqual(["yearning", "bim-fanout"])
    const row = useDayLogStore.getState().amendments[0]!
    expect(row.date).toBe("2026-12-03")
    expect(row.kind).toBe("note")
    expect(row.text).toMatch(/^BIM fan-out read at 18:55: with Ada and Carl · in the bedroom · had been hanging out with Ada and Carl and scrolling · now working on brain2 · smoked a cig/)
  })
})
