/**
 * lib/phone-sync/text-for-person.mjs — One person's texts, counted and sampled
 *
 * The Item Expert asks "how many times have they texted me, and what about?"
 * The usual text read is the last 60 days of everyone (`/api/phone-texts`).
 * This one is a single person's saved numbers, up to 400 days: counts, the
 * words that repeat, a spread of lines, and a search. Group chats count only
 * when that person sent the text. No other person's messages are kept.
 */
import { normalizeHandleMjs } from "./contact-names.mjs"

const DAY = 86400000
const LINE_CAP = 180
const SAMPLE = 20
const RECENT = 6
const MATCHES = 12
const TOP_WORDS = 12

const STOP = new Set(
  "that this with your from they them what when where will would could should about there their here just like have been were was into over then than also only back time today tomorrow tonight please thanks thank sorry haha hahaha lol lmao omg yeah yep yup okay gonna wanna imma really right well much more some very know think want need hello hey hiya".split(
    " ",
  ),
)

/** @param {readonly string[]} handles */
export function personHandleSet(handles) {
  return new Set((handles ?? []).map((h) => normalizeHandleMjs(h)).filter(Boolean))
}

/** True when this message's other side is one of the person's numbers. */
export function messageMatchesPerson(record, wanted) {
  if (!record || record.type !== "message") return false
  const h = normalizeHandleMjs(record.party?.handle)
  return !!h && wanted.has(h)
}

const pad = (n) => String(n).padStart(2, "0")

export function dayKey(ms) {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const monthKey = (ms) => dayKey(ms).slice(0, 7)

/** A body worth reading. Bare links and attachment marks are empty. */
export function topical(body) {
  const t = String(body ?? "")
    .replace(/\uFFFC/g, "")
    .replace(/\s+/g, " ")
    .trim()
  if (!t || /^https?:\/\/\S+$/i.test(t)) return ""
  return t
}

const clip = (t) => (t.length > LINE_CAP ? `${t.slice(0, LINE_CAP - 1)}…` : t)

/** Evenly spaced rows, ends included. */
export function evenSample(rows, n) {
  if (rows.length <= n) return rows.slice()
  if (n <= 1) return [rows[rows.length - 1]]
  const out = []
  const used = new Set()
  for (let i = 0; i < n; i++) {
    const idx = Math.round((i * (rows.length - 1)) / (n - 1))
    if (used.has(idx)) continue
    used.add(idx)
    out.push(rows[idx])
  }
  return out
}

/**
 * Recent lines plus an even spread of the rest, so "usually" is the whole
 * window and the latest texts are still there. At most `SAMPLE` lines.
 */
export function sampleLines(rows) {
  if (rows.length <= SAMPLE) return rows.slice()
  const recent = rows.slice(-RECENT)
  const spread = evenSample(rows.slice(0, -RECENT), SAMPLE - RECENT)
  const seen = new Set()
  const out = []
  for (const row of [...spread, ...recent]) {
    const k = `${row.at}\0${row.dir}\0${row.t}`
    if (seen.has(k)) continue
    seen.add(k)
    out.push(row)
  }
  out.sort((a, b) => a.at - b.at)
  return out
}

function queryWords(query) {
  return [
    ...new Set(
      String(query ?? "")
        .toLowerCase()
        .split(/[^\p{L}\p{N}']+/u)
        .map((w) => w.replace(/'/g, ""))
        .filter((w) => w.length >= 3 && !STOP.has(w)),
    ),
  ]
}

function addWords(counts, text) {
  const seen = new Set()
  for (const raw of text.toLowerCase().split(/[^\p{L}\p{N}']+/u)) {
    const w = raw.replace(/'/g, "")
    if (w.length < 4 || STOP.has(w) || /^\d+$/.test(w) || seen.has(w)) continue
    seen.add(w)
    counts.set(w, (counts.get(w) ?? 0) + 1)
  }
}

/**
 * @param {Iterable<any>} records archive lines, any senders
 * @param {{ wanted?: Set<string>, handles?: readonly string[], since: number, now?: number, days: number, query?: string }} opts
 */
export function summarizePersonTexts(records, opts) {
  const wanted = opts.wanted instanceof Set ? opts.wanted : personHandleSet(opts.handles ?? [])
  const since = opts.since
  const now = opts.now ?? Date.now()
  const query = queryWords(opts.query)
  let directIn = 0
  let directOut = 0
  let groupIn = 0
  let lastIn = 0
  /** @type {Map<string, { m: string, in: number, out: number }>} */
  const months = new Map()
  /** @type {Map<string, number>} */
  const wordCounts = new Map()
  /** @type {{ at: number, dir: "in" | "out", t: string }[]} */
  const readable = []
  /** @type {{ at: number, dir: "in" | "out", t: string, g?: 1 }[]} */
  const hits = []

  for (const r of records) {
    if (!messageMatchesPerson(r, wanted) || typeof r.at !== "number" || r.at < since || r.at > now + 1000) continue
    if (r.direction !== "in" && r.direction !== "out") continue
    const group = Array.isArray(r.members) && r.members.length > 0
    if (group) {
      if (r.direction === "in") groupIn += 1
    } else if (r.direction === "in") {
      directIn += 1
      lastIn = Math.max(lastIn, r.at)
    } else directOut += 1
    if (!group) {
      const m = monthKey(r.at)
      const row = months.get(m) ?? { m, in: 0, out: 0 }
      if (r.direction === "in") row.in += 1
      else row.out += 1
      months.set(m, row)
    }
    const text = topical(r.body)
    if (!text) continue
    if (!group) {
      addWords(wordCounts, text)
      readable.push({ at: r.at, dir: r.direction, t: text })
    }
    if (query.length && query.every((w) => text.toLowerCase().includes(w))) {
      hits.push({ at: r.at, dir: r.direction, t: text, ...(group ? { g: 1 } : {}) })
    }
  }

  readable.sort((a, b) => a.at - b.at)
  const lineOf = (row) => ({ at: dayKey(row.at), dir: row.dir, t: clip(row.t), ...(row.g ? { g: 1 } : {}) })
  const words = [...wordCounts.entries()]
    .filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, TOP_WORDS)
    .map(([w, n]) => ({ w, n }))

  return {
    days: opts.days,
    from: dayKey(since),
    to: dayKey(now),
    numbers: wanted.size,
    directIn,
    directOut,
    groupIn,
    lastIn: lastIn ? dayKey(lastIn) : "",
    months: [...months.values()].filter((m) => m.in || m.out).sort((a, b) => (a.m < b.m ? -1 : 1)),
    words,
    lines: sampleLines(readable).map(lineOf),
    matches: query.length ? hits.slice(-MATCHES).sort((a, b) => a.at - b.at).map(lineOf) : [],
  }
}

export const PERSON_TEXT_MAX_DAYS = 400
export const personTextSince = (days, now = Date.now()) => now - Math.min(PERSON_TEXT_MAX_DAYS, Math.max(1, days)) * DAY
