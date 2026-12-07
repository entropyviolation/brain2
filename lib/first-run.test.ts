import { describe, expect, it } from "vitest"
import { consumeFirstRun, demoStripHidden, FIRST_RUN_KEY, hideDemoStrip, startsFirstRun } from "@/lib/first-run"

function fake() {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }
}

describe("first run", () => {
  it("fires once", () => {
    const s = fake()
    expect(consumeFirstRun(s)).toBe(false)
    s.setItem(FIRST_RUN_KEY, "1")
    expect(consumeFirstRun(s)).toBe(true)
    expect(consumeFirstRun(s)).toBe(false)
  })

  it("remembers a hidden strip", () => {
    const s = fake()
    expect(demoStripHidden(s)).toBe(false)
    hideDemoStrip(s)
    expect(demoStripHidden(s)).toBe(true)
  })

  it("starts only for a new account that kept no data", () => {
    expect(startsFirstRun({ owner: false })).toBe(true)
    expect(startsFirstRun({ owner: true })).toBe(false)
    expect(startsFirstRun({ owner: false, keepExisting: true })).toBe(false)
    expect(startsFirstRun({ owner: false, legacyScope: true })).toBe(false)
  })
})
