/**
 * lib/synthetic-lives/emit.ts — A persona's life as a Stream vault: seeded, so the same seed gives the same rows (pure)
 *
 * The rows go in through the same shapes the app keeps, so `streamRange` reads them as it reads a person's own vault:
 * BIM chat lines (`chat`), synced texts and time blocks and spend instants (time-grid `entries`, which become `text`,
 * `block` and `spend` rows), calendar events, and To Dos made and done (`items`). Nothing here knows what a reader
 * looks for.
 */
import type { SpineScope } from "@/lib/graph/vault-graph"
import { minuteIso, type StreamChatLine, type StreamEntry, type StreamItem, type StreamVault } from "@/lib/stream/stream"
import type { StreamCalendarEvent } from "@/lib/stream/calendar"
import { NOISE, NOISE_TEXTS } from "./personas"
import { NOW_MINUTE, TODAY_INDEX, WINDOW_START, type Persona } from "./types"

/** Mulberry32: a small seeded PRNG. Same seed, same numbers, on every machine. */
export function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Local `YYYY-MM-DD` of day `i` of the window. */
export function dayKey(i: number): string {
  const [y, m, d] = WINDOW_START.split("-").map(Number)
  const date = new Date(y!, m! - 1, d! + i, 12)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
}

export const weekdayOf = (i: number) => new Date(`${dayKey(i)}T12:00:00`).getDay()

/** The moment the harness reads at: today, 21:00 local. */
export const nowAt = (i = TODAY_INDEX) => new Date(minuteIso(dayKey(i), NOW_MINUTE))

const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`
const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")

export interface Life {
  vault: StreamVault
  /** Rows emitted, by kind, for the report. */
  counts: Record<"chat" | "text" | "block" | "spend" | "calendar" | "todo", number>
}

/** Every row of a persona's 120 days, plus calendar plans ahead. */
export function emitLife(p: Persona): Life {
  const rand = rng(p.seed)
  const chat: StreamChatLine[] = []
  const entries: StreamEntry[] = []
  const calendar: StreamCalendarEvent[] = []
  const items: StreamItem[] = []
  const counts: Life["counts"] = { chat: 0, text: 0, block: 0, spend: 0, calendar: 0, todo: 0 }
  const people = [...new Set([...p.people, ...p.textsWith])]
  const scopes: SpineScope[] = [
    { id: "people", pens: people.map((name) => ({ id: slug(name), name, color: "#888" })) },
    { id: "life", pens: [] },
    { id: "money", pens: [{ id: "spend", name: "Spend", color: "#888" }] },
  ]
  const lifePen = (name: string) => {
    const pens = scopes[1]!.pens
    let pen = pens.find((x) => x.name === name)
    if (!pen) pens.push((pen = { id: slug(name), name, color: "#888" }))
    return pen.id
  }
  let n = 0
  const said = (day: number, min: number, text: string) => {
    chat.push({ id: `${p.id}-c${n++}`, at: minuteIso(dayKey(day), min), who: "you", text })
    counts.chat += 1
  }
  const text = (day: number, min: number, body: string, way: "sent" | "received", person: string) => {
    entries.push({ id: `${p.id}-t${n++}`, date: dayKey(day), scopeId: "people", penId: slug(person), startMin: min, endMin: min + 1, generatedBy: { kind: "messages", id: `messages:${p.id}` }, title: `${way === "sent" ? "→" : "←"} ${body}` })
    counts.text += 1
  }
  const block = (day: number, min: number, dur: number, pen: string, note?: string) => {
    entries.push({ id: `${p.id}-b${n++}`, date: dayKey(day), scopeId: "life", penId: lifePen(pen), startMin: min, endMin: min + dur, ...(note ? { title: note } : {}) })
    counts.block += 1
  }
  const spend = (day: number, min: number, on: string, cents: number) => {
    entries.push({ id: `${p.id}-s${n++}`, date: dayKey(day), scopeId: "money", penId: "spend", startMin: min, endMin: min, eventKind: "spend", spendOn: on, spendAmount: cents })
    counts.spend += 1
  }
  const event = (day: number, title: string, min?: number, dur = 60) => {
    calendar.push({ id: `${p.id}-e${n++}`, title, date: dayKey(day), ...(min != null ? { startTime: hhmm(min), endTime: hhmm(Math.min(1439, min + dur)) } : { isAllDay: true }) })
    counts.calendar += 1
  }

  // Scripted lines: minutes drawn by the seed, in script order within a day, before the read time.
  const byDay = new Map<number, typeof p.said>()
  for (const line of p.said) byDay.set(line[0], [...(byDay.get(line[0]) ?? []), line])
  for (const [day, lines] of byDay) {
    const mins = lines.map(() => 8 * 60 + Math.floor(rand() * 12 * 60)).sort((a, b) => a - b)
    lines.forEach((line, k) => {
      const min = mins[k]! + k
      if (line.length === 2) said(day, min, line[1])
      else text(day, min, line[1], line[2], line[3])
    })
  }

  for (let day = 0; day <= TODAY_INDEX; day++) {
    const wd = weekdayOf(day)
    const week = Math.floor(day / 7)
    for (const r of p.routines) {
      if (!r.weekdays.includes(wd) || (r.from != null && day < r.from) || (r.until != null && day > r.until)) continue
      if (r.everyWeeks && week % r.everyWeeks !== 0) continue
      if (rand() < (r.skip ?? 0)) continue
      if (r.source === "calendar") event(day, r.title, r.min, r.dur)
      else if (r.source === "block") block(day, r.min, r.dur ?? 60, r.title)
      else spend(day, r.min, r.title, r.cents ?? 1000)
    }
    // Filler: lines to BIM and texts either way.
    const lines = Math.floor(p.chatter * 2 * rand())
    for (let k = 0; k < lines; k++) said(day, 7 * 60 + Math.floor(rand() * 14 * 60), NOISE[Math.floor(rand() * NOISE.length)]!)
    if (rand() < 0.35) {
      const who = p.textsWith[Math.floor(rand() * p.textsWith.length)]!
      text(day, 9 * 60 + Math.floor(rand() * 12 * 60), NOISE_TEXTS[Math.floor(rand() * NOISE_TEXTS.length)]!, rand() < 0.5 ? "sent" : "received", who)
    }
  }

  for (const o of p.oneOffs) {
    if (o.source === "calendar") event(o.day, o.title, o.min)
    else if (o.source === "block") block(o.day, o.min ?? 12 * 60, 60, o.pen, o.title)
    else if (o.source === "spend") spend(o.day, 13 * 60, o.on, o.cents)
    else {
      const made = new Date(minuteIso(dayKey(o.made), 9 * 60))
      const done = o.done != null ? new Date(minuteIso(dayKey(o.done), 18 * 60)) : undefined
      items.push({ id: `${p.id}-todo${n++}`, type: "task", title: o.title, createdAt: made, ...(done ? { completed: true, completedDate: done } : { completed: false }) })
      counts.todo += 1
    }
  }

  return { vault: { chat, entries, scopes, calendar, items }, counts }
}
