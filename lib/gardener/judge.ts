/**
 * lib/gardener/judge.ts — The Same-thing BIMBY: is this one to-do said twice?
 *
 * Code finds pairs that share a telling word (`same.ts`); the ones it cannot settle go here, a few per pass, to the
 * local crew. It is asked three small questions, not for a verdict: does finishing A finish B, does finishing B finish
 * A, are they about one thing. Both ways is `same`; code then still wants the wording close (`Reworded.close`), because
 * a small model says yes easily. One thing but not both ways is `related`, offered as a link; `different` is kept so the pair is never asked about again. No model, no change:
 * the card still holds what code is sure of.
 */
import { chatCrew } from "@/lib/bim-flow/chat-models"
import { escalate } from "@/lib/bim-flow/crew"
import { ollamaCall } from "@/lib/bim-flow/ollama"
import { pairKey, rewordedPairs, type PairVerdict, type Reworded } from "./same"
import { titleOf } from "./shared"
import type { Task } from "@/lib/types"

export const JUDGE_PER_PASS = 24
const BATCH = 6
const TIMEOUT_MS = 120_000

export const JUDGE_SYSTEM = `You compare pairs of open to-dos from one person's list. For each numbered pair answer three things.
- "aDoesB": if the person fully finishes A, is B finished too, with nothing left to do?
- "bDoesA": if the person fully finishes B, is A finished too, with nothing left to do?
- "sameThing": are both about the same thing, person, project or occasion?
Different people, places, objects or steps mean false. A small part of a big to-do does not finish the big one. When unsure, say false.

Example.
1. A: Ada passport stuff | B: help Ada renew her passport
2. A: text Carl back | B: text Marilyn back
3. A: buy paint for the shed | B: paint the shed
4. A: book Ada's flights | B: plan Ada's whole birthday trip
{"pairs":[{"n":1,"aDoesB":true,"bDoesA":true,"sameThing":true},{"n":2,"aDoesB":false,"bDoesA":false,"sameThing":false},{"n":3,"aDoesB":false,"bDoesA":false,"sameThing":true},{"n":4,"aDoesB":false,"bDoesA":true,"sameThing":true}]}
Output JSON only.`

const yesNo = { type: "boolean" }
export const JUDGE_SCHEMA = {
  type: "object",
  properties: {
    pairs: {
      type: "array",
      items: { type: "object", properties: { n: { type: "integer" }, aDoesB: yesNo, bDoesA: yesNo, sameThing: yesNo }, required: ["n", "aDoesB", "bDoesA", "sameThing"] },
    },
  },
  required: ["pairs"],
}

const sayOf = (t: Task) => {
  const notes = (t.notes ?? "").replace(/\s+/g, " ").trim()
  return `${titleOf(t).slice(0, 200)}${notes ? ` (note: ${notes.slice(0, 100)})` : ""}`
}

export function judgePrompt(pairs: readonly Reworded[]): string {
  return pairs.map((p, i) => `${i + 1}. A: ${sayOf(p.a)} | B: ${sayOf(p.b)}`).join("\n")
}

/** The model's labels by pair key. A number that was not asked, or a missing answer, is dropped. Pure. */
export function verdictsFrom(raw: unknown, pairs: readonly Reworded[]): Record<string, PairVerdict> {
  const out: Record<string, PairVerdict> = {}
  const rows = (raw as { pairs?: unknown })?.pairs
  if (!Array.isArray(rows)) return out
  for (const r of rows as { n?: unknown; aDoesB?: unknown; bDoesA?: unknown; sameThing?: unknown }[]) {
    const pair = typeof r.n === "number" ? pairs[r.n - 1] : undefined
    if (!pair || typeof r.aDoesB !== "boolean" || typeof r.bDoesA !== "boolean") continue
    out[pairKey(pair.a, pair.b)] = r.aDoesB && r.bDoesA ? "same" : r.sameThing === true ? "related" : "different"
  }
  return out
}

/** Pairs no model has read yet: the ones code is sure of too, since a plain "different" takes one off the card. */
export function pairsToJudge(tasks: readonly Task[], known: Readonly<Record<string, PairVerdict>>, limit = JUDGE_PER_PASS): Reworded[] {
  return rewordedPairs(tasks).filter((p) => !known[pairKey(p.a, p.b)]).slice(0, limit)
}

/** Ask the crew, a few pairs at a time. What it could not answer is left out and asked next pass. */
export async function judgePairs(pairs: readonly Reworded[]): Promise<Record<string, PairVerdict>> {
  const out: Record<string, PairVerdict> = {}
  if (!pairs.length) return out
  const crew = await chatCrew()
  if (!crew) return out
  const call = ollamaCall(crew.main, AbortSignal.timeout(TIMEOUT_MS))
  for (let i = 0; i < pairs.length; i += BATCH) {
    const batch = pairs.slice(i, i + BATCH)
    try {
      const { out: raw } = await escalate<unknown>(call, crew.check.length ? crew.check : [crew.main], { system: JUDGE_SYSTEM, user: judgePrompt(batch), schema: JUDGE_SCHEMA, maxTokens: 400 }, (r) => (Object.keys(verdictsFrom(r, batch)).length ? null : "nothing usable"))
      Object.assign(out, verdictsFrom(raw, batch))
    } catch (err) {
      console.warn("[gardener] judge", err)
      break
    }
  }
  return out
}
