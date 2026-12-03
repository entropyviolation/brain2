import { describe, expect, it } from "vitest"
import { catchPlan } from "./catches"

const NOW = new Date(2026, 11, 1, 2, 44)

describe("catchPlan", () => {
  it("one executor line per catch, waiting on the card", () => {
    const plan = catchPlan("line", NOW, [
      { kind: "note", text: "Carl getting ready for bed", source: "carl is getting ready for bed" },
      { kind: "idea", text: "Now BIMBY: one live line", source: "creating a now bimby" },
      { kind: "todo", text: "call the dentist", source: "call the dentist" },
    ])!
    expect(plan.id).toMatch(/^catch_/)
    expect(plan.effects.map((e) => e.fields[0]!.value)).toEqual([
      "note: Carl getting ready for bed at 02:44",
      "inbox: idea - Now BIMBY - one live line",
      "to do today: call the dentist",
    ])
    expect(plan.effects.every((e) => e.status === "pending" && e.kind === "line" && e.id.startsWith("catch_"))).toBe(true)
  })

  it("no catches, no card", () => {
    expect(catchPlan("hi", NOW, [])).toBeNull()
  })
})
