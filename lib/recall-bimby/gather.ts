/**
 * lib/recall-bimby/gather.ts — Every piece of a kind you ever wrote down, from every source, with where it was said
 *
 * Pure: no stores, no models. `run.ts` hands it plain sources (items, to-dos, logs, docs, list names, your own
 * BIM chat lines). Each source is cut into sentences. A sentence that says the kind ("merch") opens a window: it
 * and the sentence on each side are read for pieces from the kind's word sheet, and a list right after the kind
 * ("merch items needed: lighter, hoodies, …", "new merch designs (milf, other shirts, …)") gives every part, even
 * one the sheet does not know. A sentence that names only the topic ("Moth Parade poster") counts the sure words.
 * An item on a list named for the kind counts whole. The same sentence said in two places is one mention.
 */

import type { PieceWord, RecallKind } from "./kinds"

export interface RecallSource {
  id: string
  /** Where it lives, said plainly: "to-do", "log", "doc", "item", "BIM chat". */
  where: string
  /** The item or doc title, when it is not the text itself. */
  title?: string
  at: Date | null
  /** Plain text or HTML; tags are stripped. */
  text: string
  /** Names of the lists this source sits on. */
  lists?: readonly string[]
  /**
   * Words pasted from elsewhere (a Notes BIMBY doc, a long paste in chat), often another chat's or a model's.
   * A paste gives pieces only from a list said right after the kind, and no notes: a band show's "merch booth"
   * is not a merch idea.
   */
  pasted?: boolean
}

export interface Mention {
  sourceId: string
  where: string
  title?: string
  at: Date | null
  /** The words around the piece, trimmed. */
  quote: string
  /** The whole sentence, folded for matching: one ref per sentence in the reply. */
  line: string
  /** The source names the topic somewhere. */
  namesTopic: boolean
}

export interface Piece {
  name: string
  group: string
  mentions: Mention[]
}

export interface RecallResult {
  pieces: Piece[]
  /** Sentences about the kind that name no piece ("making a merch menu site"), newest first. */
  notes: Mention[]
  /** Sources read, and sources that gave a piece or a note. */
  read: number
  used: number
  /** Sources that name the topic at all. */
  topicSources: number
}

const ESC = /[.*+?^${}()|[\]\\]/g

/** HTML to plain text, keeping paragraph and list breaks as new lines. */
export function plainText(s: string): string {
  if (!/<[a-z/!]/i.test(s)) return s
  return s
    .replace(/<(?:br|\/p|\/li|\/h\d|\/div|\/blockquote|\/tr)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
}

/** Sentences: split at . ! ? ; and new lines, but not inside a number ("3.75"). */
export function sentences(text: string): string[] {
  return text
    .split(/\n+|(?<=[!?;])\s+|(?<=\D\.)\s+|(?<=\.)\s+(?=\D)/)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s.length > 1)
}

const key = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()

function snippet(s: string, at: number, len: number, room = 70): string {
  const from = Math.max(0, at - room)
  const to = Math.min(s.length, at + len + room)
  return `${from > 0 ? "…" : ""}${s.slice(from, to).trim()}${to < s.length ? "…" : ""}`
}

interface Hit {
  piece: PieceWord | { name: string; group: string }
  index: number
  length: number
}

/** Sheet words in one sentence. A longer name takes its words first, so "baby tees" is not also "T-shirts". */
function sheetHits(s: string, kind: RecallKind, strongOnly: boolean): Hit[] {
  let rest = s
  const out: Hit[] = []
  for (const p of kind.pieces) {
    if (strongOnly && !p.strong) continue
    const re = new RegExp(p.re.source, "gi")
    let m: RegExpExecArray | null
    let first: Hit | null = null
    while ((m = re.exec(rest))) {
      first ??= { piece: p, index: m.index, length: m[0].length }
      rest = rest.slice(0, m.index) + " ".repeat(m[0].length) + rest.slice(m.index + m[0].length)
    }
    if (first) out.push(first)
  }
  return out
}

/** A part that reads as a doing or a phrase, not a thing: "gathering", "consolidating my designs", "100x 4 times". */
const NOT_A_THING = /^\p{L}+ing\b|\b(?:i|me|my|we|our|you|your|it|to|is|are|was|be)\b|\d/iu
const FILLER = /^(?:etc\.?|and|more|other|stuff|things|whatever|so on|misc|n\/a|tbd|\.\.\.)$/i
const SOFT_LEAD = /^(?:(?:etc\.?|and|or|maybe|other|more|new|some|a|an|the|custom)\s+)+/i

/**
 * A list said right after the kind: "merch items needed: a, b, c" or "new merch designs (a, b, c)". Each part
 * the sheet does not know is kept under its own words. The head before the list must say the kind.
 */
function listedParts(s: string, kind: RecallKind): { name: string; index: number }[] {
  const m = /^(.{0,60}?)(?::|\()\s*([^)]+)/.exec(s)
  if (!m || !kind.says.test(m[1]!)) return []
  const body = m[2]!
  const start = m.index + m[0].length - body.length
  const out: { name: string; index: number }[] = []
  let at = 0
  for (const raw of body.split(/,|\/|;|\s&\s|\band\b/i)) {
    const index = start + body.indexOf(raw, at)
    at += raw.length
    const part = raw.replace(/\betc\.?\b/gi, " ").replace(/\s+/g, " ").trim().replace(SOFT_LEAD, "").trim()
    if (!part || FILLER.test(part) || part.split(" ").length > 4 || part.length < 2) continue
    if (kind.says.test(part) || NOT_A_THING.test(part)) continue
    out.push({ name: part, index })
  }
  return out
}

/** How far (in characters) a sure word may sit from the topic's name in a sentence that does not say the kind. */
const NEAR_TOPIC = 40
/** A short line that names the topic heads the lines under it ("MOTH PARADE WORK" over a plan). */
const HEADING_WORDS = 4
const HEADING_REACH = 3
/** A shell line ("cd ~/x && npm start") is not a plan. */
const COMMAND = /&&|^\s*(?:cd|npm|npx|git|node)\s|(?:^|\s)[~.]?\/[\w.-]+\//
/** A question to BIM, with or without its "?", is not an idea. */
const ASKED = /^(?:how|what|whats|what's|where|when|why|who|which|can|could|do|does|did|is|are|should)\b/i

export function gatherRecall(kind: RecallKind, topic: string | null, sources: readonly RecallSource[]): RecallResult {
  const topicRe = topic ? new RegExp(`\\b${topic.trim().replace(ESC, "\\$&").replace(/\s+/g, "\\s*")}\\b`, "i") : null
  const topicAll = topic ? new RegExp(topicRe!.source, "gi") : null
  const pieces = new Map<string, Piece & { keys: string[] }>()
  const notes = new Map<string, Mention>()
  const used = new Set<string>()
  let topicSources = 0

  const add = (name: string, group: string, sentence: string, hitAt: number, hitLen: number, src: RecallSource, namesTopic: boolean) => {
    const k = key(sentence)
    const piece = pieces.get(name.toLowerCase()) ?? { name, group, mentions: [], keys: [] }
    // The same words filed twice (a chat line and the item it made) are one mention.
    if (piece.keys.some((o) => o.includes(k) || k.includes(o))) return
    piece.keys.push(k)
    used.add(src.id)
    piece.mentions.push({ sourceId: src.id, where: src.where, ...(src.title ? { title: src.title } : {}), at: src.at, quote: snippet(sentence, hitAt, hitLen), line: k, namesTopic })
    pieces.set(name.toLowerCase(), piece)
  }

  /** Sure words close to the topic's name: "Moth Parade Poster", not "postcards … hang up moth parade stuff". */
  const nearTopic = (s: string): Hit[] => {
    const spots = [...s.matchAll(topicAll!)].map((m) => [m.index!, m.index! + m[0].length] as const)
    return sheetHits(s, kind, true).filter((h) => spots.some(([a, b]) => h.index + h.length >= a - NEAR_TOPIC && h.index <= b + NEAR_TOPIC))
  }

  for (const src of sources) {
    const plain = plainText(src.text)
    const onKindList = (src.lists ?? []).some((l) => kind.says.test(l))
    const saysKind = kind.says.test(plain)
    const namesTopic = !!topicRe && (topicRe.test(plain) || (src.lists ?? []).some((l) => topicRe.test(l)) || (!!src.title && topicRe.test(src.title)))
    if (namesTopic) topicSources++
    if (!saysKind && !onKindList && !namesTopic) continue
    const forTopic = namesTopic || !topic

    const sent = sentences(plain)
    const window = new Set<number>()
    const under = new Set<number>()
    if (!src.pasted) {
      if (onKindList || (saysKind && plain.length <= 300)) sent.forEach((_, i) => window.add(i))
      sent.forEach((s, i) => {
        if (kind.says.test(s)) for (const j of [i - 1, i, i + 1]) if (j >= 0 && j < sent.length) window.add(j)
        // "MOTH PARADE WORK" heads a plan; "Moth Parade CDs" is a thing's own name, not a heading.
        if (topicRe?.test(s) && s.split(/\s+/).length <= HEADING_WORDS && !sheetHits(s, kind, true).length) for (let j = i + 1; j <= i + HEADING_REACH && j < sent.length; j++) under.add(j)
      })
    }

    sent.forEach((s, i) => {
      const saysHere = kind.says.test(s)
      const asked = /\?\s*$/.test(s) || ASKED.test(s)
      const hits = src.pasted || asked ? [] : window.has(i) ? sheetHits(s, kind, false) : under.has(i) ? sheetHits(s, kind, true) : topicRe?.test(s) ? nearTopic(s) : []
      for (const h of hits) add(h.piece.name, h.piece.group, s, h.index, h.length, src, forTopic)
      if (!saysHere) return
      const listed = listedParts(s, kind)
      const known = new Set(hits.map((h) => h.piece.name))
      for (const part of listed) {
        const sheet = sheetHits(part.name, kind, false)
        if (sheet.length) {
          for (const h of sheet) if (!known.has(h.piece.name)) add(h.piece.name, h.piece.group, s, part.index, part.name.length, src, forTopic)
          continue
        }
        add(part.name[0]!.toUpperCase() + part.name.slice(1), `Named in a ${kind.label} list`, s, part.index, part.name.length, src, forTopic)
      }
      // A sentence about the kind that names no piece is kept as a note: the plan around the pieces.
      if (!src.pasted && !asked && !hits.length && !listed.length && s.split(/\s+/).length >= 4 && !COMMAND.test(s)) {
        const nk = key(s)
        if (!notes.has(nk)) {
          notes.set(nk, { sourceId: src.id, where: src.where, ...(src.title ? { title: src.title } : {}), at: src.at, quote: s.length > 160 ? `${s.slice(0, 157)}…` : s, line: nk, namesTopic: forTopic })
          used.add(src.id)
        }
      }
    })
  }

  const byTime = (a: Mention, b: Mention) => (a.at?.getTime() ?? 0) - (b.at?.getTime() ?? 0)
  const list = [...pieces.values()].map(({ keys: _keys, ...p }) => ({ ...p, mentions: [...p.mentions].sort(byTime) }))
  const order = new Map(kind.groups.map((g, i) => [g, i]))
  list.sort(
    (a, b) =>
      (order.get(a.group) ?? 99) - (order.get(b.group) ?? 99) ||
      b.mentions.length - a.mentions.length ||
      (a.mentions[0]?.at?.getTime() ?? 0) - (b.mentions[0]?.at?.getTime() ?? 0),
  )
  return {
    pieces: list,
    notes: [...notes.values()].sort((a, b) => byTime(b, a)),
    read: sources.length,
    used: used.size,
    topicSources,
  }
}
