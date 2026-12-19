import { describe, expect, it } from "vitest"
import {
  aboutFacts,
  answerFact,
  askedNote,
  matchFact,
  parseBareWhen,
  parseClock,
  parseDuration,
  factRest,
  instantsIn,
  pruneFacts,
  sameKindAhead,
  parseInstantStatement,
  parseNoteStatement,
  rememberFact,
  toYou,
  type Fact,
} from "./bim-facts"

const at = (h: number, m = 0, day = 2) => new Date(2026, 10, day, h, m)

function told(text: string, now: Date): Fact {
  const draft = parseInstantStatement(text, now)!
  return { ...draft, id: "f1", toldAt: now.getTime() }
}

describe("parseDuration / parseClock", () => {
  it("reads spans", () => {
    expect(parseDuration("2 hours")).toBe(2 * 3_600_000)
    expect(parseDuration("an hour and a half")).toBe(90 * 60_000)
    expect(parseDuration("1h 30m")).toBe(90 * 60_000)
    expect(parseDuration("soon")).toBeNull()
  })
  it("takes the next time the clock reads", () => {
    expect(parseClock("at 2:00am", at(0))?.getHours()).toBe(2)
    expect(parseClock("at 2:00am", at(3))?.getDate()).toBe(3)
    expect(parseClock("at 2", at(13))?.getHours()).toBe(14)
    expect(parseClock("nonsense", at(0))).toBeNull()
  })
})

describe("the Claude limit example", () => {
  it("answers in minutes with the clock time, then forgets it the next day", () => {
    const night = at(0)
    const f = told("Claude limit resets at 2:00am", night)
    expect(f.kind).toBe("instant")
    const asked = at(1, 5)
    expect(matchFact([f], "how long until claude limit resets?")).toBe(f)
    expect(answerFact(f, asked).text).toBe("In 55 minutes (at 2:00 am).")
    const nextDay = at(1, 5, 3)
    const a = answerFact(f, nextDay)
    expect(a.state).toBe("unknown")
    expect(a.text).toContain("I don't know")
    expect(a.text).toContain("I'll remember")
  })
  it("resolves 'in 2 hours' when told", () => {
    const f = told("Claude limit resets in 2 hours", at(0))
    expect(new Date(f.at!).getHours()).toBe(2)
    expect(answerFact(f, at(1, 5)).text).toBe("In 55 minutes (at 2:00 am).")
  })
  it("says it already happened soon after, not later", () => {
    const f = told("Claude limit resets at 2:00am", at(0))
    expect(answerFact(f, at(2, 30)).state).toBe("just-passed")
    expect(answerFact(f, at(6)).state).toBe("unknown")
  })
})

describe("matching and notes", () => {
  it("does not match an unrelated question", () => {
    const f = told("Claude limit resets at 2:00am", at(0))
    expect(matchFact([f], "when did I last shower?")).toBeNull()
    expect(matchFact([f], "how many hours of work this week?")).toBeNull()
  })
  it("ignores questions and non-times as statements", () => {
    expect(parseInstantStatement("when does the claude limit reset?", at(0))).toBeNull()
    expect(parseInstantStatement("the sale ends at some point", at(0))).toBeNull()
  })
  it("keeps a plain note", () => {
    const draft = parseNoteStatement("remember that the gate code is 4412")!
    const f: Fact = { ...draft, id: "n", toldAt: at(9).getTime() }
    expect(matchFact([f], "what is the gate code?")).toBe(f)
    expect(answerFact(f, at(9, 5)).text).toContain("4412")
  })
  it("a newer fact replaces one about the same thing", () => {
    const a = told("Claude limit resets at 2:00am", at(0))
    const b = parseInstantStatement("Claude limit resets at 7am", at(3))!
    const out = rememberFact([a], { ...b, toldAt: at(3).getTime() }, "f2")
    expect(out).toHaveLength(1)
    expect(out[0]!.id).toBe("f2")
  })
  it("reads a bare answer to 'when'", () => {
    expect(new Date(parseBareWhen("it resets at 3am", at(1))!).getHours()).toBe(3)
    expect(parseBareWhen("hello there", at(1))).toBeNull()
  })
})

describe("people coming and going are moments", () => {
  const now = new Date(2026, 10, 24, 8, 16)
  it("keeps “Carl will get home at around 2pm today” and answers how long", () => {
    const f = parseInstantStatement("Carl will get home at around 2pm today", now)
    expect(f?.at).toBe(new Date(2026, 10, 24, 14, 0).getTime())
    const fact = { ...f!, id: "x", toldAt: now.getTime() }
    const later = new Date(2026, 10, 24, 8, 19)
    expect(matchFact([fact], "how long do I have until carl gets home?")?.id).toBe("x")
    expect(answerFact(fact, later).text).toMatch(/^In 5 hours? 41 min/)
  })
})

describe("simple facts answered in code (2026-11-24: both timed out on the model)", () => {
  const now = new Date(2026, 10, 24, 8, 16)
  it("“gets back” finds “will get home”", () => {
    const fact = { ...parseInstantStatement("Carl will get home at around 2pm today", now)!, id: "x", toldAt: now.getTime() }
    expect(matchFact([fact], "how many minutes until carl gets back?")?.id).toBe("x")
    expect(matchFact([fact], "when is carl back?")?.id).toBe("x")
    expect(matchFact([fact], "when does marilyn get back?")).toBeNull()
  })

  const notes = aboutFacts([
    { id: "1", text: "my name is ada", at: now.getTime(), source: "said" },
    { id: "2", text: "Marilyn's last name is Monroe", at: now.getTime(), source: "said" },
    { id: "3", text: "I live in Brooklyn", at: now.getTime(), source: "said" },
    { id: "4", text: "Dana is my sister", at: now.getTime(), source: "learned" },
  ])
  const answer = (q: string) => {
    const hit = matchFact(notes, q)
    return hit ? toYou(hit.text!) : null
  }

  it("answers questions about you from the Coach notes, in the second person", () => {
    expect(answer("what is my name?")).toBe("Your name is Ada")
    expect(answer("whats my name")).toBe("Your name is Ada")
    expect(answer("where do I live?")).toBe("You live in Brooklyn")
    expect(answer("who is dana?")).toBe("Dana is your sister")
    expect(answer("what is my favorite color?")).toBeNull()
  })

  it("toYou turns first person around", () => {
    expect(toYou("I'm a freelance illustrator")).toBe("You're a freelance illustrator")
    expect(toYou("I hate mornings.")).toBe("You hate mornings")
  })
})

describe("an answer to BIM's \"Do you know?\" (2026-11-29)", () => {
  it("keeps your answer under the question, and a reworded question finds it", () => {
    const note = askedNote("what is the cmd for running stem sampler?", "npm run dev")!
    const fact = { ...note, id: "f1", toldAt: 0 }
    expect(matchFact([fact], "how do i run stem sampler")).toBe(fact)
    expect(matchFact([fact], "what is the cmd for running the backup")).toBeNull()
    expect(answerFact(fact, new Date(120_000)).text).toBe("You told me 2 minutes ago:\nnpm run dev")
  })
})

describe("a run-on line with a timed event", () => {
  const line = "Just had two truffles And three chicken wings from yesterday Not getting much done should be painting Ada supposed to be home in about an hour"
  it("keeps only the event's clause as the fact, and hands the rest on", () => {
    const f = parseInstantStatement(line, at(9))!
    expect(f.label).toBe("Ada supposed to be home")
    expect(factRest(line)).toBe("Just had two truffles And three chicken wings from yesterday Not getting much done should be painting")
  })
  it("keeps a short subject whole", () => {
    expect(parseInstantStatement("the Netflix trial ends at 5pm", at(9))!.label).toBe("The Netflix trial ends")
    expect(parseInstantStatement("Ada Lovelace gets home at 6", at(9))!.label).toBe("Ada Lovelace gets home")
    expect(factRest("the Netflix trial ends at 5pm")).toBe("")
  })
})

describe("moments inside a long line (2026-12-18: a review answer told two resets, neither kept)", () => {
  const now = new Date(2026, 11, 18, 14, 40)
  const line =
    "Good thing i made a 3rd account. Hit the limit on that within the first hours. Resets at around 6pm. The other account resets at 4 something (so prob like hour and a half). Cant work on the reels until then"

  it("reads a subjectless clause from the sentence before, and a bracketed span over a loose clock", () => {
    const got = instantsIn(line, now)
    expect(got.map((f) => [f.label, new Date(f.at!).getHours(), new Date(f.at!).getMinutes(), f.approx])).toEqual([
      ["Limit resets", 18, 0, true],
      ["The other account resets", 16, 10, true],
    ])
  })

  it("answers a loose moment with 'about' and asks for the exact time, the soonest of its kind first", () => {
    const facts = instantsIn(line, now).map((f, i) => ({ ...f, id: `f${i}`, toldAt: now.getTime() }))
    const hit = matchFact(facts, "when will my next limit reset")!
    expect(answerFact(hit, new Date(2026, 11, 18, 15)).text).toMatch(/^From what you said earlier, in about 3 hours \(around 6:00 pm\)\. Tell me if you have the exact time\.$/)
    expect(sameKindAhead(facts, hit, new Date(2026, 11, 18, 15)).map((f) => f.label)).toEqual(["The other account resets", "Limit resets"])
  })

  it("does not know a week later", () => {
    const facts = instantsIn(line, now).map((f, i) => ({ ...f, id: `f${i}`, toldAt: now.getTime() }))
    expect(answerFact(facts[0]!, new Date(2026, 11, 25, 15)).state).toBe("unknown")
    expect(pruneFacts(facts, new Date(2026, 11, 27))).toEqual([])
  })

  it("leaves a line with no moment alone", () => {
    expect(instantsIn("PlaylistLab is essentially ready for launch, just a few tweaks and tests needed.", now)).toEqual([])
  })
})
