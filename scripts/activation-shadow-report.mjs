#!/usr/bin/env node
/**
 * Node entry for `npm run activation:shadow -- [--user <n>] [--days <n>] [--text]`. Loads the TypeScript report via
 * jiti so `@/` aliases match the app. Reads only.
 */
import { createRequire } from "node:module"
import path from "node:path"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(here, "..")
const require = createRequire(import.meta.url)
const jiti = require("jiti")(path.join(here, "activation-shadow-report.ts"), {
  alias: { "@": root },
  interopDefault: true,
  esmResolve: true,
})
process.exitCode = jiti("./activation-shadow-report.ts").main(process.argv.slice(2))
