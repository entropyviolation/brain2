#!/usr/bin/env node
/**
 * scripts/bim-gate.mjs — The learned gate's offline steps (`docs/BIM_LEARNED_GATE_PLAN.md`, G0, G1 and G1.5)
 *
 *   npm run bim:gate-data    every labelled line as one gate row → data/bim-gate/rows.jsonl, counts printed
 *   npm run bim:gate-score   train on older days, test on newer ones: G1's table, then G1.5's offline two-level score
 *   npm run bim:gate-replay  G1.5: replay held-out lines with the gate narrowing lanes by kind (about 20 min)
 *
 * Each runs `lib/bim-gate/gate.live.test.ts` in vitest, which reads the gitignored sets and scorecards.
 */
import { spawnSync } from "node:child_process"

const mode = process.argv[2]
if (!["data", "score", "replay"].includes(mode)) {
  console.error("usage: node scripts/bim-gate.mjs data|score|replay")
  process.exit(2)
}
const env = { ...process.env, BIM_GATE: mode }
const run = spawnSync("npx", ["vitest", "run", "lib/bim-gate/gate.live.test.ts", "--silent=false", "--dir", "lib/bim-gate"], { stdio: "inherit", env })
process.exit(run.status ?? 1)
