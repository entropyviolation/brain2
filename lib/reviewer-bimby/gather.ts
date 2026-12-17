/**
 * lib/reviewer-bimby/gather.ts — One day's material as text a model reads, every line with a ref (pure)
 *
 * Tracking comes as the Day Log ledger (`E` numbers). Conversations come whole: each BIM chat conversation that
 * has a line that day, each texts thread with messages that day, each talk the phone heard. Small conversations
 * share one call (`batchConvos`) so a day of twenty short threads is not twenty calls.
 */
import type { Conversation } from "@/lib/ambient/conversations"
import type { Evidence } from "@/lib/day-log-bimby/types"
import type { BimLine } from "@/lib/ingest/bim-chat-line"
import type { DayMaterial, ReviewConvo, ReviewLine } from "./types"

const pad = (n: number) => String(n).padStart(2, "0")
export const clockOf = (ms: number): string => {
  const d = new Date(ms)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}
const minClock = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`
export const localDayOf = (ms: number): string => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim()

/** Screen Time spans shorter than this are dropped from the ledger a model reads. */
export const SCREEN_MIN = 10

/**
 * Pure: the ledger without crumbs. Screen Time under `SCREEN_MIN` minutes goes; a row that repeats the one before it
 * (same source, words and person, the next span starting within 15 minutes) widens that row instead. `E` numbers
 * are kept, so refs still point at the Day Log's rows.
 */
export function compactLedger(rows: readonly Evidence[]): Evidence[] {
  const out: Evidence[] = []
  for (const e of rows) {
    const span = e.startMin != null && e.endMin != null ? e.endMin - e.startMin : null
    if ((e.source === "screen-mac" || e.source === "screen-phone") && (span == null || span < SCREEN_MIN)) continue
    const prev = out.at(-1)
    if (prev && prev.source === e.source && prev.what === e.what && prev.person === e.person && !e.ownWords && prev.endMin != null && e.startMin != null && e.startMin - prev.endMin <= 15) {
      out[out.length - 1] = { ...prev, endMin: Math.max(prev.endMin, e.endMin ?? e.startMin) }
      continue
    }
    out.push(e)
  }
  return out
}

/** `E12 09:30-10:15 place: Home [machine]`, with the person's own words quoted. */
export function ledgerLines(rows: readonly Evidence[]): string[] {
  return compactLedger(rows).map((e) => {
    const when = e.startMin == null ? "--:--" : e.endMin != null ? `${minClock(e.startMin)}-${minClock(e.endMin)}` : minClock(e.startMin)
    const bits = [`E${e.n} ${when}${e.estimated ? "~" : ""} ${e.source}: ${oneLine(e.what)}`]
    if (e.person) bits.push(`with ${e.person}${e.dir ? ` (${e.dir})` : ""}`)
    if (e.ownWords) bits.push(`said "${oneLine(e.ownWords)}"`)
    if (e.machine) bits.push("[machine]")
    return bits.join(" · ")
  })
}

export interface BimConvoLike {
  id: string
  title: string
  lines: readonly Pick<BimLine, "id" | "at" | "who" | "text">[]
}

/** Each BIM chat conversation with a line on `date`, whole (every line of it, so the day's lines keep their thread). */
export function bimConvos(convos: readonly BimConvoLike[], date: string): ReviewConvo[] {
  const out: ReviewConvo[] = []
  for (const c of convos) {
    const lines = c.lines.filter((l) => l.text?.trim() && !Number.isNaN(Date.parse(l.at)))
    if (!lines.some((l) => localDayOf(Date.parse(l.at)) === date)) continue
    const times = lines.map((l) => Date.parse(l.at))
    out.push({
      id: `bim:${c.id}`,
      kind: "bim",
      title: c.title || "BIM chat",
      with: ["BIM"],
      from: Math.min(...times),
      to: Math.max(...times),
      lines: lines.map((l) => ({
        ref: `message:bim:${l.id}`,
        at: `${localDayOf(Date.parse(l.at)) === date ? "" : `${localDayOf(Date.parse(l.at))} `}${clockOf(Date.parse(l.at))}`,
        who: l.who === "you" ? "you" : "BIM",
        text: oneLine(l.text),
      })),
    })
  }
  return out
}

export interface TextThreadDay {
  id: string
  name: string
  msgs: { at: number; me: boolean; who: string; text: string; id: string }[]
}

export function textConvos(threads: readonly TextThreadDay[]): ReviewConvo[] {
  return threads
    .filter((t) => t.msgs.length)
    .map((t) => ({
      id: `text:${t.id}`,
      kind: "text" as const,
      title: `Texts with ${t.name}`,
      with: [t.name],
      from: t.msgs[0]!.at,
      to: t.msgs[t.msgs.length - 1]!.at,
      lines: t.msgs.map((m): ReviewLine => ({ ref: `text:${t.id}:${m.id}`, at: clockOf(m.at), who: m.me ? "you" : m.who || t.name, text: oneLine(m.text) })),
    }))
}

export function heardConvos(convos: readonly Conversation[]): ReviewConvo[] {
  return convos
    .filter((c) => c.lines.length)
    .map((c) => ({
      id: `heard:${c.lines[0]!.id}`,
      kind: "heard" as const,
      title: `Heard ${c.mode}${c.with.length ? ` with ${c.with.join(", ")}` : ""}`,
      with: [...c.with],
      from: c.from,
      to: c.to,
      lines: c.lines.map((l): ReviewLine => ({
        ref: `heard:${l.id}`,
        at: clockOf(l.at),
        who: l.voice === "me" ? "you" : l.voice === "other" ? "someone" : "?",
        text: oneLine(l.text),
      })),
    }))
}

export function renderConvo(c: ReviewConvo): string {
  const head = `## ${c.id} · ${c.title} · ${clockOf(c.from)}-${clockOf(c.to)}`
  return [head, ...c.lines.map((l) => `[${l.ref}] ${l.at} ${l.who}: ${l.text}`)].join("\n")
}

/** Conversations in time order, packed into groups of at most `maxChars` (a big one stays alone). */
export function batchConvos(convos: readonly ReviewConvo[], maxChars = 24_000): ReviewConvo[][] {
  const groups: ReviewConvo[][] = []
  let cur: ReviewConvo[] = []
  let size = 0
  for (const c of [...convos].sort((a, b) => a.from - b.from)) {
    const n = renderConvo(c).length
    if (cur.length && size + n > maxChars) {
      groups.push(cur)
      cur = []
      size = 0
    }
    cur.push(c)
    size += n
  }
  if (cur.length) groups.push(cur)
  return groups
}

/** Every ref a model may cite for this day. A cited ref outside this set is dropped (`parse.ts`). */
export function refsOf(m: Pick<DayMaterial, "ledger" | "convos">): Set<string> {
  const out = new Set<string>()
  for (const l of m.ledger) {
    const e = /^E\d+/.exec(l)
    if (e) out.add(e[0])
  }
  for (const c of m.convos) for (const l of c.lines) out.add(l.ref)
  return out
}

/** The shared block every call of one day reads first (cached on the server). */
export function dayContext(m: DayMaterial, openHunches: readonly { id: string; lens: string; text: string }[]): string {
  const parts = [
    `# The day: ${m.date}`,
    `Brain2 use: ${m.use.rows} rows written by the person (${Object.entries(m.use.bySource).map(([k, v]) => `${k} ${v}`).join(", ") || "none"}).`,
    m.missing.length ? `Not available today: ${m.missing.join("; ")}.` : "",
    "## Tracking ledger (cite by E number)",
    m.ledger.length ? m.ledger.join("\n") : "(none)",
    "## Open loops (said and not yet closed)",
    m.loops.length ? m.loops.join("\n") : "(none)",
    "## Hunches already open (cite by id to continue one)",
    openHunches.length ? openHunches.map((h) => `${h.id} [${h.lens}] ${h.text}`).join("\n") : "(none)",
  ]
  return parts.filter(Boolean).join("\n\n")
}
