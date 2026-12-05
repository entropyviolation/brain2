/**
 * lib/bim-chat-test/view.ts — What the BIM chat test page shows and exports, as pure functions
 *
 * `filterPairs` narrows the stream by words and by what a line has (reruns, a note, no reply). `rangeIds` is the
 * shift-click range for the select boxes. `casesOf` turns the selected ids into export cases, oldest first.
 */
import type { ExportCase } from "./export"
import type { TestNote, TestPair, TestRerun } from "./types"

export type PairFilter = "all" | "reruns" | "notes" | "changed" | "no-reply"

export const FILTERS: { id: PairFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "reruns", label: "Rerun" },
  { id: "changed", label: "Changed" },
  { id: "notes", label: "Optimal" },
  { id: "no-reply", label: "No reply" },
]

const squash = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase()

/** The newest rerun's words differ from every reply then. */
export function rerunChanged(pair: TestPair, reruns: TestRerun[] | undefined): boolean {
  const last = reruns?.filter((r) => !r.error).at(-1)
  if (!last?.reply) return false
  const now = squash(last.reply.text)
  return !pair.replies.some((r) => squash(r.text) === now)
}

export function filterPairs(
  pairs: TestPair[],
  opts: { q?: string; filter?: PairFilter; reruns?: Record<string, TestRerun[]>; notes?: Record<string, TestNote> },
): TestPair[] {
  const q = squash(opts.q ?? "")
  const reruns = opts.reruns ?? {}
  const notes = opts.notes ?? {}
  return pairs.filter((p) => {
    switch (opts.filter ?? "all") {
      case "reruns":
        if (!reruns[p.id]?.length) return false
        break
      case "changed":
        if (!rerunChanged(p, reruns[p.id])) return false
        break
      case "notes":
        if (!notes[p.id]?.optimal.trim()) return false
        break
      case "no-reply":
        if (p.replies.length) return false
        break
    }
    if (!q) return true
    const hay = [p.text, p.chatTitle, ...p.replies.map((r) => `${r.text} ${r.route ?? ""}`), ...(reruns[p.id] ?? []).map((r) => r.reply?.text ?? ""), notes[p.id]?.optimal ?? ""]
    return hay.some((s) => squash(s).includes(q))
  })
}

/** The ids from `from` to `to` in the shown order, both ends in. Empty when either is not shown. */
export function rangeIds(shown: string[], from: string, to: string): string[] {
  const a = shown.indexOf(from)
  const b = shown.indexOf(to)
  if (a < 0 || b < 0) return []
  return shown.slice(Math.min(a, b), Math.max(a, b) + 1)
}

export function casesOf(
  selected: Iterable<string>,
  pairs: TestPair[],
  reruns: Record<string, TestRerun[]>,
  notes: Record<string, TestNote>,
): ExportCase[] {
  const want = new Set(selected)
  return pairs
    .filter((p) => want.has(p.id))
    .sort((a, b) => a.at.localeCompare(b.at))
    .map((pair) => ({ pair, reruns: reruns[pair.id] ?? [], ...(notes[pair.id] ? { note: notes[pair.id] } : {}) }))
}
