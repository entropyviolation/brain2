import { describe, expect, it } from "vitest"
import { labelFromReverse, reverseLabel, roundForLookup } from "@/lib/home-location"

describe("home location", () => {
  it("names a place from the reverse lookup", () => {
    expect(labelFromReverse({ city: "Lisbon", principalSubdivision: "Lisbon District", countryName: "Portugal" })).toBe("Lisbon, Lisbon District")
    expect(labelFromReverse({ locality: "Reykjavik", countryName: "Iceland" })).toBe("Reykjavik, Iceland")
    expect(labelFromReverse({ city: "Singapore", principalSubdivision: "Singapore" })).toBe("Singapore")
    expect(labelFromReverse({ principalSubdivision: "Somewhere" })).toBe("")
    expect(labelFromReverse(null)).toBe("")
  })

  it("rounds coordinates to about a kilometre before the lookup", () => {
    expect(roundForLookup(38.72226)).toBe(38.72)
    let asked = ""
    const f = (async (u: string) => ((asked = u), { ok: true, json: async () => ({ city: "Lisbon", countryName: "Portugal" }) })) as unknown as typeof fetch
    return reverseLabel(38.72226, -9.13933, f).then((l) => {
      expect(l).toBe("Lisbon, Portugal")
      expect(asked).toContain("latitude=38.72&longitude=-9.14")
    })
  })

  it("gives nothing on a failed lookup", async () => {
    const f = (async () => ({ ok: false })) as unknown as typeof fetch
    expect(await reverseLabel(1, 2, f)).toBe("")
  })
})
