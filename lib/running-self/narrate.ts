/**
 * lib/running-self/narrate.ts — The day as a short story, every beat linked to its Stream rows (pure)
 *
 * `docs/BRAIN_MODEL_PLAN.md` §13 (Narration, Jaynes). Code reads one day's Stream (`streamOf`) and the open loops
 * into beats: what you meant to do, what you did, where the day turned, what stayed open. Each beat keeps the
 * addresses of its rows. A small model may tell the beats as a story; each sentence must name its beats, and one
 * that names none is dropped. With the model off, the beats are the story. Every story has a line for what it
 * left out. Weeks are told from days (`periodStory`), with the period windows of `lib/period-summary.ts`.
 */

import type { ModelCall } from "@/lib/bim-flow/ollama"
import type { OpenLoop } from "@/lib/open-loops/loops"
import type { SourceBeat, StreamRow, StreamSource } from "@/lib/stream/stream"
import type { SummaryPeriodWindow } from "@/lib/period-summary"
import { windowDateKeys } from "@/lib/period-summary"
import type { Beat, BeatPart, Narration, StorySentence, WrittenBy } from "./types"

/** Addresses kept per beat. A beat over many rows says how many; the first ones are the links. */
const ROWS_PER_BEAT = 12
/** A gap this long between two rows is where the day turned. */
export const TURN_GAP_MIN = 120
const SENTENCE_MAX = 320

const SOURCE_WORD: Record<StreamSource, string> = {
  chat: "lines said to BIM",
  ingest: "hub lines",
  text: "texts",
  spend: "spends",
  block: "blocks of time",
  activity: "edits",
  item: "items",
  calendar: "calendar events",
}

const hm = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? "" : `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
}
const minOfDay = (iso: string) => {
  const d = new Date(iso)
  return d.getHours() * 60 + d.getMinutes()
}
const clip = (s: string, n = 60) => {
  const t = s.trim().replace(/\s+/g, " ")
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const listOf = (xs: readonly string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`)

/**
 * Beats from one day's rows. `loops` are read over a wider window (so a loop said today and closed today shows
 * as done); only loops said on `day` make a beat. Machine rows are never a beat (law 11).
 */
export function dayBeats(day: string, rows: readonly StreamRow[], loops: readonly OpenLoop[] = []): Beat[] {
  const live = rows.filter((r) => !r.machine && r.day === day)
  const beats: Beat[] = []
  const add = (part: BeatPart, text: string, addresses: string[]) => {
    const uniq = [...new Set(addresses.filter(Boolean))]
    if (uniq.length) beats.push({ id: `b${beats.length + 1}`, part, text, rows: uniq.slice(0, ROWS_PER_BEAT) })
  }

  // Meant: plans said today, things written down, and what the calendar held.
  const saidToday = loops.filter((l) => l.mentions.some((m) => m.day === day))
  const meantLoops = saidToday.filter((l) => l.kind !== "expect").slice(0, 5)
  if (meantLoops.length) {
    add("meant", `You said you would ${listOf(meantLoops.map((l) => clip(l.what, 40)))}.`, meantLoops.flatMap((l) => l.mentions.filter((m) => m.day === day).map((m) => m.address)))
  }
  const made = live.filter((r) => r.source === "item" && r.kind === "created")
  if (made.length) add("meant", `You wrote down ${plural(made.length, "thing")}${made.length <= 3 ? `: ${listOf(made.map((r) => clip(r.text, 40)))}` : ""}.`, made.map((r) => r.address))
  const cal = live.filter((r) => r.source === "calendar")
  if (cal.length) add("meant", `The calendar held ${listOf(cal.slice(0, 3).map((r) => clip(r.text, 40)))}${cal.length > 3 ? ` and ${cal.length - 3} more` : ""}.`, cal.map((r) => r.address))

  // Did: what got done, where the time went, who you texted, what you spent.
  const done = live.filter((r) => r.source === "item" && r.kind === "done")
  if (done.length) add("did", `You finished ${plural(done.length, "thing")}${done.length <= 3 ? `: ${listOf(done.map((r) => clip(r.text, 40)))}` : ""}.`, done.map((r) => r.address))
  const blocks = live.filter((r) => r.source === "block" && r.startMin != null && r.endMin != null)
  if (blocks.length) {
    const mins = new Map<string, { min: number; rows: string[] }>()
    for (const b of blocks) {
      const k = clip(b.text, 30)
      const m = mins.get(k) ?? { min: 0, rows: [] }
      m.min += Math.max(0, b.endMin! - b.startMin!)
      m.rows.push(b.address)
      mins.set(k, m)
    }
    const top = [...mins].sort((a, b) => b[1].min - a[1].min).slice(0, 3)
    const said = top.map(([k, v]) => `${k} ${v.min >= 60 ? `${Math.round((v.min / 60) * 10) / 10} h` : `${v.min} min`}`)
    add("did", `The time went to ${listOf(said)}.`, top.flatMap(([, v]) => v.rows))
  }
  const texts = live.filter((r) => r.source === "text")
  if (texts.length) {
    const people = [...new Set(texts.map((r) => r.with).filter((w): w is string => !!w))]
    add("did", `${plural(texts.length, "text")}${people.length ? ` with ${listOf(people.slice(0, 3))}${people.length > 3 ? ` and ${people.length - 3} more` : ""}` : ""}.`, texts.map((r) => r.address))
  }
  const spends = live.filter((r) => r.source === "spend")
  if (spends.length) {
    const cents = spends.reduce((n, r) => n + (r.cents ?? 0), 0)
    add("did", `${plural(spends.length, "spend")}${cents ? `, ${(cents / 100).toFixed(2)} in all` : ""}.`, spends.map((r) => r.address))
  }
  const closed = loops.filter((l) => l.status === "closed" && !!l.closedBy?.address && rowsDay(l.closedBy.at) === day)
  if (closed.length) add("did", `You closed ${listOf(closed.slice(0, 3).map((l) => clip(l.what, 40)))}.`, closed.map((l) => l.closedBy!.address))

  // Turned: the longest quiet stretch and the row that broke it, else the busiest hour.
  const timed = live.filter((r) => r.source !== "block" && r.at.length > 10).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
  let best: { gap: number; before: StreamRow; after: StreamRow } | null = null
  for (let i = 1; i < timed.length; i++) {
    const gap = minOfDay(timed[i]!.at) - minOfDay(timed[i - 1]!.at)
    if (gap >= TURN_GAP_MIN && (!best || gap > best.gap)) best = { gap, before: timed[i - 1]!, after: timed[i]! }
  }
  if (best) {
    add("turned", `After a quiet stretch from ${hm(best.before.at)} to ${hm(best.after.at)}, the day picked up with ${SOURCE_WORD[best.after.source].replace(/s$/, "")}: "${clip(best.after.text, 50)}".`, [best.before.address, best.after.address])
  } else if (timed.length >= 6) {
    const byHour = new Map<number, StreamRow[]>()
    for (const r of timed) byHour.set(new Date(r.at).getHours(), [...(byHour.get(new Date(r.at).getHours()) ?? []), r])
    const [hour, hits] = [...byHour].sort((a, b) => b[1].length - a[1].length || a[0] - b[0])[0]!
    const pad = (h: number) => `${String(h).padStart(2, "0")}:00`
    add("turned", `Most happened between ${pad(hour)} and ${pad((hour + 1) % 24)} (${plural(hits.length, "row")}).`, hits.map((r) => r.address))
  }

  // Open: what you said today that is still open tonight.
  const open = saidToday.filter((l) => l.status === "open").slice(0, 5)
  if (open.length) add("open", `Still open: ${listOf(open.map((l) => clip(l.what, 40)))}.`, open.flatMap((l) => l.mentions.filter((m) => m.day === day).map((m) => m.address)))
  return beats
}

function rowsDay(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

/** The line the story always ends with: rows no beat used, by source; machine rows; sources off or quiet that day. */
export function leftOutLine(day: string, rows: readonly StreamRow[], beats: readonly Beat[], beatsOfSources: readonly SourceBeat[] = []): string {
  const used = new Set(beats.flatMap((b) => b.rows))
  const unused = new Map<StreamSource, number>()
  let machine = 0
  for (const r of rows) {
    if (r.day !== day) continue
    if (r.machine) machine++
    else if (!used.has(r.address)) unused.set(r.source, (unused.get(r.source) ?? 0) + 1)
  }
  const parts = [...unused].sort((a, b) => b[1] - a[1]).map(([s, n]) => `${n} ${SOURCE_WORD[s]}`)
  if (machine) parts.push(`${plural(machine, "machine row")}`)
  const off = beatsOfSources.filter((b) => b.day === day && b.usual > 0 && b.state !== "on").map((b) => `${SOURCE_WORD[b.source]} ${b.state}`)
  const out = parts.length ? `Left out: ${listOf(parts)}.` : "Left out: nothing the Stream held."
  return off.length ? `${out} Not seen: ${listOf(off)}.` : out
}

const sentenceOf = (text: string) => {
  const t = text.trim().replace(/\s+/g, " ")
  return /[.!?"]$/.test(t) ? t : `${t}.`
}

/** The code story: each beat is a sentence. */
export function codeStory(beats: readonly Beat[]): StorySentence[] {
  return beats.map((b) => ({ text: b.text, beatIds: [b.id], rows: b.rows }))
}

/** Keep only sentences that cite a real beat. Their rows are the union of their beats' rows. */
export function checkStory(raw: unknown, beats: readonly Beat[]): StorySentence[] {
  const list = raw && typeof raw === "object" && Array.isArray((raw as { sentences?: unknown }).sentences) ? (raw as { sentences: unknown[] }).sentences : []
  const byId = new Map(beats.map((b) => [b.id.toLowerCase(), b]))
  const out: StorySentence[] = []
  for (const row of list) {
    if (!row || typeof row !== "object") continue
    const text = typeof (row as { text?: unknown }).text === "string" ? sentenceOf((row as { text: string }).text) : ""
    const cites = Array.isArray((row as { beats?: unknown }).beats) ? (row as { beats: unknown[] }).beats : []
    const hit = [...new Set(cites.map((c) => byId.get(String(c).replace(/[[\]\s]/g, "").toLowerCase())).filter((b): b is Beat => !!b))]
    if (text.length < 4 || text.length > SENTENCE_MAX || !hit.length) continue
    out.push({ text, beatIds: hit.map((b) => b.id), rows: [...new Set(hit.flatMap((b) => b.rows))] })
  }
  return out
}

export const STORY_SYSTEM =
  "You tell one day of a person's life back to them as a short story, from numbered beats code found in their records. " +
  "Second person (\"you\"), past tense, plain words, 3 to 7 sentences: what they meant to do, what they did, where the day turned, what stayed open. " +
  "Each sentence lists in beats the ids (b1, b2, …) it tells, and uses only what those beats say. Keep times and counts. " +
  "No interpretation of meaning, no feelings that are not in a beat, no advice, nothing invented."

export const STORY_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    sentences: {
      type: "array",
      items: { type: "object", properties: { text: { type: "string" }, beats: { type: "array", items: { type: "string" } } }, required: ["text", "beats"] },
    },
  },
  required: ["sentences"],
}

export function storyPrompt(day: string, beats: readonly Beat[]): string {
  return `DAY: ${day}\nBEATS:\n${beats.map((b) => `${b.id} (${b.part}): ${b.text}`).join("\n")}`
}

/** Tell the day. One model call when `model` is given and there are beats; code beats otherwise. */
export async function narrateDay(
  day: string,
  rows: readonly StreamRow[],
  now: Date,
  opts: { loops?: readonly OpenLoop[]; sourceBeats?: readonly SourceBeat[]; model?: { call: ModelCall; model?: string } | null; dayLogBrief?: string } = {},
): Promise<Narration> {
  const beats = dayBeats(day, rows, opts.loops ?? [])
  let sentences: StorySentence[] | null = null
  let by: WrittenBy = "code"
  if (opts.model && beats.length) {
    try {
      const raw = await opts.model.call({ system: STORY_SYSTEM, user: storyPrompt(day, beats), schema: STORY_SCHEMA, maxTokens: 600 })
      const kept = checkStory(raw, beats)
      if (kept.length) {
        sentences = kept
        by = "model"
      }
    } catch {
      /* the code story stands */
    }
  }
  return {
    day,
    builtAt: now.toISOString(),
    by,
    ...(by === "model" && opts.model?.model ? { model: opts.model.model } : {}),
    machine: true,
    beats,
    sentences: sentences ?? codeStory(beats),
    leftOut: leftOutLine(day, rows, beats, opts.sourceBeats),
    ...(opts.dayLogBrief ? { dayLogBrief: opts.dayLogBrief } : {}),
  }
}

/**
 * A week, month or season told from its days, in code: one line per told day, its turn (else its first sentence).
 * Days with no narration are named, so the period says what it left out.
 */
export function periodStory(window: Pick<SummaryPeriodWindow, "from" | "to" | "label">, narrations: Readonly<Record<string, Narration>>): { lines: { day: string; text: string; rows: string[] }[]; missing: string[] } {
  const lines: { day: string; text: string; rows: string[] }[] = []
  const missing: string[] = []
  for (const day of windowDateKeys(window)) {
    const n = narrations[day]
    if (!n || !n.sentences.length) {
      missing.push(day)
      continue
    }
    const turn = n.sentences.find((s) => s.beatIds.some((id) => n.beats.find((b) => b.id === id)?.part === "turned")) ?? n.sentences[0]!
    lines.push({ day, text: turn.text, rows: turn.rows })
  }
  return { lines, missing }
}
