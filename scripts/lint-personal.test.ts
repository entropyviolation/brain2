import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { overBaseline, readDenylist, scanFiles, scanText } from "@/scripts/lint-personal.mjs"

describe("lint-personal", () => {
  it("finds a home city, a fixed timezone and a fixed unit", () => {
    const hits = scanText('const c = "San Diego"\nconst z = "America/Chicago"\nurl.set("temperature_unit", "fahrenheit")\n')
    expect(hits.map((h) => h.rule)).toEqual(["home-city", "tz-literal", "fixed-unit"])
  })

  it("matches a denylist term case-insensitively and never keeps the term", () => {
    const hits = scanText("const who = 'Ada Lovelace'", ["ada lovelace"])
    expect(hits).toEqual([{ rule: "denylist:1", line: 1 }])
    expect(JSON.stringify(hits)).not.toMatch(/lovelace/i)
  })

  it("reads a denylist file, skipping comments; no file is null", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lp-"))
    try {
      const f = path.join(dir, "d.txt")
      writeFileSync(f, "# note\nCarl Jung\n\n")
      expect(readDenylist(f)).toEqual(["carl jung"])
      expect(readDenylist(path.join(dir, "none.txt"))).toBeNull()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("fails only what grows past the baseline", () => {
    const counts = { "lib/a.ts": { "home-city": 2 }, "lib/b.ts": { "tz-literal": 1 } }
    expect(overBaseline(counts, { "lib/a.ts": { "home-city": 2 } })).toEqual([{ file: "lib/b.ts", rule: "tz-literal", count: 1, allowed: 0 }])
    expect(overBaseline(counts, { "lib/a.ts": { "home-city": 1 }, "lib/b.ts": { "tz-literal": 1 } })).toHaveLength(1)
  })

  it("keeps denylist hits out of the baseline counts", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lp-"))
    try {
      writeFileSync(path.join(dir, "x.ts"), "// Marilyn Monroe\n")
      const r = scanFiles(["x.ts"], dir, ["marilyn monroe"])
      expect(r.counts).toEqual({})
      expect(r.denied).toEqual([{ file: "x.ts", line: 1, rule: "denylist:1" }])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
