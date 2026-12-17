#!/usr/bin/env node
/**
 * scripts/bim-shadow.mjs — The lane shadow check (R1, docs/RULE_LADDER_PLAN.md)
 *
 *   npm run bim:shadow    replay every labelled line until the ladder answers → data/bim-shadow/<stamp>-shadow.md
 *
 * Runs `lib/bim-scorecard/shadow.live.test.ts` in vitest, which reads the gitignored sets and the vault copy.
 * BIM_SHADOW_LIMIT=N keeps the first N lines.
 */
import { spawnSync } from "node:child_process"

const env = { ...process.env, BIM_SHADOW: "1" }
const run = spawnSync("npx", ["vitest", "run", "lib/bim-scorecard/shadow.live.test.ts", "--silent=false"], { stdio: "inherit", env })
process.exit(run.status ?? 1)
