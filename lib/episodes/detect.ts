/**
 * lib/episodes/detect.ts — Find Episodes: runs of days that differ from the days around them (pure)
 *
 * The change-point method, in four steps (README "How a run is found"):
 *
 * 1. **Score each day against its neighbours.** For each signal, the day's value is set against the same signal on
 *    the live days within `window` days on either side, the day itself left out. Numbers (wake, bed, sleep,
 *    spend, how many people) use a robust z: distance from the neighbours' median over 1.4826 × their MAD, with a
 *    floor so a very regular person is not flagged for ten minutes. Sets (places, people) score how much of the
 *    day falls outside what is usual around it; pens score how far the day's share of hours moved from the
 *    neighbours' mean share (total variation distance). Each is then set against the neighbours' own scores, so a
 *    person whose places always vary is not always on a trip. Scores cap at `SCORE_CAP`.
 * 2. **A day's score is the mean of its live signals.** Fewer than `MIN_LIVE_SIGNALS` live signals makes a day dark
 *    (law 12): it is never marked and never part of the neighbours.
 * 3. **Runs.** Consecutive days at or over `threshold` form a run; a gap of up to `bridge` dark or plain days is
 *    bridged when a marked day follows. A run with at least `minDays` marked days is a proposed Episode.
 * 4. **A season longer than the window.** The neighbourhood pass only marks the first days of a long run, because
 *    the middle starts to look like the days beside it. A second pass scores each day against the lookback outside
 *    the run and keeps a run that stays off that baseline while the days beside it are off too. Still code.
 *
 * Medians make the neighbours robust: an Episode shorter than the window cannot drag its own baseline along.
 */
import { heartbeat, type StreamRow } from "@/lib/stream/stream"
import { daySignals } from "./signals"
import {
  DEFAULT_BRIDGE,
  DEFAULT_MIN_DAYS,
  DEFAULT_THRESHOLD,
  DEFAULT_WINDOW,
  MARK_SCORE,
  MIN_LIVE_SIGNALS,
  SCORE_CAP,
  type DayScore,
  type DaySignals,
  type Episode,
  type EpisodeKind,
  type EpisodeMark,
  type EpisodeOptions,
  type EpisodeSignal,
  type SignalScore,
} from "./types"

const MIN_NEIGHBOURS = 5

/** Floors on the spread, in each signal's unit, so tiny wobbles in a steady life do not score. */
const FLOOR = { wake: 30, bed: 30, sleep: 45, spend: 0.5, count: 1, share: 0.1 }

export function median(values: readonly number[]): number {
  if (!values.length) return 0
  const s = [...values].sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2
}

/** Robust z of `x` against `values`: (x − median) / max(1.4826 · MAD, floor). */
export function robustZ(x: number, values: readonly number[], floor: number): { z: number; med: number } {
  const med = median(values)
  const mad = median(values.map((v) => Math.abs(v - med)))
  return { z: (x - med) / Math.max(1.4826 * mad, floor), med }
}

const cap = (z: number) => Math.min(SCORE_CAP, Math.max(0, z))

/** Share of a weighted set that falls outside `usual`. */
function novelty(weights: ReadonlyMap<string, number> | ReadonlySet<string>, usual: ReadonlySet<string>): number {
  let all = 0
  let out = 0
  for (const [k, w] of weights instanceof Map ? weights : [...weights].map((k) => [k, 1] as const)) {
    all += w
    if (!usual.has(k)) out += w
  }
  return all ? out / all : 0
}

/** Keys present on at least a quarter of the neighbour days. */
function usualKeys(sets: readonly Iterable<string>[]): Set<string> {
  const seen = new Map<string, number>()
  for (const s of sets) for (const k of new Set(s)) seen.set(k, (seen.get(k) ?? 0) + 1)
  return new Set([...seen].filter(([, n]) => n >= sets.length / 4).map(([k]) => k))
}

function shares(pens: ReadonlyMap<string, number>): Map<string, number> {
  const total = [...pens.values()].reduce((a, b) => a + b, 0)
  return new Map([...pens].map(([k, v]) => [k, total ? v / total : 0]))
}

function tvd(a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>): number {
  let sum = 0
  for (const k of new Set([...a.keys(), ...b.keys()])) sum += Math.abs((a.get(k) ?? 0) - (b.get(k) ?? 0))
  return sum / 2
}

function meanShares(list: readonly Map<string, number>[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const m of list) for (const [k, v] of m) out.set(k, (out.get(k) ?? 0) + v / list.length)
  return out
}

function numeric(signal: "wake" | "bed" | "sleep", day: DaySignals, near: readonly DaySignals[]): SignalScore | null {
  const x = day[signal]
  const values = near.map((d) => d[signal]).filter((v): v is number => v != null)
  if (x == null || values.length < MIN_NEIGHBOURS) return null
  const { z, med } = robustZ(x, values, FLOOR[signal])
  return { signal, score: cap(Math.abs(z)), delta: x - med }
}

function spendScore(day: DaySignals, near: readonly DaySignals[]): SignalScore | null {
  const values = near.map((d) => d.spend).filter((v): v is number => v != null)
  if (day.spend == null || values.length < MIN_NEIGHBOURS) return null
  const log = (c: number) => Math.log1p(c / 100)
  const { z } = robustZ(log(day.spend), values.map(log), FLOOR.spend)
  return { signal: "spend", score: cap(Math.abs(z)), delta: day.spend - median(values) }
}

function placesScore(day: DaySignals, near: readonly DaySignals[]): SignalScore | null {
  const around = near.filter((d) => d.places)
  if (!day.places || around.length < MIN_NEIGHBOURS) return null
  const usual = usualKeys(around.map((d) => d.places!.keys()))
  const nov = novelty(day.places, usual)
  const { z } = robustZ(nov, around.map((d) => novelty(d.places!, usual)), FLOOR.share)
  const fresh = [...day.places].filter(([k]) => !usual.has(k)).sort((a, b) => b[1] - a[1])[0]?.[0]
  return { signal: "places", score: cap(z), delta: nov, note: fresh }
}

function peopleScore(day: DaySignals, near: readonly DaySignals[]): SignalScore | null {
  const around = near.filter((d) => d.people)
  if (!day.people || around.length < MIN_NEIGHBOURS) return null
  const usual = usualKeys(around.map((d) => d.people!))
  const nov = day.people.size ? novelty(day.people, usual) : 0
  const byNovelty = robustZ(nov, around.map((d) => (d.people!.size ? novelty(d.people!, usual) : 0)), FLOOR.share).z
  const counts = around.map((d) => d.people!.size)
  const byCount = robustZ(day.people.size, counts, FLOOR.count)
  return { signal: "people", score: cap(Math.max(byNovelty, Math.abs(byCount.z))), delta: day.people.size - byCount.med }
}

function pensScore(day: DaySignals, near: readonly DaySignals[]): SignalScore | null {
  const around = near.filter((d) => d.pens)
  if (!day.pens || around.length < MIN_NEIGHBOURS) return null
  const base = meanShares(around.map((d) => shares(d.pens!)))
  const mine = shares(day.pens)
  const { z } = robustZ(tvd(mine, base), around.map((d) => tvd(shares(d.pens!), base)), FLOOR.share)
  let gain = ""
  let most = -Infinity
  for (const [k, v] of mine) {
    const g = v - (base.get(k) ?? 0)
    if (g > most) [most, gain] = [g, k]
  }
  return { signal: "pens", score: cap(z), delta: most, note: gain || undefined }
}

/** One day against `near`. Fewer than `MIN_LIVE_SIGNALS` live signals makes the day dark. */
export function scoreDay(day: DaySignals, near: readonly DaySignals[]): DayScore {
  const scored = [
    numeric("wake", day, near),
    numeric("bed", day, near),
    numeric("sleep", day, near),
    placesScore(day, near),
    spendScore(day, near),
    peopleScore(day, near),
    pensScore(day, near),
  ].filter((s): s is SignalScore => s != null)
  const dark = scored.length < MIN_LIVE_SIGNALS
  const score = dark ? 0 : scored.reduce((n, s) => n + s.score, 0) / scored.length
  return { day: day.day, signals: scored, score, dark }
}

/** Score every day against the live days around it. `signals` must be in day order. */
export function scoreDays(signals: readonly DaySignals[], window = DEFAULT_WINDOW): DayScore[] {
  return signals.map((day, i) => scoreDay(day, signals.filter((_, j) => j !== i && Math.abs(j - i) <= window)))
}

// ── Runs and Episodes ───────────────────────────────────────────────────

function hm(min: number): string {
  const m = Math.round(Math.abs(min))
  const h = Math.floor(m / 60)
  return h ? `${h}h${String(m % 60).padStart(2, "0")}` : `${m} min`
}

function commonNote(list: readonly SignalScore[]): string | undefined {
  const counts = new Map<string, number>()
  for (const s of list) if (s.note) counts.set(s.note, (counts.get(s.note) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0]
}

function markLine(signal: EpisodeSignal, delta: number, of: string, note?: string): string {
  switch (signal) {
    case "wake":
      return `wake ${hm(delta)} ${delta >= 0 ? "later" : "earlier"} ${of}`
    case "bed":
      return `bed ${hm(delta)} ${delta >= 0 ? "later" : "earlier"} ${of}`
    case "sleep":
      return `sleep ${hm(delta)} ${delta >= 0 ? "longer" : "shorter"} ${of}`
    case "places":
      return `new places${note ? ` (${note})` : ""}, ${Math.round(delta * 100)}% of place time ${of}`
    case "spend":
      return `spend ${(Math.abs(delta) / 100).toFixed(0)} ${delta >= 0 ? "more" : "less"} a day ${of}`
    case "people":
      return delta === 0 ? `different people ${of}` : `${Math.abs(Math.round(delta))} ${delta > 0 ? "more" : "fewer"} people a day ${of}`
    case "pens":
      return `hours moved${note ? ` to ${note}` : ""} ${of}`
  }
}

/** The signals that marked a run: those at `MARK_SCORE` or over on at least half its live days. */
export function marksOf(days: readonly DayScore[]): EpisodeMark[] {
  const live = days.filter((d) => !d.dark)
  const out: EpisodeMark[] = []
  const signals = new Set(live.flatMap((d) => d.signals.map((s) => s.signal)))
  for (const signal of signals) {
    const all = live.flatMap((d) => d.signals.filter((s) => s.signal === signal))
    const marked = all.filter((s) => s.score >= MARK_SCORE)
    if (!marked.length || marked.length * 2 < live.length) continue
    const delta = marked.reduce((n, s) => n + s.delta, 0) / marked.length
    out.push({ signal, days: marked.length, delta, line: markLine(signal, delta, `on ${marked.length} of ${live.length} days`, commonNote(marked)) })
  }
  return out.sort((a, b) => b.days - a.days)
}

/** What a run looks like, by rule on its marks. A suggestion only. */
export function suggestKind(marks: readonly EpisodeMark[]): EpisodeKind {
  const m = new Map(marks.map((x) => [x.signal, x.delta]))
  const sleep = m.get("sleep") ?? 0
  const wake = m.get("wake") ?? 0
  const bed = m.get("bed") ?? 0
  const people = m.get("people") ?? 0
  const spend = m.get("spend") ?? 0
  if ((m.get("places") ?? 0) >= 0.4) return "trip"
  if ((sleep >= 90 || wake >= 120) && people <= 0 && spend <= 0) return "sick"
  if (sleep <= -45 || (bed >= 45 && m.has("pens"))) return "crunch"
  if (wake >= 45 && m.has("pens")) return "holiday"
  return "change"
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number)
  const t = new Date(y!, m! - 1, d! + n, 12)
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`
}

export function episodeFromDays(days: readonly DayScore[]): Episode {
  const live = days.filter((d) => !d.dark)
  const marks = marksOf(days)
  const from = days[0]!.day
  return {
    id: `ep:${from}`,
    from,
    to: days[days.length - 1]!.day,
    days: days.length,
    darkDays: days.length - live.length,
    score: live.reduce((n, d) => n + d.score, 0) / Math.max(1, live.length),
    peak: Math.max(0, ...live.map((d) => d.score)),
    marks,
    suggestedKind: suggestKind(marks),
    status: "proposed",
  }
}

/** Runs of marked days, bridged over short gaps, as proposed Episodes. `scores` in day order. */
export function runsOf(scores: readonly DayScore[], opts: EpisodeOptions = {}): Episode[] {
  const threshold = opts.threshold ?? DEFAULT_THRESHOLD
  const minDays = opts.minDays ?? DEFAULT_MIN_DAYS
  const bridge = opts.bridge ?? DEFAULT_BRIDGE
  const marked = (d: DayScore) => !d.dark && d.score >= threshold
  const out: Episode[] = []
  let i = 0
  while (i < scores.length) {
    if (!marked(scores[i]!)) {
      i++
      continue
    }
    let end = i
    let j = i + 1
    while (j < scores.length) {
      if (marked(scores[j]!)) {
        end = j
        j++
        continue
      }
      let k = j
      while (k < scores.length && k - j < bridge && !marked(scores[k]!)) k++
      if (k < scores.length && k - j <= bridge && marked(scores[k]!)) {
        j = k
        continue
      }
      break
    }
    const run = scores.slice(i, end + 1)
    if (run.filter(marked).length >= minDays) out.push(episodeFromDays(run))
    i = end + 1
  }
  return out
}

interface IdxSpan {
  lo: number
  hi: number
  off: number[]
}

/** Lookback days outside `[lo, hi]`. Dark days carry no signal values, so they are not neighbours. */
function outside(signals: readonly DaySignals[], lo: number, hi: number): DaySignals[] {
  const out: DaySignals[] = []
  for (let i = 0; i < signals.length; i++) if (i < lo || i > hi) out.push(signals[i]!)
  return out
}

/** Index spans of marked runs. Same bridge rule as `runsOf`. */
function localSpans(scores: readonly DayScore[], opts: EpisodeOptions): IdxSpan[] {
  const threshold = opts.threshold ?? DEFAULT_THRESHOLD
  const minDays = opts.minDays ?? DEFAULT_MIN_DAYS
  const bridge = opts.bridge ?? DEFAULT_BRIDGE
  const marked = (i: number) => {
    const d = scores[i]
    return !!d && !d.dark && d.score >= threshold
  }
  const out: IdxSpan[] = []
  let i = 0
  while (i < scores.length) {
    if (!marked(i)) {
      i++
      continue
    }
    let end = i
    let j = i + 1
    while (j < scores.length) {
      if (marked(j)) {
        end = j
        j++
        continue
      }
      let k = j
      while (k < scores.length && k - j < bridge && !marked(k)) k++
      if (k < scores.length && k - j <= bridge && marked(k)) {
        j = k
        continue
      }
      break
    }
    const off: number[] = []
    for (let t = i; t <= end; t++) if (marked(t)) off.push(t)
    if (off.length >= minDays) out.push({ lo: i, hi: end, off })
    i = end + 1
  }
  return out
}

/** A day against the lookback beyond `window`, so a long run is not its own neighbourhood. */
function farScores(signals: readonly DaySignals[], window: number): DayScore[] {
  return signals.map((day, i) => scoreDay(day, signals.filter((_, j) => Math.abs(j - i) > window)))
}

function spanKeeps(signals: readonly DaySignals[], span: IdxSpan, threshold: number, minDays: number, window: number): boolean {
  if (span.hi - span.lo < window) return false
  const base = outside(signals, span.lo, span.hi)
  let live = 0
  let high = 0
  for (let i = span.lo; i <= span.hi; i++) {
    const sc = scoreDay(signals[i]!, base)
    if (sc.dark) continue
    live++
    if (sc.score >= threshold) high++
  }
  return high >= minDays && high * 2 >= live
}

function mergeSpans(spans: readonly IdxSpan[]): IdxSpan[] {
  const sorted = [...spans].sort((a, b) => a.lo - b.lo || a.hi - b.hi)
  const out: IdxSpan[] = []
  for (const s of sorted) {
    const last = out.at(-1)
    if (last && s.lo <= last.hi + 1) {
      last.lo = Math.min(last.lo, s.lo)
      last.hi = Math.max(last.hi, s.hi)
      last.off = [...new Set([...last.off, ...s.off])].sort((a, b) => a - b)
    } else out.push({ lo: s.lo, hi: s.hi, off: [...s.off] })
  }
  return out
}

/**
 * Runs the neighbourhood misses once a season is longer than `window`. Each day is scored against
 * the lookback outside that window, then a run is kept only when it still sits off the lookback
 * outside the run itself and the days inside it are off too. A shorter run stays on the first pass.
 */
function seasonRuns(signals: readonly DaySignals[], opts: EpisodeOptions): Episode[] {
  const threshold = opts.threshold ?? DEFAULT_THRESHOLD
  const minDays = opts.minDays ?? DEFAULT_MIN_DAYS
  const window = opts.window ?? DEFAULT_WINDOW
  const spans = localSpans(farScores(signals, window), opts).filter((span) => spanKeeps(signals, span, threshold, minDays, window))
  return mergeSpans(spans).map((span) => {
    const base = outside(signals, span.lo, span.hi)
    const days: DayScore[] = []
    for (let i = span.lo; i <= span.hi; i++) days.push(scoreDay(signals[i]!, base))
    return episodeFromDays(days)
  })
}

/** Prefer a long-season run where it covers a neighbourhood run. The stored scores stay the neighbourhood scores. */
function withSeasons(local: readonly Episode[], seasons: readonly Episode[]): Episode[] {
  if (!seasons.length) return [...local]
  const drop = new Set<Episode>()
  const add: Episode[] = []
  for (const season of seasons) {
    const hit = local.filter((e) => e.from <= season.to && season.from <= e.to)
    const same = hit.length === 1 && hit[0]!.from === season.from && hit[0]!.to === season.to
    if (same) continue
    for (const e of hit) drop.add(e)
    add.push(season)
  }
  return [...local.filter((e) => !drop.has(e)), ...add].sort((a, b) => (a.from < b.from ? -1 : 1))
}

/** Every proposed Episode in a range of the Stream (`streamRange`), heartbeat included. */
export function findEpisodes(byDay: ReadonlyMap<string, readonly StreamRow[]>, opts: EpisodeOptions = {}): { episodes: Episode[]; scores: DayScore[] } {
  const beats = heartbeat(byDay)
  const days = [...byDay.keys()].sort()
  const signals = days.map((day) => daySignals(day, byDay.get(day) ?? [], beats))
  const scores = scoreDays(signals, opts.window)
  const local = runsOf(scores, opts)
  return { episodes: withSeasons(local, seasonRuns(signals, opts)), scores }
}
