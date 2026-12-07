import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { overBaseline, scanFiles, sourceFiles } from "@/scripts/lint-personal.mjs"

/** The real tree against the baseline, so a CI-only `npm run lint:personal` failure shows up in vitest too. */
describe("lint-personal on the tracked tree", () => {
  it("has nothing over the baseline", () => {
    const root = path.resolve(__dirname, "..")
    const baseline = JSON.parse(readFileSync(path.join(root, "scripts", "lint-personal.baseline.json"), "utf8")).files ?? {}
    const { counts } = scanFiles(sourceFiles(root), root, null)
    expect(overBaseline(counts, baseline)).toEqual([])
  })
})
