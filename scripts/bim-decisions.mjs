#!/usr/bin/env node
/**
 * scripts/bim-decisions.mjs — The decision log (L0, docs/LEARN_AND_PRUNE_PLAN.md)
 *
 *   npm run bim:decisions    every live BIM chat turn in data/bim-flow-runs, joined to what came next
 *                            → data/bim-decisions/<stamp>-decisions.md and .jsonl
 *
 * Runs `lib/bim-scorecard/decisions.live.test.ts` in vitest. BIM_DECISIONS_SINCE=YYYY-MM-DD keeps newer turns.
 */
import { spawnSync } from "node:child_process"

const env = { ...process.env, BIM_DECISIONS: "1" }
const run = spawnSync("npx", ["vitest", "run", "lib/bim-scorecard/decisions.live.test.ts", "--silent=false"], { stdio: "inherit", env })
process.exit(run.status ?? 1)
