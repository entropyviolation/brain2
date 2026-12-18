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

/** A word in more open to-dos than this names a whole area ("bim", "inbox"), not one errand. */
const COMMON_IN = 4
/** More to-dos than this match: it is not one errand, so nothing is merged or checked off. */
const MAX_ERRAND = 5

/**
 * The open to-dos that are the loop's errand, best match first. A to-do joins when it shares a rare word of the
 * loop (not the person's name) and the match is strong: two rare words, or most of its own title. Then those that
 * name the loop's person and share a rare word with one that already joined. Two people's errands never join on
 * the name alone.
 *
 * Why (2026-12-17, live): the loop "stop bim chat from sending everything to inbox" gathered every to-do with "bim",
 * "chat" or "inbox" in it and merged 48 of them (a trek plan, a recipe, a setup guide) into one done item. A word
 * that is in many to-dos no longer joins, one weak word no longer joins, and past five matches nothing joins.
 */
export function gatherErrand(loop: Pick<OpenLoop, "what" | "with">, todos: readonly ErrandTask[]): ErrandTask[] {
  const person = new Set(loop.with ? errandWords(loop.with) : [])
  const wordsOf = todos.map((t) => new Set(errandWords(titleOf(t))))
  const seen = new Map<string, number>()
  for (const ws of wordsOf) for (const w of ws) seen.set(w, (seen.get(w) ?? 0) + 1)
  const rare = (w: string) => !person.has(w) && (seen.get(w) ?? 0) <= COMMON_IN
  const topic = errandWords(loop.what).filter(rare)
  const scored = todos.map((t, i) => {
    const words = wordsOf[i]!
    const hits = topic.filter((w) => words.has(w)).length
    // Single words only: the run-together pairs would make a short title look like a weak match.
    const own = new Set(titleOf(t).split(/\s+/).flatMap((w) => errandWords(w)).filter((w) => !person.has(w))).size
    return { t, words, hits, strong: hits >= 2 || (hits >= 1 && own > 0 && hits / own >= 0.5), named: [...person].some((w) => words.has(w)) }
  })
  const joined = scored.filter((s) => s.strong)
  if (!joined.length) return []
  const shared = new Set(joined.flatMap((s) => [...s.words]).filter(rare))
  for (const s of scored) {
    if (s.strong || !s.named) continue
    if ([...s.words].some((w) => rare(w) && shared.has(w))) joined.push(s)
  }
  if (joined.length > MAX_ERRAND) return []
  return joined.sort((a, b) => b.hits - a.hits || Number(b.named) - Number(a.named)).map((s) => s.t)
}
