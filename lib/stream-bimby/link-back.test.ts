import { beforeEach, describe, expect, it } from "vitest"
import { useReportStore } from "@/lib/report-bimby/store"
import type { ReportPlan } from "@/lib/report-bimby/types"
import { fieldValue } from "@/lib/report-bimby/types"
import { attachLink, linkTitle, pointsBack, tryLinkBack, withLink } from "./link-back"

const URL = "https://www.target.com/p/glass-reed-diffuser-jasmine-and-ylang-ylang-3-4-fl-oz-threshold-8482/-/A-91271821"
const PAGE = "3.38floz Glass Reed Diffuser Jasmine and Ylang Ylang - Threshold™"
const SENT = new Date(2026, 11, 1, 10, 38)
const LATER = new Date(2026, 11, 1, 14, 20)

const line = (i: number, value: string, status: "pending" | "applied" = "pending") => ({
  id: `stream_x-${i}`,
  kind: "line" as const,
  title: value,
  reasoning: [],
  evidence: [],
  fields: [{ key: "line", label: "Line BIM files", type: "text" as const, value }],
  status,
})

// The card BIM made from the ylang ylang message on 2026-12-01.
function card(): ReportPlan {
  return {
    id: "stream_x",
    text: "really really love the ylang ylang reed thing i got from target …",
    at: SENT.toISOString(),
    trace: [],
    effects: [
      line(0, "note: really really love the ylang ylang reed thing i got from target amazing smell seriously. at 10:37"),
      line(1, "shopping: maybe ask for that type of essential oil?"),
      line(2, "shopping: and or jasmine?"),
      line(3, "note: add to christmas list. at 10:37"),
      line(4, "note: AND note that i like ylang ylang smell and whatever else is in this and that im satisfied with that purchase at 10:37"),
    ],
  }
}

describe("link-back", () => {
  beforeEach(() => useReportStore.setState({ plans: {}, order: [] }))

  it("reads back-references and leaves a real note alone", () => {
    expect(pointsBack("this is the product")).toBe(true)
    expect(pointsBack("")).toBe(true)
    expect(pointsBack("that's the one")).toBe(true)
    expect(pointsBack("good for research")).toBe(false)
  })

  it("cleans the page title, and falls back to the path", () => {
    expect(linkTitle(URL, PAGE)).toBe("3.38floz Glass Reed Diffuser Jasmine and Ylang Ylang - Threshold")
    expect(linkTitle(URL, null)).toContain("jasmine and ylang ylang")
  })

  it("puts the link before the time", () => {
    expect(withLink("note: love it at 10:37", "Reed Diffuser", URL)).toBe(`note: love it — Reed Diffuser ${URL} at 10:37`)
  })

  it("adds the product to every waiting filing that shares its words, so both scents are on the notes", () => {
    const back = attachLink(card(), URL, linkTitle(URL, PAGE), "this is the product", LATER)!
    const lines = back.plan.effects.map((e) => fieldValue(e, "line"))
    expect(back.touched).toEqual(["stream_x-0", "stream_x-2", "stream_x-4"])
    expect(lines[0]).toMatch(/Jasmine and Ylang Ylang .* at 10:37$/)
    expect(lines[0]).toContain(URL)
    expect(lines[4]).toContain("Jasmine and Ylang Ylang")
    expect(lines[1]).toBe("shopping: maybe ask for that type of essential oil?")
    expect(back.plan.effects).toHaveLength(5)
  })

  it("leaves accepted filings alone and adds one new note when nothing waiting matches", () => {
    const plan = card()
    plan.effects = plan.effects.map((e) => ({ ...e, status: "applied" as const }))
    const back = attachLink(plan, URL, "Reed Diffuser", "this is the product", LATER)!
    expect(back.added).toBe(true)
    expect(fieldValue(back.plan.effects[5]!, "line")).toBe(`note: this is the product — Reed Diffuser ${URL}`)
  })

  it("lets an unrelated link with its own note go to Links", () => {
    expect(attachLink(card(), "https://wikipedia.org/wiki/Topology", "Topology", "good for research", LATER)).toBeNull()
  })

  it("updates the card in the store, and not when the card is too old", async () => {
    useReportStore.getState().put(card())
    const said = await tryLinkBack(`${URL} this is the product`, LATER, { peek: async () => ({ title: PAGE }) })
    expect(said?.text).toContain("Jasmine and Ylang Ylang")
    expect(fieldValue(useReportStore.getState().plans.stream_x!.effects[0]!, "line")).toContain(URL)

    const nextDay = new Date(2026, 11, 2, 12, 0)
    expect(await tryLinkBack(`${URL} this is the product`, nextDay, { peek: async () => null })).toBeNull()
  })
})
