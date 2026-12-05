import { beforeEach, describe, expect, it } from "vitest"
import { answerReframe, asksForReframes, readKind, readReframeStart, readRoutes, startReframe, summarizeReframe } from "./flow"
import { openChatReframe, OPEN_MS, useReframeStore } from "./store"
import { tryReframe } from "./run"

const NOW = new Date("2026-12-04T10:00:00.000Z")
const later = (ms: number) => new Date(NOW.getTime() + ms)

describe("reading", () => {
  it("reads the start, the list ask, the kind, and the routes", () => {
    expect(readReframeStart("reframe: get the perfect garage built.")).toBe("get the perfect garage built")
    expect(readReframeStart("help me reframe the mule ride")).toBe("the mule ride")
    expect(readReframeStart("reframes")).toBeNull()
    expect(asksForReframes("my reframes")).toBe(true)
    expect(readKind("Gravity")).toBe("gravity")
    expect(readKind("i can act on it")).toBe("design")
    expect(readKind("maybe")).toBeNull()
    expect(readRoutes("hike down with Richard Feynman or take the helicopter; read the geology")).toEqual([
      "hike down with Richard Feynman",
      "take the helicopter",
      "read the geology",
    ])
    expect(readRoutes("1. rent a studio 2. share a workshop")).toEqual(["rent a studio", "share a workshop"])
  })
})

describe("the three questions", () => {
  it("walks design: goal, kind, routes, with one ask for a second route", () => {
    let t = startReframe("take the mule ride", "r1", NOW)
    expect(t.reply).toContain("real goal")
    t = answerReframe(t.reframe!, "see the canyon top to bottom", NOW)
    expect(t.choices.map((c) => c.text)).toContain("gravity")
    t = answerReframe(t.reframe!, "design", NOW)
    expect(t.reply).toContain("see the canyon top to bottom")
    t = answerReframe(t.reframe!, "hike it", NOW)
    expect(t.reframe!.step).toBe("more")
    t = answerReframe(t.reframe!, "helicopter tour", NOW)
    expect(t.reframe).toMatchObject({ step: "done", kind: "design", routes: ["hike it", "helicopter tour"] })
    expect(t.reply).toContain("Not “take the mule ride”, but “see the canyon top to bottom”")
    expect(t.choices[0]).toEqual({ label: "To do today: hike it", text: "to do today: hike it" })
    expect(summarizeReframe(t.reframe!)).toBe(
      "Reframe: take the mule ride · goal: see the canyon top to bottom · design · routes: hike it; helicopter tour",
    )
  })

  it("walks gravity to the part that can change, and skip moves on", () => {
    let t = startReframe("my knee", "r2", NOW)
    t = answerReframe(t.reframe!, "skip", NOW)
    expect(t.reframe!.goal).toBeUndefined()
    t = answerReframe(t.reframe!, "gravity", NOW)
    expect(t.reframe!.step).toBe("change")
    t = answerReframe(t.reframe!, "swim instead of run", NOW)
    expect(t.reframe).toMatchObject({ step: "done", kind: "gravity", change: "swim instead of run" })
    expect(t.choices).toEqual([{ label: "To do today: swim instead of run", text: "to do today: swim instead of run" }])
  })

  it("asks again on an unclear kind and keeps nothing on cancel", () => {
    let t = startReframe("x", "r3", NOW)
    t = answerReframe(t.reframe!, "goal", NOW)
    const again = answerReframe(t.reframe!, "hmm", NOW)
    expect(again.reframe!.step).toBe("kind")
    expect(answerReframe(again.reframe!, "cancel", NOW).reframe).toBeNull()
  })
})

describe("tryReframe in chat", () => {
  beforeEach(() => useReframeStore.setState({ reframes: [] }))

  it("owns the next plain lines while open, lets verbs through, and keeps the result", () => {
    const isVerb = (t: string) => /^to do today:/i.test(t)
    expect(tryReframe("reframe: fund an institute", NOW)?.route).toBe("REFRAME · goal · code")
    expect(tryReframe("lasting impact on the college", later(1000), isVerb)?.route).toBe("REFRAME · kind · code")
    expect(tryReframe("to do today: call Ada Lovelace", later(2000), isVerb)).toBeNull()
    expect(tryReframe("design", later(3000), isVerb)?.route).toBe("REFRAME · routes · code")
    const done = tryReframe("endow a lecture or mentor three students", later(4000), isVerb)
    expect(done?.route).toBe("REFRAME · done · code")
    expect(tryReframe("hello there", later(5000), isVerb)).toBeNull()
    expect(tryReframe("reframes", later(6000))?.text).toContain("goal: lasting impact on the college")
  })

  it("lets an open reframe go stale, and cancel removes it", () => {
    tryReframe("reframe: the perfect garage", NOW)
    expect(openChatReframe(useReframeStore.getState().reframes, later(OPEN_MS + 1))).toBeUndefined()
    expect(tryReframe("some later line", later(OPEN_MS + 1))).toBeNull()
    tryReframe("reframe: the perfect garage", NOW)
    expect(tryReframe("cancel", later(1000))?.text).toBe("Cancelled. Nothing kept.")
    expect(useReframeStore.getState().reframes).toHaveLength(1)
  })
})
