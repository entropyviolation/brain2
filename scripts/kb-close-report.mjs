#!/usr/bin/env node
/**
 * scripts/kb-close-report.mjs — Read the phone deck's close log and say what closes it.
 *
 * Reads `data/phone-kb-close-log.jsonl` (written by `POST /api/phone-kb-log`, see components/Mobile/README.md,
 * "Keycap deck"). Prints counts by kind and reason, what the outside tap hit, and the last few closes with
 * their crumbs. `--since 2026-12-02T20:00` keeps lines at or after that time; `--last 10` sets the tail.
 */
import fs from "node:fs"
import path from "node:path"

const args = process.argv.slice(2)
const flag = (name) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
// Log times are UTC (`…Z`). A --since with no zone is read as UTC too, not as this Mac's local time.
const sinceText = flag("--since")
const since = sinceText ? Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(sinceText) || !sinceText.includes("T") ? sinceText : `${sinceText}Z`) : 0
const tail = Number(flag("--last") ?? 8)
const file = path.join(process.cwd(), "data", "phone-kb-close-log.jsonl")
if (!fs.existsSync(file)) {
  console.log(`No log yet at ${file}. Is the Mac's dev server running, and was it restarted after the endpoint was added?`)
  process.exit(0)
}

const rows = []
for (const line of fs.readFileSync(file, "utf8").split("\n")) {
  if (!line.trim()) continue
  try {
    const row = JSON.parse(line)
    if (!since || Date.parse(row.at) >= since) rows.push(row)
  } catch {
    /* a cut line */
  }
}

const count = (key) => {
  const map = new Map()
  for (const row of rows) {
    const k = key(row)
    if (k) map.set(k, (map.get(k) ?? 0) + 1)
  }
  return [...map].sort((a, b) => b[1] - a[1])
}
const show = (title, list) => {
  console.log(`\n${title}`)
  for (const [k, n] of list.slice(0, 12)) console.log(`  ${String(n).padStart(4)}  ${k}`)
}

console.log(`${rows.length} lines${since ? ` since ${new Date(since).toISOString()}` : ""}`)
show("By kind and reason", count((r) => `${r.kind ?? "close"}${r.asked ? " (asked)" : ""}: ${r.reason ?? r.where ?? r.message ?? ""}`))
show("Outside tap before a close", count((r) => ((r.kind ?? "close") === "close" ? (r.outside || "(none)").replace(/"[^"]*"/, '"…"') : "")))
show("Field", count((r) => r.field))
console.log(`\nLast ${Math.min(tail, rows.length)}`)
for (const r of rows.slice(-tail)) {
  console.log(`- ${r.at} ${r.kind ?? "close"} ${r.asked ? "asked " : ""}${r.reason ?? r.where ?? ""} | field ${r.field || "-"} | board ${r.board ?? "-"} | outside ${r.outside || "-"} ${r.sinceOutsideMs ?? ""}ms | key ${r.sinceKeyMs ?? "-"}ms`)
  for (const c of r.crumbs ?? []) console.log(`    ${c}`)
}
