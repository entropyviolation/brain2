/**
 * lib/yield-bimby/span.ts — How long the current work has been on screen (pure)
 *
 * A line that says the work is happening now does not say when it started. Screen Time
 * can, when a pen's own name is that work, or a declared app rule names the same
 * activity (`lib/bim-flow/screen-presence.ts`). Cursor standing for Computer Work is
 * not a Brain2 block: the playbook measured that split and it does not hold.
 * No matching pen means no length. Absence is not a guess.
 */

export interface ScreenPing {
  pen: string
  startMin: number
  endMin: number
}

export interface AppRule {
  /** Matched inside the pen name. */
  needle: string
  activity: string
}

export interface OpenSpan {
  pen: string
  /** The work the person named, not the rule's pen. */
  work: string
  startMin: number
  endMin: number
  why: string
}

const GAP = 10
/** A sitting that ended longer ago than this is not "now". */
const STILL = 15

function words(s: string): string[] {
  return s.toLowerCase().match(/[a-z0-9]{4,}/g) ?? []
}

function join(pings: ScreenPing[]): [number, number][] {
  const out: [number, number][] = []
  for (const p of [...pings].sort((a, b) => a.startMin - b.startMin)) {
    const last = out.at(-1)
    if (last && p.startMin - last[1] < GAP) last[1] = Math.max(last[1], p.endMin)
    else out.push([p.startMin, p.endMin])
  }
  return out
}

interface Hit {
  pen: string
  score: number
  why: string
  pings: ScreenPing[]
}

function hits(work: string, pings: ScreenPing[], rules: AppRule[]): Hit[] {
  const want = words(work)
  const byPen = new Map<string, ScreenPing[]>()
  for (const p of pings) {
    const key = p.pen.trim()
    if (!key) continue
    byPen.set(key, [...(byPen.get(key) ?? []), p])
  }
  const out: Hit[] = []
  for (const [pen, rows] of byPen) {
    const hay = pen.toLowerCase()
    if (want.some((w) => hay.includes(w))) {
      out.push({ pen, score: 3, why: `the Screen Time pen is named ${pen}`, pings: rows })
      continue
    }
    const rule = rules
      .filter((r) => hay.includes(r.needle.trim().toLowerCase()))
      .sort((a, b) => b.needle.length - a.needle.length)[0]
    if (!rule) continue
    const act = words(rule.activity)
    if (rule.activity.toLowerCase() === work.trim().toLowerCase() || act.some((w) => want.includes(w)))
      out.push({ pen, score: 2, why: `${pen} stands for ${rule.activity}`, pings: rows })
  }
  return out.sort((a, b) => b.score - a.score)
}

/**
 * The open sitting of the pen that names `work`, ending at `nowMin`.
 * Null when no pen names it, or the last sitting ended a while ago.
 */
export function proposeOpenSpan(work: string, nowMin: number, pings: ScreenPing[], rules: AppRule[]): OpenSpan | null {
  const name = work.replace(/^(?:working|work)\s+on\s+/i, "").trim()
  if (name.length < 3 || nowMin < 0) return null
  for (const hit of hits(name, pings, rules)) {
    const run = join(hit.pings).find((r) => r[0] <= nowMin && r[1] >= nowMin - STILL)
    if (!run) continue
    const start = run[0]
    const end = Math.max(run[1], nowMin)
    if (end - start < 5) continue
    return { pen: hit.pen, work: name, startMin: start, endMin: Math.min(end, nowMin), why: hit.why }
  }
  return null
}

/** "4:10 pm". */
export function clockLabel(min: number): string {
  const h = Math.floor(min / 60) % 24
  const m = min % 60
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`
}
