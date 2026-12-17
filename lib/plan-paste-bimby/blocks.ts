/**
 * lib/plan-paste-bimby/blocks.ts — A pasted plan document, cut into blocks
 *
 * Pure. A doc copied from a page or a doc editor loses its markup: headings are
 * short lines, bullets keep `•` or `1.`, and a table comes out one cell per
 * line. This file puts the shape back: the title and meta line, section
 * headings, sub-headings (a line that ends in a colon), list items, paragraphs,
 * and tables (header cells, then rows of the same width).
 */

export interface PlanTable {
  title: string
  headers: string[]
  rows: string[][]
}

export type Block =
  | { kind: "heading"; text: string }
  | { kind: "sub"; text: string }
  | { kind: "item"; text: string }
  | { kind: "para"; text: string }
  | { kind: "table"; table: PlanTable }

export interface PlanSection {
  title: string
  blocks: Block[]
}

export interface PlanDoc {
  title: string
  /** The meta line under the title ("Dec 16, 2026 · @someone"), when there is one. */
  meta: string
  /** `@name` on the meta line. */
  author: string
  sections: PlanSection[]
}

const BULLET = /^[•▪◦●○■□‣⁃*–—-]\s+/
const NUMBER = /^\(?\d{1,2}[.)]\s+/
const VALUE = /^[−\-+$€£~≈]?\s?\d|%$|^[—–-]$/

export function clean(text: string): string {
  return text.replace(/[   ]/g, " ").replace(/\s+/g, " ").trim()
}

export function stripMarker(text: string): string {
  return clean(text.replace(BULLET, "").replace(NUMBER, ""))
}

function isMarked(line: string): boolean {
  return BULLET.test(line) || NUMBER.test(line)
}

/** A short label that could be a table header cell. */
function headerish(line: string): boolean {
  if (line.length > 32 || line.split(" ").length > 5) return false
  if (/[.:;,!?]$/.test(line) || isMarked(line) || VALUE.test(line)) return false
  return /^[A-Z“"'‘(]/.test(line)
}

/** A cell a table row may start with: short, not a lead-in line, not a list item. */
function firstCellOk(line: string): boolean {
  if (line.length > 48 || /:$/.test(line) || isMarked(line)) return false
  // A row starts with a label, not a sentence ("After the launch: decide whether to tour.").
  return !(/\.$/.test(line) && line.split(" ").length >= 4)
}

function cellOk(line: string): boolean {
  return !isMarked(line) && !(line.length > 12 && /:$/.test(line))
}

const DAYISH = /^(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d|^\d{4}-\d{2}-\d{2}|^(?:week|day)\s+\d/i

/** What sort of cell: a number, a day, a label, or longer text. */
function cellClass(cell: string): string {
  if (DAYISH.test(cell)) return "day"
  if (VALUE.test(cell) || /^\$?\d[\d.,]*\s*(?:%|k|s)?(?:\s*\(.*\))?$/.test(cell)) return "num"
  return cell.length > 32 ? "text" : "label"
}

/** How alike each column's cells are. 1 means every column holds one sort of cell. */
function columnLikeness(rows: string[][], width: number): number {
  let sum = 0
  for (let c = 0; c < width; c++) {
    const tally = new Map<string, number>()
    for (const row of rows) {
      const k = cellClass(row[c] ?? "")
      tally.set(k, (tally.get(k) ?? 0) + 1)
    }
    sum += Math.max(...tally.values()) / rows.length
  }
  return sum / width
}

/** Try a table at line `i`. Returns it and how many lines it took, or null. */
function readTable(lines: string[], i: number): { headers: string[]; rows: string[][]; used: number } | null {
  let run = 0
  while (i + run < lines.length && headerish(lines[i + run]!)) run++
  if (run < 2) return null
  let best: { headers: string[]; rows: string[][]; used: number; score: number } | null = null
  for (let width = 2; width <= Math.min(run, 6); width++) {
    const headers = lines.slice(i, i + width)
    const rows: string[][] = []
    let at = i + width
    while (at + width <= lines.length) {
      const row = lines.slice(at, at + width)
      if (!firstCellOk(row[0]!) || !row.every(cellOk)) break
      rows.push(row)
      at += width
    }
    if (!rows.length || (rows.length < 2 && width < 3)) continue
    const score = rows.length * width * columnLikeness(rows, width) ** 2
    if (!best || score > best.score + 0.01) best = { headers, rows, used: at - i, score }
  }
  return best ? { headers: best.headers, rows: best.rows, used: best.used } : null
}

/** A heading: a short unmarked line, no closing punctuation, followed by more text. */
function headingAt(lines: string[], i: number): boolean {
  const line = lines[i]!
  if (line.length > 60 || isMarked(line) || /[.:;,!?”"]$/.test(line)) return false
  if (VALUE.test(line) || DAYISH.test(line)) return false
  const next = lines[i + 1]
  return next !== undefined && (next.length > line.length || isMarked(next) || /:$/.test(next))
}

const META = /\b(?:19|20)\d{2}\b|@\w/

/** The doc, cut into sections of blocks. Every line lands in exactly one block. */
export function readBlocks(text: string): PlanDoc {
  const lines = text.split(/\r?\n/).map(clean).filter(Boolean)
  let i = 0
  let title = ""
  let meta = ""
  if (lines.length && lines[0]!.length <= 120 && !isMarked(lines[0]!)) {
    title = lines[0]!.replace(/[.:]$/, "")
    i = 1
  }
  if (lines[i] && lines[i]!.length <= 80 && META.test(lines[i]!) && !/[.]$/.test(lines[i]!)) {
    meta = lines[i]!
    i++
  }
  const author = /@([\w.-]+)/.exec(meta)?.[1] ?? ""
  const sections: PlanSection[] = []
  let current: PlanSection = { title: "", blocks: [] }
  let lastLabel = ""
  const push = (block: Block) => current.blocks.push(block)
  while (i < lines.length) {
    const line = lines[i]!
    const table = readTable(lines, i)
    if (table) {
      push({ kind: "table", table: { title: lastLabel || current.title, headers: table.headers, rows: table.rows } })
      i += table.used
      continue
    }
    if (headingAt(lines, i)) {
      if (current.title || current.blocks.length) sections.push(current)
      current = { title: line, blocks: [] }
      lastLabel = line
      i++
      continue
    }
    if (/:$/.test(line) && line.length <= 140) {
      const text = stripMarker(line).replace(/:$/, "")
      push({ kind: "sub", text })
      lastLabel = text
      i++
      continue
    }
    if (isMarked(line)) push({ kind: "item", text: stripMarker(line) })
    else push({ kind: "para", text: line })
    i++
  }
  if (current.title || current.blocks.length) sections.push(current)
  return { title, meta, author, sections }
}
