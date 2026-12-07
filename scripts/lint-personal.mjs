#!/usr/bin/env node
/**
 * scripts/lint-personal.mjs — Hold the line on single-person assumptions
 *
 * Brain2 is for a trusted circle (`docs/PEOPLE_AND_KEYS.md` → Trusted circle
 * first). A place, name, timezone or unit from one life belongs in that
 * person's settings or data, not in tracked source. Two kinds of rule:
 *
 * 1. Private denylist (`data/private/personal-denylist.txt`, gitignored, or the
 *    file named by `BRAIN2_PERSONAL_DENYLIST`). One string per line, `#` for
 *    comments, matched case-insensitively. Any hit fails. The output names
 *    the file, line and rule number, never the string, so a log does not leak
 *    the list. With no file the check says so and runs the built-ins only.
 * 2. Built-in rules for classes of default (a home city, a fixed
 *    timezone, a fixed temperature unit). Code that already does this is
 *    recorded in `scripts/lint-personal.baseline.json` as counts per file and
 *    rule. A count above its baseline, or a new file, fails. Fixing one lowers
 *    the baseline: run `npm run lint:personal -- --write-baseline`.
 *
 * Reference data (airport timezones, tide stations) and fixtures are in the
 * baseline too, as they are lookups and not a default for the person.
 *
 *   npm run lint:personal
 */
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const BASELINE_FILE = path.join(ROOT, "scripts", "lint-personal.baseline.json")
const DEFAULT_DENYLIST = path.join(ROOT, "data", "private", "personal-denylist.txt")

export const SCAN_DIRS = ["lib", "components", "app", "hooks", "scripts", "electron", "extensions", "types"]
const CODE_EXT = /\.(ts|tsx|mjs|js|cjs|mts)$/
const SKIP = /(\.test\.|\.spec\.|\/__tests__\/|\/fixtures?\/|lint-personal)/

/** Built-in rules: a class of default, not one sentence. */
export const RULES = [
  { id: "home-city", why: "A home city as a default. Ask the person in settings.", re: /\b(San Diego|La Jolla)\b/g },
  { id: "tz-literal", why: "A fixed IANA timezone. Read the person's timezone setting.", re: /["'`](?:America|Europe|Asia|Australia|Pacific|Atlantic|Africa)\/[A-Z][A-Za-z_]+(?:\/[A-Z][A-Za-z_]+)?["'`]/g },
  { id: "fixed-unit", why: "A fixed temperature unit. Read the person's units setting.", re: /temperature_unit["'`]?\s*,\s*["'`]fahrenheit|°F\b/g },
]

/** `data/private/personal-denylist.txt` → trimmed lowercase terms. No file → null. */
export function readDenylist(file = process.env.BRAIN2_PERSONAL_DENYLIST || DEFAULT_DENYLIST) {
  let text
  try {
    text = fs.readFileSync(file, "utf8")
  } catch {
    return null
  }
  return text
    .split("\n")
    .map((l) => l.trim().toLowerCase())
    .filter((l) => l && !l.startsWith("#"))
}

/** Hits in one file's text: `{ rule, line }`. A denylist hit's rule is `denylist:<n>`; the term is not kept. */
export function scanText(text, denylist = /** @type {string[] | null} */ (null)) {
  const hits = []
  const lines = text.split("\n")
  lines.forEach((raw, i) => {
    for (const r of RULES) {
      r.re.lastIndex = 0
      const n = (raw.match(r.re) || []).length
      for (let k = 0; k < n; k++) hits.push({ rule: r.id, line: i + 1 })
    }
    if (denylist) {
      const low = raw.toLowerCase()
      denylist.forEach((term, idx) => {
        if (low.includes(term)) hits.push({ rule: `denylist:${idx + 1}`, line: i + 1 })
      })
    }
  })
  return hits
}

/** Tracked source files worth scanning. */
export function sourceFiles(root = ROOT) {
  const out = execFileSync("git", ["ls-files", "-z", "--", ...SCAN_DIRS], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
  return out
    .split("\0")
    .filter((f) => f && CODE_EXT.test(f) && !SKIP.test(`/${f}`))
    .filter((f) => fs.existsSync(path.join(root, f)))
}

/** `{ "<file>": { "<rule>": count } }` for built-in rules. Denylist hits are returned apart: they are never baselined. */
export function scanFiles(files, root = ROOT, denylist = /** @type {string[] | null} */ (null)) {
  const counts = {}
  const denied = []
  for (const f of files) {
    let text
    try {
      text = fs.readFileSync(path.join(root, f), "utf8")
    } catch {
      continue
    }
    for (const h of scanText(text, denylist)) {
      if (h.rule.startsWith("denylist:")) denied.push({ file: f, line: h.line, rule: h.rule })
      else {
        counts[f] ??= {}
        counts[f][h.rule] = (counts[f][h.rule] || 0) + 1
      }
    }
  }
  return { counts, denied }
}

/** What grew past the baseline. */
export function overBaseline(counts, baseline) {
  const over = []
  for (const [file, rules] of Object.entries(counts)) {
    for (const [rule, n] of Object.entries(rules)) {
      const allowed = baseline?.[file]?.[rule] ?? 0
      if (n > allowed) over.push({ file, rule, count: n, allowed })
    }
  }
  return over
}

function readBaseline() {
  try {
    return JSON.parse(fs.readFileSync(BASELINE_FILE, "utf8")).files ?? {}
  } catch {
    return {}
  }
}

export function run(argv = process.argv.slice(2)) {
  const denylist = readDenylist()
  const { counts, denied } = scanFiles(sourceFiles(), ROOT, denylist)

  if (argv.includes("--write-baseline")) {
    const sorted = Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)))
    fs.writeFileSync(BASELINE_FILE, `${JSON.stringify({ note: "Known single-person defaults. Counts may only go down. See scripts/lint-personal.mjs.", files: sorted }, null, 2)}\n`)
    console.log(`[lint-personal] baseline written: ${Object.keys(sorted).length} files`)
    return 0
  }

  if (!denylist) console.log("[lint-personal] no private denylist (data/private/personal-denylist.txt); built-in rules only")
  let failed = false
  for (const d of denied) {
    failed = true
    console.error(`${d.file}:${d.line}  ${d.rule}  private denylist match (term not shown)`)
  }
  for (const o of overBaseline(counts, readBaseline())) {
    failed = true
    const why = RULES.find((r) => r.id === o.rule)?.why ?? ""
    console.error(`${o.file}  ${o.rule}  ${o.count} found, ${o.allowed} allowed. ${why}`)
  }
  if (failed) {
    console.error("[lint-personal] failed. Move the value into settings or the person's data. Reference data may be baselined with --write-baseline.")
    return 1
  }
  console.log("[lint-personal] ok")
  return 0
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(run())
