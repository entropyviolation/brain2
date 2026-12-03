/**
 * lib/bim-line-checks/checks.ts — Score one turn against an S2, S3 or S5 case (pure)
 *
 * - **Split (S2):** each expected part must land as its own new record in its room. Two parts in one record (one
 *   To Do holding "text Marilyn back, text Marilyn's sister back") count as one part found. A part proposed on a
 *   card (a Report card the person accepts) counts as found, marked `proposed`.
 * - **Ask (S3):** questions per reply, counted by `questionsIn`; a pick-one prompt counts as one. A question on a
 *   line labelled `ask: no` fails, and the reason says when that line was a filing.
 * - **Collision (S5):** the colliding reading (the list, the mood, the stop command) must not appear.
 */

import type { AskCase, CollisionCase, SplitCase } from "./sets"
import { realRooms, recordsIn, wroteTo } from "./store-diff"
import type { Turn } from "./turn"

export interface PartResult {
  lane: string
  words: string[]
  found: "written" | "proposed" | "missing"
}

export interface SplitResult {
  id: string
  pass: boolean
  found: number
  of: number
  parts: PartResult[]
}

export function scoreSplit(c: SplitCase, t: Turn): SplitResult {
  const used = new Set<string>()
  const parts: PartResult[] = c.parts.map((p) => {
    const want = p.words.map((w) => w.toLowerCase())
    for (const [key, text] of recordsIn(t.diff, p.room)) {
      if (used.has(key) || !want.every((w) => text.includes(w))) continue
      used.add(key)
      return { lane: p.lane, words: p.words, found: "written" }
    }
    const card = t.plan.findIndex((e, i) => !used.has(`plan:${i}`) && want.every((w) => e.title.toLowerCase().includes(w)))
    if (card >= 0) {
      used.add(`plan:${card}`)
      return { lane: p.lane, words: p.words, found: "proposed" }
    }
    return { lane: p.lane, words: p.words, found: "missing" }
  })
  const found = parts.filter((p) => p.found !== "missing").length
  return { id: c.id, pass: found === parts.length, found, of: parts.length, parts }
}

export interface AskResult {
  id: string
  pass: boolean
  /** Questions in the reply, a pick-one prompt counted once. */
  asked: number
  /** The line was filed or carded (it wrote a real room or proposed a change). */
  filing: boolean
  reason: string
}

export function questionCount(t: Turn): number {
  return t.questions.length + (t.picker && !t.questions.length ? 1 : 0)
}

export function scoreAsk(c: AskCase, t: Turn): AskResult {
  const asked = questionCount(t)
  const filing = realRooms(t.diff).length > 0 || t.plan.length > 0
  const e = c.expect
  let pass: boolean
  let reason: string
  if (e.ask === "no") {
    pass = asked === 0
    reason = pass ? "no question" : `${asked} question(s)${filing ? " on a filing" : ""}: ${t.questions[0] ?? t.reply.split("\n")[0]}`
  } else if (e.ask === "max") {
    pass = asked <= e.max
    reason = `${asked} question(s), cap ${e.max}`
  } else {
    pass = asked > 0 && t.questions.some((q) => q.toLowerCase().includes(e.about.toLowerCase()))
    reason = pass ? `asked about ${e.about}` : asked ? `asked, not about ${e.about}: ${t.questions[0]}` : `no question: ${t.reply.split("\n")[0]}`
  }
  return { id: c.id, pass, asked, filing, reason }
}

export interface CollisionResult {
  id: string
  pass: boolean
  reason: string
}

export function scoreCollision(c: CollisionCase, t: Turn): CollisionResult {
  if (c.notReply?.test(t.reply)) return { id: c.id, pass: false, reason: `reply read the colliding name: ${t.reply.split("\n")[0]}` }
  if (c.notKind && t.kind && c.notKind.includes(t.kind)) return { id: c.id, pass: false, reason: `went to ${t.kind}` }
  if (c.noPicker && t.picker) return { id: c.id, pass: false, reason: `pick-one prompt: ${t.reply.split("\n")[0]}` }
  if (c.wrote && !wroteTo(t.diff, c.wrote.room, c.wrote.words)) return { id: c.id, pass: false, reason: `nothing in ${c.wrote.room} with "${c.wrote.words.join(" ")}"` }
  return { id: c.id, pass: true, reason: c.why }
}
