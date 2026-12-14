/**
 * lib/ingest/loop-reply-read.ts — Reading a reply to an "Open loop:" cue (pure)
 *
 * The loop a cue line names, the day a reply says it was done on, and the open to-dos that are the same errand.
 * `loop-reply.ts` writes; this only reads. Demo fiction in `loop-reply.test.ts`.
 */
import type { OpenLoop } from "@/lib/open-loops/loops"

/** The words a cue line ("Open loop: Ada asked you to send the forms (3 days ago).") says the loop is. */
export function cueBody(cue: string): string | null {
  const m = /^Open loop:\s*(.+?)\s*\((?:today|yesterday|\d+ days ago)[^)]*\)\.?\s*$/.exec(cue.trim().split("\n")[0] ?? "")
  return m ? m[1]! : null
}

/** The open loop the cue line names: its words are in the line. The longest such loop wins. */
export function loopOfCue(cue: string, loops: readonly OpenLoop[]): OpenLoop | null {
  const body = cueBody(cue)
  if (!body) return null
  const low = body.toLowerCase()
  return [...loops].filter((l) => l.status === "open" && l.what && low.includes(l.what.toLowerCase())).sort((a, b) => b.what.length - a.what.length)[0] ?? null
}

/** The day said in a reply ("sent it yesterday", "did it on monday"), as a moment; now when none is said. */
export function saidDay(
  text: string,
  now: Date,
  findDay: (text: string, now: Date, prefer: "past" | "future") => { iso: string } | null,
): { iso: string; at: Date; clock: boolean } {
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
  const hit = /\b(?:today|tonight|just now|earlier)\b/i.test(text) ? null : findDay(text, now, "past")
  if (!hit || hit.iso === iso(now)) return { iso: iso(now), at: now, clock: true }
  const [y, m, d] = hit.iso.split("-").map(Number)
  // No clock was said: noon of that day, marked estimated by the writer.
  return { iso: hit.iso, at: new Date(y!, m! - 1, d!, 12, 0, 0), clock: false }
}

const STOP = new Set(
  "a an the to of for and or my me i you your it this that on in at by with from asap soon now today tomorrow need needs want get got go do did send sent make made call text email stuff things thing some help please".split(" "),
)

/** Words of a title, plus each pair of neighbours run together, so "pay check" meets "paycheck". */
export function errandWords(text: string): string[] {
  const raw = text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean)
  const out = new Set<string>()
  raw.forEach((w, i) => {
    if (!STOP.has(w) && w.length > 2) out.add(w.replace(/s$/, ""))
    const next = raw[i + 1]
    if (next && w.length >= 2 && next.length >= 2 && !STOP.has(w) && !STOP.has(next)) out.add(`${w}${next}`.replace(/s$/, ""))
  })
  return [...out]
}

export interface ErrandTask {
  id: string
  description?: string
  title?: string
  createdAt?: Date | string
}

const titleOf = (t: ErrandTask) => (t.title ?? t.description ?? "").trim()

/**
 * The open to-dos that are the loop's errand, best match first. A to-do joins when it shares a strong word of the
 * loop (not the person's name), or when it names the loop's person and shares a word with one that already joined.
 * Two people's errands never join on the name alone.
 */
export function gatherErrand(loop: Pick<OpenLoop, "what" | "with">, todos: readonly ErrandTask[]): ErrandTask[] {
  const person = new Set(loop.with ? errandWords(loop.with) : [])
  const topic = errandWords(loop.what).filter((w) => !person.has(w))
  const scored = todos.map((t) => {
    const words = new Set(errandWords(titleOf(t)))
    return { t, words, hits: topic.filter((w) => words.has(w)).length, named: [...person].some((w) => words.has(w)) }
  })
  const joined = scored.filter((s) => s.hits > 0)
  if (!joined.length) return []
  const shared = new Set(joined.flatMap((s) => [...s.words]).filter((w) => !person.has(w)))
  for (const s of scored) {
    if (s.hits || !s.named) continue
    if ([...s.words].some((w) => !person.has(w) && shared.has(w))) joined.push(s)
  }
  return joined.sort((a, b) => b.hits - a.hits || Number(b.named) - Number(a.named)).map((s) => s.t)
}
