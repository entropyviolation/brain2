import { describe, expect, it, vi } from "vitest"
import type { ModelCall } from "@/lib/bim-flow/ollama"
import type { BlindMap } from "@/lib/blind-map/map"
import { parsePlan } from "@/lib/graph/question-plan"
import { answerText, buildAnswer, checkPhrased, codeSentences, coverNotes, evidencePrompt, markOf, phraseByModel } from "./answer"
import type { EvidenceLine, Gathered } from "./gather"

const PLAN = parsePlan("me=material kind=wants threads=spend window=90d predictor=gift").plan!

const lines: EvidenceLine[] = [
  { id: "e1", group: "You said you want", order: "said", text: "Wants a record player", cites: ["message:bim:1"], claimId: "c1" },
  { id: "e2", group: "You said you want", order: "counted", text: "Bought vinyl 4 times", cites: ["spend:1"], claimId: "c2" },
  { id: "e3", group: "Still open to buy", order: "said", text: "a tent", cites: ["message:bim:2"] },
]

const gathered = (over: Partial<Gathered> = {}): Gathered => ({ plan: PLAN, lines, looked: ["3 claims"], leftOut: [], leansOn: ["material"], sources: ["chat"], notCovered: [], ...over })

describe("markOf", () => {
  it("is as weak as the weakest line", () => {
    expect(markOf([lines[0]!])).toBe("said")
    expect(markOf([lines[0]!, lines[1]!])).toBe("counted")
  })

  it("lets the model weaken to inferred, never strengthen", () => {
    expect(markOf([lines[0]!], "inferred")).toBe("inferred")
    expect(markOf([lines[1]!], "said")).toBe("counted")
  })
})

describe("checkPhrased", () => {
  it("keeps sentences that cite known lines, with code's mark", () => {
    const raw = {
      sentences: [
        { text: "You want a record player.", from: ["e1"], order: "said" },
        { text: "You keep buying vinyl.", from: ["e2", "e2", "e9"], order: "said" },
        { text: "Made up.", from: ["e9"] },
        { text: "", from: ["e1"] },
        { text: "Both point at music.", from: ["e1", "e2"], order: "inferred" },
      ],
    }
    expect(checkPhrased(raw, gathered())).toEqual([
      { text: "You want a record player.", from: ["e1"], order: "said" },
      { text: "You keep buying vinyl.", from: ["e2"], order: "counted" },
      { text: "Both point at music.", from: ["e1", "e2"], order: "inferred" },
    ])
  })

  it("returns nothing for junk", () => {
    expect(checkPhrased(null, gathered())).toEqual([])
    expect(checkPhrased({ sentences: "no" }, gathered())).toEqual([])
  })
})

describe("phraseByModel", () => {
  it("sends the numbered evidence and checks what comes back", async () => {
    const call = vi.fn(async () => ({ sentences: [{ text: "A tent is still open.", from: ["e3"] }] })) as unknown as ModelCall
    expect(await phraseByModel("gift for me?", gathered(), call)).toEqual([{ text: "A tent is still open.", from: ["e3"], order: "said" }])
    expect(call).toHaveBeenCalledWith(expect.objectContaining({ user: evidencePrompt("gift for me?", gathered()) }))
    expect(evidencePrompt(" q ", gathered())).toContain("e2 [counted] You said you want: Bought vinyl 4 times")
  })

  it("is null with no evidence, a failure, or nothing usable", async () => {
    const never = vi.fn() as unknown as ModelCall
    expect(await phraseByModel("q", gathered({ lines: [] }), never)).toBeNull()
    expect(never).not.toHaveBeenCalled()
    const fails = vi.fn(async () => {
      throw new Error("down")
    }) as unknown as ModelCall
    expect(await phraseByModel("q", gathered(), fails)).toBeNull()
    expect(await phraseByModel("q", gathered(), vi.fn(async () => ({ sentences: [] })) as unknown as ModelCall)).toBeNull()
  })
})

describe("coverNotes", () => {
  const map: BlindMap = { day: "2026-12-14", rows: [], gaps: [{ source: "chat", days: 30, on: 10, quiet: 0, off: 20, longestOff: 20, offNow: 0, lastOn: "2026-12-14" }] }

  it("adds gap and lean notes once each, after the runner's own", () => {
    const notes = coverNotes(gathered({ notCovered: ["Texts were off."] }), map)
    expect(notes[0]).toBe("Texts were off.")
    expect(notes[1]).toBe("BIM chat was off on 20 of the last 30 days; nothing from those days is here.")
    expect(notes[2]).toMatch(/^I know nothing yet about /)
    expect(new Set(notes).size).toBe(notes.length)
  })

  it("is just the runner's notes with no map", () => {
    expect(coverNotes(gathered({ notCovered: ["x"] }), null)).toEqual(["x"])
  })
})

describe("buildAnswer and answerText", () => {
  const how = { compiled: "code", phrased: "code" } as const

  it("groups the code answer under headings and shows the plan", () => {
    const a = buildAnswer(" gift for me? ", gathered({ leftOut: ["Film camera: owned"] }), codeSentences(gathered()), how, null)
    expect(a.question).toBe("gift for me?")
    expect(a.claimIds).toEqual(["c1", "c2"])
    expect(a.empty).toBe(false)
    expect(answerText(a)).toBe(
      [
        "You said you want:\n• Wants a record player [said]\n• Bought vinyl 4 times [counted]\n\nStill open to buy:\n• a tent [said]",
        "Left out: Film camera: owned.",
        "Looked at: 3 claims.",
        "Plan: me=material face=* kind=wants threads=spend window=90d predictor=gift",
      ].join("\n\n"),
    )
  })

  it("shows phrased sentences as bullets", () => {
    const a = buildAnswer("q", gathered(), [{ text: "You want music.", from: ["e1", "e2"], order: "inferred" }], { compiled: "model", phrased: "model" }, null)
    expect(answerText(a).split("\n\n")[0]).toBe("• You want music. [inferred]")
  })

  it("says what it looked at when nothing was found", () => {
    const a = buildAnswer("gift for me??", gathered({ lines: [], looked: ["0 claims", "0 items"] }), [], how, null)
    expect(a.empty).toBe(true)
    expect(answerText(a)).toBe('I found nothing for "gift for me". I looked at: 0 claims; 0 items.\n\nPlan: me=material face=* kind=wants threads=spend window=90d predictor=gift')
  })

  it("caps the left-out list at five", () => {
    const a = buildAnswer("q", gathered({ leftOut: ["a", "b", "c", "d", "e", "f", "g"] }), [], how, null)
    expect(answerText(a)).toContain("Left out: a; b; c; d; e; and 2 more.")
  })
})
