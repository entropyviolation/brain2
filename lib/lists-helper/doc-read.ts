/**
 * lib/lists-helper/doc-read.ts — A pasted document read into rows: title, status, notes, section (pure, code only)
 *
 * The doc is what a chat box delivers when a page of tables is copied: every table cell on its own line, or a row
 * on one line with tabs or pipes between cells. A table starts at a header row ("Idea / Status / Extent & notes",
 * "Headline / Verdict", "Old idea / Current plan"). The line right above a header row names the section. A legend
 * table whose first column is the status ("Status / Meaning") teaches the status words and gives no rows. Lines
 * outside every table are kept as prose, so a planner can still tie a sentence to an item. Nothing is matched or
 * written here. Used by `doc-update.ts`.
 */

export interface DocRow {
  /** The first cell: the idea, headline or name. */
  title: string
  /** The status word, as the legend spells it ("Partial"). Absent when the table has no status column. */
  status?: string
  /** What came after the status word in its cell ("→ strong base", "(test on phone)"). */
  qualifier?: string
  /** The other cells, labeled by their header ("Extent & notes: …"). */
  notes: string[]
  /** The section the table sits under, cleaned. */
  section?: string
  /** The header of the table it came from, joined ("Headline / Verdict"). */
  table: string
}

export interface DocRead {
  rows: DocRow[]
  /** Status words, in the order the legend gives them (else the order they were met). */
  statuses: string[]
  /** Lines outside every table, for tying sentences to items. */
  prose: string[]
}

/** Status words most audit and backlog docs use. A legend in the doc adds its own and sets the order. */
const DEFAULT_STATUSES = ["Built", "Done", "Partial", "In progress", "Doing", "Planned", "Todo", "Not started", "Missing", "Blocked", "Shifted", "Dropped"]

/** Words a header cell is made of. A row whose every cell is one of these is a header row. */
const HEADER_WORDS = new Set([
  "idea", "ideas", "item", "items", "task", "tasks", "name", "title", "feature", "features", "headline", "thing",
  "status", "state", "verdict", "progress", "stage",
  "notes", "note", "extent", "extent & notes", "extent and notes", "details", "detail", "description", "comment", "comments", "why", "evidence",
  "meaning", "old idea", "current plan", "plan", "where", "owner",
])
const STATUS_HEADERS = new Set(["status", "state", "verdict", "progress", "stage"])

/** One cell, one line. Quotes come off only when they wrap the whole cell ("“A lot on iOS”"). */
const clean = (s: string) => {
  const t = s.replace(/\s+/g, " ").trim()
  return /^[“"][^“”"]*[”"]$/.test(t) ? t.slice(1, -1).trim() : t
}
const cellsOf = (line: string): string[] => {
  if (line.includes("\t")) return line.split("\t").map(clean).filter(Boolean)
  if (/^\s*\|.*\|\s*$/.test(line)) return line.trim().replace(/^\||\|$/g, "").split("|").map(clean)
  return [clean(line)]
}
const isHeaderCell = (c: string) => HEADER_WORDS.has(c.toLowerCase().replace(/[:.]$/, ""))
const isRule = (line: string) => /^\s*\|?\s*:?-{3,}/.test(line) || /^\s*[-=_*]{3,}\s*$/.test(line)

/** A section name as it reads best as a tag: no trailing colon, no "(…)" aside. */
export function sectionName(s: string): string {
  return s.replace(/\s*\([^)]*\)\s*/g, " ").replace(/[:.]+$/, "").replace(/\s+/g, " ").trim()
}

/** The status word a cell starts with, and the rest of the cell. Null when it starts with none. */
export function statusOf(cell: string, known: readonly string[]): { status: string; qualifier?: string } | null {
  const s = clean(cell)
  // "Mostly Built", "Large Partial", "Partial → active", "Missing / Planned", "Shifted: game is out of repo".
  const lead = /^(?:mostly|largely|large|partly|still|now)\s+/i.exec(s)
  const body = lead ? s.slice(lead[0].length) : s
  const byLength = [...known].sort((a, b) => b.length - a.length)
  for (const k of byLength) {
    if (body.toLowerCase().startsWith(k.toLowerCase())) {
      const after = body.slice(k.length)
      if (after && /^[a-z0-9]/i.test(after)) continue
      const tail = after.replace(/^\s*[:;,—–-]?\s*/, "").replace(/^\((.*)\)$/, "$1").trim()
      const rest = [lead?.[0].trim().toLowerCase(), tail].filter(Boolean).join(" · ")
      return { status: k, ...(rest ? { qualifier: rest } : {}) }
    }
  }
  return null
}

/** True when the cell is short enough to be a status, even one the legend did not list ("Ops"). */
const shortStatus = (cell: string) => cell.length <= 40 && cell.split(" ").length <= 5 && !/[.!?]\s/.test(cell)

interface Header {
  cells: string[]
  /** Lines the header took: 1 for a tab or pipe row, else one per cell. */
  span: number
}

/** The header row that starts at line i, or null. */
function headerAt(lines: string[], i: number): Header | null {
  const first = cellsOf(lines[i]!)
  if (first.length >= 2) return first.every(isHeaderCell) ? { cells: first, span: 1 } : null
  if (!isHeaderCell(first[0]!)) return null
  const cells = [first[0]!]
  for (let j = i + 1; j < lines.length && cells.length < 5; j++) {
    const c = cellsOf(lines[j]!)
    if (c.length !== 1 || !isHeaderCell(c[0]!)) break
    cells.push(c[0]!)
  }
  return cells.length >= 2 ? { cells, span: cells.length } : null
}

export function readDoc(text: string): DocRead {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+$/, ""))
    .filter((l) => l.trim() && !isRule(l))
  const statuses: string[] = []
  const known = () => [...statuses, ...DEFAULT_STATUSES.filter((d) => !statuses.some((s) => s.toLowerCase() === d.toLowerCase()))]
  const learn = (s: string) => {
    if (!statuses.some((x) => x.toLowerCase() === s.toLowerCase())) statuses.push(s)
  }
  const rows: DocRow[] = []
  const prose: string[] = []
  const used = new Set<number>()

  let i = 0
  while (i < lines.length) {
    const head = headerAt(lines, i)
    if (!head) {
      i++
      continue
    }
    const k = head.cells.length
    const statusCol = head.cells.findIndex((c) => STATUS_HEADERS.has(c.toLowerCase()))
    const legend = statusCol === 0
    const prev = i - 1
    const section = prev >= 0 && !used.has(prev) && !headerAt(lines, prev) ? sectionName(clean(lines[prev]!)) : undefined
    if (section) used.add(prev)
    for (let h = 0; h < head.span; h++) used.add(i + h)
    let j = i + head.span

    // One row at a time: a tab or pipe line with k cells, else the next k lines.
    while (j < lines.length) {
      // A header row ahead, or a section title right above one, ends this table here.
      if (headerAt(lines, j) || (j + 1 < lines.length && headerAt(lines, j + 1))) break
      let cells: string[]
      let span: number
      const one = cellsOf(lines[j]!)
      if (one.length === k) {
        cells = one
        span = 1
      } else {
        if (one.length !== 1 || j + k > lines.length) break
        let stop = false
        for (let x = 1; x < k && !stop; x++) if (headerAt(lines, j + x) || cellsOf(lines[j + x]!).length !== 1) stop = true
        if (stop) break
        cells = lines.slice(j, j + k).map((l) => cellsOf(l)[0]!)
        span = k
      }
      if (cells[0]!.length > 140 || (legend && cells[0]!.length > 30)) break
      if (statusCol > 0) {
        const cell = cells[statusCol]!
        if (!statusOf(cell, known()) && !shortStatus(cell)) break
      }
      if (legend) learn(cells[0]!.split(/\s+[—–-]\s+/)[0]!.trim())
      else {
        const notes: string[] = []
        let status: string | undefined
        let qualifier: string | undefined
        cells.forEach((cell, x) => {
          if (x === 0 || !cell) return
          if (x === statusCol) {
            const st = statusOf(cell, known())
            status = st?.status ?? cell
            qualifier = st?.qualifier
            learn(status)
            return
          }
          // A free cell that opens with a status word ("Shifted: game is out of repo") gives the row its status.
          if (statusCol < 0 && !status) {
            const st = statusOf(cell, known())
            if (st && /^[^:]{0,24}:/.test(cell)) {
              status = st.status
              learn(st.status)
            }
          }
          notes.push(`${head.cells[x]}: ${cell}`)
        })
        rows.push({ title: cells[0]!, ...(status ? { status } : {}), ...(qualifier ? { qualifier } : {}), notes, ...(section ? { section } : {}), table: head.cells.join(" / ") })
      }
      for (let x = 0; x < span; x++) used.add(j + x)
      j += span
    }
    i = j
  }

  lines.forEach((l, n) => {
    if (!used.has(n)) prose.push(clean(l))
  })
  return { rows, statuses: statuses.length ? statuses : [], prose }
}
