#!/usr/bin/env node
/**
 * scripts/bim-new-lines.mjs — `npm run bim:new-lines`: the BIM chat lines no line set holds yet, as drafts to label.
 *
 *   npm run bim:new-lines                       lines since 2026-11-21
 *   npm run bim:new-lines -- --since 2026-12-04 lines since that day
 *
 * It runs `lib/bim-scorecard/new-lines.live.test.ts` in vitest, so the pure readers are the ones the lab uses.
 */
import { spawnSync } from "node:child_process"

const args = process.argv.slice(2)
const env = { ...process.env, BIM_NEW_LINES: "1" }
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--since") env.BIM_NEW_LINES_SINCE = args[++i]
  else {
    console.error(`unknown option ${args[i]}`)
    process.exit(2)
  }
}
const run = spawnSync("npx", ["vitest", "run", "lib/bim-scorecard/new-lines.live.test.ts", "--silent=false", "--dir", "lib/bim-scorecard"], { stdio: "inherit", env })
process.exit(run.status ?? 1)
