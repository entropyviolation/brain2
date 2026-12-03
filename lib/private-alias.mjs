/**
 * lib/private-alias.mjs — Aliases for private data that never goes in git
 *
 * Each `@private/<name>` points at `data/private/<name>.ts` (gitignored) when it exists, and at the
 * committed empty stand-in otherwise. Used by `next.config.mjs` and `vitest.config.ts`.
 */

import fs from "node:fs"
import path from "node:path"

const STUBS = {
  "bim-tests-real": "lib/bim-flow/tests-real.empty.ts",
}

/** @param {string} root @param {boolean} [relative] */
export function privateAliases(root, relative = false) {
  /** @type {Record<string, string>} */
  const out = {}
  for (const [name, stub] of Object.entries(STUBS)) {
    const own = `data/private/${name}.ts`
    const file = fs.existsSync(path.join(root, own)) ? own : stub
    out[`@private/${name}`] = relative ? `./${file}` : path.join(root, file)
  }
  return out
}
