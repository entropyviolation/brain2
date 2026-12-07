/**
 * A work update with plans in one breath (2026-12-06): what has been going on, a To Do, and a bare step after it.
 * "need to" alone is a To Do with no day; only a said day puts it on one. Fiction only.
 */
import { describe, expect, it } from "vitest"
import { planFanout } from "./bim-fanout"
import { peopleIn } from "./bim-gather"
import { readDayStream } from "./bim-grammar"
import { labelFrom } from "@/lib/report-bimby/parse"
import { overlap } from "@/lib/follow-through/read"

const LINE =
  "have been working on the zine launch alongside making a little sketch generator app to help me come up with more poster ideas. need to make a full long long long long list of poster mockups for the lighthouse shop and submit also submit posters"

describe("a work update with to-dos", () => {
  it("files what has been going on, then each To Do, and the bare step after one is a To Do too", () => {
    const plan = planFanout(LINE)!
    expect(plan.parts.map((p) => [p.aspect, p.send])).toEqual([
      ["report", "have been working on the zine launch alongside making a little sketch generator app to help me come up with more poster ideas"],
      ["todo", "need to make a full long long long long list of poster mockups for the lighthouse shop and submit"],
      ["todo", "need to submit posters"],
    ])
  })

  it("a To Do has a day only when the line says one", () => {
    expect(readDayStream("need to submit posters")).toEqual([{ kind: "todo", what: "submit posters", dayOffset: null }])
    expect(readDayStream("need to submit posters today")).toEqual([{ kind: "todo", what: "submit posters", dayOffset: 0 }])
    expect(readDayStream("today i have to call Carl")).toEqual([{ kind: "todo", what: "call Carl", dayOffset: 0 }])
    expect(readDayStream("gotta call the printer asap")?.[0]).toMatchObject({ dayOffset: 0 })
    expect(readDayStream("need to call the printer later this week")?.[0]).toMatchObject({ dayOffset: null })
    expect(readDayStream("need to call the printer tomorrow")?.[0]).toMatchObject({ dayOffset: 1 })
  })

  it("a stretched word is said once in the To Do's name", () => {
    expect(readDayStream("need to make a full long long long list")?.[0]).toMatchObject({ what: "make a full long list" })
  })

  it("names the block by what was worked on, two things at once joined, without the why", () => {
    expect(labelFrom("working on", "the zine launch alongside making a little sketch generator app to help me come up with more poster ideas.")).toBe(
      "The zine launch + sketch generator app",
    )
    // The why is gone from the name, so a plan step that only shares "help" no longer links to it.
    expect(overlap("help with 3 documents", labelFrom("working on", "zine launch to help me plan"))).toBe(0)
  })

  it("“come up with more ideas” is not company", () => {
    expect(peopleIn("making an app to help me come up with more poster ideas")).toEqual([])
    expect(peopleIn("hung out with Ada and Carl")).toEqual(["Ada", "Carl"])
  })
})
