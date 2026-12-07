#!/usr/bin/env node
/**
 * Hold the room registry (`lib/rooms/index.ts`) to the disk.
 * Fails when a room names a README, store, route, or BIMBY folder that does
 * not exist, when an id repeats, or when an `APP_TABS` desk tab has no room.
 * Usage: node scripts/rooms-check.mjs
 */
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const read = (p) => readFileSync(path.join(root, p), "utf8")
const problems = []

const registry = read("lib/rooms/index.ts")
const rooms = [...registry.matchAll(/defineRoom\(\{([^}]*)\}\)/g)].map(([, body]) => {
  const str = (k) => body.match(new RegExp(`\\b${k}: "([^"]*)"`))?.[1]
  const list = (k) => [...(body.match(new RegExp(`\\b${k}: \\[([^\\]]*)\\]`))?.[1] ?? "").matchAll(/"([^"]*)"/g)].map((m) => m[1])
  return { id: str("id"), tab: str("tab"), readme: str("readme"), stores: list("stores"), routes: list("routes"), bimbies: list("bimbies") }
})

const ids = new Set()
for (const r of rooms) {
  if (ids.has(r.id)) problems.push(`duplicate room id: ${r.id}`)
  ids.add(r.id)
  for (const p of [r.readme, ...r.stores, ...r.routes, ...r.bimbies]) {
    if (!p || !existsSync(path.join(root, p))) problems.push(`room ${r.id}: missing path ${p}`)
  }
}

const nav = read("lib/app-navigation.ts")
const tabs = [...(nav.match(/APP_TABS = \[([^\]]*)\]/)?.[1] ?? "").matchAll(/"([^"]*)"/g)].map((m) => m[1])
const covered = new Set(rooms.map((r) => r.tab).filter(Boolean))
for (const t of tabs) if (!covered.has(t)) problems.push(`desk tab "${t}" has no room in lib/rooms/index.ts`)
for (const r of rooms) if (r.tab && !tabs.includes(r.tab)) problems.push(`room ${r.id}: tab "${r.tab}" is not in APP_TABS`)

if (problems.length) {
  console.error(problems.map((p) => `rooms-check: ${p}`).join("\n"))
  process.exit(1)
}
console.log(`rooms-check: ${rooms.length} rooms ok`)
