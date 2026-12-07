/**
 * A plan said as a sequence (`steps.ts`). The line is made up, in the shape of a real one from 2026-12-06 (kept only
 * in `data/private/`): a project header, what is going on now, then each next step.
 */
import { describe, expect, it } from "vitest"
import { claims, readFiling } from "./read"
import type { FilingContext } from "./types"

const at = new Date(2026, 11, 6, 17, 45)
const ctx = (more: Partial<FilingContext> = {}): FilingContext => ({ now: at, people: ["Ada"], items: [{ title: "Brain2" }, { title: "Posters" }], habits: [{ id: "h-g", name: "Practice guitar" }], thread: [], model: "off", ...more })

const LINE =
  "lighthouse poster inspo: Waiting for the current render to finish so I can reload and check the new layout. Then I'm going to fix that. Then I'm going to do more renders, potentially with Brain2 shut off or the model server off because it's running so slow right now. And then ask how I can make it faster, review them, and render it a bunch of times with different prompts, making it better and better. So maybe add the real logos."

describe("a plan said as a sequence", () => {
  it("files the project, the activity now, and each step in order; nothing starts later steps now", () => {
    const r = readFiling(LINE, ctx())
    const todos = r.filings.filter((f) => f.file?.as === "todo").map((f) => f.file!)
    expect(todos.map((t) => t.title)).toEqual([
      "Reload and check the new layout",
      "Fix the new layout",
      "Do more renders",
      "Ask how I can make it faster",
      "Review the renders",
      "Render it a bunch of times with different prompts",
      "Add the real logos",
    ])
    expect(todos.every((t) => t.under === "Lighthouse poster inspo")).toBe(true)
    // A maybe has no day; the rest are today.
    expect(todos.at(-1)!.due).toBeUndefined()
    expect(todos.slice(0, -1).every((t) => t.due === "2026-12-06")).toBe(true)
    // An aside stays on its step.
    expect(todos[2]!.note).toMatch(/^Potentially with Brain2 shut off/)
    expect(todos[5]!.note).toBe("Making it better and better")
    // A new project item holds them; the activity now is on it.
    expect(r.filings.find((f) => f.lane === "items")!.file).toMatchObject({ as: "item", title: "Lighthouse poster inspo" })
    expect(r.filings.filter((f) => f.lane === "tracking").map((f) => f.line)).toEqual(["switch: to lighthouse poster inspo 5:45pm"])
    // Not a practice session, not an Inbox log.
    expect(r.filings.some((f) => /practice streak|Kept as a log/.test(f.title))).toBe(false)
    expect(r.reply[0]).toMatch(/^Lighthouse poster inspo: waiting for the current render to finish now\. Then 7 steps in order, first reload/)
    expect(claims(LINE, r)).toBe(true)
  })

  it("a header you already have gets the plan as a note, by its whole name only", () => {
    const r = readFiling("posters: working on the layout. Then print the proofs. Then mail them to Ada.", ctx())
    expect(r.filings.find((f) => f.lane === "items")!.file).toMatchObject({ as: "note", title: "Posters" })
    expect(r.filings.filter((f) => f.file?.as === "todo").map((f) => f.file!.title)).toEqual(["Print the proofs", "Mail the proofs to Ada"])
    // "foxtrot posters inspo" is not the item "Posters".
    const other = readFiling("spring posters inspo: working on it. Then print the proofs. Then mail them.", ctx())
    expect(other.filings.find((f) => f.lane === "items")!.file).toMatchObject({ as: "item", title: "Spring posters inspo" })
  })

  it("needs a sequence: one plain start still starts now", () => {
    const one = readFiling("gonna practice guitar rn first", ctx())
    expect(one.filings.some((f) => f.line?.startsWith("switch: to guitar practice"))).toBe(true)
    expect(one.filings.some((f) => /practice streak/.test(f.title))).toBe(true)
    // "do" is not practice: no streak.
    const run = readFiling("about to do the dishes now", ctx())
    expect(run.filings.some((f) => /practice streak/.test(f.title))).toBe(false)
  })
})
