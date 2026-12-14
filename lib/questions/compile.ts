/**
 * lib/questions/compile.ts — A question about yourself becomes a plan (S5, `docs/BRAIN_MODEL_PLAN.md` §13)
 *
 * Code first: a class of question has a template, and a line that matches one gets its plan with no model. Only a
 * self-shaped question no template places may go to one small model call, and that call returns a plan line in the
 * grammar of `lib/graph/pattern-questions.ts`, never an answer. Code parses it; a plan with problems is dropped.
 * Pure, except that the model call is handed in.
 */

import type { ModelCall } from "@/lib/bim-flow/ollama"
import { formatPlan, parsePlan, type PlanProblem, type QuestionPlan } from "@/lib/graph/question-plan"

/** The questions code places by itself. A class of line each, never one sentence. */
export type QuestionId = "gift" | "forgotten-projects" | "neglected-people" | "lived-values"

export interface Compiled {
  /** The template that placed it, or `model` for a plan a model proposed. */
  id: QuestionId | "model"
  plan: QuestionPlan
  how: "code" | "model"
}

/** The plan line each template runs. Shown on every answer, so it is kept in the grammar's own words. */
export const TEMPLATE_PLANS: Record<QuestionId, string> = {
  gift: "me=material,spiritual face=* kind=wants,likes threads=inventory,spend,loops:buy window=365d predictor=gift",
  "forgotten-projects": "me=* face=* kind=project-status,intends threads=projects,loops window=120d predictor=stale-threads",
  "neglected-people": "me=social face=* kind=relation threads=people window=120d predictor=falling-contact",
  "lived-values": "me=* face=told,whole kind=values threads=blocks,spend window=90d predictor=lived-vs-told",
}

const GIFT = [
  /\b(?:gifts?|presents?)\b.*\bfor me\b/i,
  /\bwhat (?:should|could|can) i (?:ask for|put on my (?:wish ?list|list))\b/i,
  /\bwhat (?:do|would) i (?:want|like|love) (?:as a|for (?:a|my)) (?:gift|present|birthday|christmas|holiday)/i,
  /\bwhat (?:should|could) (?:people|someone|they|my \w+) (?:get|buy|give) me\b/i,
]
const PROJECTS = [
  /\b(?:projects?|operations?)\b.*\b(?:forgetting|forgotten|forgot|neglect\w*|dropped|abandon\w*|let slide|ignoring|stalled|went quiet)\b/i,
  /\b(?:forgetting|forgotten|neglect\w*|dropped|abandon\w*|ignoring|stalled)\b.*\bprojects?\b/i,
]
const PEOPLE = [
  /^who\b.*\b(?:neglect\w*|been ignoring|am i ignoring|lost touch|losing touch|drifted|drifting|haven'?t (?:i )?(?:talked|spoken|texted|seen|called|reached)|not (?:talked|spoken|texted) to|should i (?:call|text|reach out to|check in (?:on|with)))\b/i,
  /\b(?:friends?|people)\b.*\b(?:neglect\w*|losing touch|lost touch|drifted|drifting) (?:from|with)?\b/i,
]
const VALUES = [
  /\bwhat (?:do|does) (?:i|my (?:life|time|spending|week)) (?:really |actually |truly )?(?:value|care about|prioriti[sz]e)\b/i,
  /\bjudging by what i (?:do|did|spend)\b/i,
  /\bwhat (?:are|r) my (?:real |actual |true )?values\b/i,
]

/** The template a question matches, or null. Statements never match: a template reads questions only. */
export function templateFor(question: string): QuestionId | null {
  const t = question.trim().replace(/\s+/g, " ")
  if (!t || t.length > 200) return null
  if (GIFT.some((re) => re.test(t))) return "gift"
  if (PROJECTS.some((re) => re.test(t))) return "forgotten-projects"
  if (PEOPLE.some((re) => re.test(t))) return "neglected-people"
  if (VALUES.some((re) => re.test(t))) return "lived-values"
  return null
}

/** Compile in code. Null when no template places the question. */
export function compileQuestion(question: string): Compiled | null {
  const id = templateFor(question)
  if (!id) return null
  const { plan } = parsePlan(TEMPLATE_PLANS[id])
  return plan ? { id, plan, how: "code" } : null
}

/**
 * A question about yourself no template placed, worth one model call: about you ("for me", "do I", "am I", "my
 * values") and not a log line. Kept narrow so the lanes after Self-ask still get their questions.
 */
const SELF_SHAPED = /\b(?:about me|for me|judging by|my (?:values|habits|patterns|projects|people|friends|wants|likes)|do i (?:value|like|want|care|love|tend)|am i (?:like|neglecting|drifting)|what kind of person)\b/i

export function worthModelCompile(question: string): boolean {
  const t = question.trim()
  return t.length <= 200 && !t.includes("\n") && /\?\s*$|^(?:what|who|which|how|when|where|do|am|is)\b/i.test(t) && SELF_SHAPED.test(t)
}

export const PLAN_SYSTEM = `You turn one question a person asks about themself into a plan line. You never answer it.
Grammar, one line, keys in this order:
me=<material|social|spiritual|social:NAME, comma list, or *> face=<told|shown|lived|unsaid|charged|whole, comma list, or *> kind=<likes|dislikes|wants|values|intends|pattern|relation|plan|state|project-status|disposition, comma list, * or none> threads=<loops|loops:buy|loops:contact|projects|people|inventory|spend|blocks, comma list, or none> window=<days>d predictor=<gift|stale-threads|falling-contact|lived-vs-told|list> [about=<words>]
Examples:
"what would be a good gift for me" -> ${TEMPLATE_PLANS.gift}
"what projects am I forgetting" -> ${TEMPLATE_PLANS["forgotten-projects"]}
If no plan fits, return plan "none".
Return JSON {"plan": "<line or none>"}.`

const PLAN_SCHEMA = { type: "object", properties: { plan: { type: "string" } }, required: ["plan"] }

export interface ModelCompiled {
  compiled: Compiled | null
  /** What the model returned, and why code dropped it: shown in the trace. */
  said?: string
  problems: PlanProblem[]
}

/** One small model call. It proposes a plan line; `parsePlan` places it. Never throws. */
export async function compileByModel(question: string, call: ModelCall): Promise<ModelCompiled> {
  try {
    const out = (await call({ system: PLAN_SYSTEM, user: question.trim(), schema: PLAN_SCHEMA, maxTokens: 120 })) as { plan?: unknown } | null
    const said = typeof out?.plan === "string" ? out.plan.trim() : ""
    if (!said || /^none$/i.test(said)) return { compiled: null, said, problems: [] }
    const { plan, problems } = parsePlan(said)
    return { compiled: plan ? { id: "model", plan, how: "model" } : null, said, problems }
  } catch (e) {
    return { compiled: null, problems: [{ token: "model", why: e instanceof Error ? e.message : String(e) }] }
  }
}

export { formatPlan }
