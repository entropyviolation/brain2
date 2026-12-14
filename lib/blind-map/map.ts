/**
 * lib/blind-map/map.ts — The blind map: what the Self-image covers, and where it is blind (pure)
 *
 * `docs/BRAIN_MODEL_PLAN.md` §19, slice S11. The map does not cover all of the territory, so the Self-image keeps a
 * map of its own coverage. For each Me and each face filter (`lib/modas/sources.ts`, M1b; a claim feeds every face it
 * passes): how many Self-claims, how strong (`lib/belief-strength.ts`,
 * faded by kind), how fresh, and from how many independent sources. Beside it, gaps in days from the source
 * heartbeat (`heartbeat` in `lib/stream/`), so gaps in days show beside gaps in claims (law 12).
 *
 * Blind and thin areas become question and source candidates (for the Ask budget, S10). An answer that leans on a
 * blind area says so through `leanNote`: "I know little about your money and things; this is from two chat lines."
 *
 * Nothing here writes or calls a model. Wording names classes of data, never one person's life.
 */
import type { AttributeValue } from "@/lib/types"
import { FACES, ME_ROOTS, type Face, type MeRoot } from "@/lib/modas/claim-type"
import { claimFreshness, claimStrength, meCircle, meRoot, readClaim, type ClaimItemLike, type ClaimMathSettings, type SelfClaim } from "@/lib/modas/claim"
import { passesFace } from "@/lib/modas/sources"
import type { SourceBeat } from "@/lib/stream/stream"

// ── Evidence sources ──────────────────────────────────────────────────────

/**
 * Where one piece of evidence came from. Two rows from one family are one source seen twice; two families are a
 * double description (Bateson), and count as two independent sources.
 */
export type EvidenceFamily = "chat" | "message" | "activity" | "block" | "habit" | "place" | "spine" | "item"

/** The family of an evidence address: `message:bim:…` is chat, other `message:` rows came in from a channel. */
export function evidenceFamily(address: string): EvidenceFamily {
  const at = address.indexOf(":")
  const prefix = at > 0 ? address.slice(0, at) : ""
  if (prefix === "message") return address.startsWith("message:bim:") ? "chat" : "message"
  if (prefix === "activity" || prefix === "block" || prefix === "habit" || prefix === "place") return prefix
  if (prefix === "day" || prefix === "week" || prefix === "month" || prefix === "season" || prefix === "year") return "spine"
  return "item"
}

const FAMILY_NOUN: Record<EvidenceFamily, [string, string]> = {
  chat: ["chat line", "chat lines"],
  message: ["message", "messages"],
  activity: ["edit", "edits"],
  block: ["time block", "time blocks"],
  habit: ["habit mark", "habit marks"],
  place: ["place visit", "place visits"],
  spine: ["dated note", "dated notes"],
  item: ["item", "items"],
}

// ── Coverage cells ────────────────────────────────────────────────────────

/** `blind`: no live claim. `thin`: few rows, one source, or gone stale. `known`: otherwise. */
export type CoverageLevel = "blind" | "thin" | "known"

/** Under this many evidence rows, a cell is thin. */
export const THIN_EVIDENCE = 3
/** Under this many independent sources, a cell is thin. */
export const THIN_SOURCES = 2
/** Under this mean freshness (1 = just seen, 0.5 = one half-life), a cell is thin. */
export const STALE_FRESHNESS = 0.25

export interface CoverageCell {
  /** `material`, `spiritual`, `social`, or `social:<who>`. */
  me: string
  /** A face, or `all` for a Me's roll-up over every face. */
  face: Face | "all"
  /** Live claims: held and proposed, not rejected, not closed. */
  claims: number
  /** Of those, held. Proposed claims feed no answer yet. */
  held: number
  /** Mean faded strength, 0–1 (0.5 = no net evidence). 0.5 when empty. */
  strength: number
  /** Mean distance from 0.5, scaled 0–1: how far the evidence leans either way. */
  pull: number
  /** Mean freshness, 0–1. 0 when empty. */
  freshness: number
  /** Latest `seenLast` of a live claim. */
  lastSeen?: string
  /** Distinct evidence rows behind the cell's claims. */
  evidence: number
  /** Rows by family. */
  byFamily: Partial<Record<EvidenceFamily, number>>
  /** Independent sources: distinct evidence families. */
  sources: number
  level: CoverageLevel
}

export interface BlindMapRow {
  me: string
  faces: Record<Face, CoverageCell>
  /** Every face together, for answers that lean on a whole Me. */
  all: CoverageCell
}

export interface BlindMap {
  /** Local `YYYY-MM-DD` the map was read on. */
  day: string
  rows: BlindMapRow[]
  /** Every source in the heartbeat window, with its gaps. Empty when no heartbeat was given. */
  gaps: SourceGap[]
}

type SourceList = { id: string; attributes?: Record<string, AttributeValue> }[]

interface Scored {
  claim: SelfClaim
  strength: number
  freshness: number
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

/**
 * A claim feeds the map when it is not rejected and has not been closed by a `changed` correction (`until`, S4).
 * The same rule as `claimHolds`; `until` is read off the item so the map does not wait on that field.
 */
function live(claim: SelfClaim, item: ClaimItemLike, today: string): boolean {
  if (claim.status === "rejected") return false
  const until = item.attributes?.until
  return !(typeof until === "string" && /^\d{4}-\d{2}-\d{2}$/.test(until) && until <= today)
}

/** Row key: the three roots, and each named social circle or person on its own row. */
function rowKey(me: string): string {
  const root = meRoot(me) ?? "spiritual"
  return root === "social" && meCircle(me) ? `social:${meCircle(me)}` : root
}

function cellOf(me: string, face: Face | "all", scored: readonly Scored[]): CoverageCell {
  const rows = new Set<string>()
  const byFamily: Partial<Record<EvidenceFamily, number>> = {}
  let lastSeen: string | undefined
  for (const { claim } of scored) {
    for (const link of claim.evidence) {
      if (rows.has(link.targetId)) continue
      rows.add(link.targetId)
      const f = evidenceFamily(link.targetId)
      byFamily[f] = (byFamily[f] ?? 0) + 1
    }
    if (claim.seenLast && (!lastSeen || claim.seenLast > lastSeen)) lastSeen = claim.seenLast
  }
  const n = scored.length
  const mean = (pick: (s: Scored) => number) => (n ? scored.reduce((sum, s) => sum + pick(s), 0) / n : 0)
  const strength = n ? mean((s) => s.strength) : 0.5
  const pull = mean((s) => Math.abs(s.strength - 0.5) * 2)
  const freshness = mean((s) => s.freshness)
  const sources = Object.keys(byFamily).length
  const evidence = rows.size
  const level: CoverageLevel = !n ? "blind" : evidence < THIN_EVIDENCE || sources < THIN_SOURCES || freshness < STALE_FRESHNESS ? "thin" : "known"
  return {
    me,
    face,
    claims: n,
    held: scored.filter((s) => s.claim.status === "held").length,
    strength,
    pull,
    freshness,
    ...(lastSeen ? { lastSeen } : {}),
    evidence,
    byFamily,
    sources,
    level,
  }
}

const ME_ORDER: Record<MeRoot, number> = { material: 0, social: 1, spiritual: 2 }

/**
 * The blind map over every claim item. The three root Me's always have a row, so an empty one shows as blind; each
 * `social:<who>` with a claim gets its own row. Non-claim items are skipped, so the whole vault may be passed.
 * `sources` gives trust to item-id evidence, as in `selfImageBoard`. `beats` (from `heartbeat`) adds source gaps.
 * `math` is the person's half-life and K settings (`lib/modas/math-settings.ts`).
 */
export function blindMap(items: readonly ClaimItemLike[], now: Date, options: { sources?: SourceList; beats?: readonly SourceBeat[]; math?: ClaimMathSettings } = {}): BlindMap {
  const today = iso(now)
  const byRow = new Map<string, Scored[]>()
  for (const root of ME_ROOTS) byRow.set(root, [])
  for (const item of items) {
    const claim = readClaim(item)
    if (!claim || !live(claim, item, today)) continue
    const key = rowKey(claim.me)
    const list = byRow.get(key) ?? []
    list.push({ claim, strength: claimStrength(claim, now, options.sources ?? [], options.math), freshness: claimFreshness(claim, now, options.math?.halfLives) })
    byRow.set(key, list)
  }
  const rows: BlindMapRow[] = []
  for (const [me, scored] of byRow) {
    const faces = Object.fromEntries(FACES.map((f) => [f, cellOf(me, f, scored.filter((s) => passesFace(s.claim, f, s.strength)))])) as Record<Face, CoverageCell>
    rows.push({ me, faces, all: cellOf(me, "all", scored) })
  }
  rows.sort((a, b) => ME_ORDER[meRoot(a.me) ?? "spiritual"] - ME_ORDER[meRoot(b.me) ?? "spiritual"] || (a.me === "social" ? -1 : b.me === "social" ? 1 : a.me.localeCompare(b.me)))
  return { day: today, rows, gaps: options.beats ? sourceGaps(options.beats) : [] }
}

/** The cell for a Me (any spelling a claim uses) and face, or the Me's roll-up. A Me with no row reads as blind. */
export function coverageOf(map: BlindMap, me: string, face: Face | "all" = "all"): CoverageCell {
  const key = rowKey(me)
  const row = map.rows.find((r) => r.me === key)
  if (!row) return cellOf(key, face, [])
  return face === "all" ? row.all : row.faces[face]
}

// ── Gaps in days, from the heartbeat ──────────────────────────────────────

export interface SourceGap {
  /** A Stream source (`chat`, `ingest`, `block`, …). Kept as a string so new sources need no change here. */
  source: string
  /** Days in the heartbeat window. */
  days: number
  on: number
  quiet: number
  off: number
  /** Longest run of days with the source off. */
  longestOff: number
  /** Days off in a row up to the window's last day. 0 when the source is on today. */
  offNow: number
  /** Last day the source was on. */
  lastOn?: string
}

/** Each source's gaps over the heartbeat window. Sources never on in the window come first, then most days off. */
export function sourceGaps(beats: readonly SourceBeat[]): SourceGap[] {
  const bySource = new Map<string, SourceBeat[]>()
  for (const b of beats) {
    const list = bySource.get(b.source) ?? []
    list.push(b)
    bySource.set(b.source, list)
  }
  const out: SourceGap[] = []
  for (const [source, list] of bySource) {
    list.sort((a, b) => a.day.localeCompare(b.day))
    let run = 0
    let longestOff = 0
    let lastOn: string | undefined
    const gap: SourceGap = { source, days: list.length, on: 0, quiet: 0, off: 0, longestOff: 0, offNow: 0 }
    for (const b of list) {
      gap[b.state] += 1
      if (b.state === "off") longestOff = Math.max(longestOff, ++run)
      else run = 0
      if (b.state === "on") lastOn = b.day
    }
    out.push({ ...gap, longestOff, offNow: run, ...(lastOn ? { lastOn } : {}) })
  }
  return out.sort((a, b) => Number(!!a.lastOn) - Number(!!b.lastOn) || b.off - a.off || a.source.localeCompare(b.source))
}

const SOURCE_WORD: Record<string, string> = {
  chat: "BIM chat",
  ingest: "messages in",
  text: "texts",
  block: "time blocks",
  spend: "spending",
  activity: "edits",
  item: "items",
  calendar: "calendar",
}

/**
 * When a source was off for much of the window, one plain line an answer can carry: "BIM chat was off on 40 of the
 * last 120 days; nothing from those days is here." Null when the source was off on under a quarter of the days.
 */
export function gapNote(gaps: readonly SourceGap[], source: string): string | null {
  const g = gaps.find((x) => x.source === source)
  if (!g || !g.days || g.off < g.days / 4) return null
  const word = SOURCE_WORD[source] ?? source
  if (!g.lastOn) return `${capital(word)} has nothing in the last ${g.days} days.`
  return `${capital(word)} was off on ${g.off} of the last ${g.days} days; nothing from those days is here.`
}

// ── Saying so in an answer ────────────────────────────────────────────────

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** How an answer names a Me: "your money and things", "you and Ada Lovelace". */
export function meTopic(me: string): string {
  const root = meRoot(me) ?? "spiritual"
  if (root === "material") return "your money and things"
  if (root === "spiritual") return "your values and aims"
  const who = meCircle(me)
  return who ? `you and ${who}` : "your people"
}

const NUMBER_WORD = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"]
const count = (n: number, [one, many]: [string, string]) => `${n < NUMBER_WORD.length ? NUMBER_WORD[n] : n} ${n === 1 ? one : many}`

/** "two chat lines and one time block", most first. */
export function evidenceWords(byFamily: Partial<Record<EvidenceFamily, number>>): string {
  const parts = (Object.entries(byFamily) as [EvidenceFamily, number][])
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([f, n]) => count(n, FAMILY_NOUN[f]))
  if (parts.length <= 1) return parts[0] ?? "nothing"
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`
}

/**
 * The line an answer adds when it leans on a blind or thin area. Null when the area is known, so a caller can
 * append it without a check. Blind: "I know nothing yet about your values and aims." Thin: "I know little about
 * your money and things; this is from two chat lines." Stale: "…; the newest is from 2026-03-02."
 */
export function leanNote(map: BlindMap, me: string, face: Face | "all" = "all"): string | null {
  const cell = coverageOf(map, me, face)
  const topic = meTopic(me)
  if (cell.level === "known") return null
  if (cell.level === "blind") return `I know nothing yet about ${topic}.`
  const stale = cell.freshness < STALE_FRESHNESS && cell.lastSeen ? `; the newest is from ${cell.lastSeen}` : ""
  return `I know little about ${topic}; this is from ${evidenceWords(cell.byFamily)}${stale}.`
}

// ── Candidates for the Ask budget (S10) ──────────────────────────────────

export interface BlindCandidate {
  /** `question`: something to ask you. `source`: data to turn on or feed. */
  kind: "question" | "source"
  me?: string
  face?: Face
  /** A Stream source, for a gap in days. */
  source?: string
  level: CoverageLevel | "gap"
  /** One plain line. A question ends in "?". */
  text: string
  /** Why it is here, in a few words. */
  why: string
  /** Higher first. Blind over thin, gaps by share of days off. Not the S10 rank; a seed for it. */
  weight: number
}

/** Faces a question can fill: you say it, so you can be asked. The rest fill from sources. `whole` is gone (M1b). */
const ASK_FACE: Partial<Record<Face, (topic: string) => string>> = {
  told: (t) => `What would you say about ${t}?`,
}

/** Classes of source that feed each Me's lived, shown and charged faces. Never one person's apps. */
const FEEDS: Record<MeRoot, string> = {
  material: "purchases, places and time blocks",
  social: "texts and calls",
  spiritual: "notes and journal lines",
}

const SOURCE_FACES: Face[] = ["lived", "shown", "charged"]

/**
 * Blind and thin areas as question and source candidates, heaviest first. The unsaid face makes none: it follows
 * from lived and told. A source off on half the window or more makes a source candidate of its own. One never on in
 * the window (most often one the person has not turned on) is a plain suggestion, below blind areas.
 */
export function blindCandidates(map: BlindMap): BlindCandidate[] {
  const out: BlindCandidate[] = []
  for (const row of map.rows) {
    const topic = meTopic(row.me)
    const root = meRoot(row.me) ?? "spiritual"
    for (const face of FACES) {
      const cell = row.faces[face]
      if (cell.level === "known") continue
      const weight = cell.level === "blind" ? 2 : 1
      const why = cell.level === "blind" ? `no ${face} claims` : `${face}: ${evidenceWords(cell.byFamily)}, ${cell.sources} ${cell.sources === 1 ? "source" : "sources"}`
      const ask = ASK_FACE[face]
      if (ask) out.push({ kind: "question", me: row.me, face, level: cell.level, text: ask(topic), why, weight })
      else if (SOURCE_FACES.includes(face)) out.push({ kind: "source", me: row.me, face, level: cell.level, text: `More ${FEEDS[root]} would fill in ${topic}.`, why, weight: weight - 0.5 })
    }
  }
  for (const g of map.gaps) {
    if (!g.days || g.off < g.days / 2) continue
    const word = SOURCE_WORD[g.source] ?? g.source
    out.push({ kind: "source", source: g.source, level: "gap", text: `${capital(word)}: off on ${g.off} of ${g.days} days.`, why: g.lastOn ? `last on ${g.lastOn}` : "never on in the window", weight: g.lastOn ? 1 + g.off / g.days : 1 })
  }
  return out.sort((a, b) => b.weight - a.weight || a.text.localeCompare(b.text))
}
