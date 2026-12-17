import { describe, expect, it } from "vitest"
import { FIXTURE_LINES } from "@/lib/bim-scorecard/fixture"
import { S1_FIXTURE_LINES } from "@/lib/bim-scorecard/fixture-s1"
import type { LabelledLine } from "@/lib/bim-scorecard/score"
import { countRows, dayFolds, dedupe, orderFromCards, rowsOf, splitLastDays, weightOf, withOrder, type CardFile, type GateRow } from "./data"
import { featuresOf, wordsOf } from "./features"
import { explain, predict, train } from "./model"
import { rightFor, scoreSplit, sweep, tally } from "./score"
import { LANE_KINDS, laneAllowed, withKindPrefix } from "./lane-kinds"
import { judgeTwoLevel, scoreTwoLevelSplit, tallyTwoLevel } from "./two-level-score"
import { twoLevelPlan } from "./two-level"
import { CHAT_LANES } from "@/lib/ingest/bim-lanes"

const names = (text: string, ctx = {}) => featuresOf(text, ctx).map(([n]) => n)

const line = (text: string, expectedLane: string, ts = "", expectedChatLane?: string): LabelledLine =>
  ({ text, ts, source: "test", expectedLane, expectedAction: "", labelConfidence: 1, ...(expectedChatLane ? { expectedChatLane } : {}) }) as LabelledLine

/** Day `d` of November 2026, noon Pacific. */
const nov = (d: number) => new Date(Date.UTC(2026, 10, d, 20)).toISOString()

describe("features", () => {
  it("folds links and numbers into one token each", () => {
    expect(wordsOf("Saw https://example.com/a?b=1 at 3:45 with Ada")).toEqual(["saw", "zzurl", "at", "zznum", "with", "ada"])
  })

  it("reads shape: a question, money, a clock, a header, a bare link", () => {
    expect(names("what time is Carl coming?")).toEqual(expect.arrayContaining(["s:ends-?", "s:question-lead", "^:what"]))
    expect(names("spent $12 on lunch with Marilyn")).toContain("s:money")
    expect(names("walking since 4:40")).toContain("s:clock")
    expect(names("grocery list: maple syrup")).toContain("s:header")
    expect(names("https://example.com/x")).toContain("s:bare-link")
    expect(names("https://example.com/x")).not.toContain("s:header")
  })

  it("shares a prefix between short and long spellings", () => {
    expect(names("groceries")).toContain("p:groc")
  })

  it("adds the hour and the order's lane only when given", () => {
    expect(names("hi")).not.toContain("h:morning")
    expect(names("hi", { hour: 9 })).toContain("h:morning")
    expect(names("hi", { orderLane: "hello" })).toContain("o:hello")
  })

  it("never repeats a feature", () => {
    const n = names("need need need to call Ada")
    expect(new Set(n).size).toBe(n.length)
  })
})

const TOY: [string, string][] = [
  ["add oat milk to grocery list", "shopping"],
  ["grocery list: maple syrup", "shopping"],
  ["add cinnamon to the grocery list", "shopping"],
  ["need more coffee filters on grocery", "shopping"],
  ["what time is Carl coming over?", "ask"],
  ["when did I last see Ada?", "ask"],
  ["how many walks this week?", "ask"],
  ["what did Marilyn say yesterday?", "ask"],
  ["need to call the bank", "todo"],
  ["need to book train tickets", "todo"],
  ["need to renew passport", "todo"],
  ["to do: plant the basil", "todo"],
  ["feeling tired", "mood"],
]

const toyExamples = () => TOY.map(([text, label]) => ({ features: featuresOf(text), label, weight: 1 }))

describe("model", () => {
  it("learns lanes from a few lines and picks them for new wording", () => {
    const m = train(toyExamples())
    expect(predict(m, featuresOf("add tahini to grocery list"))[0].lane).toBe("shopping")
    expect(predict(m, featuresOf("when is Ada's birthday?"))[0].lane).toBe("ask")
    expect(predict(m, featuresOf("need to email the landlord"))[0].lane).toBe("todo")
  })

  it("leaves out a lane seen fewer than minSeen times", () => {
    const m = train(toyExamples(), { minSeen: 3 })
    expect(m.lanes).not.toContain("mood")
    expect(m.seen.shopping).toBe(4)
  })

  it("gives the same weights for the same rows", () => {
    const a = train(toyExamples(), { dim: 1 << 10 })
    const b = train(toyExamples(), { dim: 1 << 10 })
    expect(Array.from(a.weights)).toEqual(Array.from(b.weights))
  })

  it("probabilities sum to one, best first", () => {
    const top = predict(train(toyExamples()), featuresOf("anything at all"))
    expect(top.reduce((s, x) => s + x.p, 0)).toBeCloseTo(1, 5)
    expect(top[0].p).toBeGreaterThanOrEqual(top[top.length - 1].p)
  })

  it("explains a pick with the features that pushed it", () => {
    const m = train(toyExamples())
    const why = explain(m, featuresOf("add tahini to grocery list"), "shopping").map((f) => f.name)
    expect(why.some((n) => n.includes("grocery"))).toBe(true)
  })
})

describe("data", () => {
  it("builds one row per committed fixture line, chat lanes kept", () => {
    const rows = dedupe([...rowsOf(FIXTURE_LINES, "fixture"), ...rowsOf(S1_FIXTURE_LINES, "fixture-s1")])
    const keys = new Set([...FIXTURE_LINES, ...S1_FIXTURE_LINES].map((l) => l.text.toLowerCase().replace(/\s+/g, " ").trim().replace(/[\s?.!]+$/, "")))
    const c = countRows(rows)
    expect(c.rows).toBe(keys.size)
    expect(c.withChatLane).toBe(new Set(S1_FIXTURE_LINES.map((l) => l.text.toLowerCase())).size)
    expect(c.byChatLane.kitchen).toBeGreaterThan(0)
  })

  it("dedupe keeps the row with a chat lane, then the newer one", () => {
    const rows = dedupe([
      ...rowsOf([line("add miso to grocery list", "shopping", nov(1))], "a"),
      ...rowsOf([line("Add miso to grocery list.", "list", nov(2), "kitchen")], "b"),
      ...rowsOf([line("add miso to grocery list", "todo", nov(9))], "c"),
    ])
    expect(rows).toHaveLength(1)
    expect(rows[0].chatLane).toBe("kitchen")
  })

  it("halves a label's weight every half-life", () => {
    const [r] = rowsOf([line("starting dishes", "track", nov(1))], "t")
    expect(weightOf(r, "2026-11-01")).toBeCloseTo(1)
    expect(weightOf(r, "2027-01-01", 61)).toBeCloseTo(0.5, 2)
    expect(weightOf({ ...r, day: undefined }, "2027-01-01")).toBe(1)
  })

  it("splits by whole days, and undated lines always train", () => {
    const rows = rowsOf([...Array.from({ length: 10 }, (_, i) => line(`line ${i}`, "log", nov(i + 1))), line("undated", "log")], "t")
    const s = splitLastDays(rows, 0.2)
    expect(s.testDays).toEqual(["2026-11-09", "2026-11-10"])
    expect(s.test).toHaveLength(2)
    expect(s.train.map((r) => r.text)).toContain("undated")
    const folds = dayFolds(rows, 5)
    expect(folds.flatMap((f) => f.test)).toHaveLength(10)
    for (const f of folds) for (const t of f.test) expect(f.train).not.toContain(t)
  })

  it("takes today's order from the newest code card", () => {
    const card = (name: string, at: string, observed: string): CardFile => ({ name, at, source: "s.jsonl · vault", variant: "code", rows: [{ text: "hi", expected: "chat", observed, laneRight: observed === "chat" }] })
    const order = orderFromCards([card("old", "2026-11-01", "log"), card("new", "2026-12-01", "chat"), { ...card("llm", "2026-12-02", "ask"), variant: "llm" }])
    expect(order.get("hi")).toMatchObject({ lane: "chat", laneRight: true, card: "new" })
  })
})

describe("score", () => {
  it("grades coarse lanes with the scorecard's near lanes, chat lanes exactly", () => {
    expect(rightFor("lane", "shopping", "list")).toBe(true)
    expect(rightFor("lane", "shopping", "todo")).toBe(false)
    expect(rightFor("chatLane", "kitchen", "grammar")).toBe(false)
  })

  it("the mixed rule falls back to the order when the gate is unsure", () => {
    const train: GateRow[] = rowsOf(TOY.map(([t, l], i) => line(t, l, nov(1 + (i % 5)))), "t")
    const test: GateRow[] = withOrder(rowsOf([line("add tahini to grocery list", "shopping", nov(20)), line("zebra quartz", "mood", nov(20))], "t"), new Map([
      ["add tahini to grocery list", { lane: "todo", laneRight: false, card: "c" }],
      ["zebra quartz", { lane: "mood", laneRight: true, card: "c" }],
    ]))
    const results = scoreSplit({ train, test, testDays: ["2026-11-20"] }, { target: "lane", take: 0.5, gap: 0.1 })
    const t = tally(results)
    expect(t.n).toBe(2)
    expect(t.order).toBe(1)
    // The grocery line: the gate is sure and right. The odd line: unsure, so the order keeps its right answer.
    expect(t.mixed).toBe(2)
    const s = sweep(results, "lane")
    expect(s[0].acted).toBe(2)
    expect(s[s.length - 1].acted).toBe(0)
    expect(s[s.length - 1].right).toBe(1)
  })
})

describe("two levels", () => {
  it("maps every chat lane, and the ladder is never skipped", () => {
    for (const lane of CHAT_LANES) expect(LANE_KINDS[lane.id]).toBeDefined()
    expect(laneAllowed("ladder", "todo")).toBe(true)
  })

  it("offers a lane only for its kinds and their near kinds", () => {
    expect(laneAllowed("kitchen", "shopping")).toBe(true)
    expect(laneAllowed("kitchen", "track")).toBe(false)
    // A Brain2 idea kept on To Do is near enough, so `keep` stays in for `meta`.
    expect(laneAllowed("keep", "meta")).toBe(true)
    expect(laneAllowed("brain2-idea", "todo")).toBe(false)
  })

  it("adds a kind's prefix, never on a line that has a header", () => {
    expect(withKindPrefix("let blocks overlap", "meta")).toBe("brain2: let blocks overlap")
    expect(withKindPrefix("grocery list: maple syrup", "shopping")).toBe("grocery list: maple syrup")
    expect(withKindPrefix("starting dishes", "track")).toBe("starting dishes")
  })

  it("narrows only when sure, and changes nothing in order mode", () => {
    const m = train(toyExamples())
    const sure = twoLevelPlan(m, "add tahini to grocery list", 18, "prefix", 0.5, 0.1)
    expect(sure.pick).toMatchObject({ kind: "shopping", acted: true })
    expect(sure.text).toBe("groc: add tahini to grocery list")
    expect(sure.allow?.("kitchen")).toBe(true)
    expect(sure.allow?.("food")).toBe(false)
    expect(twoLevelPlan(m, "add tahini to grocery list", 18, "filter", 0.5, 0.1).text).toBe("add tahini to grocery list")
    expect(twoLevelPlan(m, "add tahini to grocery list", 18, "order", 0.5, 0.1).allow).toBeNull()
    const unsure = twoLevelPlan(m, "zebra quartz", 18, "prefix", 0.99, 0.5)
    expect(unsure.pick.acted).toBe(false)
    expect(unsure.allow).toBeNull()
  })

  it("keeps a sure line's winning lane, and leaves an unsure line on the order", () => {
    const train: GateRow[] = rowsOf(TOY.map(([t, l], i) => line(t, l, nov(1 + (i % 5)))), "t")
    const test: GateRow[] = withOrder(
      rowsOf([line("add tahini to grocery list", "shopping", nov(20), "kitchen"), line("zebra quartz", "mood", nov(20), "food")], "t"),
      new Map([
        ["add tahini to grocery list", { lane: "shopping", laneRight: true, chatLane: "kitchen", chatLaneRight: true, card: "c" }],
        ["zebra quartz", { lane: "mood", laneRight: true, chatLane: "resistance", chatLaneRight: true, card: "c" }],
      ]),
    )
    const results = scoreTwoLevelSplit({ train, test, testDays: ["2026-11-20"] }, { take: 0.5, gap: 0.1 })
    const grocery = results.find((r) => r.row.chatLane === "kitchen")!
    expect(grocery.acted).toBe(true)
    expect(grocery.kept).toBe(true)
    expect(grocery.laneRight).toBe(true)
    expect(grocery.chatRight).toBe(true)
    const odd = results.find((r) => r.row.chatLane === "food")!
    expect(odd.acted).toBe(false)
    expect(odd.chatRight).toBe(true)
  })

  it("counts a hidden labelled lane as a chat miss, and leaves a still-offered label open", () => {
    const order = { lane: "shopping", laneRight: true, chatLane: "food", chatLaneRight: true, card: "c" }
    const row = (chat: string): GateRow => ({ text: "x", key: chat, lane: "shopping", chatLane: chat, confidence: 1, source: "t", order })
    const pick = { kind: "shopping", p: 0.9, lead: 0.5, acted: true }
    const open = judgeTwoLevel(row("kitchen"), pick)
    expect(open.kept).toBe(false)
    expect(open.open).toBe(true)
    expect(open.chatRight).toBeUndefined()
    const hidden = judgeTwoLevel(row("food"), pick)
    expect(hidden.hidden).toBe(true)
    expect(hidden.chatRight).toBe(false)
    const t = tallyTwoLevel([open, hidden])
    expect(t.chatN).toBe(1)
    expect(t.chatOrder).toBe(1)
    expect(t.chatRight).toBe(0)
    expect(t.laneN).toBe(0)
    expect(t.open).toBe(1)
  })
})
