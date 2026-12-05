#!/usr/bin/env node
/**
 * Print follower / following / post counts for public Instagram accounts.
 * No login, no key. See `lib/instagram-public-counts.mjs`.
 *
 *   npm run ig:counts -- nasa natgeo
 *   npm run ig:counts -- --json https://instagram.com/nasa
 */
import { fetchInstagramPublicCounts } from "../lib/instagram-public-counts.mjs"

const args = process.argv.slice(2)
const json = args.includes("--json")
const handles = args.filter((a) => a !== "--json")
if (handles.length === 0) {
  console.error("Usage: npm run ig:counts -- <username> [more…] [--json]")
  process.exit(2)
}

const fmt = (n) => (n === null || n === undefined ? "-" : n.toLocaleString("en-US"))
let failed = 0
const out = []
for (const [i, h] of handles.entries()) {
  if (i > 0) await new Promise((r) => setTimeout(r, 1500))
  try {
    const c = await fetchInstagramPublicCounts(h)
    if (json) out.push(c)
    else console.log(`@${c.handle}  followers ${fmt(c.followers)}  following ${fmt(c.following)}  posts ${fmt(c.posts)}`)
  } catch (err) {
    failed++
    if (json) out.push({ input: h, error: err.message })
    else console.error(err.message)
  }
}
if (json) console.log(JSON.stringify(out, null, 2))
process.exit(failed ? 1 : 0)
