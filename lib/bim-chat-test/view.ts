/**
 * lib/bim-chat-test/view.ts — What the BIM chat test page shows and exports, as pure functions
 *
 * `filterPairs` narrows the stream by words and by what a line has (reruns, a note, no reply). `rangeIds` is the
 * shift-click range for the select boxes. `casesOf` turns the selected ids into export cases, oldest first.
 * `buildLabel` and `byBuild` let reruns of one line compare across BIM chat changes. `rerunTrace` rebuilds a
 * rerun's saved steps as a Trace, so the Thought sheet draws a rerun exactly as the console draws a turn.
 */
import type { Trace, TraceEvent, TraceEventKind, TraceStatus } from "@/lib/agents/trace"
import type { ExportCase } from "./export"
import type { TestBuild, TestNote, TestPair, TestRerun } from "./types"

export type PairFilter = "all" | "typed" | "reruns" | "notes" | "changed" | "no-reply" | "good" | "bad" | "comments"

export const FILTERS: { id: PairFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "typed", label: "Typed" },
  { id: "reruns", label: "Rerun" },
  { id: "changed", label: "Changed" },
  { id: "notes", label: "Optimal" },
  { id: "no-reply", label: "No reply" },
  { id: "good", label: "Thumbs up" },
  { id: "bad", label: "Thumbs down" },
  { id: "comments", label: "Comments" },
]

const squash = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase()

/** The newest rerun's words differ from every reply then. */
export function rerunChanged(pair: TestPair, reruns: TestRerun[] | undefined): boolean {
  const last = reruns?.filter((r) => !r.error).at(-1)
  if (!last?.reply) return false
  const now = squash(last.reply.text)
  return !pair.replies.some((r) => squash(r.text) === now)
}

/** Every tag in use with how many lines carry it, most used first, then by name. */
export function allTags(tags: Record<string, string[]>): { tag: string; n: number }[] {
  const seen = new Map<string, { tag: string; n: number }>()
  for (const list of Object.values(tags))
    for (const t of list) {
      const k = t.toLowerCase()
      const row = seen.get(k)
      if (row) row.n++
      else seen.set(k, { tag: t, n: 1 })
    }
  return [...seen.values()].sort((a, b) => b.n - a.n || a.tag.localeCompare(b.tag))
}

/** Tags typed in one box: split on commas, trimmed, empties gone. */
export const splitTags = (s: string): string[] =>
  s
    .split(",")
    .map((t) => t.replace(/\s+/g, " ").trim())
    .filter(Boolean)

/** The lines the page still shows: the ones you have not deleted from it. */
export function visiblePairs(pairs: TestPair[], hidden: string[] | undefined): TestPair[] {
  if (!hidden?.length) return pairs
  const gone = new Set(hidden)
  return pairs.filter((p) => !gone.has(p.id))
}

export type TagMode = "any" | "all"

export function filterPairs(
  pairs: TestPair[],
  opts: {
    q?: string
    filter?: PairFilter
    reruns?: Record<string, TestRerun[]>
    notes?: Record<string, TestNote>
    tags?: Record<string, string[]>
    /** Show only lines with these tags: any of them, or all of them. */
    withTags?: string[]
    tagMode?: TagMode
  },
): TestPair[] {
  const q = squash(opts.q ?? "")
  const reruns = opts.reruns ?? {}
  const notes = opts.notes ?? {}
  const tags = opts.tags ?? {}
  const want = (opts.withTags ?? []).map((t) => t.toLowerCase())
  return pairs.filter((p) => {
    if (want.length) {
      const have = new Set((tags[p.id] ?? []).map((t) => t.toLowerCase()))
      if (opts.tagMode === "all" ? !want.every((t) => have.has(t)) : !want.some((t) => have.has(t))) return false
    }
    switch (opts.filter ?? "all") {
      case "typed":
        if (p.source !== "typed") return false
        break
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
        if (p.replies.length || p.source === "typed") return false
        break
      case "good":
        if (!p.replies.some((r) => r.feedback?.mark === "up")) return false
        break
      case "bad":
        if (!p.replies.some((r) => r.feedback?.mark === "down")) return false
        break
      case "comments":
        if (!p.replies.some((r) => r.feedback?.comments?.length)) return false
        break
    }
    if (!q) return true
    const hay = [p.text, p.chatTitle, ...(tags[p.id] ?? []), ...p.replies.map((r) => `${r.text} ${r.route ?? ""} ${(r.feedback?.comments ?? []).map((c) => c.text).join(" ")}`), ...(reruns[p.id] ?? []).map((r) => r.reply?.text ?? ""), notes[p.id]?.optimal ?? ""]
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
  tags: Record<string, string[]> = {},
): ExportCase[] {
  const want = new Set(selected)
  return pairs
    .filter((p) => want.has(p.id))
    .sort((a, b) => a.at.localeCompare(b.at))
    .map((pair) => ({
      pair,
      reruns: reruns[pair.id] ?? [],
      ...(notes[pair.id] ? { note: notes[pair.id] } : {}),
      ...(tags[pair.id]?.length ? { tags: tags[pair.id] } : {}),
    }))
}

/** A short name for a build: the code hash, and the commit it sat on. */
export function buildLabel(b: TestBuild | undefined): string {
  if (!b) return "before builds"
  return b.commit ? `${b.code} on ${b.commit}` : b.code
}

/**
 * A rerun's saved steps as a Trace, so `ThoughtPopup` can draw it like a live turn: the line as the input, the
 * steps nested by `parent`, the timing of the turn, the model calls it counted, and what it would have written.
 * Reruns from before steps kept ids and times get a running clock instead.
 */
export function rerunTrace(rerun: TestRerun, said: string): Trace {
  const started = new Date(rerun.at).getTime()
  let clock = 0
  const dataOf = (raw: string | undefined): unknown => {
    if (raw === undefined) return undefined
    try {
      return JSON.parse(raw)
    } catch {
      // A step's data is kept as JSON text; one that was clipped mid-object stays text.
      return raw
    }
  }
  const events: TraceEvent[] = (rerun.steps ?? []).map((s, i) => {
    const t0 = s.t0 ?? clock
    const t1 = s.t1 ?? t0 + Math.max(0, s.ms)
    clock = Math.max(clock, t1)
    const data = dataOf(s.data)
    return {
      id: s.id ?? `step-${i}`,
      ...(s.parent && (rerun.steps ?? []).some((p) => p.id === s.parent) ? { parent: s.parent } : {}),
      kind: s.kind as TraceEventKind,
      actor: s.actor,
      t0,
      t1,
      status: s.status as TraceStatus,
      ...(s.note ? { note: s.note } : {}),
      ...(s.model ? { model: s.model } : {}),
      ...(data !== undefined ? { data } : {}),
    }
  })
  const end = started + Math.max(1, rerun.ms, clock)
  return {
    run: { id: rerun.id, blueprint: { id: "bim-chat", rev: rerun.build?.code ?? "test" }, input: said, origin: "test", start: new Date(started).toISOString(), end: new Date(end).toISOString() },
    events,
    cost: { calls: rerun.calls ?? 0, ms: rerun.ms, models: {} },
    stop: rerun.error ? "error" : "done",
    result: { wrote: rerun.reply?.writes ?? [], proposals: 0, ...(rerun.reply?.text ? { text: rerun.reply.text } : {}) },
  }
}

export type BuildRow = {
  /** The build id, or "" for reruns made before builds were kept. */
  id: string
  build?: TestBuild
  runs: number
  failed: number
  /** Each route the build's reruns took, with how often, most first. */
  routes: { route: string; n: number }[]
  /** How many different replies the build gave (words squashed). 1 means it answered the same every time. */
  replies: number
  /** Median seconds of the runs that answered. */
  medianS: number
  /** The newest rerun's reply words. */
  last: string
}

/** Reruns of one line grouped by the build that answered, in the order each build first ran. */
export function byBuild(reruns: TestRerun[]): BuildRow[] {
  const groups = new Map<string, TestRerun[]>()
  for (const r of reruns) {
    const k = r.build?.id ?? ""
    groups.set(k, [...(groups.get(k) ?? []), r])
  }
  return [...groups].map(([id, rs]) => {
    const ok = rs.filter((r) => !r.error && r.reply)
    const routes = new Map<string, number>()
    for (const r of ok) {
      const k = r.reply!.route ?? "(no route)"
      routes.set(k, (routes.get(k) ?? 0) + 1)
    }
    const secs = ok.map((r) => r.ms / 1000).sort((a, b) => a - b)
    const mid = secs.length ? (secs.length % 2 ? secs[(secs.length - 1) / 2]! : (secs[secs.length / 2 - 1]! + secs[secs.length / 2]!) / 2) : 0
    const build = rs.find((r) => r.build)?.build
    return {
      id,
      ...(build ? { build } : {}),
      runs: rs.length,
      failed: rs.length - ok.length,
      routes: [...routes].map(([route, n]) => ({ route, n })).sort((a, b) => b.n - a.n),
      replies: new Set(ok.map((r) => squash(r.reply!.text))).size,
      medianS: Math.round(mid * 10) / 10,
      last: ok.at(-1)?.reply?.text ?? "",
    }
  })
}
