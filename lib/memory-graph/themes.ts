/**
 * lib/memory-graph/themes.ts — phrases you keep coming back to (pure, no model)
 *
 * Counts two- and three-word phrases across your own chat lines, once per line. A word is "plumbing" when it
 * turns up in more than `PLUMBING_SHARE` of your lines (a frequency rule, so it works in any language and for any
 * person); a phrase may not start or end on plumbing. A phrase kept inside a longer one that is as common is
 * dropped. Names of items are skipped: `top-mentions.ts` shows those.
 */

import type { BimLine } from "@/lib/ingest/bim-chat"

export interface Theme {
  phrase: string
  /** Lines of yours that hold it. */
  count: number
}

export const PLUMBING_SHARE = 0.06
export const THEME_MIN = 3

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*[\p{L}\p{N}]|[\p{L}\p{N}]/gu) ?? []

export function themes(lines: readonly BimLine[], skip: readonly string[] = [], limit = 10): Theme[] {
  const mine = lines.filter((l) => l.who === "you" && l.text.trim()).map((l) => words(l.text))
  if (mine.length < THEME_MIN) return []
  const df = new Map<string, number>()
  for (const w of mine) for (const x of new Set(w)) df.set(x, (df.get(x) ?? 0) + 1)
  const plumbing = (x: string) => x.length < 3 || (df.get(x) ?? 0) > Math.max(THEME_MIN, mine.length * PLUMBING_SHARE)
  const counts = new Map<string, number>()
  for (const w of mine) {
    const seen = new Set<string>()
    for (const n of [2, 3]) {
      for (let i = 0; i + n <= w.length; i++) {
        const g = w.slice(i, i + n)
        if (plumbing(g[0]!) || plumbing(g[n - 1]!)) continue
        seen.add(g.join(" "))
      }
    }
    for (const p of seen) counts.set(p, (counts.get(p) ?? 0) + 1)
  }
  const skipLow = skip.map((s) => s.toLowerCase())
  const kept = [...counts].filter(([p, c]) => c >= THEME_MIN && !skipLow.some((s) => s === p || p.includes(s) || s.includes(p)))
  const out = kept.filter(([p, c]) => !kept.some(([q, d]) => q !== p && q.includes(p) && d >= c))
  return out
    .sort((a, b) => b[1] - a[1] || b[0].split(" ").length - a[0].split(" ").length || (a[0] < b[0] ? -1 : 1))
    .slice(0, limit)
    .map(([phrase, count]) => ({ phrase, count }))
}
