/**
 * lib/episodes/word.ts — Your word on Episodes: Name, Merge, Nothing, and what it teaches (pure)
 *
 * Words are told rows, kept in order and replayed over each night's fresh proposals, so a name or a Nothing sticks
 * even when the run shifts by a day. A word finds its Episode by overlap (at least half of the shorter span).
 * A named Episode stays even when a later night no longer finds it: your word outranks the detector.
 * Nothing is a tombstone: the run stays visible, greyed, and gives no scope.
 *
 * `learnThreshold` moves the detector's threshold from your words: a Nothing pushes it above that run's score; a
 * name or a merge keeps it at or under that run's score. It moves within `[0.8, 2.5] × base`. Rules suggest, never
 * block: a high threshold only proposes fewer runs.
 *
 * `learnBridge` widens the gap a run may cross. A merge of two runs with a short gap between them teaches that
 * gap. It is replayed from the words, the same way the threshold is, and it starts at 1.
 */
import { addDays, episodeFromDays, suggestKind } from "./detect"
import { DEFAULT_BRIDGE, DEFAULT_WINDOW, type DayScore, type Episode, type EpisodeMark, type EpisodeWord } from "./types"

const spanDays = (from: string, to: string) => {
  let n = 1
  for (let d = from; d < to && n < 4000; d = addDays(d, 1)) n++
  return n
}

/** True when two spans share at least half of the shorter one. */
export function overlaps(a: { from: string; to: string }, b: { from: string; to: string }): boolean {
  const from = a.from > b.from ? a.from : b.from
  const to = a.to < b.to ? a.to : b.to
  if (from > to) return false
  return spanDays(from, to) * 2 >= Math.min(spanDays(a.from, a.to), spanDays(b.from, b.to))
}

function mergeMarks(list: readonly EpisodeMark[][]): EpisodeMark[] {
  const best = new Map<string, EpisodeMark>()
  for (const marks of list) for (const m of marks) if ((best.get(m.signal)?.days ?? -1) < m.days) best.set(m.signal, m)
  return [...best.values()].sort((a, b) => b.days - a.days)
}

/** One Episode from several. Rescored from `scores` when they cover the span; else joined from the parts. */
export function mergeEpisodes(parts: readonly Episode[], scores: readonly DayScore[] = []): Episode {
  const sorted = [...parts].sort((a, b) => (a.from < b.from ? -1 : 1))
  const from = sorted[0]!.from
  const to = sorted.reduce((t, e) => (e.to > t ? e.to : t), sorted[0]!.to)
  const span = scores.filter((s) => s.day >= from && s.day <= to)
  const base =
    span.length === spanDays(from, to)
      ? episodeFromDays(span)
      : (() => {
          const marks = mergeMarks(sorted.map((e) => e.marks))
          const live = sorted.reduce((n, e) => n + e.days - e.darkDays, 0)
          return {
            id: `ep:${from}`,
            from,
            to,
            days: spanDays(from, to),
            darkDays: spanDays(from, to) - live,
            score: sorted.reduce((n, e) => n + e.score * (e.days - e.darkDays), 0) / Math.max(1, live),
            peak: Math.max(...sorted.map((e) => e.peak)),
            marks,
            suggestedKind: suggestKind(marks),
            status: "proposed" as const,
          }
        })()
  const named = sorted.find((e) => e.status === "named")
  return {
    ...base,
    id: sorted[0]!.id,
    status: named ? "named" : sorted.every((e) => e.status === "nothing") ? "nothing" : "proposed",
    ...(named?.name ? { name: named.name } : {}),
    ...(named?.kind ? { kind: named.kind } : {}),
    mergedFrom: sorted.flatMap((e) => e.mergedFrom ?? [e.id]),
  }
}

function fromSpan(span: { from: string; to: string }, scores: readonly DayScore[]): Episode {
  const days = scores.filter((s) => s.day >= span.from && s.day <= span.to)
  if (days.length) return episodeFromDays(days)
  return { id: `ep:${span.from}`, from: span.from, to: span.to, days: spanDays(span.from, span.to), darkDays: 0, score: 0, peak: 0, marks: [], suggestedKind: "change", status: "proposed" }
}

/**
 * Replay your words, in order, over the night's proposals. Merges join every Episode a span names; a Name sets
 * the name (and kind, if you gave one) and drops any proposed name; Nothing marks a tombstone.
 */
export function applyWords(proposals: readonly Episode[], words: readonly EpisodeWord[], scores: readonly DayScore[] = []): Episode[] {
  let list = proposals.map((e) => ({ ...e }))
  for (const w of [...words].sort((a, b) => (a.at < b.at ? -1 : 1))) {
    if (w.word === "merge") {
      for (const span of w.spans) if (!list.some((e) => overlaps(e, span))) list.push(fromSpan(span, scores))
      const parts = list.filter((e) => w.spans.some((s) => overlaps(e, s)))
      if (parts.length < 2) continue
      const merged = mergeEpisodes(parts, scores)
      list = [...list.filter((e) => !parts.includes(e)), merged]
      continue
    }
    let hit = list.filter((e) => overlaps(e, w))
    if (!hit.length && w.word === "name") {
      const e = fromSpan(w, scores)
      list.push(e)
      hit = [e]
    }
    for (const e of hit) {
      if (w.word === "name") {
        e.status = "named"
        e.name = w.name
        if (w.kind) e.kind = w.kind
        delete e.proposedName
        delete e.proposedNameBy
      } else if (e.status !== "named") {
        e.status = "nothing"
      }
    }
  }
  return list.sort((a, b) => (a.from < b.from ? -1 : 1))
}

export const THRESHOLD_RANGE = [0.8, 2.5] as const

/** The threshold your words teach. With no words, `base`. */
export function learnThreshold(words: readonly EpisodeWord[], base: number): number {
  const nothing = words.filter((w) => w.word === "nothing").map((w) => w.score)
  const kept = words.filter((w) => w.word !== "nothing").map((w) => w.score)
  const lo = nothing.length ? Math.max(...nothing) + 0.05 : -Infinity
  const hi = kept.length ? Math.min(...kept) : Infinity
  let t = base
  if (lo > -Infinity) t = Math.max(t, lo)
  if (hi < Infinity) t = Math.min(t, hi)
  if (lo > hi) t = (lo + hi) / 2
  return Math.min(base * THRESHOLD_RANGE[1], Math.max(base * THRESHOLD_RANGE[0], t))
}

/** Days strictly between two spans. Overlap or a touch is 0. */
function gapBetween(to: string, from: string): number {
  if (from <= to) return 0
  let n = 0
  for (let d = addDays(to, 1); d < from && n <= DEFAULT_WINDOW; d = addDays(d, 1)) n++
  return n
}

/**
 * The bridge your merges teach. A gap of one day is already bridged (`base`, usually 1). A merge across a
 * wider gap, up to the neighbourhood window, widens it. A gap longer than that window is two seasons.
 * With no such merge, `base`. Replay-safe: the words are the record.
 */
export function learnBridge(words: readonly EpisodeWord[], base = DEFAULT_BRIDGE): number {
  let bridge = Math.max(0, Math.round(base))
  for (const w of words) {
    if (w.word !== "merge") continue
    const spans = [...w.spans].sort((a, b) => (a.from < b.from ? -1 : 1))
    for (let i = 1; i < spans.length; i++) {
      const gap = gapBetween(spans[i - 1]!.to, spans[i]!.from)
      if (gap > bridge && gap <= DEFAULT_WINDOW) bridge = gap
    }
  }
  return bridge
}
