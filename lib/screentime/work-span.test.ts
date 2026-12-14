import { describe, expect, it } from "vitest"
import type { TimeEntry } from "@/lib/time-entries"
import { quotedLines, readWorkSpan, sittingsOn } from "./work-span"

const LINE = "the whole time I was on photoshop and acrobat yesterday I was working on that pretty much (I also said something along the lines of 'finally finished documents')"
const block = (penId: string, startMin: number, endMin: number, date = "2026-12-12"): TimeEntry => ({ id: `${penId}-${startMin}`, date, scopeId: "screentime", penId, startMin, endMin }) as TimeEntry
const APPS = [
  { id: "st-app-ps", name: "Adobe Photoshop" },
  { id: "st-app-ac", name: "Adobe Acrobat" },
]

describe("readWorkSpan", () => {
  it("reads time on apps for the thing just closed, with the quote", () => {
    expect(readWorkSpan(LINE)).toEqual({ forWhat: "that", pointsBack: true, quotes: ["finally finished documents"] })
  })
  it("is not a question or a line with no thing", () => {
    expect(readWorkSpan("was I on photoshop yesterday?")).toBeNull()
    expect(readWorkSpan("I was on photoshop yesterday")).toBeNull()
  })
})

describe("sittingsOn", () => {
  it("joins both apps' blocks into sittings", () => {
    const s = sittingsOn("2026-12-12", APPS, [block("st-app-ps", 600, 660), block("st-app-ac", 665, 700), block("st-app-ps", 900, 960), block("st-app-ps", 600, 700, "2026-12-11")])
    expect(s).toEqual([
      { startMin: 600, endMin: 700, apps: ["Adobe Photoshop", "Adobe Acrobat"] },
      { startMin: 900, endMin: 960, apps: ["Adobe Photoshop"] },
    ])
  })
})

describe("quotedLines", () => {
  it("finds the line that said most of the quote", () => {
    const lines = [{ text: "finally finished the documents!!" }, { text: "making dinner" }]
    expect(quotedLines(["finally finished documents"], lines)).toEqual([lines[0]])
  })
})
