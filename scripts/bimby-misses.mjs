#!/usr/bin/env node
/**
 * scripts/bimby-misses.mjs — Miss rate per BIMBY per week (soft parse plan S0)
 *
 *   npm run bimby:misses      reads data/bimby-misses/*.jsonl (kind `bimby-turn`, `lib/agents/bimby-misses.ts`)
 *   BIMBY_MISSES_USER=3 npm run bimby:misses      the same for user 3 (data/users/3/)
 *
 * It also reads `bimby-turn` rows from `data/bim-flow-runs/`: a hub started before 2026-12-21 files them there.
 *
 * A row whose `read` is `none` or `error` is a miss. Prints one line per BIMBY and ISO week: requests, misses,
 * the rate, how many misses the soft parse then read (`soft`), and the tools most read. BIMBY_MISSES_DIR points it at other folders (joined by ":").
 * Plan: `docs/BIMBY_SOFT_PARSE_PLAN.md` S0.
 */
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const MISS = new Set(["none", "error"])

/** ISO week of a `YYYY-MM-DD` day, as `YYYY-Www`. */
export function isoWeek(day) {
  const d = new Date(`${day}T12:00:00Z`)
  const dow = (d.getUTCDay() + 6) % 7
  d.setUTCDate(d.getUTCDate() - dow + 3)
  const year = d.getUTCFullYear()
  // d is now the Thursday of its week; that Thursday's year owns the week.
  const week = Math.floor((d - Date.UTC(year, 0, 1)) / 86400000 / 7) + 1
  return `${year}-W${String(week).padStart(2, "0")}`
}

/** Rows (the `record` of each archived line) → one summary per BIMBY and week, oldest week first. */
export function summarizeMisses(rows) {
  const by = new Map()
  const seen = new Set()
  for (const r of rows) {
    if (!r || typeof r.bimby !== "string" || typeof r.read !== "string" || typeof r.day !== "string") continue
    // A line sent twice (a retried post) counts once.
    if (r.lineId) {
      const key = `${r.bimby}|${r.lineId}`
      if (seen.has(key)) continue
      seen.add(key)
    }
    const key = `${r.bimby}|${isoWeek(r.day)}`
    const s = by.get(key) ?? { bimby: r.bimby, week: isoWeek(r.day), lines: 0, misses: 0, none: 0, error: 0, soft: 0, reads: {} }
    s.lines++
    if (MISS.has(r.read)) {
      s.misses++
      s[r.read]++
      if (typeof r.soft === "string" && r.soft !== "none" && r.soft !== "ask") s.soft++
    } else s.reads[r.read] = (s.reads[r.read] ?? 0) + 1
    by.set(key, s)
  }
  return [...by.values()]
    .map((s) => ({ ...s, rate: s.lines ? s.misses / s.lines : 0 }))
    .sort((a, b) => a.week.localeCompare(b.week) || a.bimby.localeCompare(b.bimby))
}

/** Reads every archived line in a folder; a broken line is skipped. */
export function readRows(dir) {
  if (!fs.existsSync(dir)) return []
  const rows = []
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith(".jsonl")).sort()) {
    for (const line of fs.readFileSync(path.join(dir, f), "utf8").split("\n")) {
      if (!line.trim()) continue
      try {
        const o = JSON.parse(line)
        if (o.kind === "bimby-turn" && o.record) rows.push(o.record)
      } catch {}
    }
  }
  return rows
}

export function formatSummary(sums) {
  if (!sums.length) return "No BIMBY turns logged yet."
  const out = ["week      bimby             lines  misses  rate   none error  soft  top reads"]
  for (const s of sums) {
    const top = Object.entries(s.reads).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => `${k} ${n}`).join(", ")
    out.push(
      `${s.week}  ${s.bimby.padEnd(16)}  ${String(s.lines).padStart(5)}  ${String(s.misses).padStart(6)}  ${(s.rate * 100).toFixed(0).padStart(3)}%  ${String(s.none).padStart(4)} ${String(s.error).padStart(5)}  ${String(s.soft).padStart(4)}  ${top}`,
    )
  }
  return out.join("\n")
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
  const base = process.env.BIMBY_MISSES_USER ? path.join(root, "data", "users", process.env.BIMBY_MISSES_USER) : path.join(root, "data")
  const dirs = process.env.BIMBY_MISSES_DIR ? process.env.BIMBY_MISSES_DIR.split(":") : [path.join(base, "bimby-misses"), path.join(base, "bim-flow-runs")]
  console.log(formatSummary(summarizeMisses(dirs.flatMap(readRows))))
}
