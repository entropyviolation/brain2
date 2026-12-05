/**
 * lib/persist-migrate-coverage.test.ts — Every versioned store can migrate
 *
 * Zustand persist loads defaults when the saved `version` differs and the
 * store has no `migrate`, and the next save makes that permanent. So a store
 * that sets `version` must also set `migrate` (`keepPersisted` from
 * `lib/persist-keep.ts` is the floor). A store with no `version` is version 0;
 * the day it gains one, this test asks for the `migrate` too.
 */
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { describe, expect, it } from "vitest"

const ROOT = join(__dirname, "..")
const DIRS = ["lib", "components", "app", "hooks", "stores"]

function sourceFiles(dir: string, out: string[] = []): string[] {
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return out
  }
  for (const name of names) {
    if (name === "node_modules" || name.startsWith(".")) continue
    const path = join(dir, name)
    if (statSync(path).isDirectory()) sourceFiles(path, out)
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith(".d.ts")) out.push(path)
  }
  return out
}

/** The `{ … }` object literal that encloses `index`, by brace count. */
function enclosingObject(src: string, index: number): string | null {
  let depth = 0
  let start = -1
  for (let i = index; i >= 0; i--) {
    const c = src[i]
    if (c === "}") depth++
    else if (c === "{") {
      if (depth === 0) {
        start = i
        break
      }
      depth--
    }
  }
  if (start < 0) return null
  depth = 0
  for (let i = start; i < src.length; i++) {
    const c = src[i]
    if (c === "{") depth++
    else if (c === "}") {
      depth--
      if (depth === 0) return src.slice(start, i + 1)
    }
  }
  return null
}

/** Persist option blocks in one file that set `version` but no `migrate`. */
export function versionWithoutMigrate(src: string): string[] {
  if (!/\bpersist(<[^>]*>)?\(/.test(src)) return []
  const misses: string[] = []
  for (const match of src.matchAll(/^\s*version:\s*[\w.]+,?\s*$/gm)) {
    const block = enclosingObject(src, match.index ?? 0)
    if (!block) continue
    const isPersistOptions = /\bname:/.test(block) && /\b(storage|partialize|merge|onRehydrateStorage):/.test(block)
    if (isPersistOptions && !/\bmigrate\b/.test(block)) misses.push(match[0].trim())
  }
  return misses
}

describe("persisted store migrations", () => {
  it("flags a versioned persist block with no migrate", () => {
    const bad = `persist(() => ({}), {\n  name: "k",\n  version: 2,\n  storage: s,\n})`
    const good = `persist(() => ({}), {\n  name: "k",\n  version: 2,\n  migrate: keepPersisted,\n  storage: s,\n})`
    expect(versionWithoutMigrate(bad)).toEqual(["version: 2,"])
    expect(versionWithoutMigrate(good)).toEqual([])
  })

  it("every store that sets version also sets migrate", () => {
    const misses: string[] = []
    for (const dir of DIRS) {
      for (const file of sourceFiles(join(ROOT, dir))) {
        for (const miss of versionWithoutMigrate(readFileSync(file, "utf8"))) {
          misses.push(`${relative(ROOT, file)}: ${miss}`)
        }
      }
    }
    expect(misses).toEqual([])
  }, 60_000)
})
