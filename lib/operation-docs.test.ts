import { describe, expect, it } from "vitest"
import { isInDocsFolder, operationDocsFolder, renamedDocsFolder } from "./operation-docs"

describe("operation docs folder", () => {
  it("files docs under operations/<name>", () => {
    expect(operationDocsFolder("Trip to Lisbon")).toBe("operations/Trip to Lisbon")
  })

  it("keeps a slash in the name from nesting the folder", () => {
    expect(operationDocsFolder(" Q1 / Q2  plan ")).toBe("operations/Q1 - Q2 plan")
    expect(operationDocsFolder("   ")).toBe("operations/Untitled operation")
  })

  it("counts nested folders as inside", () => {
    expect(isInDocsFolder("operations/Mag", "operations/Mag")).toBe(true)
    expect(isInDocsFolder("operations/Mag/drafts", "operations/Mag")).toBe(true)
    expect(isInDocsFolder("operations/Magazine", "operations/Mag")).toBe(false)
  })

  it("moves the folder and its nested folders on rename", () => {
    expect(renamedDocsFolder("operations/Mag", "operations/Mag", "operations/Zine")).toBe("operations/Zine")
    expect(renamedDocsFolder("operations/Mag/drafts", "operations/Mag", "operations/Zine")).toBe("operations/Zine/drafts")
    expect(renamedDocsFolder("operations/Magazine", "operations/Mag", "operations/Zine")).toBeNull()
  })
})
