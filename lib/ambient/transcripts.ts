/**
 * lib/ambient/transcripts.ts — What the phone heard, as searchable transcripts
 *
 * Feeds Data → Transcripts. Two shelves:
 *  - `ambientTranscripts`: every conversation the phone heard off a call (`conversations.ts` groups the lines).
 *  - `phoneCalls`: every call, from the phone's own call rows and from iPhone Calls blocks in Tracking, merged
 *    when they overlap. Each carries the words heard during it. Most have none: iOS keeps the microphone from
 *    other apps during a call, so only a speakerphone call heard by a second device, or a rare overlap, has lines.
 * A search is words, every one of which must be in the talk (a line, or a person's name on it). A phrase in
 * quotes must appear whole. Case and curly quotes are ignored. Pure.
 */
import { groupConversations, type Conversation, type PersonSpan } from "./conversations"
import { rowEnd, type CallRow, type HeardRow, type SpeechRow } from "./types"

export interface TranscriptLine {
  line: SpeechRow
  hit: boolean
}

export interface Transcript {
  id: string
  from: number
  to: number
  kind: "ambient" | "call"
  /** For ambient talks: how it happened. Calls are always `phone`. */
  mode: Conversation["mode"]
  with: string[]
  /** Calls only: true outgoing, false incoming, missing when no device said. */
  outgoing?: boolean
  lines: TranscriptLine[]
  mine: number
  others: number
  /** Lines that matched the search. With no search, 0. */
  hits: number
}

const fold = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/[“”]/g, '"')

/** `ada "the lease"` → ["ada", "the lease"]. Empty for a blank search. */
export function searchTerms(query: string): string[] {
  const out: string[] = []
  const re = /"([^"]+)"|(\S+)/g
  for (const m of fold(query).matchAll(re)) {
    const t = (m[1] ?? m[2] ?? "").trim()
    if (t) out.push(t)
  }
  return [...new Set(out)]
}

const lineHas = (text: string, term: string) => fold(text).includes(term)

/** Text cut into plain and matched runs, for `<mark>`. */
export function highlight(text: string, terms: readonly string[]): { text: string; hit: boolean }[] {
  if (!terms.length) return [{ text, hit: false }]
  const low = fold(text)
  const marks = new Array<boolean>(text.length).fill(false)
  for (const t of terms) {
    let i = low.indexOf(t)
    while (i !== -1) {
      for (let k = i; k < i + t.length; k++) marks[k] = true
      i = low.indexOf(t, i + Math.max(1, t.length))
    }
  }
  const out: { text: string; hit: boolean }[] = []
  for (let i = 0; i < text.length; i++) {
    const last = out.at(-1)
    if (last && last.hit === marks[i]) last.text += text[i]
    else out.push({ text: text[i]!, hit: marks[i]! })
  }
  return out
}

/** Keep a talk when every term is in one of its lines or names; mark the lines that hold any term. */
function applySearch(t: Omit<Transcript, "hits" | "lines"> & { lines: SpeechRow[] }, terms: readonly string[]): Transcript | null {
  const names = t.with.join(" ")
  if (terms.length && !terms.every((term) => lineHas(names, term) || t.lines.some((l) => lineHas(l.text, term)))) return null
  const lines = t.lines.map((line) => ({ line, hit: terms.length > 0 && terms.some((term) => lineHas(line.text, term)) }))
  return { ...t, lines, hits: lines.filter((l) => l.hit).length }
}

/** Conversations heard off a call, newest first, filtered by the search. */
export function ambientTranscripts(rows: readonly HeardRow[], spans: readonly PersonSpan[], query = ""): Transcript[] {
  const terms = searchTerms(query)
  const out: Transcript[] = []
  for (const c of groupConversations(rows, spans)) {
    if (c.mode === "phone") continue
    const t = applySearch({ id: `talk:${c.lines[0]!.id}`, from: c.from, to: c.to, kind: "ambient", mode: c.mode, with: c.with, lines: c.lines, mine: c.mine, others: c.others }, terms)
    if (t) out.push(t)
  }
  return out.sort((a, b) => b.from - a.from)
}

const overlaps = (aFrom: number, aTo: number, bFrom: number, bTo: number, slack = 0) => aFrom <= bTo + slack && bFrom <= aTo + slack

/** Calls from the phone's rows and iPhone Calls blocks, merged when they overlap, newest first, with the words heard during each. */
export function phoneCalls(rows: readonly HeardRow[], spans: readonly PersonSpan[], query = ""): Transcript[] {
  const terms = searchTerms(query)
  type Draft = { from: number; to: number; with: Set<string>; outgoing?: boolean; id: string }
  const drafts: Draft[] = []
  const take = (from: number, to: number, id: string, name?: string, outgoing?: boolean) => {
    const same = drafts.find((d) => overlaps(d.from, d.to, from, to, 60_000))
    if (same) {
      same.from = Math.min(same.from, from)
      same.to = Math.max(same.to, to)
      if (name) same.with.add(name)
      if (outgoing !== undefined && same.outgoing === undefined) same.outgoing = outgoing
      return
    }
    drafts.push({ from, to, id, with: new Set(name ? [name] : []), ...(outgoing !== undefined ? { outgoing } : {}) })
  }
  for (const c of rows.filter((r): r is CallRow => r.kind === "call")) take(c.at, rowEnd(c), c.id, undefined, c.outgoing)
  for (const s of spans) if (s.kind === "call") take(s.from, s.to, `span:${s.from}:${s.name}`, s.name)
  const speech = rows.filter((r): r is SpeechRow => r.kind === "speech")
  const out: Transcript[] = []
  for (const d of drafts) {
    const lines = speech.filter((l) => l.onCall ? overlaps(d.from, d.to, l.at, rowEnd(l), 60_000) : overlaps(d.from, d.to, l.at, rowEnd(l))).sort((a, b) => a.at - b.at)
    const t = applySearch(
      {
        id: `call:${d.id}`,
        from: d.from,
        to: d.to,
        kind: "call",
        mode: "phone",
        with: [...d.with],
        ...(d.outgoing !== undefined ? { outgoing: d.outgoing } : {}),
        lines,
        mine: lines.filter((l) => l.voice === "me").length,
        others: lines.filter((l) => l.voice === "other").length,
      },
      terms,
    )
    if (t) out.push(t)
  }
  return out.sort((a, b) => b.from - a.from)
}

/** Which lines to show: all with no search; with one, each hit and `context` lines either side, with gaps marked. */
export function visibleLines(t: Transcript, searching: boolean, context = 1): (TranscriptLine | { gap: number })[] {
  if (!searching || !t.hits) return t.lines
  const keep = new Set<number>()
  t.lines.forEach((l, i) => {
    if (l.hit) for (let k = Math.max(0, i - context); k <= Math.min(t.lines.length - 1, i + context); k++) keep.add(k)
  })
  const out: (TranscriptLine | { gap: number })[] = []
  let skipped = 0
  t.lines.forEach((l, i) => {
    if (keep.has(i)) {
      if (skipped) out.push({ gap: skipped })
      skipped = 0
      out.push(l)
    } else skipped++
  })
  if (skipped) out.push({ gap: skipped })
  return out
}
