import { describe, expect, it } from "vitest"
import { checkClaim, proposalSources } from "@/lib/modas/claim"
import { readToldLine, readToldSentence, toldProposals } from "@/lib/modas/self-image/told"

const kindOf = (s: string) => readToldSentence(s)?.kind ?? null

describe("readToldSentence", () => {
  it("reads likes, dislikes, wants, values, and habits", () => {
    expect(kindOf("I really love oat milk")).toBe("likes")
    expect(kindOf("i'm obsessed with film cameras")).toBe("likes")
    expect(kindOf("I can't stand loud restaurants")).toBe("dislikes")
    expect(kindOf("I don't really like coffee")).toBe("dislikes")
    expect(kindOf("I want a film camera")).toBe("wants")
    expect(kindOf("i'd love to visit Lisbon")).toBe("wants")
    expect(kindOf("I value quiet mornings")).toBe("values")
    expect(kindOf("Making things matters most to me")).toBe("values")
    expect(kindOf("What matters most to me is the inner life")).toBe("values")
    expect(kindOf("What matters most to me is what?")).toBe(null)
    expect(kindOf("I always skip breakfast on tour")).toBe("pattern")
  })

  it("guesses the Me from the kind and object", () => {
    expect(readToldSentence("I want a film camera")!.me).toBe("material")
    expect(readToldSentence("I want to be kinder to my sister")!.me).toBe("spiritual")
    expect(readToldSentence("I value honesty")!.me).toBe("spiritual")
  })

  it("leaves requests, pointers, questions, and intentions alone", () => {
    for (const s of [
      "I want you to remind me at 5",
      "I want to add milk to groceries",
      "I love that",
      "I like this idea",
      "I love you",
      "do I like coffee?",
      "I should call the label",
      "gonna redo the merch site",
      "I want to go to bed",
      "I used to love skating",
      "I love the font in the chat",
      "I want brain2 to read my mind",
      "I want the blue one instead",
    ])
      expect(readToldSentence(s)).toBeNull()
  })
})

describe("readToldLine", () => {
  it("reads each sentence of a line", () => {
    const reads = readToldLine("logged coffee. Honestly I love oat milk! I hate mornings")
    expect(reads.map((r) => r.kind)).toEqual(["likes", "dislikes"])
    expect(reads[0]!.text).toBe("I love oat milk")
  })

  it("skips filing lines and links", () => {
    expect(readToldLine("add to inbox: I love this jacket")).toEqual([])
    expect(readToldLine("I love https://example.com/jacket")).toEqual([])
  })
})

describe("toldProposals", () => {
  it("makes a told, said claim that passes the code check, with the line as its reason", () => {
    const at = new Date(2026, 11, 13, 9).toISOString()
    const props = toldProposals([
      { id: "l1", at, who: "you", text: "I value quiet mornings" },
      { id: "l2", at, who: "bim", text: "I love that for you" },
      { id: "l3", at, who: "you", text: "", waiting: true },
    ])
    expect(props).toHaveLength(1)
    expect(props[0]).not.toHaveProperty("face")
    expect(proposalSources(props[0]!)).toEqual(["told"])
    expect(props[0]).toMatchObject({ order: "said", by: "told", kind: "values", me: "spiritual", supportedBy: ["message:bim:l1"], seenFirst: "2026-12-13" })
    expect(checkClaim(props[0]!)).toEqual([])
  })
})
