import { describe, expect, it } from "vitest"
import { parsePlan } from "@/lib/graph/question-plan"
import type { OpenLoop } from "@/lib/open-loops/loops"
import type { SelfClaim } from "@/lib/modas/claim"
import type { SourceBeat, StreamRow } from "@/lib/stream/stream"
import { TEMPLATE_PLANS } from "./compile"
import { gather, sameThing, thingWords, type QuestionWorld } from "./gather"

const NOW = new Date("2026-12-14T15:00:00")
const DAY_MS = 86_400_000
const daysAgo = (n: number) => {
  const d = new Date(NOW.getTime() - n * DAY_MS)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}
const plan = (line: string) => {
  const { plan: p, problems } = parsePlan(line)
  if (!p) throw new Error(JSON.stringify(problems))
  return p
}

function claim(id: string, over: Partial<SelfClaim>): SelfClaim {
  return {
    id,
    title: over.text ?? id,
    text: id,
    me: "material",
    sources: ["told"],
    face: "told",
    kind: "wants",
    order: "said",
    index: "",
    by: "told",
    status: "held",
    seenFirst: daysAgo(30),
    seenLast: daysAgo(5),
    standsOn: [],
    evidence: [{ relation: "supported-by", targetId: `message:bim:${id}` }] as SelfClaim["evidence"],
    corrects: [],
    ...over,
  }
}

let rowSeq = 0
function row(source: StreamRow["source"], ago: number, text: string, over: Partial<StreamRow> = {}): StreamRow {
  const id = `r${++rowSeq}`
  return { id, address: `${source}:${id}`, source, order: "said", day: daysAgo(ago), at: "", text, ...over }
}

function loop(what: string, over: Partial<OpenLoop> = {}): OpenLoop {
  return {
    id: `loop-${what}`,
    key: what,
    kind: "want",
    what,
    hedge: "plain" as OpenLoop["hedge"],
    soon: false,
    closeBy: "buy",
    mentions: [{ address: `message:bim:${what}`, at: "", day: daysAgo(20), said: `I want ${what}` }],
    days: 1,
    status: "open",
    age: 20,
    quiet: 20,
    ...over,
  }
}

const world = (over: Partial<QuestionWorld>): QuestionWorld => ({ claims: [], loops: [], rows: [], items: [], projectTypes: ["project"], personType: "person", inventoryListId: "inventory", ...over })

describe("thing words", () => {
  it("drops wanting words and numbers", () => {
    expect(thingWords("Wants a film camera, 2 times")).toEqual(thingWords("film camera"))
  })

  it("matches the same thing named two ways", () => {
    expect(sameThing("Film camera", "Wants a film camera")).toBe(true)
    expect(sameThing("Film camera", "Wants a wool scarf")).toBe(false)
    expect(sameThing("", "anything")).toBe(false)
  })
})

describe("gift", () => {
  const p = plan(TEMPLATE_PLANS.gift)
  const w = world({
    claims: [
      claim("c-camera", { text: "Wants a film camera" }),
      claim("c-scarf", { text: "Wants a wool scarf" }),
      claim("c-records", { text: "Wants a record player" }),
      claim("c-tea", { text: "Likes green tea", kind: "likes", me: "spiritual" }),
      claim("c-gone", { text: "Wants a kayak", status: "rejected" }),
      claim("c-people", { text: "Wants dinner with Ada", me: "social:Ada" }),
    ],
    items: [{ id: "i1", title: "Film camera", lists: ["inventory"] }],
    rows: [row("spend", 10, "Wool scarf", { cents: 4000 }), row("spend", 3, "Record player", { cents: 9000, machine: true })],
    loops: [loop("a tent"), loop("call the bank", { kind: "intend", closeBy: "contact" })],
  })
  const g = gather(p, w, NOW)

  it("lists wants and likes not owned or bought", () => {
    expect(g.lines.map((l) => l.claimId).filter(Boolean).sort()).toEqual(["c-records", "c-tea"])
    expect(g.lines.find((l) => l.claimId === "c-tea")?.group).toBe("You like")
    expect(g.lines.find((l) => l.claimId === "c-records")?.cites).toEqual(["message:bim:c-records"])
  })

  it("leaves out what is owned or bought, and says why", () => {
    expect(g.leftOut).toEqual([expect.stringMatching(/^Wants a film camera: owned \(Inventory, "Film camera"\)/), expect.stringMatching(/^Wants a wool scarf: bought /)])
  })

  it("never counts a machine row as a purchase", () => {
    expect(g.leftOut.join(" ")).not.toMatch(/record player/i)
  })

  it("adds buy loops, and only buy loops", () => {
    const open = g.lines.filter((l) => l.group === "Still open to buy")
    expect(open.map((l) => l.text)).toEqual([expect.stringMatching(/^a tent \(said .*quiet 20 days\)$/)])
  })

  it("says what it looked at, numbers the lines, and the Me's it leans on", () => {
    expect(g.looked).toEqual(["4 wants and likes claims on your money, things, values and aims", "1 item on Inventory", "1 purchase in the last 365 days", "1 open loop to buy"])
    expect(g.lines.map((l) => l.id)).toEqual(g.lines.map((_, i) => `e${i + 1}`))
    expect(g.leansOn.sort()).toEqual(["material", "spiritual"])
    expect(g.sources).toEqual(["chat", "spend"])
  })
})

describe("stale-threads", () => {
  const p = plan(TEMPLATE_PLANS["forgotten-projects"])
  const items = [
    { id: "p-shed", title: "Garden shed", type: "project" },
    { id: "p-novel", title: "Novel draft", type: "project" },
    { id: "p-once", title: "Pottery wheel", type: "project" },
    { id: "p-done", title: "Old website", type: "project", completed: true },
  ]
  const rows = [
    row("activity", 40, "worked", { itemIds: ["p-shed"] }),
    row("block", 30, "shed time", { itemIds: ["p-shed"] }),
    row("chat", 25, "need wood for the garden shed"),
    row("activity", 40, "wrote", { itemIds: ["p-novel"] }),
    row("activity", 2, "wrote", { itemIds: ["p-novel"] }),
    row("activity", 50, "threw", { itemIds: ["p-once"] }),
    row("activity", 45, "worked", { itemIds: ["p-done"] }),
    row("activity", 44, "worked", { itemIds: ["p-done"] }),
  ]
  const g = gather(p, world({ items, rows }), NOW)

  it("names projects used before and quiet since, with counts", () => {
    expect(g.lines).toHaveLength(1)
    expect(g.lines[0]).toMatchObject({ group: "Projects gone quiet, most used before first", order: "counted" })
    expect(g.lines[0]!.text).toMatch(/^Garden shed: touched 2 times until .+, none in 14 days, named in 1 line, last /)
    expect(g.lines[0]!.cites[0]).toBe("p-shed")
  })

  it("skips a project touched lately, touched once, or done", () => {
    expect(g.lines.map((l) => l.text).join(" ")).not.toMatch(/Novel|Pottery|website/)
    expect(g.looked[0]).toBe("3 open projects")
  })

  it("falls back to quiet loops said more than once when no project went quiet", () => {
    const q = gather(p, world({ loops: [loop("fix the gate", { kind: "intend", closeBy: "do", days: 3, quiet: 20 }), loop("buy tea", { days: 1 })] }), NOW)
    expect(q.lines.map((l) => [l.group, l.text.split(" (")[0]])).toEqual([["Said more than once, quiet since", "fix the gate"]])
  })
})

describe("falling-contact", () => {
  const p = plan(TEMPLATE_PLANS["neglected-people"])
  const texts = [100, 90, 80, 70].map((d) => row("text", d, "hey", { with: "Carl Jung" }))
  const items = [{ id: "pp-carl", title: "Carl Jung", type: "person" }, { id: "pp-ada", title: "Ada Lovelace", type: "person" }]
  const steady = [100, 90, 40, 20].map((d) => row("text", d, "hi", { with: "Ada" }))

  it("names a person whose contact fell and went quiet", () => {
    const g = gather(p, world({ items, rows: [...texts, ...steady] }), NOW)
    expect(g.lines.map((l) => l.text)).toEqual([expect.stringMatching(/^Carl Jung: 4 in the first 60 days, 0 in the last 60; last /)])
    expect(g.leansOn).toEqual(["social:Carl Jung"])
    expect(g.lines[0]!.cites[0]).toBe("pp-carl")
  })

  it("adds what you said about them", () => {
    const g = gather(p, world({ items, rows: texts, claims: [claim("c-carl", { me: "social:Carl Jung", kind: "relation", text: "Long talks with Carl about dreams" })] }), NOW)
    expect(g.lines.map((l) => l.group)).toEqual(["Contact fell", "What you said about them"])
  })

  it("says nothing of a drop when texts were off most recent days (law 12)", () => {
    const beats: SourceBeat[] = Array.from({ length: 60 }, (_, i) => ({ source: "text", day: daysAgo(i), rows: 0, usual: 3, state: i < 10 ? "on" : "off" }))
    const g = gather(p, world({ items, rows: texts, beats }), NOW)
    expect(g.lines).toEqual([])
    expect(g.notCovered).toEqual(["Texts were on for 10 of the last 60 days, so a drop in contact there is not counted."])
  })
})

describe("lived-vs-told", () => {
  const p = plan(TEMPLATE_PLANS["lived-values"])
  const w = world({
    claims: [claim("c-out", { kind: "values", me: "spiritual", text: "Outdoors" }), claim("c-music", { kind: "values", me: "spiritual", text: "Learning piano" })],
    rows: [
      row("block", 3, "Outdoors", { startMin: 600, endMin: 720 }),
      row("block", 4, "Outdoors", { startMin: 600, endMin: 660 }),
      row("block", 5, "Email", { startMin: 540, endMin: 570 }),
      row("spend", 6, "Books", { cents: 2500, kind: "books" }),
    ],
  })
  const g = gather(p, w, NOW)

  it("counts time and money from the rows", () => {
    expect(g.lines.filter((l) => l.order === "counted").map((l) => l.text)).toEqual(["Outdoors: 3 hours", "Email: 30 minutes", "books: $25"])
  })

  it("reads told against lived, marked inferred", () => {
    const told = g.lines.filter((l) => l.group === "Told against lived")
    expect(told.every((l) => l.order === "inferred")).toBe(true)
    expect(told.map((l) => l.text)).toEqual(["Outdoors: told, and in what you do (Outdoors)", "Learning piano: told, and not among where time or money went most"])
    expect(told[0]!.claimId).toBe("c-out")
  })
})

describe("list and plan filters", () => {
  const claims = [
    claim("c-a", { me: "material", face: "told", kind: "likes", text: "Likes the merch table" }),
    claim("c-b", { me: "social:Ada", face: "shown", kind: "relation", text: "Writes to Ada weekly" }),
    claim("c-c", { me: "material", face: "told", kind: "likes", text: "Likes rain", until: daysAgo(1) }),
    claim("c-d", { me: "material", face: "told", kind: "likes", text: "Likes merch", correction: "wrong" }),
  ]

  it("reads every holding claim with no filters, skipping closed ones and corrections", () => {
    const g = gather(plan("predictor=list"), world({ claims }), NOW)
    expect(g.lines.map((l) => l.claimId)).toEqual(expect.arrayContaining(["c-a", "c-b"]))
    expect(g.lines).toHaveLength(2)
    expect(g.leansOn.sort()).toEqual(["material", "social:Ada"])
  })

  it("filters by Me, social circle, face and kind", () => {
    expect(gather(plan("me=social:ada predictor=list"), world({ claims }), NOW).lines.map((l) => l.claimId)).toEqual(["c-b"])
    expect(gather(plan("me=social predictor=list"), world({ claims }), NOW).lines.map((l) => l.claimId)).toEqual(["c-b"])
    expect(gather(plan("face=told kind=likes predictor=list"), world({ claims }), NOW).lines.map((l) => l.claimId)).toEqual(["c-a"])
    expect(gather(plan("kind=none predictor=list"), world({ claims }), NOW).lines).toEqual([])
  })

  it("narrows by about=", () => {
    expect(gather(plan("predictor=list about=merch table"), world({ claims }), NOW).lines.map((l) => l.claimId)).toEqual(["c-a"])
  })

  it("an empty world still says what it looked at", () => {
    const g = gather(plan("threads=loops predictor=list"), world({}), NOW)
    expect(g.lines).toEqual([])
    expect(g.looked).toEqual(["0 matching claims", "0 open loops"])
  })

  it("leaves out soon loops and loops of another close-by", () => {
    const loops = [loop("a lamp"), loop("tonight's soup", { soon: true }), loop("Ada back", { kind: "promise", closeBy: "contact" }), loop("old thing", { status: "closed" })]
    expect(gather(plan("kind=none threads=loops:buy predictor=list"), world({ loops }), NOW).lines.map((l) => l.text.split(" (")[0])).toEqual(["a lamp"])
    expect(gather(plan("kind=none threads=loops predictor=list"), world({ loops }), NOW).lines).toHaveLength(2)
  })
})
