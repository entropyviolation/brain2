/**
 * lib/charge/indicators.ts — Jung's indicators, in their behavioural form, counted per Thread (pure, no model)
 *
 * `docs/BRAIN_MODEL_PLAN.md` §8, slice S7. Jung found complexes by indicators in timed word association: long
 * delays, no answer, repeats, slips, and disturbance carrying into the next answer. Each has a behavioural form in
 * the Stream, and this file counts them for each Thread (an open loop, a person, a to-do left open):
 *
 * | Indicator | Counted here |
 * | --- | --- |
 * | `left` (long reaction time) | Days the Thread came up while not done. People are never "done", so 0. |
 * | `skipped` (no answer) | BIM asked about it (a BIM line with "?" that names it) and your next line was on something else, or there was none within `SKIP_WINDOW_H`. |
 * | `repeats` (repeating the stimulus) | Days past the first you said the same intention about it (`intentionsIn`, open-loop renewals). |
 * | `slips` | Hand edits on its items, sittings left out. |
 * | `carry` (disturbance carrying over) | Days it came up in your words and, within a day, a follow-through feeling rated resistance 3+ or satisfaction 1 or less, or the next night's sleep ran `SHORT_SLEEP_MIN` under your usual. |
 * | `affect` (strong affect) | Lines about it said in caps or with "!!", and Overcome logs (`lib/overcome-bimby/`) about it. |
 *
 * Counts only. Nothing here says why. Machine rows (law 11) are never read. Sleep counts only on nights with a
 * sleep row (law 12): a night with none is unknown, not short.
 */
import { intentionsIn, type OpenLoop } from "@/lib/open-loops/loops"
import { contentWords, overlap } from "@/lib/correct/words"
import type { StreamChatLine, StreamRow } from "@/lib/stream/stream"

export const INDICATORS = ["left", "skipped", "repeats", "slips", "carry", "affect"] as const
export type Indicator = (typeof INDICATORS)[number]
export type Counts = Record<Indicator, number>

/** Hours after a BIM question that your next line counts as the answer. */
export const SKIP_WINDOW_H = 12
/** Minutes under your usual night that count as short. */
export const SHORT_SLEEP_MIN = 60
/** Most evidence rows one Thread keeps; the latest are kept. */
export const MAX_EVIDENCE = 40

const HOUR_MS = 3_600_000

export type ThreadKind = "loop" | "person" | "item"

export interface Thread {
  /** `loop:<loop key>`, `person:<item id>`, `item:<item id>`. Stable across reads. */
  key: string
  kind: ThreadKind
  title: string
  /** Item ids the Thread owns: the person record, the to-do. */
  itemIds: string[]
  /** For a social Me. */
  person?: string
  done: boolean
  /** Rows that belong to it whatever their words: a loop's mentions. */
  addresses: string[]
  /** Repeats already counted by the loop reader (days said, less the first). */
  renewals: number
}

export interface ChargeFeeling {
  at: string
  resistance?: number
  satisfaction?: number
  standing?: string
}

export interface ChargeOvercome {
  id: string
  at: string
  said: string
  task?: string
}

export interface ChargeItem {
  id: string
  title?: string
  type?: string
  completed?: boolean
}

export interface ChargeInput {
  /** Stream rows of the window, any order. */
  rows: readonly StreamRow[]
  /** Chat lines with BIM's own, for questions skipped. BIM's lines are never evidence; they only time the skip. */
  chat?: readonly StreamChatLine[]
  loops?: readonly OpenLoop[]
  people?: readonly { id: string; name: string }[]
  /** To-dos. Open ones that came up become Threads. */
  items?: readonly ChargeItem[]
  feelings?: readonly ChargeFeeling[]
  overcome?: readonly ChargeOvercome[]
}

export interface ThreadCounts {
  thread: Thread
  counts: Counts
  /** First and last day it came up. */
  seenFirst?: string
  seenLast?: string
  /** The rows counted, latest last. Each is a reason you can open (law 2). */
  evidence: string[]
}

// ── Threads ───────────────────────────────────────────────────────────────────

/** Item types that are not to-dos: claims are built from the Stream; people are their own Threads. */
const NOT_TODO = new Set(["claim", "person"])

export function threadsOf(input: ChargeInput): Thread[] {
  const out: Thread[] = []
  for (const loop of input.loops ?? []) {
    out.push({
      key: `loop:${loop.key}`,
      kind: "loop",
      title: loop.what,
      itemIds: [],
      person: loop.with,
      done: loop.status === "closed",
      addresses: loop.mentions.map((m) => m.address),
      renewals: Math.max(0, loop.days - 1),
    })
  }
  for (const p of input.people ?? []) {
    if (!p.name.trim()) continue
    out.push({ key: `person:${p.id}`, kind: "person", title: p.name.trim(), itemIds: [p.id], person: p.name.trim(), done: false, addresses: [], renewals: 0 })
  }
  const people = new Set((input.people ?? []).map((p) => p.id))
  const touched = new Set(input.rows.flatMap((r) => (r.machine ? [] : (r.itemIds ?? []))))
  for (const item of input.items ?? []) {
    if (item.completed || people.has(item.id) || (item.type && NOT_TODO.has(item.type)) || !touched.has(item.id)) continue
    const title = (item.title ?? "").trim()
    if (!title) continue
    out.push({ key: `item:${item.id}`, kind: "item", title, itemIds: [item.id], done: false, addresses: [], renewals: 0 })
  }
  return out
}

// ── Does a line touch a Thread ────────────────────────────────────────────────

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** A matcher for a Thread's words. Text matching needs two content words, or one of five letters or more. */
export function touchesThread(thread: Pick<Thread, "kind" | "title" | "person">): (text: string, withWho?: string) => boolean {
  if (thread.kind === "person" || (thread.person && thread.kind !== "loop")) {
    const name = (thread.person ?? thread.title).trim()
    const first = name.split(/\s+/)[0] ?? ""
    const full = new RegExp(`\\b${escape(name)}\\b`, "i")
    const firstRe = first.length >= 3 ? new RegExp(`\\b${escape(first)}\\b`) : null
    return (text, withWho) => (!!withWho && withWho.trim().toLowerCase() === name.toLowerCase()) || full.test(text) || (!!firstRe && firstRe.test(text))
  }
  const words = contentWords(thread.title)
  const enough = words.length >= 2 || (words.length === 1 && words[0]!.length >= 5)
  return (text) => enough && overlap(words, text) >= 0.6
}

// ── Count ─────────────────────────────────────────────────────────────────────

const CAPS = /\b[A-Z]{4,}\b/
const ANSWER = /^\s*(?:y|yes|yeah|yep|yup|no|nope|nah|ok|okay|sure|maybe|idk|not sure|done|\d+)\b/i

/** A line said with strong affect: "!!" or a capitalised word of four letters or more. */
export const strongAffect = (text: string) => /!!/.test(text) || CAPS.test(text)

const addDay = (day: string, n: number) => {
  const [y, m, d] = day.split("-").map(Number)
  const date = new Date(y!, m! - 1, d! + n, 12)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
}

/** Sleep minutes on each day that has a sleep row. Days with none are left out (law 12). */
export function sleepByDay(rows: readonly StreamRow[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const r of rows) {
    if (r.source !== "block" || r.kind !== "sleep" || r.startMin == null || r.endMin == null) continue
    const min = r.endMin >= r.startMin ? r.endMin - r.startMin : r.endMin + 1440 - r.startMin
    out.set(r.day, (out.get(r.day) ?? 0) + min)
  }
  return out
}

export function median(values: readonly number[]): number {
  if (!values.length) return 0
  const s = [...values].sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2
}

/** Indicator counts for every Thread in the window. */
export function countIndicators(input: ChargeInput): ThreadCounts[] {
  const rows = input.rows.filter((r) => !r.machine).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
  const chat = [...(input.chat ?? [])].filter((l) => !l.waiting).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
  const sleep = sleepByDay(rows)
  const usualSleep = median([...sleep.values()])
  const lows = (input.feelings ?? [])
    .filter((f) => f.standing !== "rejected" && ((f.resistance ?? -1) >= 3 || (f.satisfaction ?? 9) <= 1))
    .map((f) => Date.parse(f.at))
    .filter((t) => !Number.isNaN(t))

  return threadsOf(input).map((thread) => {
    const touches = touchesThread(thread)
    const own = new Set(thread.addresses)
    const items = new Set(thread.itemIds)
    const mine = rows.filter((r) => own.has(r.address) || (r.itemIds ?? []).some((id) => items.has(id)) || ((r.order === "said" || r.source === "text") && touches(r.text, r.with)))
    const said = mine.filter((r) => r.order === "said")
    const days = [...new Set(mine.map((r) => r.day))].sort()
    const evidence = new Set<string>()
    const cite = (address: string) => evidence.add(address)

    const counts: Counts = { left: 0, skipped: 0, repeats: 0, slips: 0, carry: 0, affect: 0 }

    // Long reaction time: came up on many days and stayed undone.
    if (!thread.done && thread.kind !== "person") {
      counts.left = days.length
      for (const r of mine) cite(r.address)
    }

    // No answer: BIM asked about it; your next line went elsewhere, or never came.
    for (let i = 0; i < chat.length; i++) {
      const q = chat[i]!
      if (q.who !== "bim" || !q.text.includes("?") || !touches(q.text)) continue
      const next = chat.slice(i + 1).find((l) => l.who === "you")
      const late = !next || Date.parse(next.at) - Date.parse(q.at) > SKIP_WINDOW_H * HOUR_MS
      if (late || (!touches(next!.text) && !ANSWER.test(next!.text))) counts.skipped += 1
    }

    // Repeating the stimulus: the same intention said on more than one day.
    const intentDays = new Set(said.filter((r) => intentionsIn(r.text).some((s) => touches(s.what) || own.has(r.address))).map((r) => r.day))
    counts.repeats = Math.max(thread.renewals, intentDays.size - 1)

    // Slips: hand edits on its items. A sitting ("Worked on …") is work, not a slip.
    for (const r of mine) {
      if (r.source === "activity" && r.kind === "edited" && !/^worked on\b/i.test(r.text)) {
        counts.slips += 1
        cite(r.address)
      }
    }

    // Disturbance carrying over: a low rating or a short night within a day after it came up in your words.
    for (const day of [...new Set(said.map((r) => r.day))]) {
      const first = said.find((r) => r.day === day)!
      const from = Date.parse(first.at)
      const low = lows.some((t) => t > from && t - from <= 24 * HOUR_MS)
      const night = sleep.get(addDay(day, 1))
      const short = night != null && sleep.size >= 3 && night < usualSleep - SHORT_SLEEP_MIN
      if (low || short) {
        counts.carry += 1
        cite(first.address)
      }
    }

    // Strong affect: caps or "!!" in your words about it, and Overcome logs about it.
    for (const r of said) {
      if (strongAffect(r.text)) {
        counts.affect += 1
        cite(r.address)
      }
    }
    for (const o of input.overcome ?? []) {
      if (touches(`${o.task ?? ""} ${o.said}`)) {
        counts.affect += 1
        cite(`overcome:${o.id}`)
      }
    }
    for (const r of said) if (intentDays.has(r.day)) cite(r.address)

    return { thread, counts, seenFirst: days[0], seenLast: days.at(-1), evidence: [...evidence].slice(-MAX_EVIDENCE) }
  })
}
