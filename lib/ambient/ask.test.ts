import { describe, expect, it } from "vitest"
import { answerHeardQuestion, parseHeardAsk, personSpans } from "./ask"
import { groupConversations } from "./conversations"
import type { HeardRow } from "./types"

// Sat Dec 5 2026, 10:00 local. "Last Saturday" is Nov 28.
const NOW = new Date(2026, 11, 5, 10, 0)
const at = (d: number, h: number, m: number) => new Date(2026, 10, d, h, m).getTime()
const people = [{ id: "p1", title: "Ada Lovelace", names: ["Ada Lovelace", "Ada"] }]

const speech = (id: string, ms: number, text: string, voice: "me" | "other" | "unknown" = "me"): HeardRow => ({ kind: "speech", id, at: ms, end: ms + 20_000, text, voice })

describe("parseHeardAsk", () => {
  it("reads a talk with a person on a named day", () => {
    const ask = parseHeardAsk("what did i talk about with ada last saturday", NOW, people)
    expect(ask?.kind).toBe("talk")
    if (ask?.kind !== "talk") return
    expect(ask.who?.name).toBe("Ada Lovelace")
    expect(new Date(ask.from).getDate()).toBe(28)
    expect(ask.to - ask.from).toBe(86_400_000)
  })

  it("takes a name that is not in People I Know", () => {
    const ask = parseHeardAsk("What did I talk about with Marilyn yesterday?", NOW, people)
    expect(ask?.kind === "talk" && ask.who?.name).toBe("Marilyn")
  })

  it("with no day, looks back a month for that person", () => {
    const ask = parseHeardAsk("what did ada and i talk about?", NOW, people)
    expect(ask?.kind === "talk" && ask.dayNamed).toBe(false)
  })

  it("asks about songs", () => {
    expect(parseHeardAsk("what songs did I hear yesterday?", NOW)?.kind).toBe("songs")
  })

  it("leaves texts, plans and statements alone", () => {
    expect(parseHeardAsk("what did ada text me last saturday?", NOW, people)).toBeNull()
    expect(parseHeardAsk("talked to ada for an hour", NOW, people)).toBeNull()
    expect(parseHeardAsk("what should i talk about with ada tomorrow", NOW, people)).toBeNull()
    expect(parseHeardAsk("what time is it?", NOW, people)).toBeNull()
  })
})

describe("groupConversations", () => {
  it("splits on a five minute gap and reads how each talk happened", () => {
    const rows: HeardRow[] = [
      speech("a", at(28, 14, 0), "hey how was the trip"),
      speech("b", at(28, 14, 1), "it was great, we saw the museum", "other"),
      speech("c", at(28, 18, 0), "calling about dinner"),
      { kind: "call", id: "call1", at: at(28, 17, 59), end: at(28, 18, 10) },
      speech("d", at(28, 21, 0), "where did I put my keys"),
    ]
    const cs = groupConversations(rows)
    expect(cs.map((c) => c.mode)).toEqual(["in person", "phone", "you only"])
  })

  it("a Company block makes a talk in person and names who", () => {
    const cs = groupConversations([speech("a", at(28, 14, 0), "so anyway")], [{ kind: "company", name: "Ada Lovelace", from: at(28, 13, 0), to: at(28, 15, 0) }])
    expect(cs[0]!.mode).toBe("in person")
    expect(cs[0]!.with).toEqual(["Ada Lovelace"])
  })
})

describe("personSpans", () => {
  it("turns Calls and Company blocks into times", () => {
    const spans = personSpans(
      [
        { date: "2026-11-28", scopeId: "iphone-calls", penId: "iphone-call-ada", startMin: 18 * 60, endMin: 18 * 60 + 12 },
        { date: "2026-11-28", scopeId: "company", penId: "co-ada", startMin: 13 * 60, endMin: 15 * 60 },
        { date: "2026-11-28", scopeId: "activity", penId: "x", startMin: 0, endMin: 10 },
      ],
      [
        { id: "iphone-calls", pens: [{ id: "iphone-call-ada", name: "Ada Lovelace" }] },
        { id: "company", pens: [{ id: "co-ada", name: "Ada" }] },
      ],
      at(28, 0, 0),
      at(29, 0, 0),
    )
    expect(spans.map((s) => [s.kind, s.name])).toEqual([
      ["company", "Ada"],
      ["call", "Ada Lovelace"],
    ])
  })
})

describe("answerHeardQuestion", () => {
  const rows: HeardRow[] = [
    speech("a", at(28, 14, 0), "Ada, did you finish the engine notes?"),
    speech("b", at(28, 14, 1), "almost, I need one more week", "other"),
    speech("z", at(28, 20, 0), "unrelated thing to someone else", "other"),
  ]
  const deps = {
    snap: { people },
    load: async () => rows,
    spans: () => [{ kind: "call" as const, name: "Ada Lovelace", from: at(28, 18, 0), to: at(28, 18, 12) }],
  }

  it("finds the talk by name, says in person, and adds the call", async () => {
    const a = await answerHeardQuestion("what did i talk about with ada last saturday?", NOW, deps)
    expect(a?.text).toMatch(/^Sat, Nov 28, with Ada Lovelace: In person, 2:00 PM to 2:01 PM/)
    expect(a?.text).toMatch(/On the phone, 6:00 PM to 6:12 PM/)
    expect(a?.evidence).toEqual(["2:00 PM you: Ada, did you finish the engine notes?", "2:01 PM someone: almost, I need one more week"])
    expect(a?.route).toMatch(/^HEARD · code/)
  })

  it("lets a model sum up the lines", async () => {
    const a = await answerHeardQuestion("what did i talk about with ada last saturday?", NOW, {
      ...deps,
      model: async () => ({ name: "m", call: async () => ({ about: "The engine notes, which need one more week" }) }),
    })
    expect(a?.text).toMatch(/: The engine notes, which need one more week\./)
    expect(a?.route).toMatch(/HEARD · code · m/)
  })

  it("says so when the hub is away", async () => {
    const a = await answerHeardQuestion("what did i talk about with ada last saturday?", NOW, { ...deps, load: async () => null })
    expect(a?.text).toMatch(/can't reach/)
  })

  it("says when nothing was heard", async () => {
    const a = await answerHeardQuestion("what did i talk about with marilyn yesterday?", NOW, { ...deps, load: async () => [], spans: () => [] })
    expect(a?.text).toMatch(/^No talk with Marilyn found yesterday\./)
    expect(a?.text).toMatch(/was it on\?/)
  })

  it("lists songs", async () => {
    const a = await answerHeardQuestion("what songs did I hear last saturday?", NOW, {
      ...deps,
      load: async () => [{ kind: "song", id: "s", at: at(28, 21, 5), title: "Clair de Lune", artist: "Claude Debussy" }],
    })
    expect(a?.text).toBe("Sat, Nov 28: Clair de Lune by Claude Debussy (9:05 PM).")
  })
})

describe("parseHeardAsk leaves other lanes' lines alone", () => {
  it.each([
    "what does my sleep data say? a",
    "what's the hotkey to pull up bim chat in the app or like keyboard shortcut i mean",
    "what did I talk about in therapy?",
    "when did I last shower?",
    "tell me what to say to ada",
  ])("%s", (line) => {
    expect(parseHeardAsk(line, NOW, people)).toBeNull()
  })

  it.each(["what did ada say last saturday?", "what did we discuss yesterday", "what was said at dinner yesterday?", "recap my conversation with ada on monday"])("%s", (line) => {
    expect(parseHeardAsk(line, NOW, people)?.kind).toBe("talk")
  })
})
