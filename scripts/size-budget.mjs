#!/usr/bin/env node
/**
 * scripts/size-budget.mjs: gate on the static export's size (`npm run budget`).
 *
 * Reads `out/` (run `npm run build` first) and compares to `scripts/budgets.json`.
 * Measured: first-load JS (the scripts `index.html` pulls, gzipped), all JS
 * (gzipped), the biggest single chunk, CSS, and image weight in `out/`
 * (count and largest file over the image limit). Exits 1 when any ceiling is
 * passed. `--json` prints the numbers; `--update` rewrites the ceilings to
 * current + 10% (do that on purpose, in a commit that says why).
 *
 * Images: `public/` is private and not in CI, so the image budgets only bite
 * on a full local build. Lazy-load a room or compress its art; do not raise
 * the ceiling to make a build pass.
 */
import fs from "node:fs"
import path from "node:path"
import zlib from "node:zlib"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const out = path.join(root, "out")
const budgetFile = path.join(root, "scripts", "budgets.json")
const args = new Set(process.argv.slice(2))

if (!fs.existsSync(path.join(out, "index.html"))) {
  console.error("[budget] no out/index.html. Run `npm run build` first.")
  process.exit(2)
}

function walk(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, acc)
    else acc.push(p)
  }
  return acc
}
const gz = (file) => zlib.gzipSync(fs.readFileSync(file), { level: 6 }).length
const kb = (n) => Math.round(n / 1024)

const files = walk(out)
const js = files.filter((f) => f.endsWith(".js") && f.includes(`${path.sep}_next${path.sep}static`))
const css = files.filter((f) => f.endsWith(".css") && f.includes(`${path.sep}_next${path.sep}static`))
const images = files.filter((f) => /\.(png|jpe?g|webp|gif)$/i.test(f))

const html = fs.readFileSync(path.join(out, "index.html"), "utf8")
const initial = [...html.matchAll(/<script[^>]+src="([^"]+\.js)"/g)]
  .map((m) => path.join(out, m[1].replace(/^\//, "")))
  .filter((f) => fs.existsSync(f))

const budget = JSON.parse(fs.readFileSync(budgetFile, "utf8"))
const imageLimit = budget.imageLimitKb * 1024
const measured = {
  firstLoadJsGzKb: kb(initial.reduce((n, f) => n + gz(f), 0)),
  totalJsGzKb: kb(js.reduce((n, f) => n + gz(f), 0)),
  largestChunkKb: kb(Math.max(...js.map((f) => fs.statSync(f).size))),
  cssKb: kb(css.reduce((n, f) => n + fs.statSync(f).size, 0)),
  imagesOverLimit: images.filter((f) => fs.statSync(f).size > imageLimit).length,
  imagesTotalMb: Math.round(images.reduce((n, f) => n + fs.statSync(f).size, 0) / 1048576),
}

if (args.has("--update")) {
  for (const k of Object.keys(measured)) {
    if (k in budget.max) budget.max[k] = Math.ceil(measured[k] * 1.1)
  }
  fs.writeFileSync(budgetFile, JSON.stringify(budget, null, 2) + "\n")
  console.log("[budget] ceilings rewritten to measured + 10%")
}

if (args.has("--json")) console.log(JSON.stringify(measured, null, 2))

let failed = 0
for (const [k, max] of Object.entries(budget.max)) {
  const v = measured[k]
  const ok = v <= max
  if (!ok) failed++
  console.log(`[budget] ${ok ? "ok  " : "OVER"} ${k}: ${v} (max ${max})`)
}
process.exit(failed ? 1 : 0)
