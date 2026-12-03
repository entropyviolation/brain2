import { beforeEach, describe, expect, it } from "vitest"
import { finishFollow, isEmptyReading, unplannedList } from "@/lib/follow-through/run"
import { readPieces } from "@/lib/follow-through/read"
import { followLedger, useFollowStore } from "@/lib/follow-through/store"
import { nextQuestion } from "@/lib/follow-through/ask"
import { emptyLedger, type Action } from "@/lib/follow-through/types"
import { commaItems, dedupeFiled, filingsFromModel } from "./llm"
import { pieces, planFrom, ruleFilings } from "./parse"
import { tryStream } from "./run"

// 2026-12-01: qwen2.5:14b gave this line back as four identical shopping filings.
const GROCERY = "add to grocery list: miso, eggs, garlic (bulbs), meat to slow cook"
const NOW = new Date(2026, 11, 1, 12, 0)
const { pieces: ps } = pieces(GROCERY, NOW)

describe("repeated model filings", () => {
  it("reads the comma items, keeping a comma inside brackets", () => {
    expect(commaItems(GROCERY)).toEqual(["miso", "eggs", "garlic (bulbs)", "meat to slow cook"])
    expect(commaItems("add to inbox: a, b and c, and d")).toEqual(["a", "b and c", "d"])
  })

  it("splits the line on its commas when the model repeats it once per item", () => {
    const whole = { route: "shopping", payload: "miso, eggs, garlic (bulbs), meat to slow cook", time: "", source: GROCERY }
    const { filed, repeats } = filingsFromModel({ filings: [whole, whole, { ...whole, payload: "Miso, eggs, garlic bulbs, meat to slow cook." }, whole] }, ps)
    expect(filed.map((f) => f.filing.line)).toEqual(["shopping: miso", "shopping: eggs", "shopping: garlic (bulbs)", "shopping: meat to slow cook"])
    expect(repeats[0]).toMatch(/split/)
    const plan = planFrom(GROCERY, NOW, filed.map((f) => f.filing), [])
    expect(plan.effects.map((e) => e.title)).toEqual(["Shopping list: miso", "Shopping list: eggs", "Shopping list: garlic (bulbs)", "Shopping list: meat to slow cook"])
  })

  it("drops a repeat when the copies do not match the items one to one", () => {
    const whole = { route: "shopping", payload: "miso, eggs, garlic (bulbs), meat to slow cook", time: "", source: GROCERY }
    const { filed, repeats } = filingsFromModel({ filings: [whole, whole] }, ps)
    expect(filed.map((f) => f.filing.line)).toEqual(["shopping: miso, eggs, garlic (bulbs), meat to slow cook"])
    expect(repeats[0]).toMatch(/Dropped 1 repeat/)
  })

  it("keeps distinct items, and names each in its title", () => {
    const { filed, repeats } = filingsFromModel({ filings: ["miso", "eggs"].map((payload) => ({ route: "shopping", payload, time: "", source: GROCERY })) }, ps)
    expect(repeats).toEqual([])
    expect(filed.map((f) => f.filing.item)).toEqual(["miso", "eggs"])
  })

  it("leaves a piece with one filing as it was", () => {
    const rules = ruleFilings(ps)
    expect(dedupeFiled(rules).filed).toEqual(rules)
  })
})

/** Earlier today: a to-do, then "ended up … instead", so the step is displaced and unconfirmed. */
function seedDisplacedStep() {
  useFollowStore.setState(emptyLedger())
  const at = new Date(2026, 11, 1, 9, 0)
  const r = readPieces(
    [
      { text: "add to to do list - help Carl with some paperwork for his lease ASAP", route: "todo", hhmm: "09:00", payload: "help Carl with some paperwork for his lease ASAP" },
      { text: "didn't get to it, ended up scrolling", route: "note", hhmm: "10:00" },
    ],
    at,
    "stream",
  )
  useFollowStore.getState().take(r, at)
}

describe("follow-through on a line with no plan, action or feeling", () => {
  beforeEach(seedDisplacedStep)

  it("reads nothing for the ledger from a grocery line", () => {
    const filed = ruleFilings(ps)
    expect(isEmptyReading(readPieces([{ text: GROCERY, route: filed[0]!.filing.route, hhmm: "12:00" }], NOW, "stream"))).toBe(true)
  })

  it("proposes no links and asks no displacement question", () => {
    // Without the gate this ledger asks "What pulled you away …?".
    expect(nextQuestion(followLedger(), NOW)?.kind).toBe("away")
    const out = finishFollow("stream_x", ps, ruleFilings(ps), NOW, null)
    expect(out.effects).toEqual([])
    expect(out.question).toBeNull()
    expect(out.trace[0]).toMatch(/no plan, action or feeling/)
  })

  it("keeps the chat reply free of the question", async () => {
    const reply = await tryStream(GROCERY, NOW, { llm: false })
    expect(reply?.text).not.toMatch(/pulled you away/)
    expect(reply?.choices).toBeUndefined()
  })

  it("still reads a line that has an action", () => {
    const text = "add to inbox: call the bank\n11:00 - 11:40 doing dishes\n11:45 ended up scrolling instead of the paperwork"
    const { pieces: more } = pieces(text, NOW)
    const out = finishFollow("stream_y", more, ruleFilings(more), NOW, null)
    expect(out.trace[0]).toMatch(/^Follow-through: \d+ plan/)
  })
})

describe("No plan predicted", () => {
  it("lists a line said three times once, at its first time", () => {
    const act = (hhmm: string): Action => ({ id: `ac_${hhmm}`, day: "2026-12-01", at: new Date(2026, 11, 1, +hhmm.slice(0, 2), +hhmm.slice(3)).toISOString(), what: "so far almost done with 1 :/", kind: "other", said: "", source: "stream", asked: [] })
    expect(unplannedList([act("10:00"), act("11:00"), act("12:00")])).toBe("so far almost done with 1 :/ at 10:00")
  })
})
