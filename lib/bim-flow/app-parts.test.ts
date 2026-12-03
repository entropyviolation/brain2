import { describe, expect, it } from "vitest"
import { appPartsBlock, appPartsFor, unbuiltBimbies } from "./app-parts"

describe("app parts", () => {
  it("a line about a now BIMBY gets the four places now already lives", () => {
    const names = appPartsFor("thinking about maybe creating a \"now\" bimby if one doesnt exist").map((p) => p.name)
    for (const n of ["Now objectives", "Working-now strip", "Timer BIMBY", "Stream BIMBY"]) expect(names).toContain(n)
  })

  it("a line not about the app gets nothing", () => {
    expect(appPartsBlock("carl is getting ready for bed")).toBe("")
    expect(appPartsBlock("are you a good conversationalist bim?")).toBe("")
  })
})

describe("unbuiltBimbies", () => {
  it("names a BIMBY the line asks about that is not built, and not one that is", () => {
    expect(unbuiltBimbies('thinking about maybe creating a "now" bimby if one doesnt exist')).toEqual(["Now BIMBY"])
    expect(unbuiltBimbies("is the timer bimby on?")).toEqual([])
    expect(unbuiltBimbies("make a new bimby")).toEqual([])
    expect(appPartsBlock("a now bimby?")).toContain("NOT BUILT: there is no Now BIMBY.")
  })
})
