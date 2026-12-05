/**
 * lib/tracking-helper/fill-day.ts — Fill untracked Activity gaps from the day's own record
 *
 * Pure code, no model. Presence is strong, absence is weak (`docs/BIM_SIGNALS_PLAYBOOK.md`):
 * a declared app, a folder the person named, a place whose history is one activity, or the
 * person's own timed words, become a proposal. A text, a browser session, or silence does not.
 * App rules beyond Cursor and YouTube are the person's own (`appActivities`, `lib/close-names.ts`).
 * A block from one of those rules carries an Assumed note. Notes list every overlapping
 * source so Accept writes what the data actually showed.
 */

import { declaredFolders, type FileEvent } from "@/lib/bim-flow/file-activity"
import { ruleForApp, runs as joinRuns } from "@/lib/bim-flow/screen-presence"
import { clock, untrackedRuns, MINUTES_PER_DAY } from "@/lib/day-log-bimby/gather"
import type { Evidence } from "@/lib/day-log-bimby/types"
import { fmtDateTime } from "@/lib/report-bimby/time"
import type { Effect, ReportPlan } from "@/lib/report-bimby/types"
import type { RecapPlaces, RecapScope } from "@/lib/recap-bimby/types"
import { assemble } from "./assemble"
import { junkPen } from "@/lib/recap-bimby/places"
import { matchPen } from "./places"
import { tokenize } from "./tokens"
import type { HelperContext, HistoryRow } from "./types"
import { wireByRules } from "./wire"

export const FILL_MIN = 20

const SKIP_APP = /^(finder|loginwindow|window server|dock|system settings|system preferences|notification center|control center|wallpaper|spotlight|siri|chrome|google chrome|safari|firefox|arc|brave|edge|microsoft edge|mail|messages)$/i
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]

export interface FillClaim {
  startMin: number
  endMin: number
  activity: string
  /** Higher wins when two claims overlap a minute. Own words beat a declared app beat a place. */
  rank: number
  why: string
  notes: string[]
}

export interface FillBlock {
  activity: string
  startMin: number
  endMin: number
  estimated: boolean
  why: string[]
  notes: string[]
}

export interface FillDayInput {
  date: string
  evidence: Evidence[]
  scopes: RecapScope[]
  places?: RecapPlaces
  files?: FileEvent[] | null
  history: HistoryRow[]
  now: Date
}

export interface FillDayResult {
  date: string
  blocks: FillBlock[]
  /** Awake Activity holes that nothing in the record could name. */
  leftover: [number, number][]
  /** One line per source that was read, including empty ones. */
  sources: string[]
  trace: string[]
}

const pensOf = (scopes: RecapScope[], id: string) => scopes.find((s) => s.id === id)?.pens ?? []

const msOf = (date: string, min: number): number => {
  const [y, m, d] = date.split("-").map(Number)
  return new Date(y!, m! - 1, d!, 0, min).getTime()
}

const untilOf = (date: string, now: Date): number => {
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`
  if (date !== today) return MINUTES_PER_DAY
  return Math.min(MINUTES_PER_DAY, now.getHours() * 60 + now.getMinutes())
}

const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0))

const inDay = (at: number, date: string): number | null => {
  const d = new Date(at)
  const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
  return key === date ? d.getHours() * 60 + d.getMinutes() : null
}

/** Where this place usually means one Activity, from overlapping rows the person painted. */
export function learnedActivity(place: string, history: HistoryRow[]): { name: string; seen: number; of: number } | null {
  const w = place.trim().toLowerCase()
  if (!w || junkPen(place)) return null
  const stays = history.filter((r) => r.scopeId === "location" && r.pen.trim().toLowerCase() === w && r.endMin - r.startMin >= FILL_MIN)
  const tally = new Map<string, number>()
  let of = 0
  for (const s of stays) {
    const acts = history.filter((r) => r.scopeId === "activity" && r.date === s.date && r.startMin < s.endMin && r.endMin > s.startMin)
    const first = acts.sort((a, b) => b.endMin - b.startMin - (a.endMin - a.startMin))[0]
    if (!first) continue
    of += 1
    tally.set(first.pen, (tally.get(first.pen) ?? 0) + 1)
  }
  const top = [...tally].sort((a, b) => b[1] - a[1])[0]
  return top && of >= 2 && top[1] / of >= 0.6 ? { name: top[0], seen: top[1], of } : null
}

function placeName(places: RecapPlaces | undefined, key: string, fallback: string): string {
  const p = places?.places[key]
  if (!p) return fallback
  const named = p.name?.trim()
  if (named && !junkPen(named)) return p.where ? `${named} (${p.where})` : named
  if (p.home) return "Home"
  return fallback
}

function ofSource(ev: Evidence[], ...src: Evidence["source"][]): Evidence[] {
  return ev.filter((e) => src.includes(e.source) && e.startMin !== null)
}

function spans(e: Evidence): [number, number] | null {
  if (e.startMin === null) return null
  const end = e.endMin !== undefined && e.endMin > e.startMin ? e.endMin : e.startMin + 1
  return [e.startMin, end]
}

function pickPen(name: string, pens: RecapScope["pens"]): string | null {
  return matchPen(name, pens)?.name ?? null
}

function ownWordClaims(input: FillDayInput): FillClaim[] {
  const activityPens = pensOf(input.scopes, "activity")
  const locationPens = pensOf(input.scopes, "location")
  const [y, m, d] = input.date.split("-").map(Number)
  const dayDate = new Date(y!, m! - 1, d!, 18, 0)
  const weekday = WEEKDAYS[dayDate.getDay()]!
  const ctx: HelperContext = { now: dayDate, activityPens, locationPens, history: input.history }
  const out: FillClaim[] = []
  const rows = ofSource(input.evidence, "bim", "telegram", "log", "amendment").filter((e) => e.ownWords)
  for (const e of rows) {
    const words = e.ownWords!.trim()
    if (words.length < 8) continue
    const text = `${weekday} ${words}`
    const { tokens, marked } = tokenize(text)
    if (!tokens.some((t) => t.kind === "clock" || t.kind === "dur")) continue
    const { blocks } = assemble(wireByRules(marked, tokens, ctx), tokens, text, ctx)
    for (const b of blocks) {
      if (b.day !== input.date || b.startMin === null || b.endMin === null || b.endMin - b.startMin < FILL_MIN) continue
      const activity = pickPen(b.activity, activityPens)
      if (!activity) continue
      const who = e.source === "bim" ? "BIM chat" : e.source === "telegram" ? "Telegram" : e.source === "log" ? "Log" : "Your words"
      const quote = words.length > 160 ? `${words.slice(0, 160)}…` : words
      out.push({
        startMin: b.startMin,
        endMin: Math.min(b.endMin, MINUTES_PER_DAY),
        activity,
        rank: 10,
        why: `Your own words named ${activity} (${who} ${e.startMin !== null ? clock(e.startMin) : "untimed"}).`,
        notes: [`${who}${e.startMin !== null ? ` ${clock(e.startMin)}` : ""}: “${quote}”`],
      })
    }
  }
  return out
}

function screenClaims(input: FillDayInput): FillClaim[] {
  const activityPens = pensOf(input.scopes, "activity")
  const out: FillClaim[] = []
  const mac = ofSource(input.evidence, "screen-mac")
  const byApp = new Map<string, [number, number][]>()
  for (const e of mac) {
    const s = spans(e)
    if (!s) continue
    const app = e.what.split(" · ")[0]!.trim()
    byApp.set(app, [...(byApp.get(app) ?? []), s])
  }
  for (const [app, iv] of byApp) {
    const joined = joinRuns(iv)
    const declared = ruleForApp(app)
    const activity = declared ? pickPen(declared.activity, activityPens) : SKIP_APP.test(app) ? null : pickPen(app, activityPens)
    if (!activity) continue
    const rank = declared ? 8 : 6
    for (const [a, b] of joined) {
      out.push({
        startMin: a,
        endMin: b,
        activity,
        rank,
        why: declared
          ? `Assumed. Mac Screen Time had ${app} ${clock(a)}–${clock(b)}. By your rule, ${app} is ${activity}.`
          : `Mac Screen Time had ${app} ${clock(a)}–${clock(b)}, which matches the ${activity} pen.`,
        notes: declared
          ? [`Assumed. ${app} ${clock(a)}–${clock(b)} counted as ${activity}.`]
          : [`Mac Screen Time: ${app} ${clock(a)}–${clock(b)}`],
      })
    }
  }
  const phoneByApp = new Map<string, [number, number][]>()
  for (const e of ofSource(input.evidence, "screen-phone")) {
    const s = spans(e)
    if (!s) continue
    const app = e.what.split(" · ")[0]!.trim()
    phoneByApp.set(app, [...(phoneByApp.get(app) ?? []), s])
  }
  for (const [app, iv] of phoneByApp) {
    const declared = ruleForApp(app)
    if (!declared) continue
    const activity = pickPen(declared.activity, activityPens)
    if (!activity) continue
    for (const [a, b] of joinRuns(iv)) {
      out.push({
        startMin: a,
        endMin: b,
        activity,
        rank: 8,
        why: `Assumed. iPhone Screen Time had ${app} ${clock(a)}–${clock(b)}. By your rule, ${app} is ${activity}.`,
        notes: [`Assumed. ${app} ${clock(a)}–${clock(b)} counted as ${activity}.`],
      })
    }
  }
  return out
}

function fileClaims(input: FillDayInput): FillClaim[] {
  if (!input.files?.length) return []
  const activityPens = pensOf(input.scopes, "activity")
  const out: FillClaim[] = []
  const norm = (p: string) => p.toLowerCase().replace(/:/g, "/")
  for (const rule of declaredFolders()) {
    const activity = pickPen(rule.activity, activityPens)
    if (!activity) continue
    const hits = input.files.map((f) => ({ min: inDay(f.at, input.date), f })).filter((x): x is { min: number; f: FileEvent } => x.min !== null && norm(x.f.p).includes(rule.needle))
    if (hits.length < 3) continue
    const joined: [number, number][] = []
    for (const [a, b] of [...hits.map((h) => [h.min, h.min + 1] as [number, number])].sort((x, y) => x[0] - y[0])) {
      const last = joined.at(-1)
      if (last && a - last[1] < 10) last[1] = Math.max(last[1], b)
      else joined.push([a, b])
    }
    for (const [a, rawB] of joined) {
      const n = hits.filter((h) => h.min >= a && h.min < rawB).length
      if (n < 3) continue
      const b = Math.max(rawB, a + FILL_MIN)
      const sample = hits.find((h) => h.min >= a && h.min < rawB)?.f.p
      out.push({
        startMin: a,
        endMin: b,
        activity,
        rank: 7,
        why: `Files in ${rule.label} ${clock(a)}–${clock(b)} (${n} files). By the person's own rule, that folder is ${activity}.`,
        notes: [`Files: ${n} in ${rule.label}${sample ? ` (e.g. ${sample})` : ""} ${clock(a)}–${clock(b)}`],
      })
    }
  }
  return out
}

function placeClaims(input: FillDayInput): FillClaim[] {
  const activityPens = pensOf(input.scopes, "activity")
  const transit = pickPen("transit", activityPens) ?? pickPen("driving", activityPens)
  const out: FillClaim[] = []
  const stops = input.places?.stops ?? []
  for (const s of stops) {
    const end = s.endMin ?? s.startMin + 1
    if (end - s.startMin < FILL_MIN) continue
    if (s.kind === "leg") {
      if (!transit) continue
      const from = s.from ? placeName(input.places, s.from, "") : ""
      const to = s.to ? placeName(input.places, s.to, "") : ""
      const said = s.said ?? (from && to ? `from ${from} to ${to}` : "a transit leg")
      out.push({
        startMin: s.startMin,
        endMin: end,
        activity: transit,
        rank: 3,
        why: `Location has a transit leg ${clock(s.startMin)}–${clock(end)} (${said}). Mode is not guessed.`,
        notes: [`Location: Transit ${clock(s.startMin)}–${clock(end)} · ${said}`],
      })
      continue
    }
    const named = placeName(input.places, s.key, s.pen)
    if (/^(home|house|apartment|my place|my house|my apartment)$/i.test(named.trim()) || input.places?.places[s.key]?.home) continue
    const learned = learnedActivity(named, input.history) ?? (!junkPen(s.pen) ? learnedActivity(s.pen, input.history) : null)
    if (!learned) continue
    const activity = pickPen(learned.name, activityPens)
    if (!activity) continue
    out.push({
      startMin: s.startMin,
      endMin: end,
      activity,
      rank: 4,
      why: `At ${named} ${clock(s.startMin)}–${clock(end)}. In the person's own logs this place was ${activity} in ${learned.seen} of ${learned.of} overlapping stays.`,
      notes: [`Location: ${named} ${clock(s.startMin)}–${clock(end)}`],
    })
  }
  return out
}

function callClaims(input: FillDayInput): FillClaim[] {
  const activityPens = pensOf(input.scopes, "activity")
  const callPen = pickPen("phone call", activityPens) ?? pickPen("call", activityPens) ?? pickPen("on the phone", activityPens)
  if (!callPen) return []
  const out: FillClaim[] = []
  for (const e of ofSource(input.evidence, "call")) {
    const s = spans(e)
    if (!s || s[1] - s[0] < 8) continue
    const end = Math.max(s[1], s[0] + FILL_MIN)
    out.push({
      startMin: s[0],
      endMin: end,
      activity: callPen,
      rank: 2,
      why: `${e.what} ${clock(s[0])}${e.endMin !== undefined ? `–${clock(e.endMin)}` : ""}.`,
      notes: [`Call: ${e.what} ${clock(s[0])}${e.endMin !== undefined ? `–${clock(e.endMin)}` : ""}`],
    })
  }
  return out
}

function contextNotes(input: FillDayInput, a: number, b: number): string[] {
  const notes: string[] = []
  const stops = input.places?.stops ?? []
  for (const s of stops) {
    const end = s.endMin ?? s.startMin + 1
    if (overlap(a, b, s.startMin, end) < 5) continue
    if (s.kind === "leg") {
      const said = s.said ?? "Transit"
      notes.push(`During: ${said} ${clock(s.startMin)}–${clock(end)}`)
      continue
    }
    notes.push(`At ${placeName(input.places, s.key, s.pen)} ${clock(s.startMin)}–${clock(end)}`)
  }
  for (const e of ofSource(input.evidence, "bim", "telegram", "log")) {
    if (e.startMin === null || e.startMin < a || e.startMin >= b || !e.ownWords) continue
    const who = e.source === "bim" ? "BIM chat" : e.source === "telegram" ? "Telegram" : "Log"
    const quote = e.ownWords.length > 120 ? `${e.ownWords.slice(0, 120)}…` : e.ownWords
    notes.push(`${who} ${clock(e.startMin)}: “${quote}”`)
  }
  for (const e of ofSource(input.evidence, "company", "mood", "event")) {
    const s = spans(e)
    if (!s || overlap(a, b, s[0], s[1]) < 1) continue
    notes.push(`${e.what}${s[1] > s[0] + 1 ? ` ${clock(s[0])}–${clock(s[1])}` : e.startMin !== null ? ` ${clock(e.startMin)}` : ""}`)
  }
  return [...new Set(notes)]
}

function sourceLines(input: FillDayInput): string[] {
  const n = (src: Evidence["source"]) => ofSource(input.evidence, src).length
  return [
    `Location stays: ${input.places?.stops.filter((s) => s.kind === "stay").length ?? 0}; transit legs: ${input.places?.stops.filter((s) => s.kind === "leg").length ?? 0}.`,
    `Mac Screen Time: ${n("screen-mac")} rows. iPhone Screen Time: ${n("screen-phone")} rows.`,
    `BIM chat: ${n("bim")} lines. Telegram: ${n("telegram")}. Logs: ${n("log")}.`,
    `Calls: ${n("call")}. Calendar: ${n("event")}.`,
    input.files ? `File changes: ${input.files.filter((f) => inDay(f.at, input.date) !== null).length} on this day.` : "File changes: the hub was not read.",
  ]
}

function raster(gaps: [number, number][], claims: FillClaim[]): { minutes: (FillClaim | null)[]; leftover: [number, number][] } {
  const allowed = new Uint8Array(MINUTES_PER_DAY)
  for (const [a, b] of gaps) allowed.fill(1, Math.max(0, a), Math.min(MINUTES_PER_DAY, b))
  const minutes: (FillClaim | null)[] = Array.from({ length: MINUTES_PER_DAY }, () => null)
  for (const c of claims) {
    for (let m = Math.max(0, c.startMin); m < Math.min(MINUTES_PER_DAY, c.endMin); m++) {
      if (!allowed[m]) continue
      const cur = minutes[m]
      if (!cur || c.rank > cur.rank) minutes[m] = c
    }
  }
  const leftover: [number, number][] = []
  for (const [a, b] of gaps) {
    let from = -1
    for (let m = a; m <= b; m++) {
      const empty = m < b && !minutes[m]
      if (empty && from < 0) from = m
      if (!empty && from >= 0) {
        if (m - from >= FILL_MIN) leftover.push([from, m])
        from = -1
      }
    }
  }
  return { minutes, leftover }
}

function collapse(gaps: [number, number][], minutes: (FillClaim | null)[], input: FillDayInput): FillBlock[] {
  const blocks: FillBlock[] = []
  for (const [ga, gb] of gaps) {
    let i = ga
    while (i < gb) {
      const c = minutes[i]
      if (!c) {
        i += 1
        continue
      }
      let j = i + 1
      while (j < gb && minutes[j]?.activity === c.activity) j += 1
      if (j - i >= FILL_MIN) {
        const slice = claimsIn(minutes, i, j)
        const notes = [...new Set([...slice.flatMap((s) => s.notes), ...contextNotes(input, i, j)])]
        blocks.push({
          activity: c.activity,
          startMin: i,
          endMin: j,
          estimated: !slice.some((s) => s.rank >= 10),
          why: [...new Set(slice.map((s) => s.why))],
          notes,
        })
      }
      i = j
    }
  }
  return blocks
}

function claimsIn(minutes: (FillClaim | null)[], a: number, b: number): FillClaim[] {
  const seen = new Set<FillClaim>()
  const out: FillClaim[] = []
  for (let m = a; m < b; m++) {
    const c = minutes[m]
    if (c && !seen.has(c)) {
      seen.add(c)
      out.push(c)
    }
  }
  return out.sort((x, y) => y.rank - x.rank)
}

/** Propose Activity blocks for the day's untracked awake gaps, from signals the person already holds. */
export function fillDay(input: FillDayInput): FillDayResult {
  const until = untilOf(input.date, input.now)
  const gaps = untrackedRuns(input.evidence, until, FILL_MIN)
  const claims = [...ownWordClaims(input), ...screenClaims(input), ...fileClaims(input), ...placeClaims(input), ...callClaims(input)]
  const { minutes, leftover } = raster(gaps, claims)
  const blocks = collapse(gaps, minutes, input)
  const trace = [
    `Untracked Activity on ${input.date}: ${gaps.length ? gaps.map(([a, b]) => `${clock(a)}–${clock(b)}`).join(", ") : "none"}.`,
    `${claims.length} claims from the record.`,
    blocks.length ? `Proposed ${blocks.length} block${blocks.length === 1 ? "" : "s"}.` : "Nothing in the record was strong enough to name a gap.",
    leftover.length ? `Still open: ${leftover.map(([a, b]) => `${clock(a)}–${clock(b)}`).join(", ")}.` : "Every untracked stretch of 20+ min that had a signal was named.",
  ]
  return { date: input.date, blocks, leftover, sources: sourceLines(input), trace }
}

const field = (key: string, label: string, type: Effect["fields"][number]["type"], value: string, options?: string[]): Effect["fields"][number] => ({
  key,
  label,
  type,
  value,
  ...(options ? { options } : {}),
})

/** A Report card of Activity proposals. Nothing is written until Accept. */
export function planFill(text: string, result: FillDayResult, now: Date): ReportPlan {
  const effects: Effect[] = result.blocks.map((b, i) => ({
    id: `fill_${result.date}_${i}_${b.startMin}`,
    kind: "timeblock",
    title: `Activity: ${b.activity} ${clock(b.startMin)}–${clock(b.endMin)}`,
    reasoning: [
      ...b.why,
      b.estimated ? "The edges are estimated from the signals, not from a clock you typed." : "The clocks came from your own words.",
      "Nothing is saved until you Accept.",
    ],
    evidence: b.notes,
    fields: [
      field("label", "Activity", "text", b.activity),
      field("start", "From", "datetime", fmtDateTime(msOf(result.date, b.startMin), true)),
      field("end", "To", "datetime", fmtDateTime(msOf(result.date, b.endMin), true)),
    ],
    status: "pending",
  }))
  return {
    id: `fill-${now.getTime().toString(36)}`,
    text,
    at: now.toISOString(),
    trace: [...result.trace, ...result.sources],
    effects,
  }
}
