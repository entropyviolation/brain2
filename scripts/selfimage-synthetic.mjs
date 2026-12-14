#!/usr/bin/env node
/**
 * scripts/selfimage-synthetic.mjs — `npm run selfimage:synthetic`: run the synthetic lives (lib/synthetic-lives/)
 * through the Self-image pipeline and print the scorecard table and each life's misses. Runs in vitest for the `@/` alias.
 */
import { spawnSync } from "node:child_process"
const r = spawnSync("npx", ["vitest", "run", "lib/synthetic-lives/synthetic.test.ts"], { stdio: "inherit", env: { ...process.env, SELFIMAGE_SYNTHETIC_PRINT: "1" } })
process.exit(r.status ?? 1)
