import { describe, expect, it } from "vitest"
import { bareDay, coreName, opForThing, readGoalBefore, readHeadList, readOpsForThose, splitThings, todoTitle } from "./read"

describe("readHeadList", () => {
  it("reads a list under a head", () => {
    expect(readHeadList("apps to launch: lighthouse film, moth parade site, brain2 (private beta), tide clock ios app, cute games and fun ios apps with in app purchases")).toEqual({
      noun: "apps",
      verb: "launch",
      things: ["lighthouse film", "moth parade site", "brain2 (private beta)", "tide clock ios app", "cute games and fun ios apps with in app purchases"],
    })
  })
  it("keeps commas inside brackets and splits a last 'and'", () => {
    expect(splitThings("site (one, two), app, and game")).toEqual(["site (one, two)", "app", "game"])
  })
  it("leaves shopping and one-thing lines", () => {
    expect(readHeadList("groceries to buy: milk, eggs")).toBeNull()
    expect(readHeadList("notes to self: call back, rest more")).toBeNull()
    expect(readHeadList("movies to watch: Metropolis, Vertigo")).toBeNull()
    expect(readHeadList("people to call: Ada")).toBeNull()
    expect(readHeadList("what apps to launch: a, b?")).toBeNull()
  })
  it("names each To Do", () => {
    expect(todoTitle("launch", "brain2 (private beta)")).toBe("Launch brain2 (private beta)")
    expect(todoTitle("do", "wash the car")).toBe("Wash the car")
    expect(coreName("brain2 (private beta)")).toBe("brain2")
  })
})

describe("opForThing", () => {
  const ops = ["Lighthouse Film", "Tide Clock", "Brain2"]
  const t = (s: string) => s
  it("matches spaced and squashed names and names inside the thing", () => {
    expect(opForThing("lighthousefilm", ops, t)).toBe("Lighthouse Film")
    expect(opForThing("tide clock ios app", ops, t)).toBe("Tide Clock")
    expect(opForThing("brain2 (private beta)", ops, t)).toBe("Brain2")
    expect(opForThing("moth parade site", ops, t)).toBeNull()
  })
})

describe("follow-ups", () => {
  it("asks for operations for those", () => {
    expect(readOpsForThose("make sure all of those have associated operations")).toBe(true)
    expect(readOpsForThose("make operations for those")).toBe(true)
    expect(readOpsForThose("the operations board is slow")).toBe(false)
  })
  it("reads a goal with an event", () => {
    expect(readGoalBefore("goal: launch all apps before flight home for christmas")).toEqual({ what: "launch all apps", verb: "launch", event: "flight home for christmas" })
    expect(readGoalBefore("goal: launch then market then rest")).toBeNull()
  })
  it("knows a bare day", () => {
    expect(bareDay("the 23rd")).toBe(true)
    expect(bareDay("dec 23")).toBe(true)
    expect(bareDay("the 23rd is when I fly and then some")).toBe(false)
  })
})
