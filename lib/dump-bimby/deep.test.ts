import { beforeEach, describe, expect, it } from "vitest"
import { buildEvidence } from "@/lib/report-bimby/evidence"
import type { ReportPlan } from "@/lib/report-bimby/types"
import { useReportStore } from "@/lib/report-bimby/store"
import { DEEP_CASES } from "./deep-cases"
import { runBench, totals, type BenchRow } from "./deep-bench"
import { buildDeepEffects, deepReply, whoIs, type DeepContext } from "./deep-plan"
import { checkDeep, chunks, deepSystem, looksLikeLongProse, readShares, tidyDeep, unread, type DeepItem } from "./deep-read"
import { answerDeepAsk } from "./deep-run"
import { readSplit } from "./deep-split"

const TEXT = DEEP_CASES[0]!.text
const NOW = new Date(2026, 5, 10, 15, 0)
const item = (i: Partial<DeepItem>): DeepItem => ({ kind: "thought", text: "", about: "", quote: "", sure: "said", when: "now", ...i })
const CTX: DeepContext = { tasks: [{ id: "t1", name: "Zine for the Moth Parade show" }], people: [{ name: "Marie Curie", relation: "sister" }], places: ["Home"] }

describe("which messages are read whole", () => {
  it("takes long personal prose and leaves questions, commands, timed logs and short lines", () => {
    for (const c of DEEP_CASES) expect(looksLikeLongProse(c.text)).toBe(true)
    expect(looksLikeLongProse("I feel sad today.")).toBe(false)
    expect(looksLikeLongProse(`log: ${TEXT}`)).toBe(false)
    expect(looksLikeLongProse(`8:10 woke up. 9:15 dishes. ${TEXT}`)).toBe(false)
    expect(looksLikeLongProse("What did I do with my time last week? ".repeat(9))).toBe(false)
  })
  it("cuts between sentences and loses none", () => {
    const parts = chunks(TEXT.repeat(4), 600)
    expect(parts.every((p) => p.length <= 600)).toBe(true)
    expect(parts.join(" ").replace(/\s+/g, "")).toBe(TEXT.repeat(4).replace(/\s+/g, ""))
  })
})

describe("checks on the model's list", () => {
  const raw = (items: Partial<DeepItem>[]) => checkDeep({ items: items.map(item) }, TEXT)
  it("drops a quote that is not in the message, the prompt's own example, and the writer as a person", () => {
    expect(deepSystem()).toContain("landlord")
    const got = raw([
      { kind: "plan", text: "book a flight", quote: "I should book a flight" },
      { kind: "person", about: "upstairs", text: "wants the rent early, not for the first time", quote: "the people upstairs can hear everything" },
      { kind: "person", about: "me", text: "is harsh", quote: "being kind of harsh" },
    ])
    expect(got.items).toEqual([])
    expect(got.dropped).toHaveLength(3)
  })
  it("calls it implied when the words were not said", () => {
    expect(raw([{ kind: "thought", text: "privacy matters greatly", quote: "they only got bits of it anyway" }]).items[0]!.sure).toBe("implied")
  })
  it("adds a feeling named outright, infers home from thin walls, and drops the split read as a person", () => {
    const { items } = tidyDeep([item({ kind: "person", about: "work", text: "is 70% wedding slideshow", quote: "right now is 70% wedding slideshow" })], TEXT)
    expect(items.filter((i) => i.kind === "feeling").map((i) => i.text).sort()).toEqual(["regret", "shame", "stress"])
    expect(items.find((i) => i.kind === "place")).toMatchObject({ text: "home", sure: "implied" })
    expect(items.some((i) => i.kind === "person")).toBe(false)
  })
  it("keeps one of proud and pride", () => {
    expect(tidyDeep([item({ kind: "feeling", text: "proud", quote: "so proud of myself" })], "I am so proud of myself.").items).toHaveLength(1)
  })
  it("keeps a meal once, and what they are doing is not a plan", () => {
    const text = "I'm on the couch pretending to work. Had two coffees and half a bagel. Need to pick up the dry cleaning before six."
    const { items } = tidyDeep([
      item({ kind: "plan", text: "pretend to work", quote: "I'm on the couch pretending to work" }),
      item({ kind: "happened", text: "I had two coffees and half a bagel", quote: "Had two coffees and half a bagel" }),
      item({ kind: "drink", text: "two coffees", quote: "two coffees" }),
      item({ kind: "food", text: "half a bagel", quote: "half a bagel" }),
      item({ kind: "plan", text: "pick up the dry cleaning", quote: "Need to pick up the dry cleaning before six" }),
    ], text)
    expect(items.filter((i) => i.kind !== "place").map((i) => i.kind)).toEqual(["doing", "drink", "food", "plan"])
  })
  it("does not read a denied feeling, or another person's", () => {
    expect(tidyDeep([], "I am not stressed about it. Carl is sad.").items).toEqual([])
  })
})

describe("the split of time", () => {
  const at = (h: number, m = 0) => h * 60 + m
  const entry = (pen: string, a: number, b: number) => ({ date: "2026-06-10", scope: "screentime", pen, startMin: a, endMin: b, text: "" })
  const ev = buildEvidence({ visits: null, entries: [entry("Slideshow Maker", at(12), at(14, 10)), entry("Podcast Studio", at(14, 10), at(14, 50))] as never, texts: null, files: null, feed: [], logs: [], items: [] })
  it("reads the parts", () => {
    expect(readShares(TEXT).map((s) => [s.percent, s.what])).toEqual([[70, "wedding slideshow"], [25, "podcast edit"], [5, "thinking about the zine for the Moth Parade show"]])
    expect(readShares("The battery is at 80%.")).toEqual([])
  })
  it("uses real times where the computer saw it, and none for a sliver", () => {
    const got = readSplit(readShares(TEXT), ev, [], NOW.getTime())
    expect(got.parts.map((p) => p.minutes)).toEqual([130, 40, 0])
    expect(got.parts[2]!.guess).toBeUndefined()
  })
  it("asks when the computer saw nothing like it", () => {
    const shares = readShares("Right now it is 60% wedding slideshow, 40% letter to Ada")
    const split = readSplit(shares, ev, [], NOW.getTime())
    const effects = buildDeepEffects("", [], shares, split, CTX, NOW)
    expect(effects.find((e) => e.kind === "timeblock" && !e.ask)!.fields.find((f) => f.key === "start")!.value).toBe("2026-06-10T12:00")
    expect(effects.find((e) => e.kind === "timeblock" && e.ask)!.ask).toMatch(/^When were you on letter to Ada\?/)
  })
  it("proposes no block with no activity to go on", () => {
    const shares = readShares(TEXT)
    expect(buildDeepEffects("", [], shares, readSplit(shares, null, [], NOW.getTime()), CTX, NOW).map((e) => e.kind)).toEqual(["line"])
  })
})

describe("the card", () => {
  const items = [
    item({ kind: "feeling", text: "shame", about: "the call", quote: "Felt a rush of shame" }),
    item({ kind: "place", text: "home", quote: "through my ceiling", sure: "implied" }),
    item({ kind: "person", about: "my sister", text: "was on the phone, upset", quote: "crying on the phone with my sister" }),
    item({ kind: "plan", text: "call about the zine", quote: "should have a call tonight", when: "future" }),
  ]
  const effects = buildDeepEffects(TEXT, items, [], null, CTX, NOW)
  it("files each thing where it belongs", () => {
    expect(effects.find((e) => e.title.startsWith("Shame"))!.fields[0]!.value).toBe("note: mood: shame (about the call) at 15:00")
    expect(effects.find((e) => e.kind === "person-note")!.title).toMatch(/^Marie Curie:/)
    expect(effects.find((e) => e.ask)).toMatchObject({ ask: "Are you at home?", fields: [{ value: "at: Home" }] })
  })
  it("keeps the sentences nothing rests on", () => {
    expect(unread("I like tea a lot today. Carl painted the garage door green.", [item({ quote: "I like tea a lot today" })])).toEqual(["Carl painted the garage door green."])
  })
  it("does not guess between two people", () => {
    expect(whoIs("my friend", [{ name: "Ada", relation: "friend" }, { name: "Carl", relation: "friend" }]).known).toBe(false)
  })
  const plan = { effects: effects.map((e, i) => ({ ...e, id: `e${i}`, status: "pending" as const })) }
  it("says less on log and asks more on chat", () => {
    const say = (d: "log" | "balanced" | "chat") => deepReply(items, readShares(TEXT), null, plan, d)
    expect(say("log")).not.toContain("?")
    expect(say("balanced").match(/\?/g)).toHaveLength(1)
    expect(say("log").length).toBeLessThan(say("balanced").length)
    expect(say("chat").length).toBeGreaterThan(say("balanced").length)
  })
})

describe("a bare yes or no", () => {
  const put = () => useReportStore.getState().put({ id: "p", text: "", at: NOW.toISOString(), trace: [], effects: [{ id: "a", kind: "line", title: "At home", reasoning: [], evidence: [], fields: [], status: "pending", ask: "Are you at home?" }] } as ReportPlan)
  beforeEach(() => useReportStore.setState({ plans: {}, order: [] }))
  it("answers the question BIM ended on, and nothing else", async () => {
    put()
    expect(await answerDeepAsk("no", { text: "Something else.", reportId: "p" })).toBeNull()
    expect(await answerDeepAsk("no thanks, later", { text: "Are you at home?", reportId: "p" })).toBeNull()
    expect((await answerDeepAsk("no", { text: "Hm. Are you at home?", reportId: "p" }))!.text).toBe("Left out.")
    expect(useReportStore.getState().plans.p!.effects[0]!.status).toBe("rejected")
  })
})

describe("the model bench", () => {
  it("scores a good reader over a broken one and says why it failed", async () => {
    const rows: BenchRow[] = []
    const good = { items: [item({ kind: "feeling", text: "shame", quote: "Felt a rush of shame" })] }
    await runBench(["groq/good", "cerebras/bad"], [DEEP_CASES[0]!], (r) => rows.push(r), new AbortController().signal, (m) => async () => {
      if (m.endsWith("bad")) throw new Error("free limit reached")
      return good
    })
    const [first, last] = totals(rows)
    expect(first).toMatchObject({ model: "groq/good", failed: 0 })
    expect(first!.found).toBeGreaterThan(1)
    expect(last).toMatchObject({ model: "cerebras/bad", failed: 1, found: 0 })
    expect(rows.find((r) => r.error)!.error).toContain("free limit")
  })
})
