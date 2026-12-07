import { describe, expect, it } from "vitest"
import { needsTerms } from "./auth"
import { TERMS_VERSION } from "./terms.mjs"

/** `accounts.json` rows older than the terms gate have no `termsVersion` and no `ledgerSync`. */
describe("needsTerms", () => {
  const base = { email: "ada@example.test", username: "ada" }
  it("asks an older account with neither field", () => {
    expect(needsTerms({ id: "2", ...base } as never)).toBe(true)
  })
  it("never asks user 1, and not an account on the current terms", () => {
    expect(needsTerms({ id: "1", ...base } as never)).toBe(false)
    expect(needsTerms({ id: "2", ...base, termsVersion: TERMS_VERSION } as never)).toBe(false)
  })
  it("asks again after the terms change", () => {
    expect(needsTerms({ id: "3", ...base, termsVersion: "2000-01-01" } as never)).toBe(true)
  })
  it("is false with no account", () => {
    expect(needsTerms(null)).toBe(false)
  })
})
