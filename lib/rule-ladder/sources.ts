/**
 * lib/rule-ladder/sources.ts — Every BIMBY source file under `lib/`, for the arrow scan (`arrows.ts`)
 *
 * Node only (reads the disk). Used by `contracts.test.ts` and the ladder runner.
 */

import fs from "node:fs"
import path from "node:path"
import { bimbyOf, type SourceFile } from "./arrows"

export function bimbySources(root = "lib"): SourceFile[] {
  const walk = (d: string): string[] =>
    fs.readdirSync(d).flatMap((e) => {
      const p = path.posix.join(d, e)
      return fs.statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(e) ? [p] : []
    })
  return walk(root)
    .filter((p) => bimbyOf(p) && !/\.test\.tsx?$/.test(p))
    .map((p) => ({ path: p, text: fs.readFileSync(p, "utf8") }))
}
