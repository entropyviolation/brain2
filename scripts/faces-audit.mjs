#!/usr/bin/env node
/**
 * Node entry for `npm run faces:audit -- [--user <n> | --file <path>] [--text]`. Loads the TypeScript audit via
 * jiti so `@/` aliases match the app. Reads only.
 */
import { createRequire } from "node:module"
import path from "node:path"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(here, "..")
const require = createRequire(import.meta.url)
const jiti = require("jiti")(path.join(here, "faces-audit.ts"), {
  alias: { "@": root },
  interopDefault: true,
  esmResolve: true,
})
process.exitCode = jiti("./faces-audit.ts").main(process.argv.slice(2))
