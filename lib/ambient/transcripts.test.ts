import { describe, expect, it } from "vitest"
import { ambientTranscripts, highlight, phoneCalls, searchTerms, visibleLines } from "./transcripts"
import type { HeardRow } from "./types"

const at = (d: number, h: number, m: number) => new Date(2026, 10, d, h, m).getTime()
const speech = (id: string, ms: number, text: string, voice: "me" | "other" | "unknown" = "me", onCall = false): HeardRow => ({
  kind: "speech",
  id,
  at: ms,
  end: ms + 20_000,
  text,
  voice,
  ...(onCall ? { onCall: true } : {}),
})

const rows: HeardRow[] = [
  speech("a", at(28, 14, 0), "how was the trip to Paris"),
  speech("b", at(28, 14, 1), "great, we saw the Louvre", "other"),
  speech("c", at(28, 14, 2), "we should book the lease viewing"),
  speech("d", at(29, 9, 0), "where did I put my keys"),
  { kind: "call", id: "call1", at: at(28, 18, 0), end: at(28, 18, 10), outgoing: true },
  speech("e", at(28, 18, 2), "Is the lease signed yet?", "other", true),
]

describe("searchTerms", () => {
  it("splits words and keeps quoted phrases whole", () => {
    expect(searchTerms(`Ada "the Lease"  trip`)).toEqual(["ada", "the lease", "trip"])
    expect(searchTerms("   ")).toEqual([])
  })
})

describe("ambientTranscripts", () => {
  it("lists talks off a call, newest first", () => {
    const ts = ambientTranscripts(rows, [])
    expect(ts.map((t) => t.lines.length)).toEqual([1, 3])
    expect(ts.every((t) => t.kind === "ambient")).toBe(true)
  })

  it("keeps only talks that hold every word, and marks the lines that hit", () => {
    const ts = ambientTranscripts(rows, [], "louvre lease")
    expect(ts).toHaveLength(1)
    expect(ts[0]!.hits).toBe(2)
    expect(ambientTranscripts(rows, [], "louvre keys")).toHaveLength(0)
  })

  it("matches a person on the talk by name", () => {
    const ts = ambientTranscripts(rows, [{ kind: "company", name: "Ada Lovelace", from: at(28, 13, 0), to: at(28, 15, 0) }], "ada")
    expect(ts).toHaveLength(1)
    expect(ts[0]!.with).toEqual(["Ada Lovelace"])
    expect(ts[0]!.hits).toBe(0)
  })
})

describe("phoneCalls", () => {
  it("merges the phone's call row with an iPhone Calls block and keeps its words", () => {
    const calls = phoneCalls(rows, [{ kind: "call", name: "Carl Jung", from: at(28, 18, 1), to: at(28, 18, 9) }])
    expect(calls).toHaveLength(1)
    expect(calls[0]!.with).toEqual(["Carl Jung"])
    expect(calls[0]!.outgoing).toBe(true)
    expect(calls[0]!.lines.map((l) => l.line.id)).toEqual(["e"])
  })

  it("lists a call with no words, and searches by name", () => {
    const calls = phoneCalls([], [{ kind: "call", name: "Marilyn Monroe", from: at(27, 10, 0), to: at(27, 10, 5) }], "marilyn")
    expect(calls).toHaveLength(1)
    expect(calls[0]!.lines).toHaveLength(0)
    expect(phoneCalls([], [{ kind: "call", name: "Marilyn Monroe", from: at(27, 10, 0), to: at(27, 10, 5) }], "lease")).toHaveLength(0)
  })
})

describe("highlight and visibleLines", () => {
  it("cuts a line into marked runs, case and curly quotes ignored", () => {
    expect(highlight("The Lease’s due", ["lease's"])).toEqual([
      { text: "The ", hit: false },
      { text: "Lease’s", hit: true },
      { text: " due", hit: false },
    ])
  })

  it("shows hits with one line of context and counts the rest", () => {
    const many: HeardRow[] = Array.from({ length: 8 }, (_, i) => speech(`l${i}`, at(28, 10, i), i === 5 ? "the lease" : `line ${i}`))
    const [t] = ambientTranscripts(many, [], "lease")
    const shown = visibleLines(t!, true)
    expect(shown.map((s) => ("gap" in s ? `+${s.gap}` : s.line.id))).toEqual(["+4", "l4", "l5", "l6", "+1"])
    expect(visibleLines(t!, false)).toHaveLength(8)
  })
})
