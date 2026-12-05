/**
 * lib/ambient/ask.ts — The Ambient BIMBY: "what did I talk about with Becca last Saturday?"
 *
 * Answered from what the iPhone heard (`types.ts`), grouped into conversations (`conversations.ts`), and from
 * Tracking: iPhone Calls says a talk was on the phone and with whom; a Company block says who was there in person.
 * A conversation is about a person when its time matches their call or Company block, or when their name is said
 * in it. A model only sums up the lines it is handed; with no model the lines sit in the evidence fold.
 * Also "what songs did I hear yesterday?" from the Shazam rows. Nothing is filed. Never throws.
 */
import { readDay } from "@/lib/day-log-bimby/amend"
import { namedPeople } from "@/lib/ingest/bim-texts"
import type { ModelCall } from "@/lib/bim-flow/ollama"
import type { VaultSnapshot } from "@/lib/bim-flow/vault-search"
import { groupConversations, voiceWord, type Conversation, type PersonSpan } from "./conversations"
import type { HeardRow, SongRow, SoundRow } from "./types"

const DAY_MS = 86_400_000
/** With no day named, "with Becca" looks this far back for the latest talk. */
export const HEARD_LOOKBACK_DAYS = 30

type Person = NonNullable<VaultSnapshot["people"]>[number]

export type HeardAsk =
  | { kind: "talk"; from: number; to: number; dayNamed: boolean; who: { name: string; names: string[] } | null; verbatim: boolean }
  | { kind: "songs"; from: number; to: number; dayNamed: boolean }

/**
 * Talk shapes only: "talk(ed) about / with / to", "chat with", "discuss", "conversation", "what did Ada say",
 * "what was said", "did I hear". A bare "say" or "chat" is not enough: "what does my sleep data say?" and
 * "the hotkey to pull up bim chat" are not about a talk.
 */
const TALK = new RegExp(
  [
    String.raw`\b(?:talk(?:ed|ing)?|spoke|speak(?:ing)?|chat(?:ted|ting)?|discuss(?:ed|ing)?)\s+(?:about|with|to|over)\b`,
    String.raw`\bdiscuss(?:ed)?\b`,
    String.raw`\bconversations?\b|\bconvos?\b`,
    String.raw`\bwhat\s+did\s+(?:i|we|[A-Za-z][\w'-]+(?:\s+and\s+i)?)\s+(?:say|tell me|talk|chat|discuss)\b`,
    String.raw`\bwhat\s+(?:was|got)\s+(?:said|discussed|talked about)\b`,
    String.raw`\b(?:did|have)\s+i\s+(?:hear|overhear)\b|\boverheard\b`,
  ].join("|"),
  "i",
)
const ASKS = /^(what|whats|what's|who|when|did|do|how|tell me|remind me|recap|summari[sz]e|give me|read me|show me|can you|could you)\b|\?\s*$/i
/** Texts and messages belong to the Texts BIMBY; a hello or a plan is not a question about the past. */
const NOT_HERE = /\b(texts?|texted|texting|messages?|messaged|imessages?|dms?|emails?|tell (?:her|him|them|becca|bim)\b|should i)\b/i
const SONGS = /\b(songs?|music|track|what was playing|was playing|listen(?:ed|ing)? to|shazam)\b/i
const VERBATIM = /\b(verbatim|word for word|exact(?:ly)?|exact words|quote|transcript|read (?:it|me))\b/i
const NOT_A_NAME = new Set(["me", "my", "you", "him", "her", "them", "someone", "anyone", "people", "everyone", "friends", "the", "a", "on", "in", "about", "last", "this", "yesterday", "today"])

const startOfDay = (key: string) => {
  const [y, m, d] = key.split("-").map(Number)
  return new Date(y!, m! - 1, d!).getTime()
}

/** The ask a line makes, or null when it is not about what was heard. */
export function parseHeardAsk(text: string, now: Date, people: readonly Person[] = []): HeardAsk | null {
  const t = text.trim()
  if (!t || t.length > 240 || t.includes("\n") || !ASKS.test(t) || NOT_HERE.test(t)) return null
  const day = readDay(t, now)
  const from = day ? startOfDay(day) : now.getTime() - HEARD_LOOKBACK_DAYS * DAY_MS
  const to = day ? from + DAY_MS : now.getTime()
  if (SONGS.test(t) && /\b(hear|heard|playing|play|listen(?:ed|ing)?|on|songs?)\b/i.test(t) && !/\babout\b/i.test(t)) {
    return { kind: "songs", from, to, dayNamed: !!day }
  }
  if (!TALK.test(t)) return null
  // "what did I talk about", "what did Becca and I talk about", "what was said at dinner": the talk is mine to hear.
  if (!/\b(i|me|we|us|my)\b/i.test(t) && !/\bwhat was (?:said|discussed)\b/i.test(t)) return null
  const named = namedPeople([...people], t)
  let who: { name: string; names: string[] } | null = named[0] ? { name: named[0].names[0] ?? named[0].title, names: [named[0].title, ...named[0].names] } : null
  if (!who) {
    const m = /\b(?:with|to|and)\s+([A-Za-z][\w'-]{1,30})(?:\s+([A-Z][\w'-]{1,30}))?/.exec(t)
    const first = m?.[1]
    if (first && !NOT_A_NAME.has(first.toLowerCase()) && !/^i$/i.test(first)) {
      const name = [first, m?.[2]].filter(Boolean).join(" ")
      who = { name: name[0]!.toUpperCase() + name.slice(1), names: [name] }
    }
  }
  // No day and no person is too wide to read ("what did I talk about in therapy?" is the Ask's, from notes).
  if (!day && !who) return null
  return { kind: "talk", from, to, dayNamed: !!day, who, verbatim: VERBATIM.test(t) }
}

function isoDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

// ------------------------------------------------------------------ Tracking spans

interface SpanEntry {
  date: string
  scopeId: string
  penId: string
  secondaryPenIds?: string[]
  startMin: number
  endMin: number
}
interface SpanScope {
  id: string
  pens: readonly { id: string; name: string }[]
}

/** iPhone Calls and Company blocks between `from` and `to`, as people and times. */
export function personSpans(entries: readonly SpanEntry[], scopes: readonly SpanScope[], from: number, to: number): PersonSpan[] {
  const kinds: Record<string, PersonSpan["kind"]> = { "iphone-calls": "call", company: "company" }
  const names = new Map<string, string>()
  for (const s of scopes) if (kinds[s.id]) for (const p of s.pens) names.set(`${s.id}:${p.id}`, p.name)
  const out: PersonSpan[] = []
  for (const e of entries) {
    const kind = kinds[e.scopeId]
    if (!kind) continue
    const day = startOfDay(e.date)
    if (day + DAY_MS < from || day > to) continue
    const a = day + e.startMin * 60_000
    const b = day + Math.max(e.endMin, e.startMin + 1) * 60_000
    if (b < from || a > to) continue
    for (const pen of [e.penId, ...(e.secondaryPenIds ?? [])]) {
      const name = names.get(`${e.scopeId}:${pen}`)
      if (name) out.push({ kind, name, from: a, to: b })
    }
  }
  return out.sort((x, y) => x.from - y.from)
}

// ------------------------------------------------------------------ matching

const lower = (s: string) => s.toLowerCase().replace(/[’']/g, "'")
/** Name words worth matching: "Becca", "Rebecca Ellis" → becca, rebecca, ellis. */
const nameWords = (names: readonly string[]) => [...new Set(names.flatMap((n) => lower(n).split(/[^\p{L}\p{N}']+/u)).filter((w) => w.length >= 3 && !NOT_A_NAME.has(w)))]
const spanIsWho = (span: PersonSpan, words: readonly string[]) => lower(span.name).split(/[^\p{L}\p{N}']+/u).some((w) => words.includes(w))
const saysName = (c: Conversation, words: readonly string[]) => c.lines.some((l) => words.some((w) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(l.text)))

// ------------------------------------------------------------------ words

const clock = (ms: number) => new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
const dayName = (ms: number, now: Date) => {
  const d = new Date(ms)
  if (isoDay(d) === isoDay(now)) return "Today"
  if (isoDay(d) === isoDay(new Date(now.getTime() - DAY_MS))) return "Yesterday"
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) })
}
const minutes = (a: number, b: number) => Math.max(1, Math.round((b - a) / 60_000))
const span = (a: number, b: number) => `${clock(a)} to ${clock(b)} (${minutes(a, b)} min)`

const SUMMARY_SYSTEM =
  "You tell a person what a conversation they had was about, from a transcript the phone heard and nothing else. " +
  "Lines marked 'you' are the person; 'someone' is another voice; '?' is not sure. The transcript has recognition mistakes: read past them. " +
  "Answer in two or three short plain sentences: the main things talked about, and any plan, promise or date said. Do not invent anything the lines do not say. " +
  "Call the person 'you'. Never use he, she, him, her, his or hers. No quotes, no lists, no emoji. JSON only."
const SUMMARY_SCHEMA = { type: "object", properties: { about: { type: "string", maxLength: 600 } }, required: ["about"] }
const MAX_MODEL_CHARS = 9000
const MAX_EVIDENCE = 60

export interface HeardAnswer {
  text: string
  route: string
  evidence: string[]
}

export interface HeardDeps {
  snap: Pick<VaultSnapshot, "people">
  /** Rows heard between two times, or null when the Mac cannot be reached. */
  load: (from: number, to: number) => Promise<HeardRow[] | null>
  /** Calls and Company blocks between two times. */
  spans: (from: number, to: number) => PersonSpan[]
  model?: () => Promise<{ call: ModelCall; name: string } | null>
}

const evidenceOf = (cs: readonly Conversation[]) =>
  cs.flatMap((c) => c.lines.map((l) => `${clock(l.at)} ${voiceWord(l)}: ${l.text}`)).slice(0, MAX_EVIDENCE)

async function sumUp(c: Conversation, who: string | null, deps: HeardDeps, used: string[]): Promise<string | null> {
  const model = deps.model ? await deps.model().catch(() => null) : null
  if (!model) return null
  let transcript = c.lines.map((l) => `${clock(l.at)} ${voiceWord(l)}: ${l.text}`).join("\n")
  if (transcript.length > MAX_MODEL_CHARS) transcript = transcript.slice(0, MAX_MODEL_CHARS)
  const user = `${who ? `The person asked what they talked about with ${who}.\n` : ""}TRANSCRIPT:\n${transcript}`
  try {
    const out = (await model.call({ model: model.name, system: SUMMARY_SYSTEM, user, schema: SUMMARY_SCHEMA, maxTokens: 260 })) as { about?: string }
    const about = typeof out?.about === "string" ? out.about.trim() : ""
    if (!about) return null
    if (!used.includes(model.name)) used.push(model.name)
    return about
  } catch {
    return null
  }
}

function songsAnswer(rows: readonly HeardRow[], ask: Extract<HeardAsk, { kind: "songs" }>, now: Date): { text: string; evidence: string[] } {
  const songs = rows.filter((r): r is SongRow => r.kind === "song").sort((a, b) => a.at - b.at)
  const music = rows.filter((r): r is SoundRow => r.kind === "sound" && /music|sing/i.test(r.label))
  const musicMin = Math.round(music.reduce((sum, r) => sum + ((r.end ?? r.at) - r.at), 0) / 60_000)
  const when = ask.dayNamed ? dayName(ask.from, now) : `In the last ${HEARD_LOOKBACK_DAYS} days`
  const evidence = songs.map((s) => `${dayName(s.at, now)} ${clock(s.at)}: ${s.title ?? "?"}${s.artist ? ` by ${s.artist}` : ""}`)
  if (!songs.length) {
    return {
      text: musicMin
        ? `${when}: about ${musicMin} min of music heard, but no song was named. Song names need ShazamKit, which may be off for this build.`
        : `${when}: no music heard.`,
      evidence,
    }
  }
  const named = songs.slice(-8).map((s) => `${s.title ?? "?"}${s.artist ? ` by ${s.artist}` : ""} (${clock(s.at)})`)
  return { text: `${when}: ${named.join(", ")}.${musicMin ? ` About ${musicMin} min of music in all.` : ""}`, evidence }
}

/** Answer a question about what was heard, or null when the line is not one. Never throws. */
export async function answerHeardQuestion(text: string, now: Date, deps: HeardDeps): Promise<HeardAnswer | null> {
  const ask = parseHeardAsk(text, now, deps.snap.people ?? [])
  if (!ask) return null
  const t0 = Date.now()
  const used: string[] = []
  const chip = () => ["HEARD", "code", ...used, `${((Date.now() - t0) / 1000).toFixed(1)}s`].join(" · ")
  const rows = await deps.load(ask.from, ask.to).catch(() => null)
  if (!rows) return { text: "I can't reach what the phone heard right now. It is kept on the Mac hub; is it running?", route: chip(), evidence: [] }

  if (ask.kind === "songs") {
    const said = songsAnswer(rows, ask, now)
    return { text: said.text, route: chip(), evidence: said.evidence }
  }

  const spans = deps.spans(ask.from, ask.to)
  const all = groupConversations(rows, spans)
  const when = ask.dayNamed ? dayName(ask.from, now) : null
  const words = ask.who ? nameWords(ask.who.names) : []
  const theirSpans = ask.who ? spans.filter((s) => spanIsWho(s, words)) : []
  let picked = ask.who ? all.filter((c) => c.with.some((n) => words.some((w) => lower(n).includes(w))) || saysName(c, words)) : all.filter((c) => c.lines.length >= 2 || c.others > 0)
  // With no day named, the latest day that has a talk with them.
  if (!ask.dayNamed && picked.length) {
    const lastDay = isoDay(new Date(picked.at(-1)!.from))
    picked = picked.filter((c) => isoDay(new Date(c.from)) === lastDay)
  }
  const pickedDay = picked[0] ? picked[0].from : null
  const calls = theirSpans.filter((s) => s.kind === "call" && (ask.dayNamed || (pickedDay !== null && isoDay(new Date(s.from)) === isoDay(new Date(pickedDay)))))
  const lastCall = !ask.dayNamed && !picked.length ? theirSpans.filter((s) => s.kind === "call").at(-1) : undefined

  const head = when ?? (pickedDay !== null ? dayName(pickedDay, now) : null)
  const whoName = ask.who?.name ?? null

  if (!picked.length && !calls.length) {
    if (lastCall) {
      return {
        text: `Nothing heard with ${whoName} in the last ${HEARD_LOOKBACK_DAYS} days. Your last call with ${whoName} was ${dayName(lastCall.from, now)}, ${span(lastCall.from, lastCall.to)}; calls have no words, since iOS keeps the microphone from other apps during a call.`,
        route: chip(),
        evidence: [],
      }
    }
    const heardAny = rows.some((r) => r.kind === "speech")
    const where = !when ? `in the last ${HEARD_LOOKBACK_DAYS} days` : /^(Today|Yesterday)$/.test(when) ? when.toLowerCase() : `on ${when}`
    return {
      text: whoName
        ? `No talk with ${whoName} found ${where}.${heardAny ? ` Talks are matched to a person by a call, a Company block or their name said aloud.` : " Ambient listening heard nothing then: was it on?"}`
        : `Nothing heard ${where}.${heardAny ? "" : " Ambient listening heard nothing then: was it on?"}`,
      route: chip(),
      evidence: [],
    }
  }

  const parts: string[] = []
  const shown = picked.slice(-3)
  for (const c of shown) {
    const how = c.mode === "phone" ? "On the phone" : c.mode === "in person" ? "In person" : c.mode === "you only" ? "Only your voice heard" : "Heard"
    const voices = c.others > 0 ? `, you and ${c.others === 1 ? "another voice" : "other voices"}` : ""
    const about = ask.verbatim ? null : await sumUp(c, whoName, deps, used)
    const fallback = `${c.lines.length} line${c.lines.length === 1 ? "" : "s"} heard; they are below`
    parts.push(`${how}, ${span(c.from, c.to)}${voices}: ${about ?? fallback}.`.replace(/\.\.$/, "."))
  }
  if (picked.length > shown.length) parts.push(`${picked.length - shown.length} earlier talk${picked.length - shown.length === 1 ? "" : "s"} that day too.`)
  for (const call of calls) {
    if (shown.some((c) => c.mode === "phone" && c.from <= call.to && call.from <= c.to)) continue
    parts.push(`On the phone, ${span(call.from, call.to)}. A call has no words: iOS keeps the microphone from other apps during a call.`)
  }
  const songs = shown.flatMap((c) => c.songs)
  if (songs.length) parts.push(`Playing: ${songs.map((s) => `${s.title ?? "?"}${s.artist ? ` by ${s.artist}` : ""}`).join(", ")}.`)
  const lead = whoName ? `${head ?? ""}${head ? ", with" : "With"} ${whoName}` : `${head ?? "Today"}`
  return { text: `${lead}: ${parts.join(" ")}`, route: chip(), evidence: evidenceOf(shown) }
}
