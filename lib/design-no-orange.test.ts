/**
 * House rule guard: no orange (docs/DESIGN_STYLE.md → "No orange").
 *
 * Scans every CSS, TS and TSX file under `app/` and `components/` (plus the
 * shared chrome palettes in lib listed below) for colors the house paints in
 * the orange band. Amber and peach count as orange. A color a person picked
 * is stored in their data, not in this code, so it is never scanned.
 *
 * The band: hue 12°–44°, saturation ≥ 0.55, lightness 0.30–0.85. Browns,
 * tans and wood sit under the saturation or lightness floor; yellow and gold
 * start at 44°.
 *
 * A line that must keep an orange value (for example, to recognize an old
 * stored default and replace it) carries the marker `orange-ok` and a reason.
 */
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { describe, expect, it } from "vitest"

const ROOT = join(__dirname, "..")
const DIRS = ["app", "components"]
const EXTRA_FILES = ["lib/seasons.ts"]
const EXT = /\.(css|tsx?)$/
const SKIP = /\.test\.|\.spec\.|node_modules/

export function isOrange(r: number, g: number, b: number): boolean {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  if (max === min) return false
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h: number
  if (max === rn) h = ((gn - bn) / d) % 6
  else if (max === gn) h = (bn - rn) / d + 2
  else h = (rn - gn) / d + 4
  h *= 60
  if (h < 0) h += 360
  return h >= 12 && h < 44 && s >= 0.55 && l >= 0.3 && l <= 0.85
}

const HEX = /#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![0-9a-zA-Z_-])/g
const RGB = /rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/g
const TW = /\b(?:bg|text|border|ring|fill|stroke|from|to|via|outline|decoration|shadow|accent|caret)-(?:orange|amber)-\d{2,3}\b/g
const KEYWORD = /:\s*(?:dark)?orange\b/gi

export function orangeHits(line: string): string[] {
  if (line.includes("orange-ok")) return []
  const hits: string[] = []
  for (const m of line.matchAll(HEX)) {
    let hex = m[1]!
    if (hex.length === 3) hex = hex.replace(/./g, (c) => c + c)
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]
    if (isOrange(r, g, b)) hits.push(m[0])
  }
  for (const m of line.matchAll(RGB)) {
    if (isOrange(Number(m[1]), Number(m[2]), Number(m[3]))) hits.push(m[0])
  }
  for (const m of line.matchAll(TW)) hits.push(m[0])
  for (const m of line.matchAll(KEYWORD)) hits.push(m[0].trim())
  return hits
}

function walk(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (SKIP.test(p)) continue
    if (statSync(p).isDirectory()) walk(p, out)
    else if (EXT.test(name)) out.push(p)
  }
}

describe("no orange", () => {
  it("knows orange, amber and peach from the house inks", () => {
    expect(orangeHits("color: #f97316;")).toEqual(["#f97316"])
    expect(orangeHits("color: #f59e0b;")).toEqual(["#f59e0b"])
    expect(orangeHits("background: #e58a66;")).toEqual(["#e58a66"])
    expect(orangeHits("rgba(255, 120, 20, 0.7)")).toHaveLength(1)
    expect(orangeHits('className="bg-amber-50"')).toEqual(["bg-amber-50"])
    expect(orangeHits("color: orange;")).toEqual([": orange"])
    // House inks, browns and yellow stay clear.
    expect(orangeHits("#7d6bb8 #74c695 #9ad7ff #aacdb8 #121266 #b42318")).toEqual([])
    expect(orangeHits("#8a5a2a #804000 #ffd54a")).toEqual([])
    expect(orangeHits('const X = "#e89b6c" // orange-ok: old default')).toEqual([])
  })

  it("leaves no house-painted orange in app/ and components/", () => {
    const files: string[] = []
    for (const d of DIRS) walk(join(ROOT, d), files)
    for (const f of EXTRA_FILES) files.push(join(ROOT, f))
    const found: string[] = []
    for (const file of files) {
      const lines = readFileSync(file, "utf8").split("\n")
      lines.forEach((line, i) => {
        const hits = orangeHits(line)
        if (hits.length) found.push(`${relative(ROOT, file)}:${i + 1} ${hits.join(" ")}`)
      })
    }
    expect(found).toEqual([])
  })
})
