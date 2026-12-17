#!/usr/bin/env node
/**
 * scripts/rule-ladder.mjs — The rule ladder's cards (R0, docs/RULE_LADDER_PLAN.md)
 *
 *   npm run rules:ladder    one card per lane and skill, with the newest shadow check, then the door's moves
 *                           against last night → data/rule-ladder/latest.md (the nightly loop runs it last)
 *
 * Runs `lib/rule-ladder/ladder.live.test.ts` in vitest. Code only, about 90 s (most of it imports).
 */
import { spawnSync } from "node:child_process"

const env = { ...process.env, RULE_LADDER: "1" }
const run = spawnSync("npx", ["vitest", "run", "lib/rule-ladder/ladder.live.test.ts", "--silent=false"], { stdio: "inherit", env })
process.exit(run.status ?? 1)
