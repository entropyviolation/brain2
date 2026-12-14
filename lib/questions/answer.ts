/**
 * lib/questions/answer.ts — The answer from the evidence only, each sentence marked (S5, §13 steps 3 to 5)
 *
 * Code writes an answer from the gathered lines with no model. A small phrasing call may rewrite it, and only from
 * the lines: each sentence it returns names the lines it stands on (`from`), and code drops a sentence that names
 * none. Code sets the mark, never the model: a sentence is as weak as the weakest line it cites (`said` < `counted`
 * < `inferred`), and the model may only weaken it to `inferred`. The answer shows its plan, its evidence, what it
 * did not cover (the blind map's lean and gap notes), and what was left out. Nothing found: it says what it looked at.
 */

import type { ModelCall } from "@/lib/bim-flow/ollama"
import { formatPlan } from "@/lib/graph/question-plan"
import { gapNote, leanNote, type BlindMap } from "@/lib/blind-map/map"
import type { EvidenceLine, EvidenceOrder, Gathered } from "./gather"

export interface Sentence {
  text: string
  order: EvidenceOrder
  /** Evidence line ids it stands on. */
  from: string[]
}

export interface QuestionAnswer {
  question: string
  /** The plan line, as the grammar writes it. */
  plan: string
  how: { compiled: "code" | "model"; phrased: "code" | "model" }
  sentences: Sentence[]
  evidence: EvidenceLine[]
  /** Lean and gap notes from the blind map, and what the runner could not cover. */
  notCovered: string[]
  leftOut: string[]
  looked: string[]
  /** True when no evidence line was found. */
  empty: boolean
  /** Claims the answer read, for Right / Wrong. */
  claimIds: string[]
}

const RANK: Record<EvidenceOrder, number> = { said: 0, counted: 1, inferred: 2 }
const ORDERS: EvidenceOrder[] = ["said", "counted", "inferred"]

/** A sentence's mark: the weakest line it cites. The model may weaken it to `inferred`, never strengthen it. */
export function markOf(from: readonly EvidenceLine[], proposed?: string): EvidenceOrder {
  const weakest = from.reduce<EvidenceOrder>((m, l) => (RANK[l.order] > RANK[m] ? l.order : m), "said")
  return proposed === "inferred" ? "inferred" : weakest
}

/** The code answer: a heading per group, a sentence per line. */
export function codeSentences(g: Gathered): Sentence[] {
  return g.lines.map((l) => ({ text: l.text, order: l.order, from: [l.id] }))
}

/** What the blind map says about the Me's and sources an answer leans on. */
export function coverNotes(g: Gathered, map: BlindMap | null): string[] {
  const out = [...g.notCovered]
  if (map) {
    for (const s of g.sources) {
      const note = gapNote(map.gaps, s)
      if (note && !out.includes(note)) out.push(note)
    }
    for (const me of g.leansOn) {
      const note = leanNote(map, me)
      if (note && !out.includes(note)) out.push(note)
    }
  }
  return out
}

export function buildAnswer(question: string, g: Gathered, sentences: Sentence[], how: QuestionAnswer["how"], map: BlindMap | null): QuestionAnswer {
  return {
    question: question.trim(),
    plan: formatPlan(g.plan),
    how,
    sentences,
    evidence: g.lines,
    notCovered: coverNotes(g, map),
    leftOut: g.leftOut,
    looked: g.looked,
    empty: !g.lines.length,
    claimIds: [...new Set(g.lines.map((l) => l.claimId).filter((x): x is string => !!x))],
  }
}

export const PHRASE_SYSTEM = `You write a short answer to a person's question about themself, from numbered evidence lines only.
Rules: use only facts in the lines; no advice, no meaning, no labels for the person; never say what they "are".
Each sentence names the line ids it uses in "from". A sentence that joins or reads across lines is "inferred".
At most 6 sentences. Return JSON {"sentences":[{"text":"...","from":["e1"],"order":"said|counted|inferred"}]}.`

const PHRASE_SCHEMA = {
  type: "object",
  properties: {
    sentences: {
      type: "array",
      items: { type: "object", properties: { text: { type: "string" }, from: { type: "array", items: { type: "string" } }, order: { type: "string" } }, required: ["text", "from"] },
    },
  },
  required: ["sentences"],
}

/** The evidence as the phrasing call sees it: id, mark, group, words. */
export function evidencePrompt(question: string, g: Gathered): string {
  return `Question: ${question.trim()}\nEvidence:\n${g.lines.map((l) => `${l.id} [${l.order}] ${l.group}: ${l.text}`).join("\n")}`
}

/** Check what a phrasing call returned. Sentences with no known line are dropped; the mark is code's. */
export function checkPhrased(raw: unknown, g: Gathered): Sentence[] {
  const list = (raw as { sentences?: unknown })?.sentences
  if (!Array.isArray(list)) return []
  const byId = new Map(g.lines.map((l) => [l.id, l]))
  const out: Sentence[] = []
  for (const s of list.slice(0, 8)) {
    const text = typeof s?.text === "string" ? s.text.trim() : ""
    const from = Array.isArray(s?.from) ? [...new Set((s.from as unknown[]).map(String).filter((id) => byId.has(id)))] : []
    if (!text || !from.length) continue
    out.push({ text, from, order: markOf(from.map((id) => byId.get(id)!), ORDERS.includes(s.order) ? s.order : undefined) })
  }
  return out
}

/** One small phrasing call. Null when it fails or returns nothing usable; the code answer stands. */
export async function phraseByModel(question: string, g: Gathered, call: ModelCall): Promise<Sentence[] | null> {
  if (!g.lines.length) return null
  try {
    const raw = await call({ system: PHRASE_SYSTEM, user: evidencePrompt(question, g), schema: PHRASE_SCHEMA, maxTokens: 400 })
    const out = checkPhrased(raw, g)
    return out.length ? out : null
  } catch {
    return null
  }
}

const MARK: Record<EvidenceOrder, string> = { said: "said", counted: "counted", inferred: "inferred" }

/** The answer as BIM chat shows it. */
export function answerText(a: QuestionAnswer): string {
  const parts: string[] = []
  if (a.empty) {
    parts.push(`I found nothing for "${a.question.replace(/\?+$/, "")}". I looked at: ${a.looked.join("; ") || "nothing yet"}.`)
  } else if (a.how.phrased === "model") {
    parts.push(a.sentences.map((s) => `• ${s.text} [${MARK[s.order]}]`).join("\n"))
  } else {
    const byId = new Map(a.evidence.map((l) => [l.id, l]))
    let group = ""
    const lines: string[] = []
    for (const s of a.sentences) {
      const g = byId.get(s.from[0]!)?.group ?? ""
      if (g !== group) {
        if (lines.length) lines.push("")
        lines.push(`${g}:`)
        group = g
      }
      lines.push(`• ${s.text} [${MARK[s.order]}]`)
    }
    parts.push(lines.join("\n"))
  }
  if (a.leftOut.length) parts.push(`Left out: ${a.leftOut.slice(0, 5).join("; ")}${a.leftOut.length > 5 ? `; and ${a.leftOut.length - 5} more` : ""}.`)
  if (!a.empty) parts.push(`Looked at: ${a.looked.join("; ")}.`)
  if (a.notCovered.length) parts.push(`Not covered: ${a.notCovered.join(" ")}`)
  parts.push(`Plan: ${a.plan}`)
  return parts.join("\n\n")
}
