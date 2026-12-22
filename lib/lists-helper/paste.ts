/**
 * lib/lists-helper/paste.ts — A pasted block of items and section headers, read into groups (pure, code only)
 *
 * "ITEMS:" starts the block (else the first bullet does). A line ending with ":" is a section header, and so is a
 * short "9. Lists" whose next line is not another numbered line. Two shapes are read, because the chat box does
 * not keep markdown: a block of "-" bullets, and a block of plain lines (what a copied list arrives as, the list
 * markers having been stripped). The bullets under a header belong to it. Repeated names collapse; the cap is the
 * caller's (500). Nothing is resolved or written here.
 */

import { normalizeTitle } from "./duplicates"

export interface PasteSection {
  /** The header text, cleaned ("Bugs and breakage") — empty for bullets that came before any header. */
  name: string
  titles: string[]
}

export interface PasteBlock {
  sections: PasteSection[]
  /** Item lines read, before the cap. */
  total: number
  /** Lines the cap left out. */
  dropped: number
  /** Item lines that repeated a name already read. */
  repeated: number
  /** True when the block had no "-" bullets and every plain line was read as an item. */
  plain: boolean
}

const BULLET = /^\s*(?:[-*•–—]|\d+[.)])\s+(.*)$/
const DASH = /^\s*[-*•–—]\s+/
const NUMBERED = /^\d+[.)]\s+(.+)$/
const CHECKBOX = /^\[[ xX]?\]\s*/
const RULE = /^\s*(?:[-=_*]{3,}|#{1,6}\s*)$/
/** A line of running prose, not a one-line item: long, and with a sentence break in it. */
const PROSE = (s: string) => s.length > 160 && /[.!?]\s/.test(s)
/**
 * A pasted transcript carries a reply after the block ("BIMBY 09:55 PM", "PLAN · nothing written yet").
 * The block ends there: those lines are the chat, never the person's items.
 */
const REPLY_START = /^(?:BIMBY|BIM|YOU)\s+\d{1,2}:\d{2}\s*(?:AM|PM)?$/i
const REPLY_LINE = /^(?:PLAN\s*·|Thought process$|Plan ready:|Picked tool\b|Heard:)/

/** "# 9. Lists" survives a paste from some screens; the heading mark itself is not part of the name. */
const stripHashes = (s: string) => s.replace(/^\s*#{1,6}\s+/, "").trim()
/** A copied list item may keep its glyph as a character rather than a markdown "-". */
const stripGlyph = (s: string) => s.replace(/^[•·‣◦]\s*/, "").trim()

/** The next line with something on it, so "is a bullet / is numbered" can look ahead. */
function nextContent(lines: string[], from: number): string | undefined {
  for (let i = from + 1; i < lines.length; i++) {
    const s = stripHashes(lines[i]!)
    if (s) return s
  }
  return undefined
}

/** A line that names the items under it, or null. */
function headerOf(s: string, lines: string[], at: number, plain: boolean): string | null {
  if (!s || RULE.test(s)) return null
  const numbered = NUMBERED.exec(s)
  if (numbered) {
    if (s.length > 60) return null
    const next = nextContent(lines, at)
    const name = numbered[1]!.replace(/[:.]$/, "").trim()
    // In a plain block, "9. Lists" is a heading when the line under it is not another numbered line.
    if (plain) return next && !NUMBERED.test(next) ? name : null
    // With "-" bullets, it is a heading only when the line under it is one; a numbered item list is not.
    return DASH.test(next ?? "") ? name : null
  }
  if (BULLET.test(s)) return null
  if (/:$/.test(s) && s.length <= 80) return s.replace(/:$/, "").trim()
  return null
}

/** A section name as a tag: no colon, one line, no longer than 40 characters, cut between words. */
export function tagOf(name: string): string | undefined {
  const whole = name.replace(/\s+/g, " ").replace(/[:.]+$/, "").trim()
  const cut = whole.length > 40 ? whole.slice(0, 41).replace(/\s+\S*$/, "").replace(/\s+(?:&|and|or|of|the|for)$/i, "") : whole
  const tag = cut.slice(0, 40).trim()
  return tag || undefined
}

/** True when the text is a pasted block of several items, not one sentence that names a comma list. */
export function looksLikePaste(text: string): boolean {
  const lines = text.split("\n")
  const content = lines.filter((l) => {
    const s = stripHashes(l)
    return !!s && !RULE.test(s)
  }).length
  if (content < 6) return false
  // "ITEMS:" is a block marker on its own: nobody types it in a one-line request.
  if (/\bitems?\s*:/i.test(text.slice(0, 500))) return true
  const bullets = lines.filter((l) => BULLET.test(stripHashes(l))).length
  if (bullets < 3) return false
  // Three bullets on their own lines are a block however short. A length floor here let "add these with tags:"
  // over a short block fall to the one-line add, which saved one item called "these to this list" (2026-12-21).
  return /\b(?:add|import|paste|put|capture|drop|save|file)\b/i.test(lines.slice(0, 8).join(" "))
}

/** "please add … ITEMS:\n- a\n- b" → the sections and their items. Never throws. */
export function parsePaste(text: string, cap = 500): PasteBlock {
  const lines = text.split("\n")
  // "… anything. ITEMS:" may sit at the end of the intro line; the block starts after the colon, or the next line.
  let start = lines.findIndex((l) => BULLET.test(stripHashes(l)))
  const markerAt = lines.findIndex((l) => /\bitems?\s*:/i.test(l) && !BULLET.test(stripHashes(l)))
  if (markerAt >= 0) {
    const tail = stripHashes(lines[markerAt]!).replace(/^[\s\S]*?\bitems?\s*:/i, "")
    if (tail) {
      lines[markerAt] = tail
      start = markerAt
    } else start = markerAt + 1
  }
  if (start < 0) start = 0

  // Two shapes: "-" bullets, or plain lines with the markers stripped. A few dashes mixed in do not make it a
  // bullet block, so the ratio decides, not the first line.
  const block = lines.slice(start)
  const content = block.filter((l) => {
    const s = stripHashes(l)
    return !!s && !RULE.test(s)
  })
  const dashes = content.filter((l) => DASH.test(stripHashes(l))).length
  const plain = content.length >= 3 && dashes / content.length < 0.2

  const sections: PasteSection[] = []
  const seen = new Set<string>()
  let current: PasteSection | undefined
  let total = 0
  let dropped = 0
  let repeated = 0

  for (let i = start; i < lines.length; i++) {
    const s = stripHashes(lines[i]!)
    if (!s) continue
    if (REPLY_START.test(s) || REPLY_LINE.test(s)) break
    const header = headerOf(s, lines, i, plain)
    if (header !== null) {
      current = { name: header, titles: [] }
      sections.push(current)
      continue
    }
    let title: string | undefined
    const bullet = BULLET.exec(s)
    if (bullet) title = stripGlyph(bullet[1]!).replace(CHECKBOX, "")
    else if (plain && !PROSE(s)) title = stripGlyph(s)
    if (title === undefined) continue
    const clean = title.replace(/\s+/g, " ").trim()
    const key = normalizeTitle(clean)
    if (!key) continue
    total++
    if (total > cap) {
      dropped++
      continue
    }
    if (seen.has(key)) {
      repeated++
      continue
    }
    seen.add(key)
    if (!current) {
      current = { name: "", titles: [] }
      sections.push(current)
    }
    current.titles.push(clean)
  }

  return { sections: sections.filter((s) => s.titles.length > 0), total, dropped, repeated, plain }
}
