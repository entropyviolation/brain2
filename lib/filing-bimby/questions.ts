/**
 * lib/filing-bimby/questions.ts — A question inside a line is answered, not logged (pure)
 *
 * - A question about whether lines are only being logged while the model is down is answered from the model's
 *   real state: LLM off, on with no model answering, or on and answering. When no model answered, the line is
 *   kept for a re-read, and the re-read really runs once a model is back (`run.ts`, `reread`).
 * - A how-question about making Brain2 usable by other people gets three steps, with an offer to keep
 *   them as a roadmap.
 * - A who-to-text-back question goes to the Text-back BIMBY (`bim-owed.ts`); this adds the link to an
 *   earlier to-do to reach out to people.
 */

import { parseOwedAsk } from "@/lib/ingest/bim-owed"
import { atSay, type Scan } from "./scan"
import { findFiled } from "./thread"

export const ROADMAP_STEPS = [
  "Onboarding plus default lanes: a new person gets Tracking, Lists, Items and Inbox set up in ten minutes, with no setup of their own.",
  "Add and change parts of the app in plain language: \"add a slider for sleep quality\" makes it, so the app grows with each person.",
  "Per-user privacy and data boundaries: each person's vault, models and chats stay theirs, on their own login.",
]

const MODEL_Q = /\b(?:does|is|did|are)\b.*\b(?:everything|it|things|lines|stuff)\b.*\b(?:(?:just\s+)?(?:get(?:ting)?|being)\s+logged|only\s+logging)\b.*\b(?:because|bc|cause|since)\b.*\b(?:ollama|model|llm|server|computer|mac)\b/i
const ROADMAP_Q = /\bhow\s+(?:can|do|would|should)\s+i\b.*\b(?:anyone|everyone|other\s+people|others)\s+(?:can\s+)?use\s+it\b|\bgood\s+enough\s+base\b/i

export function readQuestions(scan: Scan): void {
  const answer: string[] = []
  const t = scan.text
  if (MODEL_Q.test(t)) {
    const m = scan.ctx.model
    answer.push(
      m === "down"
        ? "Yes. The model server is offline, so lines fell back to quick filing. When it's back, I'll go back over today's lines."
        : m === "off"
          ? "Yes. LLM is switched off, so lines are filed by code. Turn it on and I'll go back over today's lines."
          : "No. The model is up, so lines are read by it. A line that still only got logged is a miss to fix.",
    )
    scan.clauses.forEach((c, i) => {
      if (/\b(?:logged|logging|ollama)\b/i.test(c) && !/\b(?:host|on\s+all\s+the\s+time)\b/i.test(c)) scan.taken.add(i)
    })
    scan.trace.push(`Asked about the model: it is ${m}.`)
  }
  if (ROADMAP_Q.test(t)) {
    answer.push(`Three steps to make Brain2 usable by anyone:\n1) ${ROADMAP_STEPS[0]}\n2) ${ROADMAP_STEPS[1]}\n3) ${ROADMAP_STEPS[2]}`)
    scan.choices.push({ label: "Save as roadmap", text: "save the multi-user roadmap" })
    scan.clauses.forEach((c, i) => {
      if (ROADMAP_Q.test(c)) scan.taken.add(i)
    })
  }
  if (answer.length) scan.facts.answer = answer
  if (parseOwedAsk(t) || /\bwho\s+all\s+(?:have\s+i\s+not|haven'?t\s+i)\s+(?:texted|replied)\b/i.test(t)) {
    const reach = findFiled(scan.ctx.thread, /^reach out\b/i, ["todo"])
    if (reach) scan.facts.backs = [...(scan.facts.backs ?? []), `goes with "${reach.file!.title}" (${atSay(reach.entry.at)})`]
  }
}

/** "save the multi-user roadmap": the three steps as Brain2 items under one roadmap. */
export const SAVE_ROADMAP = /^save\s+(?:the\s+)?(?:multi[-\s]?user\s+)?roadmap\b/i
