#!/usr/bin/env node
/**
 * scripts/bim-overlap.mjs — The lane overlap report (L1, docs/LEARN_AND_PRUNE_PLAN.md)
 *
 *   npm run bim:overlap    newest data/bim-shadow/*-shadow.json → <same stamp>-overlap.md, no replay
 *
 * Runs `lib/bim-scorecard/overlap.live.test.ts` in vitest.
 */
import { spawnSync } from "node:child_process"

const env = { ...process.env, BIM_OVERLAP: "1" }
const run = spawnSync("npx", ["vitest", "run", "lib/bim-scorecard/overlap.live.test.ts", "--silent=false"], { stdio: "inherit", env })
process.exit(run.status ?? 1)
