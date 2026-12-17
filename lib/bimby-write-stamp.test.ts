/**
 * Graph integrity G1 (`docs/GRAPH_INTEGRITY_PLAN.md`): every BIMBY write names its writer.
 * The run id fills in by itself (`lib/item-write-source.ts`); this test keeps the name from being left off.
 */
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

const LIB = join(process.cwd(), "lib")

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) return sources(path)
    return /\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry) ? [path] : []
  })
}

const bimbyFiles = readdirSync(LIB)
  .filter((entry) => /-bimby(\.ts)?$/.test(entry))
  .flatMap((entry) => (entry.endsWith(".ts") ? [join(LIB, entry)] : sources(join(LIB, entry))))

describe("BIMBY write stamp", () => {
  it("finds the BIMBY folders", () => {
    expect(bimbyFiles.length).toBeGreaterThan(20)
  })

  it("every attribution literal in a BIMBY names its writer", () => {
    const unnamed: string[] = []
    for (const file of bimbyFiles) {
      const text = readFileSync(file, "utf8")
      for (const hit of text.matchAll(/\{\s*surface:\s*["'][^"']+["'][^{}]*\}/g)) {
        if (!/\bname:/.test(hit[0])) unnamed.push(`${file.slice(LIB.length + 1)}: ${hit[0]}`)
      }
    }
    expect(unnamed).toEqual([])
  })
})
