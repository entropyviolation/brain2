/**
 * lib/dump-bimby/deep-split.ts — "75% the reel, 20% the video", held against what the computer saw (pure)
 *
 * The person says how the current stretch splits. The computer kept which apps were in front, which pages were open
 * and which files changed. `splitWindow` finds the stretch: back from the message until a gap of 45 minutes with
 * nothing on the screen. Each part is matched to the stretch by its own words (a file path, an app, a page) and by the
 * person's own rules (`folderActivities`, `appActivities`). A part with a match becomes time blocks with real times. A
 * part with none is never given times silently: it comes back with a guess to ask about.
 */
import { runsWhere, type Evidence, type Signal } from "@/lib/report-bimby/evidence"
import { contentWords, type TimeShare } from "./deep-read"

const MIN = 60_000
const GAP_MIN = 45
const MAX_BACK_MS = 10 * 60 * MIN
/** A part this small ("3% thinking about it") is a thought beside the work, not a block. */
export const SMALL_SHARE = 8

export interface ShareBlock {
  start: number
  end: number
  /** The apps, pages and files it rests on. */
  saw: string[]
}

export interface ShareRead {
  share: TimeShare
  blocks: ShareBlock[]
  /** Minutes the computer saw. 0 when nothing matched. */
  minutes: number
  /** For a part with no match: where its share would sit, to ask about. */
  guess?: { start: number; end: number }
}

export interface SplitRead {
  window: { start: number; end: number } | null
  parts: ShareRead[]
}

export interface ActivityRule {
  needle: string
  activity: string
}

/** The current stretch at the computer. Null when nothing was seen in the last 45 minutes. */
export function splitWindow(ev: Evidence, now: number): { start: number; end: number } | null {
  const hard = ev.signals.filter((s) => s.kind === "mac" || s.kind === "chrome" || s.kind === "file").filter((s) => s.t <= now && s.end >= now - MAX_BACK_MS)
  let start = now
  let any = false
  for (const s of [...hard].sort((a, b) => b.end - a.end)) {
    if (start - s.end > GAP_MIN * MIN) break
    any = true
    start = Math.min(start, s.t)
  }
  return any && now - start >= 10 * MIN ? { start: Math.max(start, now - MAX_BACK_MS), end: now } : null
}

const GENERIC = new Set(["work", "working", "video", "thinking", "about", "making", "editing", "stuff", "things", "project", "time", "edit", "file", "files"])

/** Whether a signal is this activity: a word of its own in the app, page or path, or one of the person's rules. */
export function signalIs(s: Signal, what: string, rules: readonly ActivityRule[]): boolean {
  if (s.kind !== "mac" && s.kind !== "chrome" && s.kind !== "file") return false
  const label = s.label.toLowerCase()
  const ws = contentWords(what).filter((w) => w.length >= 4 && !GENERIC.has(w))
  if (ws.some((w) => label.includes(w.length > 6 ? w.slice(0, 6) : w))) return true
  return rules.some((r) => label.includes(r.needle.toLowerCase()) && contentWords(r.activity).some((w) => w.length >= 4 && !GENERIC.has(w) && what.toLowerCase().includes(w)))
}

export function readSplit(shares: readonly TimeShare[], ev: Evidence | null, rules: readonly ActivityRule[], now: number): SplitRead {
  const window = ev ? splitWindow(ev, now) : null
  let cursor = window?.start ?? now
  const parts = shares.map((share): ShareRead => {
    if (!window || !ev) return { share, blocks: [], minutes: 0 }
    const runs = runsWhere(ev, window.start, window.end, (s) => signalIs(s, share.what, rules), 15)
    const blocks = runs
      .map((r) => ({ start: Math.max(r.start, window.start), end: Math.min(r.end, window.end), saw: r.tops }))
      .filter((b) => b.end - b.start >= 5 * MIN)
    return { share, blocks, minutes: Math.round(blocks.reduce((n, b) => n + (b.end - b.start), 0) / MIN) }
  })
  // Two parts that both match a minute: the one with fewer blocks of its own keeps it, so no minute is painted twice.
  const taken: ShareBlock[] = []
  for (const p of [...parts].sort((a, b) => a.minutes - b.minutes)) {
    p.blocks = p.blocks.flatMap((b) => cut(b, taken)).filter((b) => b.end - b.start >= 5 * MIN)
    p.minutes = Math.round(p.blocks.reduce((n, b) => n + (b.end - b.start), 0) / MIN)
    taken.push(...p.blocks)
  }
  if (window)
    for (const p of parts) {
      if (p.blocks.length || p.share.percent < SMALL_SHARE) continue
      const len = ((window.end - window.start) * p.share.percent) / 100
      const start = Math.min(cursor, window.end - len)
      p.guess = { start, end: start + len }
      cursor = start + len
    }
  return { window, parts }
}

function cut(b: ShareBlock, taken: readonly ShareBlock[]): ShareBlock[] {
  let left = [b]
  for (const t of taken)
    left = left.flatMap((x) => (t.end <= x.start || t.start >= x.end ? [x] : [{ ...x, end: t.start }, { ...x, start: t.end }].filter((y) => y.end > y.start)))
  return left
}
