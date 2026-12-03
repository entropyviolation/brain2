import { describe, expect, it } from "vitest"
import { isFastBimCommand } from "./bim-fast-command"

describe("isFastBimCommand", () => {
  const now = new Date()

  it("accepts bare ritual aliases and hello, not undo or ordinary lines", () => {
    for (const s of ["status", "info", "groc", "today", "hi", "skip", "skip all"]) expect(isFastBimCommand(s, now)).toBe(true)
    expect(isFastBimCommand("undo", now)).toBe(false)
    expect(isFastBimCommand("undo that", now)).toBe(false)
    expect(isFastBimCommand("inbox: buy stamps", now)).toBe(false)
    expect(isFastBimCommand("groc: miso", now)).toBe(false)
  })
})