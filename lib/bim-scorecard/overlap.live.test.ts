/**
 * Opt-in: the lane overlap report (L1, `docs/LEARN_AND_PRUNE_PLAN.md`) from the newest saved shadow run, with no
 * replay. Run with `npm run bim:overlap`. `npm run bim:shadow` writes the same report after a fresh replay.
 * Reads and writes only gitignored `data/bim-shadow/`.
 */
import fs from "node:fs"
import path from "node:path"
import { describe, it } from "vitest"
import { formatOverlap, overlapReport } from "./overlap"
import type { ShadowRow } from "./shadow"

const OUT = "data/bim-shadow"

describe.skipIf(!process.env.BIM_OVERLAP)("lane overlap, from the newest shadow run", () => {
  it("writes the overlap report", () => {
    const newest = fs.existsSync(OUT) ? fs.readdirSync(OUT).filter((f) => f.endsWith("-shadow.json")).sort().at(-1) : undefined
    if (!newest) {
      console.log("overlap: no shadow run yet. Run `npm run bim:shadow` first.")
      return
    }
    const run = JSON.parse(fs.readFileSync(path.join(OUT, newest), "utf8")) as { at?: string; rows?: ShadowRow[] }
    const rep = overlapReport(run.rows ?? [])
    const file = path.join(OUT, newest.replace(/-shadow\.json$/, "-overlap.md"))
    fs.writeFileSync(file, formatOverlap(rep, [`From \`${newest}\` (${run.at ?? "unknown time"}), ${rep.all.lines} lines.`]))
    console.log(`overlap: ${rep.verdict}. ${rep.why} → ${file}`)
  })
})
