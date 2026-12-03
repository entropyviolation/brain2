import { describe, expect, it } from "vitest"
import { proposeOpenSpan } from "./span"

const RULES = [
  { needle: "Cursor", activity: "Computer Work" },
  { needle: "YouTube", activity: "youtube" },
]

describe("proposeOpenSpan", () => {
  it("proposes the open sitting when the pen names the work", () => {
    const span = proposeOpenSpan(
      "working on Brain2",
      18 * 60 + 30,
      [
        { pen: "Cursor", startMin: 16 * 60, endMin: 18 * 60 + 20 },
        { pen: "brain2", startMin: 16 * 60 + 10, endMin: 18 * 60 + 25 },
      ],
      RULES,
    )
    expect(span).toMatchObject({ pen: "brain2", work: "Brain2", startMin: 16 * 60 + 10, endMin: 18 * 60 + 30 })
  })

  it("does not treat Cursor as the named work", () => {
    expect(
      proposeOpenSpan("working on Brain2", 18 * 60 + 30, [{ pen: "Cursor", startMin: 16 * 60, endMin: 18 * 60 + 20 }], RULES),
    ).toBeNull()
  })

  it("uses a declared rule when the activity is the same work", () => {
    const span = proposeOpenSpan("Computer Work", 18 * 60, [{ pen: "Cursor", startMin: 15 * 60, endMin: 17 * 60 + 50 }], RULES)
    expect(span?.pen).toBe("Cursor")
    expect(span?.startMin).toBe(15 * 60)
  })
})
