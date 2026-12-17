import { describe, expect, it } from "vitest"
import { briefNote, earlierBlock, type BriefTurn } from "./brief"

const you = (text: string): BriefTurn => ({ who: "you", text })
const bim = (text: string): BriefTurn => ({ who: "bim", text })

describe("earlierBlock", () => {
  it("reads a short chat in the shape the lane already used", () => {
    const block = earlierBlock([you("1 can of corn"), bim("The recipe")])
    expect(block).toMatchObject({ held: 0, recent: 2, dropped: 0 })
    expect(block.block).toBe("EARLIER IN THIS CHAT:\nTHEM: 1 can of corn\nBIM: The recipe")
  })

  it("quotes your older lines and leaves a long reply out", () => {
    const essay = "A very long reply ".repeat(40)
    const turns = [you("I don't drink coffee anymore"), bim(essay), you("the plan is soup tonight"), ...Array.from({ length: 8 }, (_, i) => you(`recent ${i}`))]
    const block = earlierBlock(turns)
    expect(block.held).toBe(2)
    expect(block.recent).toBe(8)
    expect(block.dropped).toBe(1)
    expect(block.block).toContain("I don't drink coffee anymore")
    expect(block.block).toContain("the plan is soup tonight")
    expect(block.block).not.toContain(essay.slice(0, 80))
    expect(block.block).toContain("recent 7")
    expect(block.block).toContain("1 earlier turn left out")
    // Quoted, not paraphrased: the held words are a slice of what you said.
    expect(turns[0]!.text.startsWith("I don't drink coffee anymore")).toBe(true)
  })

  it("keeps a short question BIM asked, even when it is old", () => {
    const turns = [bim("When do you remember last seeing Ada?"), ...Array.from({ length: 8 }, () => you("later"))]
    const block = earlierBlock(turns)
    expect(block.block).toContain("When do you remember last seeing Ada?")
    expect(block.dropped).toBe(0)
  })

  it("says what was left out only when something was", () => {
    expect(briefNote({ held: 0, recent: 2, dropped: 0 })).toBe("")
    expect(briefNote({ held: 2, recent: 8, dropped: 14 })).toBe("Earlier chat: 2 of your older lines quoted, the last 8 turns read, 14 left out.")
  })
})
