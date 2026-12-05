/**
 * lib/ingest/bim-fanout-gather.ts — What a fanned-out line keeps besides its parts, and how BIM answers it
 *
 * `bim-fanout.ts` plans the parts and reads the context (`bim-gather.ts`); this file is the side that writes and
 * talks. `recordGathered` puts the thought patterns on the ledger (proposed, as the Dump BIMBY does) and the whole
 * picture as one Day Log row (a `note` amendment, so the hourly build reads it). `fanoutOpener` is the first line
 * of the reply: an answer to the person, not a filing report. With LLM on, `fanoutReplyByModel` writes that line
 * and the code opener is the fallback.
 */
import { chatCrew } from "@/lib/bim-flow/chat-models"
import { ollamaCall } from "@/lib/bim-flow/ollama"
import { makeAmendment } from "@/lib/day-log-bimby/amend"
import { localDateOf } from "@/lib/day-log-bimby/gather"
import { useDayLogStore } from "@/lib/day-log-bimby/store"
import { PATTERNS } from "@/lib/thought-patterns/patterns"
import { useThoughtPatternStore, type PatternObservation } from "@/lib/thought-patterns/store"
import type { FanPlan } from "./bim-fanout"
import { daySummary, hasContext, listOf } from "./bim-gather"

export interface Gathered {
  evidence: string[]
  /** Pattern names put on the ledger. */
  patterns: string[]
  /** The Day Log row, when one was kept. */
  dayRow: string | null
}

/** Parts that are a fact of the day, said back in the Day Log row by their own words. */
const DAY_FACT = new Set(["food", "intake", "money", "habit", "report"])

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`

export function recordGathered(plan: FanPlan, now: Date): Gathered {
  const evidence: string[] = []
  const stamp = now.getTime().toString(36)
  const obs: PatternObservation[] = plan.patterns.map((h, i) => ({ ...h, id: `fan-${stamp}-p${i}`, at: now.toISOString(), source: "bim-fanout", status: "proposed" }))
  if (obs.length) {
    useThoughtPatternStore.getState().add(obs)
    evidence.push(`thought-pattern ledger: ${obs.map((o) => o.pattern).join(", ")} (proposed)`)
  }
  let dayRow: string | null = null
  if (hasContext(plan.context)) {
    const facts = plan.parts.filter((p) => DAY_FACT.has(p.aspect)).map((p) => plan.clauses[p.clauses[0]!]!.replace(/^(?:i|we)\s+(?:all\s+)?/i, ""))
    dayRow = daySummary(plan.context, facts, hhmm(now))
    useDayLogStore.getState().addAmendment({ ...makeAmendment(localDateOf(now.toISOString()), dayRow, "bim", now), kind: "note" })
    evidence.push(`Day Log row: ${dayRow}`)
  }
  return { evidence, patterns: obs.map((o) => PATTERNS[o.pattern].name), dayRow }
}

/** The first line of the reply: the wish answered, else the company. Null when there is nothing to answer. */
export function fanoutOpener(plan: FanPlan): string | null {
  const g = plan.context
  const wish = g.wishes[0]
  if (wish) {
    const how = g.force >= 2 ? "You really want to" : "You'd like to"
    return `${how} ${wish.what}. Kept as a plan, so I can ask later whether it happened.`
  }
  if (g.people.length) return `Got it, with ${listOf(g.people)}.`
  return null
}

/** The context and the ledger, said back under the filed parts. */
export function gatheredLines(plan: FanPlan, kept: Gathered): string[] {
  const g = plan.context
  const bits: string[] = []
  if (g.people.length) bits.push(`with ${listOf(g.people)}`)
  if (g.places.length) bits.push(`in the ${listOf(g.places)}`)
  for (const d of g.doing) bits.push(d.when === "now" ? `now ${d.what}` : `earlier ${d.what}`)
  const out: string[] = []
  if (bits.length) out.push(`Context: ${bits.join(" · ")}.`)
  if (kept.patterns.length) out.push(`Thought pattern: ${kept.patterns.join(", ")} (proposed).`)
  if (kept.dayRow) out.push("The whole picture is one row on today's Day Log.")
  return out
}

const SYSTEM = `You are BIM, the person's own assistant in their notes app. They just told you a mixed message about their day. Everything in it is already filed. Write one or two short plain sentences that answer them as a person: react to the wish, the people, the feeling. No list of what was filed. No emoji. No advice unless asked. No questions unless one is natural.`

/** One model reply line, or null when there is no model or no usable answer. */
export async function fanoutReplyByModel(text: string, plan: FanPlan): Promise<string | null> {
  const crew = await chatCrew().catch(() => null)
  if (!crew) return null
  const call = ollamaCall(crew.main, AbortSignal.timeout(30_000))
  const g = plan.context
  const facts = [
    g.wishes.length ? `wishes: ${g.wishes.map((w) => w.what).join("; ")}` : "",
    g.people.length ? `people: ${g.people.join(", ")}` : "",
    g.doing.length ? `doing: ${g.doing.map((d) => `${d.when} ${d.what}`).join("; ")}` : "",
    `force: ${g.force} of 3`,
  ].filter(Boolean)
  const raw = (await call({ system: SYSTEM, user: `Message: ${text}\n\nRead from it: ${facts.join(" | ")}`, schema: { type: "object", properties: { reply: { type: "string" } }, required: ["reply"] }, maxTokens: 120, temperature: 0.4 })) as { reply?: unknown }
  const reply = typeof raw?.reply === "string" ? raw.reply.replace(/\p{Extended_Pictographic}/gu, "").replace(/\s+/g, " ").trim() : ""
  return reply.length >= 3 && reply.length <= 300 ? reply : null
}
