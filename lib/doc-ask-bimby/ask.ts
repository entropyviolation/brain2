/**
 * lib/doc-ask-bimby/ask.ts — The Doc Ask BIMBY's facts, prompt, reply shape and code answer
 *
 * Pure. A document becomes numbered paragraphs (`P1`, `P2`, …), each with the
 * heading it sits under. The model reads 4,096 tokens in all, so a long page
 * is cut to what the turn needs (`buildSheet`): a sum-up gets a skim of the
 * whole page (sections and the first lines under each), a follow-up gets the
 * paragraphs around what the last answer used, and a question gets the best
 * BM25 matches with their neighbors (`find.ts`). The model answers in one JSON
 * shape: a short thought, the answer, and the paragraph ids it used. With no
 * model, `scriptAnswer` reads back the best matching paragraphs.
 */

import { digestProgress, digestSheet, digestTree, type DigestNotes } from "./digest"
import { askKind, docIndex, lastCites, lastTopic, queryWeights, scoreBlocks, terms, type AskKind } from "./find"

export interface DocFact {
  /** "P12": the 12th block in the page, counted from 1. */
  id: string
  /** 0-based block index in the page (`docBlocks`). */
  index: number
  /** The heading this paragraph sits under ("" before the first). */
  heading: string
  text: string
  isHeading: boolean
  /** 1–6 for a heading (h1–h6), 0 for any other block. */
  level?: number
}

export interface DocAskLine {
  id?: string
  who: "you" | "bimby"
  text: string
  /** Paragraph ids the answer used. */
  cites?: string[]
  /** The model's short reasoning, for the Trace. */
  thought?: string
  /** What the BIMBY read for this turn (whole page, skim, search, follow-up), for the Trace. */
  read?: string
  by?: "model" | "code"
  model?: string
  ms?: number
  at: string
}

export interface DocAskReply {
  answer: string
  cites: string[]
  thought: string
}

export const DOC_ASK_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    thought: { type: "string", maxLength: 400 },
    answer: { type: "string", maxLength: 2400 },
    cites: { type: "array", items: { type: "string" }, maxItems: 12 },
  },
  required: ["thought", "answer", "cites"],
}

const BLOCK = "p,h1,h2,h3,h4,h5,h6,li,blockquote,pre,tr,div"
const HEAD = /^H([1-6])$/

/**
 * The page's leaf blocks in order: a paragraph, heading, list item, quote or
 * table row with text and no block inside it. The same walk runs on saved HTML
 * (for the facts) and on the live page (to jump to a cited paragraph), so `P3`
 * names the same block in both.
 */
export function docBlocks(root: Element): Element[] {
  return [...root.querySelectorAll(BLOCK)].filter((el) => !el.querySelector(BLOCK) && (el.textContent ?? "").trim())
}

const clean = (s: string) => s.replace(/\s+/g, " ").trim()

/** Numbered paragraphs from document HTML. */
export function docFacts(html: string): DocFact[] {
  if (!html || typeof DOMParser === "undefined") return []
  const body = new DOMParser().parseFromString(html, "text/html").body
  let heading = ""
  return docBlocks(body).map((el, index) => {
    const text = clean(el.tagName === "TR" ? [...el.children].map((c) => c.textContent ?? "").join(" | ") : el.textContent ?? "")
    const h = HEAD.exec(el.tagName)
    if (h) heading = text
    return { id: `P${index + 1}`, index, heading: h ? "" : heading, text, isHeading: !!h, level: h ? Number(h[1]) : 0 }
  })
}

const CUT = 600
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
const line = (f: DocFact, n = CUT) => `[${f.id}]${f.isHeading ? " (heading)" : ""} ${cut(f.text, n)}`
const count = (n: number) => n.toLocaleString("en-US")

export interface SheetPlan {
  kind: AskKind
  /** Paragraph ids the last answer used: a follow-up reads around them. */
  anchors?: string[]
  /** Words from the last real question, searched lighter than this one. */
  topic?: string
  /** The page's digest notes (`digest.ts`): a sum-up reads them once they are all written. */
  digest?: DigestNotes
}

export interface Sheet {
  text: string
  /** One line on what was read, for the Trace. */
  read: string
}

/** Paragraphs in page order, with "…" where a run was skipped. `best` ones are marked so a small model starts there. */
function render(facts: readonly DocFact[], kept: ReadonlyMap<number, number>, best: ReadonlySet<number> = new Set()): string[] {
  const out: string[] = []
  let prev = -1
  for (const i of [...kept.keys()].sort((a, b) => a - b)) {
    if (prev >= 0 && i > prev + 1) out.push("…")
    const l = line(facts[i], kept.get(i))
    out.push(best.has(i) ? l.replace("] ", "] (best match) ") : l)
    prev = i
  }
  return out
}

/**
 * Sum-up on a long page: the sections and the first lines under each, spread
 * over the whole page, so the model sees the arc and not one corner.
 */
function skimSheet(facts: readonly DocFact[], budget: number): Sheet {
  const n = facts.length
  const kept = new Map<number, number>()
  let used = 0
  const add = (i: number, width: number) => {
    if (i < 0 || i >= n || kept.has(i)) return
    kept.set(i, width)
    used += line(facts[i], width).length + 3
  }
  const body = facts.filter((f) => !f.isHeading)
  // The opening says what the page is.
  for (const f of body.slice(0, 2)) add(f.index, 320)

  const heads = facts.filter((f) => f.isHeading)
  let chosen: DocFact[] = []
  const headCost = (hs: readonly DocFact[]) => hs.reduce((s, h) => s + line(h, 90).length + 3, 0)
  for (let level = 1; level <= 6 && heads.length; level++) {
    const cand = heads.filter((h) => (h.level ?? 1) <= level)
    if (!cand.length) continue
    if (headCost(cand) <= budget * 0.4) chosen = cand
    else {
      if (!chosen.length) chosen = spread(cand, Math.max(1, Math.floor((budget * 0.4) / (headCost(cand) / cand.length))))
      break
    }
  }
  for (const h of chosen) add(h.index, 90)

  // The first lines under each chosen section, or evenly spaced paragraphs when there are no sections.
  const left = budget - used
  const openers = chosen.length
    ? chosen
        .map((h, j) => {
          const stop = chosen[j + 1]?.index ?? n
          for (let i = h.index + 1; i < stop; i++) if (!facts[i].isHeading) return facts[i]
          return undefined
        })
        .filter((f): f is DocFact => !!f)
    : body
  const fit = Math.max(1, Math.floor(left / 200))
  const per = Math.min(300, Math.max(140, Math.floor(left / Math.max(1, Math.min(openers.length, fit))) - 14))
  for (const f of spread(openers, Math.min(openers.length, Math.floor(left / (per + 14))))) add(f.index, per)

  const out = render(facts, kept)
  out.push(`(A skim of a long page: ${count(kept.size)} of ${count(n)} paragraphs, the sections and the first lines under each, cut short. The other ${count(n - kept.size)} paragraphs left out for space.)`)
  return { text: out.join("\n"), read: `Skimmed the whole page: ${chosen.length ? `${chosen.length} sections and the first lines under them` : "evenly spaced paragraphs"}, ${count(kept.size)} of ${count(n)} paragraphs.` }
}

/** `k` items spread evenly over `list`, first and last included. */
function spread<T>(list: readonly T[], k: number): T[] {
  if (k >= list.length) return [...list]
  if (k <= 1) return list.slice(0, Math.max(0, k))
  return Array.from({ length: k }, (_, j) => list[Math.round((j * (list.length - 1)) / (k - 1))])
}

/**
 * A question or follow-up on a long page: the best matching paragraphs and
 * their neighbors, each run under its heading, in page order. A follow-up
 * reads a wider window around the paragraphs the last answer used first.
 */
function searchSheet(facts: readonly DocFact[], budget: number, said: string, plan: SheetPlan): Sheet {
  const n = facts.length
  const ix = docIndex(facts)
  const kept = new Map<number, number>()
  let used = 0
  const fits = (i: number) => line(facts[i]).length + 3
  const add = (i: number): boolean => {
    if (i < 0 || i >= n || kept.has(i)) return true
    const head = ix.under[i]
    const extra = head >= 0 && !kept.has(head) ? fits(head) : 0
    if (used + fits(i) + extra > budget) return false
    if (extra) kept.set(head, CUT)
    kept.set(i, CUT)
    used += fits(i) + extra
    return true
  }

  const byId = new Map(facts.map((f) => [f.id, f.index]))
  const anchors = (plan.anchors ?? []).map((id) => byId.get(id)).filter((i): i is number => i !== undefined)
  if (plan.kind === "more" && anchors.length) {
    // Around what the last answer used, nearest first, up to about half the room.
    for (const reach of [0, 1, 2, 3]) {
      for (const a of anchors) {
        if (used > budget * 0.55) break
        add(a - reach)
        if (reach) add(a + reach)
      }
    }
  }

  const query = plan.kind === "more" ? queryWeights(said, plan.topic ?? "", 1) : queryWeights(said, plan.topic ?? "", 0.35)
  const scores = scoreBlocks(facts, query)
  const hits = scores
    .map((s, i) => ({ s, i }))
    .filter((h) => h.s > 0 && !facts[h.i].isHeading)
    .sort((a, b) => b.s - a.s || a.i - b.i)
  hits.forEach((h, rank) => {
    if (!add(h.i)) return
    // The best few keep the paragraphs around them, so the model sees the argument, not a sentence.
    if (rank < 6) {
      add(h.i - 1)
      add(h.i + 1)
    }
  })

  if (!kept.size) {
    const skim = skimSheet(facts, budget)
    return { text: skim.text, read: `No paragraph shares a topic word with the question. ${skim.read}` }
  }
  const out = render(facts, kept, new Set(hits.slice(0, 3).map((h) => h.i).filter((i) => kept.has(i))))
  out.push(`(${count(n - kept.size)} of ${count(n)} paragraphs left out for space. These were picked for this question.)`)
  const words = [...query.keys()].slice(0, 8).join(" ")
  const best = hits.slice(0, 5).map((h) => facts[h.i].id)
  const how =
    plan.kind === "more" && anchors.length
      ? `Follow-up: read around ${anchors.map((i) => facts[i].id).join(", ")}, then searched "${words}".`
      : `Searched "${words}"${best.length ? ` (best ${best.join(", ")})` : ""}.`
  return { text: out.join("\n"), read: `${how} Showed ${count(kept.size)} of ${count(n)} paragraphs.` }
}

/** Characters of page the model gets on a fresh thread (`docAskPrompt`). */
export const PAGE_BUDGET = 8400

/** True when the whole page fits the model in one call, so it needs no digest. */
export function fitsWhole(facts: readonly DocFact[], budget = PAGE_BUDGET): boolean {
  let total = 0
  for (const f of facts) {
    total += line(f).length + 1
    if (total > budget) return false
  }
  return true
}

/** The paragraphs the model sees, in page order, within `budget` characters. */
export function buildSheet(facts: readonly DocFact[], budget: number, said: string, plan: SheetPlan = { kind: "ask" }): Sheet {
  const all = facts.map((f) => line(f))
  const total = all.reduce((s, l) => s + l.length + 1, 0)
  if (total <= budget) return { text: all.join("\n"), read: `Read the whole page (${count(facts.length)} paragraphs).` }
  if (plan.kind !== "sum") return searchSheet(facts, budget, said, plan)
  const digest = plan.digest ? digestSheet(facts, plan.digest, budget) : null
  if (digest) return digest
  const skim = skimSheet(facts, budget)
  const p = plan.digest ? digestProgress(digestTree(facts), plan.digest) : null
  return p && p.done ? { ...skim, read: `${skim.read} The digest is ${p.done} of ${p.total} notes along.` } : skim
}

/** The sheet text alone (a question, no thread). */
export function docSheet(facts: readonly DocFact[], budget: number, question: string): string {
  return buildSheet(facts, budget, question).text
}

/** The last few turns, oldest first, for the prompt. */
export function threadText(lines: readonly DocAskLine[], keep = 6): string {
  return lines
    .slice(-keep)
    .map((l) => {
      const who = l.who === "you" ? "Person" : `Helper${l.cites?.length ? ` (used ${l.cites.slice(0, 6).join(", ")})` : ""}`
      return `${who}: ${cut(l.text, 500)}`
    })
    .join("\n")
}

const TASK: Record<AskKind, string> = {
  sum: "Task: sum up the whole document in 3 to 6 short lines, one main idea per line, in the document's order. Each line states an actual idea, claim, person or example from the paragraphs, not a label like \"it discusses themes\".",
  more: "Task: this is a follow-up to your last answer. Go deeper: give new detail, examples and the reasoning from the paragraphs shown, and how the pieces connect. Do not repeat or reword your last answer.",
  ask: "Task: answer in a few clear sentences. If the person wrote a topic and not a question, explain what the paragraphs say about that topic.",
}

export function docAskPrompt(
  title: string,
  facts: readonly DocFact[],
  thread: readonly DocAskLine[],
  said: string,
  digest?: DigestNotes,
): { system: string; user: string; read: string; kind: AskKind } {
  const kind = askKind(said, thread)
  const system = [
    `You are the Doc Ask BIMBY, a small helper that has read one document in the person's second brain: "${title}".`,
    "Answer from the document's numbered paragraphs.",
    "Answer the question itself. Say what the paragraphs say, in plain words, using their own terms, names and examples.",
    "Never talk about the document from outside: no \"The document discusses\", \"The text mentions\", \"It explores\". Explain the ideas directly.",
    "Put the id of every paragraph you used in `cites` (for example P3, P12). Cite only ids that appear. Do not write ids in the answer.",
    "Paragraphs marked left out for space were not shown to you. Never say the document lacks something; say it may be in the part not shown.",
    "Paragraphs marked (best match) fit the question most: read them first and build the answer on them.",
    "Examples, names and claims come from the paragraphs. Anything you add from general knowledge starts with \"Not in this document:\". Never use that phrase to say what the document lacks.",
    "If the paragraphs shown do not answer it, say what they do cover and suggest a sharper question. Never invent what the document says.",
    "To quote, quote exactly.",
    "Plain sentences. No emoji. No markdown headings.",
    "`thought` is one or two sentences on which paragraphs answered and why.",
  ].join("\n")
  const prior = threadText(thread)
  const plan: SheetPlan = { kind, digest }
  if (kind === "more") {
    plan.anchors = lastCites(thread)
    plan.topic = lastTopic(thread)
  } else if (kind === "ask" && terms(said).length <= 2) {
    // A short question leans on the one before it ("and Escher?").
    plan.topic = lastTopic(thread)
  }
  // 4,096 tokens in all (`NUM_CTX` in `lib/bim-flow/ollama.ts`); the thread and question come out of the page's share.
  const budget = Math.max(2500, PAGE_BUDGET - prior.length - said.length)
  const sheet = buildSheet(facts, budget, said, plan)
  const user = [`Document "${title}":`, sheet.text, prior ? `\nConversation so far:\n${prior}` : "", `\n${TASK[kind]}`, `\nPerson: ${said}`].join("\n")
  return { system, user, read: sheet.read, kind }
}

/** The model's JSON, checked. Unknown ids are dropped, not fatal. */
export function checkReply(raw: unknown, facts: readonly DocFact[]): { ok: true; value: DocAskReply } | { ok: false; why: string } {
  if (!raw || typeof raw !== "object") return { ok: false, why: "not an object" }
  const r = raw as Record<string, unknown>
  const answer = typeof r.answer === "string" ? r.answer.trim() : ""
  if (!answer) return { ok: false, why: "empty answer" }
  const known = new Set(facts.map((f) => f.id))
  const cites = Array.isArray(r.cites)
    ? [...new Set(r.cites.filter((c): c is string => typeof c === "string").map((c) => c.trim().toUpperCase()))].filter((c) => known.has(c))
    : []
  return { ok: true, value: { answer: answer.replace(/\s*[([]P\d+(?:\s*,\s*P\d+)*[)\]]/g, ""), cites, thought: typeof r.thought === "string" ? r.thought.trim() : "" } }
}

/** Code answer: the best matching paragraphs (follow-ups search with the last question too), or the outline. */
export function scriptAnswer(facts: readonly DocFact[], said: string, thread: readonly DocAskLine[] = []): DocAskReply {
  if (!facts.length) return { answer: "This document is empty.", cites: [], thought: "No paragraphs to read." }
  const kind = askKind(said, thread)
  const scores = kind === "sum" ? [] : scoreBlocks(facts, queryWeights(said, kind === "more" ? lastTopic(thread) : "", 1))
  const hits = scores
    .map((s, i) => ({ s, f: facts[i] }))
    .filter((h) => h.s > 0 && !h.f.isHeading)
    .sort((a, b) => b.s - a.s || a.f.index - b.f.index)
    .slice(0, 4)
    .map((h) => h.f)
  // A paragraph that ends with ":" ("To undo it:") is about the block after it, often a command: bring it along.
  for (const f of [...hits]) {
    const next = facts[f.index + 1]
    if (/:\s*$/.test(f.text) && next && !next.isHeading && !hits.includes(next)) hits.push(next)
  }
  hits.sort((a, b) => a.index - b.index)
  if (hits.length) {
    return {
      answer: hits.map((f) => f.text).join("\n\n"),
      cites: hits.map((f) => f.id),
      thought: "The local model is off, so these are the paragraphs that best match your question.",
    }
  }
  const heads = facts.filter((f) => f.isHeading).slice(0, 12)
  const pick = heads.length ? heads : facts.slice(0, 3)
  return {
    answer: [heads.length ? "The document's sections:" : "The document opens:", ...pick.map((f) => f.text)].join("\n"),
    cites: pick.map((f) => f.id),
    thought: kind === "sum" ? "The local model is off, so this is the outline." : "The local model is off and no paragraph matches your words, so this is the outline.",
  }
}

/** Questions to start with, from what the document has. */
export function starterQuestions(facts: readonly DocFact[]): string[] {
  const out = ["Sum this up in a few lines."]
  if (facts.filter((f) => f.isHeading).length >= 3) out.push("What does each section say?")
  out.push("What are the open questions or to-dos in here?")
  out.push("What is the most important point?")
  return out.slice(0, 4)
}
