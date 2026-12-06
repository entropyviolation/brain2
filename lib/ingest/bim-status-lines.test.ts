/**
 * Work updates said in one breath (2026-12-05): what is going on, wishes "if there's extra time", a thing to get from
 * someone, a step that waits on others, a step that waits on a clock. Fiction only.
 */
import { describe, expect, it } from "vitest"
import { planFanout, readAskOf, readWaitClock, readWaitThen, splitClauses } from "./bim-fanout"
import { peopleIn, readWish } from "./bim-gather"
import { readDayStream } from "./bim-grammar"
import { secretsMayAnswer } from "@/lib/secrets"
import { coverage, strongMatch } from "@/lib/notes-bimby/read"
import { cutReplyText } from "./bim-chat-correct-run"

const UPDATE =
  "im working on the posters right now and im pretty happy with the option variety for the fronts and back, just working on some options for the inside now. Not really loving what carl wrote as the caption but guess i have to roll with it. if there's extra time i want to try adding a link to the website or qr or something. and also add texture to the red border on back (currently working on the zine too btw). once the final options are done and the mockup done, all uploaded, polished for everyone to use (ada give me the studio login)? then that's functionally a wrap on the posters since marilyn had no prob with lighthouse but also i want to fix the inside of that fold and maybe add a few more things (text on the sides)"

const STATUS =
  "now finished to the point where i could reasonably stop here, wait for ada or all of them to tell me which they like best, export those. Still some things could be tested and tweaked but the inside has some solid options. More waiting for 5:30 to update the mockup site to keep stuff so i can use it for that."

describe("status-line readers", () => {
  it("keeps “guess i have to roll with it” with its sentence, and giving in is not a To Do", () => {
    expect(splitClauses("Not really loving the caption but guess i have to roll with it.")).toHaveLength(1)
    expect(readDayStream("i have to roll with it")).toBeNull()
    expect(readDayStream("i have to call the printer")?.[0]).toMatchObject({ kind: "todo", what: "call the printer" })
  })

  it("an activity ends at “right now”", () => {
    expect(readDayStream("im working on the posters right now")?.[0]).toEqual({ kind: "start", what: "posters" })
  })

  it("reads a thing to get from someone", () => {
    expect(readAskOf("ada give me the studio login)?")).toEqual({ who: "Ada", what: "studio login" })
    expect(readAskOf("pls give me a minute")).toBeNull()
    expect(readAskOf("they send me the files")).toBeNull()
  })

  it("reads a step that waits on people, and one that waits on a clock", () => {
    expect(readWaitThen("wait for ada or all of them to tell me which they like best, export those.")).toEqual({ who: "ada or all of them", until: "tell me which they like best", then: "export those" })
    expect(readWaitClock("More waiting for 5:30 to update the mockup site to keep stuff so i can use it for that.")).toEqual({ at: "5:30", what: "update the mockup site to keep stuff" })
    expect(readWaitClock("waiting for 25:00 to start")).toBeNull()
  })

  it("“i want to fix …” is a wish; “no prob with lighthouse” is not company", () => {
    expect(readWish("i want to fix the inside of that fold")?.what).toBe("fix the inside of that fold")
    expect(peopleIn("marilyn had no prob with lighthouse")).toEqual([])
    expect(peopleIn("went for a walk with Ada")).toEqual(["Ada"])
  })
})

describe("planFanout on a work update", () => {
  it("files the wishes, the login to get, and what is going on; keeps the rest as one log line", () => {
    const plan = planFanout(UPDATE)!
    const by = (a: string) => plan.parts.filter((p) => p.aspect === a).map((p) => p.send)
    expect(by("activity")).toHaveLength(1)
    expect(by("todo")).toEqual([])
    expect(by("ask")).toEqual(["todo today: get studio login from Ada"])
    expect(by("wish")).toEqual([
      "note: planned: try adding a link to the website or qr or something",
      "note: planned: add texture to the red border on back",
      "note: planned: fix the inside of that fold and maybe add a few more things (text on the sides)",
    ])
    expect(plan.rest).toContain("roll with it")
    expect(plan.rest).toContain("once the final options are done")
    expect(plan.context.people).toEqual([])
  })

  it("a status line: the wait is a To Do, the clock is a reminder, the stopping point is kept", () => {
    const plan = planFanout(STATUS)!
    expect(plan.parts.map((p) => [p.aspect, p.send])).toEqual([
      ["wait", "todo today: export those once ada or all of them tell me which they like best"],
      ["timed", "remind me at 5:30 to update the mockup site to keep stuff"],
    ])
    expect(plan.parts[1]!.via).toEqual({ lane: "remind" })
    expect(plan.rest).toBe("log: now finished to the point where i could reasonably stop here. Still some things could be tested and tweaked but the inside has some solid options")
  })
})

describe("answers that do not reach for the wrong source", () => {
  it("secrets are named only when two topic words meet one", () => {
    const q = "were there any other ideas I was going to try for these poster designs if i had time?"
    expect(secretsMayAnswer(q, ["going to the dentist"])).toBe(false)
    expect(secretsMayAnswer(q, ["poster designs for the secret show"])).toBe(true)
    expect(secretsMayAnswer("what books do I own?", ["books under the bed"])).toBe(true)
  })

  it("a note without the question's two-letter topic word does not answer it", () => {
    const q = "what are all the different aspects of the lighthouse cd design project?"
    const episodes = { title: "More ideas", text: "Episode ideas for Lighthouse: a shirt design meeting, a tour van, a different ending." }
    const cds = { title: "CD layout", text: "Lighthouse CDs: insert front, back design, inside options." }
    expect(strongMatch(q, coverage(q, episodes))).toBe(false)
    expect(strongMatch(q, coverage(q, cds))).toBe(true)
  })

  it("a cut turn with nothing written says so", () => {
    expect(cutReplyText("no-such-event", 180)).toEqual({ text: "No answer after 180s, so I moved on to your next line.", saved: false })
  })
})

describe("the words after the activity", () => {
  it("“… right now and im pretty happy with …” keeps the feeling as its own part", () => {
    expect(readDayStream("im working on the posters right now and im pretty happy with the fronts")).toEqual([
      { kind: "start", what: "posters" },
      { kind: "rest", what: "im pretty happy with the fronts" },
    ])
  })
})
