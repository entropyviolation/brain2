#!/usr/bin/env node
/**
 * Node entry for `npm run location:import -- <file> [--dry]`. Loads the
 * TypeScript importer via jiti so `@/` aliases match the app.
 */
import { createRequire } from "node:module"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { installPhoneHubGlobals } from "./phone-hub-polyfill.mjs"

installPhoneHubGlobals()

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(here, "..")
const require = createRequire(import.meta.url)
const jiti = require("jiti")(path.join(here, "location-import.ts"), {
  alias: { "@": root },
  interopDefault: true,
  esmResolve: true,
})
await jiti("./location-import.ts").main(process.argv.slice(2))
