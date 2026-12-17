import { describe, expect, it } from "vitest"
import { beforeDoing, beforeDoingLine } from "./before-doing"

const at = (h: number, min = 0) => new Date(2026, 11, 16, h, min).toISOString()

describe("before doing", () => {
  it("matches a toy timeline, and leaves a step outside the two hours", () => {
    const marks = [
      { at: at(10), cluster: 0, name: "planning out loud" },
      { at: at(10, 5), cluster: 0 },
      { at: at(15), cluster: 1, name: "should spiral" },
    ]
    const steps = [
      { at: at(10, 30), done: true },
      { at: at(11), done: true },
      { at: at(11, 30), done: false },
      { at: at(12), done: true },
      { at: at(13, 1), done: true },
      { at: at(16), done: false },
      { at: at(16, 30), done: true },
    ]
    const rows = beforeDoing(steps, marks)
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({ cluster: 0, name: "planning out loud", steps: 4, done: 3, share: 0.75 })
    expect(rows[1]).toMatchObject({ cluster: 1, name: "should spiral", steps: 2, done: 1, share: 0.5 })
    expect(beforeDoingLine(rows)).toBe("Before doing — planning out loud: 3 of 4 steps done; should spiral: 2 steps, too few to say.")
  })

  it("a cluster with one step does not pretend to be precise", () => {
    const rows = beforeDoing([{ at: at(11), done: true }], [{ at: at(10), cluster: 2 }])
    expect(rows[0]).toMatchObject({ cluster: 2, steps: 1, done: 1, share: 1 })
    const line = beforeDoingLine(rows)
    expect(line).toBe("Before doing — cluster 3: 1 step, too few to say.")
    expect(line).not.toMatch(/100%|1 of 1/)
  })
})
