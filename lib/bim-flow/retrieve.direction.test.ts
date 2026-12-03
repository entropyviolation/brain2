import { describe, expect, it } from "vitest"
import { directedText } from "./retrieve"

describe("directedText", () => {
  it("says a received text is the other person's words, and a sent one is yours", () => {
    expect(directedText("Ada Lovelace", "← I’m just going to target lol")).toBe(
      "Ada Lovelace sent you this (their words, about them, not you): I’m just going to target lol",
    )
    expect(directedText("Ada Lovelace", "→ omw")).toBe("you sent Ada Lovelace: omw")
    expect(directedText("Ada Lovelace", "missed call")).toBeNull()
  })
})
