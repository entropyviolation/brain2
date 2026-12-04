/**
 * lib/topic-ask-bimby/ask.ts — The Topic BIMBY's focus, facts, prompt, reply shape and code answer
 *
 * Pure. The person picks something in the Docs text network: one topic (a
 * Louvain cluster), a gap (two topics), a few words, or the whole network. The
 * BIMBY is shown the graph as text, in the shape the InfraNodus plugin sends
 * (`[topic N]: top words; word–word relations; its top paragraph`, from
 * `topicLine`), then the paragraphs that carry the most of that focus, numbered
 * `S1`, `S2`, … with the page each came from. It answers in one JSON shape: a
 * short thought, the answer, the paragraph ids it used, up to five ideas, and
 * a short name for the topic. With no model, `scriptAnswer` reads back the
 * strongest paragraphs. Ideas and modes follow the plugin (summary, develop,
 * transcend, bridge a gap, free question); no InfraNodus code is copied.
 */
import { factWords as words } from "@/lib/item-expert-bimby/facts"
import { topicLine, type TextNetworkAnalysis, type Topic } from "@/lib/text-network/analyze"
import type { Statement, TextNetwork } from "@/lib/text-network/build"

export type TopicFocusKind = "topic" | "gap" | "words" | "all"

export interface TopicFocus {
  kind: TopicFocusKind
  /** "narrative · provide · personal", "a ↔ b", "All topics". */
  label: string
  /** Louvain community ids in focus (empty for words). */
  topicIds: number[]
  /** Concept ids in focus: the topics' words, or the picked words. */
  conceptIds: string[]
  /** Stable key for the saved thread: kind plus sorted top words. */
  key: string
}

export interface TopicFact {
  /** "S4": the 4th paragraph shown to the model. */
  id: string
  sourceId: string
  sourceTitle: string
  /** Paragraph index inside its source. */
  index: number
  text: string
  /** Kept from the model: the page is secret and chat secrets are off. */
  secret?: boolean
}

export interface TopicAskLine {
  id?: string
  who: "you" | "bimby"
  text: string
  cites?: string[]
  /** The paragraphs the cites named, kept so a saved thread still reads after the graph changes. */
  citeFacts?: TopicFact[]
  ideas?: string[]
  /** A short name the model gave the topic. */
  name?: string
  thought?: string
  by?: "model" | "code"
  model?: string
  ms?: number
  at: string
  /** Set once the line was saved to a topic item. */
  savedTo?: string
}

export interface TopicAskReply {
  answer: string
  cites: string[]
  ideas: string[]
  name: string
  thought: string
}

export const TOPIC_ASK_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    thought: { type: "string", maxLength: 400 },
    answer: { type: "string", maxLength: 2400 },
    cites: { type: "array", items: { type: "string" }, maxItems: 12 },
    ideas: { type: "array", items: { type: "string", maxLength: 200 }, maxItems: 5 },
    name: { type: "string", maxLength: 60 },
  },
  required: ["thought", "answer", "cites", "ideas", "name"],
}

const label = (a: TextNetworkAnalysis, id: string) => a.byId.get(id)?.label ?? id
const top3 = (t: Topic) => t.top.slice(0, 3).join(" · ") || `topic ${t.id + 1}`

/** A topic in focus. */
export function topicFocus(analysis: TextNetworkAnalysis, topicId: number): TopicFocus | null {
  const t = analysis.topics.find((x) => x.id === topicId)
  if (!t) return null
  return { kind: "topic", label: top3(t), topicIds: [t.id], conceptIds: t.nodeIds, key: `topic:${[...t.top].sort().join("|")}` }
}

/** Two topics in focus (a gap). */
export function gapFocus(analysis: TextNetworkAnalysis, a: number, b: number): TopicFocus | null {
  const ta = analysis.topics.find((x) => x.id === a)
  const tb = analysis.topics.find((x) => x.id === b)
  if (!ta || !tb) return null
  const key = [ta.top, tb.top].map((t) => [...t].sort().join("|")).sort().join("~")
  return {
    kind: "gap",
    label: `${ta.top.slice(0, 2).join(" · ")} ↔ ${tb.top.slice(0, 2).join(" · ")}`,
    topicIds: [ta.id, tb.id],
    conceptIds: [...ta.nodeIds, ...tb.nodeIds],
    key: `gap:${key}`,
  }
}

/** Picked words in focus. */
export function wordsFocus(analysis: TextNetworkAnalysis, conceptIds: readonly string[]): TopicFocus | null {
  if (!conceptIds.length) return null
  return {
    kind: "words",
    label: conceptIds.map((id) => label(analysis, id)).join(" · "),
    topicIds: [],
    conceptIds: [...conceptIds],
    key: `words:${[...conceptIds].sort().join("|")}`,
  }
}

/** The whole network: every topic. `scope` names the text ("Shown docs"). */
export function allFocus(analysis: TextNetworkAnalysis, scope: string): TopicFocus {
  const topics = analysis.topics.slice(0, 8)
  return {
    kind: "all",
    label: `All topics in ${scope}`,
    topicIds: topics.map((t) => t.id),
    conceptIds: topics.flatMap((t) => t.nodeIds),
    key: `all:${scope}`,
  }
}

const CUT = 520
const factLine = (f: TopicFact) => `[${f.id}] (${f.sourceTitle}) ${f.text.length > CUT ? `${f.text.slice(0, CUT - 1)}…` : f.text}`

/**
 * The paragraphs that carry the most of the focus, strongest first, within
 * `budget` characters, numbered S1… For the whole network, each topic gets a
 * turn so no topic is left out. For a gap, a paragraph that holds both sides
 * comes first. `secretIds` marks pages the model must not read.
 */
export function topicFacts(
  net: TextNetwork,
  analysis: TextNetworkAnalysis,
  focus: TopicFocus,
  opts: { budget?: number; question?: string; secretIds?: ReadonlySet<string> } = {},
): TopicFact[] {
  const budget = opts.budget ?? 6000
  const inFocus = new Set(focus.conceptIds)
  const q = new Set(words(opts.question ?? ""))
  const commOf = (id: string) => analysis.byId.get(id)?.community ?? -1
  const weight = (id: string) => (analysis.byId.get(id)?.bc ?? 0) + 0.02

  const scoreFor = (s: Statement, only?: number) => {
    let score = 0
    const sides = new Set<number>()
    for (const c of s.concepts) {
      if (!inFocus.has(c)) continue
      if (only !== undefined && commOf(c) !== only) continue
      score += weight(c)
      sides.add(commOf(c))
    }
    if (score === 0) return 0
    if (focus.kind === "gap" && focus.topicIds.every((t) => sides.has(t))) score *= 2
    if (q.size) score += words(s.text).filter((w) => q.has(w)).length * 0.05
    return score
  }

  let order: Statement[]
  if (focus.kind === "all") {
    // Round robin: each topic's best paragraph, then each topic's second best, …
    const lanes = focus.topicIds.map((t) =>
      net.statements
        .map((s) => ({ s, n: scoreFor(s, t) }))
        .filter((x) => x.n > 0)
        .sort((a, b) => b.n - a.n)
        .map((x) => x.s),
    )
    order = []
    const seen = new Set<Statement>()
    for (let i = 0; lanes.some((l) => i < l.length); i++) {
      for (const lane of lanes) {
        const s = lane[i]
        if (s && !seen.has(s)) {
          seen.add(s)
          order.push(s)
        }
      }
    }
  } else {
    order = net.statements
      .map((s) => ({ s, n: scoreFor(s) }))
      .filter((x) => x.n > 0)
      .sort((a, b) => b.n - a.n)
      .map((x) => x.s)
  }

  const out: TopicFact[] = []
  const dupes = new Set<string>()
  let used = 0
  for (const s of order) {
    const text = s.text.replace(/\s+/g, " ").trim()
    if (!text || dupes.has(text)) continue
    const fact: TopicFact = {
      id: `S${out.length + 1}`,
      sourceId: s.sourceId,
      sourceTitle: s.sourceTitle ?? "Untitled document",
      index: s.index,
      text,
      ...(opts.secretIds?.has(s.sourceId) ? { secret: true } : {}),
    }
    const n = factLine(fact).length + 1
    if (used + n > budget) {
      if (out.length >= 3) break
      continue
    }
    dupes.add(text)
    out.push(fact)
    used += n
  }
  return out
}

/** The graph as text: one `topicLine` per topic in focus, or the picked words and their neighbors. */
export function graphText(net: TextNetwork, analysis: TextNetworkAnalysis, focus: TopicFocus): string {
  if (focus.kind === "words") {
    const ids = new Set(focus.conceptIds)
    const rel = net.edges
      .filter((e) => ids.has(e.a) || ids.has(e.b))
      .slice(0, 10)
      .map((e) => `${label(analysis, e.a)}–${label(analysis, e.b)}`)
    return [`[words]: ${focus.conceptIds.map((id) => label(analysis, id)).join(", ")}`, rel.join(", ")].filter(Boolean).join("; ")
  }
  const lines = focus.topicIds
    .map((id) => analysis.topics.find((t) => t.id === id))
    .filter((t): t is Topic => !!t)
    .map((t) => `${topicLine(net, t, analysis.byId)} (${Math.round(t.influence * 100)}% of influence)`)
  return focus.kind === "gap" ? lines.join("\n\nand\n\n") : lines.join("\n")
}

/** The last few turns, oldest first. */
export function threadText(lines: readonly TopicAskLine[], keep = 6): string {
  return lines
    .slice(-keep)
    .map((l) => `${l.who === "you" ? "Person" : "Helper"}: ${l.text.length > 500 ? `${l.text.slice(0, 499)}…` : l.text}`)
    .join("\n")
}

const WHAT: Record<TopicFocusKind, string> = {
  topic: "one topic: a cluster of words that sit together in their writing",
  gap: "two topics that are each important but barely connected in their writing",
  words: "a few words they picked and the paragraphs that hold them",
  all: "every topic in their writing, as a map",
}

export function topicAskPrompt(input: {
  scope: string
  graph: string
  facts: readonly TopicFact[]
  thread: readonly TopicAskLine[]
  said: string
  kind: TopicFocusKind
}): { system: string; user: string } {
  const system = [
    `You are the Topic BIMBY, a small helper in the person's second brain. You read a text network of their own notes (${input.scope}). Now you look at ${WHAT[input.kind]}.`,
    "The graph lines give each topic as `[topic N]: its top words; word–word links; its strongest paragraph`. The numbered paragraphs below are the person's own writing.",
    "Answer from those paragraphs. Put the id of every paragraph you used in `cites` (for example S2, S7). Cite only ids that appear.",
    "If you add something from general knowledge, say so plainly: \"Not in your notes:\". Never invent what the notes say.",
    "To summarize, say what is known, then what is unclear or open. Name the topic's words.",
    "`ideas`: up to five short, concrete next thoughts, questions or actions this suggests. Each stands alone. Empty if none fit.",
    "`name`: two to four plain words that name what this topic is about. Empty for the whole map or picked words.",
    "Plain sentences. No emoji. Keep it short unless asked for more.",
    "`thought` is one or two sentences on how you found the answer.",
  ].join("\n")
  const prior = threadText(input.thread)
  const user = [
    `Graph (${input.scope}):`,
    input.graph,
    "",
    "Paragraphs:",
    input.facts.map(factLine).join("\n") || "(none)",
    prior ? `\nConversation so far:\n${prior}` : "",
    `\nPerson: ${input.said}`,
  ].join("\n")
  return { system, user }
}

/** The model's JSON, checked. Unknown ids are dropped, not fatal. */
export function checkReply(raw: unknown, facts: readonly TopicFact[]): { ok: true; value: TopicAskReply } | { ok: false; why: string } {
  if (!raw || typeof raw !== "object") return { ok: false, why: "not an object" }
  const r = raw as Record<string, unknown>
  const answer = typeof r.answer === "string" ? r.answer.trim() : ""
  if (!answer) return { ok: false, why: "empty answer" }
  const known = new Set(facts.map((f) => f.id))
  const cites = Array.isArray(r.cites)
    ? [...new Set(r.cites.filter((c): c is string => typeof c === "string").map((c) => c.trim().toUpperCase()))].filter((c) => known.has(c))
    : []
  const ideas = Array.isArray(r.ideas)
    ? r.ideas
        .filter((i): i is string => typeof i === "string")
        .map((i) => i.trim())
        .filter(Boolean)
        .slice(0, 5)
    : []
  const name = typeof r.name === "string" ? r.name.trim().slice(0, 60) : ""
  return { ok: true, value: { answer, cites, ideas, name, thought: typeof r.thought === "string" ? r.thought.trim() : "" } }
}

/** Code answer: the strongest paragraphs, read back. */
export function scriptAnswer(facts: readonly TopicFact[], focus: TopicFocus): TopicAskReply {
  if (!facts.length) return { answer: `No paragraph holds ${focus.label}.`, cites: [], ideas: [], name: "", thought: "No paragraphs to read." }
  const pick = facts.slice(0, 4)
  return {
    answer: [`The paragraphs that carry ${focus.label} most:`, ...pick.map((f) => `${f.sourceTitle}: ${f.text}`)].join("\n\n"),
    cites: pick.map((f) => f.id),
    ideas: [],
    name: "",
    thought: "The local model is off, so these are the paragraphs where the focus words carry the most weight.",
  }
}

/** Questions to start with, by what is in focus. The InfraNodus modes in plain words. */
export function starterQuestions(focus: TopicFocus): string[] {
  const l = focus.label
  switch (focus.kind) {
    case "topic":
      return [
        `Summarize what is known about ${l}.`,
        `What is still open or unclear about ${l}?`,
        `Take ${l} further: what follows from it?`,
        `What does my writing leave out about ${l}?`,
      ]
    case "gap":
      return [`How could these two topics connect?`, `Summarize each side, then what they share.`, `Write one research question that bridges them.`]
    case "words":
      return [`What do my notes say about ${l}?`, `How do I use ${l} differently across pages?`]
    case "all":
      return [`Sum up each topic in one line.`, `What is the main thread across these topics?`, `Which topic is least developed, and what would grow it?`]
  }
}
