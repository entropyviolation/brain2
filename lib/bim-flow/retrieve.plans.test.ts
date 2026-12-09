/** A question about plans reads the kept plans said with the subject (2026-12-05). Fiction only. */
import { describe, expect, it } from "vitest"
import { plansFirst } from "./retrieve"

const at = (h: number, m = 0) => new Date(2026, 11, 5, h, m).getTime()
const row = (text: string, ms: number) => ({ when: "2026-12-05", source: "Activity", text, date: "2026-12-05", ms, score: 0 })

describe("plansFirst", () => {
  const subject = row("posters · working on the fronts", at(4, 25))
  const plan = row("Text log · planned: add texture to the red border", at(4, 25))
  const far = row("Text log · planned: repaint the kitchen", at(9))
  const ranked: { rows: (typeof subject)[]; primary: (typeof subject)[]; note?: string } = { rows: [subject], primary: [subject] }

  it("takes a plan said with the subject, and lists plans first with a note", () => {
    const out = plansFirst(ranked, "any other ideas I was going to try for the posters if i had time?", [subject, plan, far], ["poster"])
    expect(out.rows.map((r) => r.text)).toEqual([plan.text, subject.text])
    expect(out.note).toMatch(/^1 kept plan/)
  })

  it("leaves a question that is not about plans alone", () => {
    expect(plansFirst(ranked, "when did I last work on the posters?", [subject, plan], ["poster"])).toBe(ranked)
  })
})
