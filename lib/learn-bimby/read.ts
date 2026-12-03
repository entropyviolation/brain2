/**
 * lib/learn-bimby/read.ts — What a pasted "what I learned" says, read in code (pure)
 *
 * A paste is usually Google's AI summary, or the parts of a page you kept. Code reads:
 *   topic     the searched words made a title ("what is a heat pump?" → "Heat pump")
 *   summary   the first one or two sentences
 *   concepts  named ideas with a short gist, from "**Term**: …", "Term: …" / "Term — …" bullets and headings,
 *             and "Term is a …" sentences
 *   facts     whole declarative sentences, kept as notes
 * Page chrome a copy drags along ("AI Overview", "Show more", "[1]", "AI responses may include mistakes") is cut
 * first. With LLM on, `run.ts` asks a local model for the same shape and merges the two.
 */

export interface Concept {
  name: string
  gist: string
}

export interface Learned {
  topic: string
  summary: string
  concepts: Concept[]
  facts: string[]
}

export const MAX_CONCEPTS = 12
export const MAX_FACTS = 16

const CHROME = [
  /^ai overview$/i,
  /^ai mode$/i,
  /^(show|see) (more|less|all)$/i,
  /^learn more$/i,
  /^ai responses may include mistakes/i,
  /^(thank you|your feedback helps google)/i,
  /^(dive deeper|ask anything|people also ask|sources?|related)$/i,
  /^\+\d+$/,
]

/** Words that head a section but name no idea of their own. */
const GENERIC = new Set(
  (
    "summary overview conclusion introduction background benefits advantages disadvantages pros cons examples example uses use " +
    "types history notes note important key points key takeaways takeaways tips steps how it works why it matters definition " +
    "in short in summary bottom line result results answer step considerations factors features"
  ).split(" "),
)
const GENERIC_PHRASES = new Set(["how it works", "why it matters", "key points", "key takeaways", "in short", "in summary", "bottom line"])

const PRONOUN_START = /^(it|this|that|they|these|those|there|here|you|i|we|he|she|some|many|most|each|both|all|one|if|when|while|because|however|also|for|in|on|at|as)\b/i

const QUESTION_LEAD =
  /^(?:(?:can|could|would)\s+(?:you|u)\s+(?:tell me|explain)\s+|(?:tell me|explain)\s+)?(?:what|who|how|why|when|where|which)(?:['’]s|\s+(?:is|are|was|were|do|does|did|to|can|should))?\s+(?:a|an|the)?\s*/i

/** The searched words as a title. */
export function topicOf(query: string): string {
  let t = query.replace(/\s+/g, " ").trim().replace(/[?!.\s]+$/, "")
  const stripped = t.replace(QUESTION_LEAD, "").replace(/^(?:a|an|the)\s+/i, "").trim()
  if (stripped.length >= 3) t = stripped
  t = t.slice(0, 80)
  return t.replace(/^\p{Ll}/u, (c) => c.toUpperCase())
}

/** The paste with page chrome and citation marks cut, one idea per line. */
export function cleanPaste(text: string): string[] {
  return text
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.replace(/\[\d+(?:[,\s]*\d+)*\]/g, "").replace(/\s+/g, " ").trim())
    .filter((l) => l && !CHROME.some((r) => r.test(l)))
}

const BULLET = /^(?:[-•*▪◦·]|\d+[.)])\s+/

function tidyName(raw: string): string {
  return raw
    .replace(/\*\*|__|`/g, "")
    .replace(/^#+\s*/, "")
    .replace(/[:\-–—\s]+$/, "")
    .trim()
}

/** A name worth an item: one to six words, not a pronoun or a section word. */
export function goodName(name: string, topic = ""): boolean {
  const n = name.trim()
  const words = n.split(/\s+/)
  if (!n || words.length > 6 || n.length > 60 || n.length < 2) return false
  if (PRONOUN_START.test(n)) return false
  const low = n.toLowerCase()
  if (GENERIC.has(low) || GENERIC_PHRASES.has(low)) return false
  if (topic && low === topic.toLowerCase()) return false
  if (/[.?!]$/.test(n) || /^\d+$/.test(n)) return false
  return true
}

function sentencesOf(line: string): string[] {
  return line
    .replace(BULLET, "")
    .replace(/\*\*|__|`/g, "")
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/)
    .map((s) => s.trim())
    .filter(Boolean)
}

const firstSentence = (text: string) => sentencesOf(text)[0] ?? text

function addConcept(out: Concept[], name: string, gist: string, topic: string): void {
  const n = tidyName(name)
  if (!goodName(n, topic)) return
  if (out.some((c) => c.name.toLowerCase() === n.toLowerCase())) return
  out.push({ name: n, gist: firstSentence(gist.replace(/\*\*|__|`/g, "").trim()).slice(0, 280) })
}

/** Read a paste. `query` is what was searched; it names the topic. */
export function readLearned(text: string, query: string): Learned {
  const topic = topicOf(query || firstSentence(text).slice(0, 60))
  const lines = cleanPaste(text)
  const concepts: Concept[] = []
  const facts: string[] = []

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const body = line.replace(BULLET, "")
    // "**Term**: gist" or "**Term** gist"
    const bold = /^\*\*(.+?)\*\*\s*[:\-–—]?\s*(.*)$/.exec(body)
    if (bold) {
      addConcept(concepts, bold[1]!, bold[2] || lines[i + 1] || "", topic)
    } else {
      // "Term: gist" / "Term — gist" (a bullet or a short label)
      const label = /^([^:–—]{2,60}?)\s*(?::|\s[–—-]\s)\s*(.{8,})$/.exec(body)
      if (label && label[1]!.split(/\s+/).length <= 6) addConcept(concepts, label[1]!, label[2]!, topic)
      // "## Heading" or a short title line followed by its text
      else if ((/^#+\s/.test(line) || (body.length <= 50 && !/[.!?,;:]$/.test(body) && body.split(/\s+/).length <= 6)) && lines[i + 1]) {
        addConcept(concepts, body, lines[i + 1]!, topic)
        continue
      }
    }
    for (const s of sentencesOf(line)) {
      // "A heat pump is a device that …"
      const def = /^(?:[Aa]n?\s+|[Tt]he\s+)?([A-Z][\w'’\-]*(?:\s+[\w'’\-]+){0,4}?)\s+(?:is|are|refers to|means)\s+(?:an?|the|one|when|how|what)\b/.exec(s)
      if (def) addConcept(concepts, def[1]!, s, topic)
      const plain = s.replace(/\s+/g, " ")
      if (plain.length >= 30 && plain.length <= 320 && !/\?$/.test(plain) && /[.!]$/.test(plain) && !facts.includes(plain)) facts.push(plain)
    }
  }

  const summary = facts.slice(0, 2).join(" ").slice(0, 400) || lines.slice(0, 2).join(" ").slice(0, 400)
  return { topic, summary, concepts: concepts.slice(0, MAX_CONCEPTS), facts: facts.slice(0, MAX_FACTS) }
}

/** Two reads made one: the model's ideas first, then any the code found that the model did not name. */
export function mergeLearned(code: Learned, model: Partial<Learned> | null): Learned {
  if (!model) return code
  const concepts: Concept[] = []
  for (const c of [...(model.concepts ?? []), ...code.concepts]) {
    if (!c || typeof c.name !== "string") continue
    addConcept(concepts, c.name, typeof c.gist === "string" ? c.gist : "", code.topic)
  }
  const facts: string[] = []
  for (const f of [...(model.facts ?? []), ...code.facts]) {
    const s = typeof f === "string" ? f.replace(/\s+/g, " ").trim() : ""
    if (s.length >= 12 && !facts.some((x) => x.toLowerCase() === s.toLowerCase())) facts.push(s)
  }
  return {
    topic: code.topic,
    summary: (typeof model.summary === "string" && model.summary.trim()) || code.summary,
    concepts: concepts.slice(0, MAX_CONCEPTS),
    facts: facts.slice(0, MAX_FACTS),
  }
}

/** "learned: …" or "learned about heat pumps: …" typed or pasted with no Google key. */
export function parseLearnedLine(text: string): { query: string; body: string } | null {
  const m = /^\s*(?:i\s+)?learned(?:\s+about\s+([^:\n]{2,80}))?\s*:\s*([\s\S]{20,})$/i.exec(text)
  if (!m) return null
  const body = m[2]!.trim()
  return { query: (m[1] ?? "").trim() || firstSentence(body).slice(0, 60), body }
}
