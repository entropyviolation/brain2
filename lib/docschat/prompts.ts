/**
 * lib/docschat/prompts.ts — What the model is asked, and how the reply is read
 *
 * The model answers one question from a fixed set of passages, and cites the
 * passages it used. The schema always asks for citations, so an answer without
 * them is refused rather than shown as an ungrounded claim. A reply that is not
 * the asked shape is dropped, the same as an empty one.
 */

export interface Passage {
  /** 1-based number shown to the model, so `citations` refers to it. */
  index: number
  chunkId: string
  page: number
  heading: string
  text: string
}

export interface AnswerRequest {
  system: string
  user: string
  schema: Record<string, unknown>
  maxTokens: number
  temperature: number
}

export function buildAnswerRequest(
  question: string,
  history: ReadonlyArray<{ role: "user" | "assistant"; text: string }>,
  passages: readonly Passage[],
): AnswerRequest {
  const turns = history
    .slice(-6)
    .map((turn) => `${turn.role === "user" ? "Question" : "Answer"}: ${turn.text.trim()}`)
    .join("\n")
  const source = passages
    .map((p) => `[${p.index}] p.${p.page}${p.heading ? ` — ${p.heading}` : ""}\n${p.text.trim()}`)
    .join("\n\n")
  return {
    system: [
      "You answer questions about one document using only the passages you are shown.",
      "Base every claim on a passage. In the answer, cite the passage numbers that support each point with [n], like [1] or [2][4].",
      "If the passages do not contain the answer, say so plainly and do not invent one.",
      "citations is the list of the passage numbers you actually used, in the order you used them, with no repeats.",
      "No emojis.",
    ].join(" "),
    user: `${turns ? `${turns}\n\n` : ""}Question: ${question.trim()}\n\nPassages:\n${source}`,
    schema: {
      type: "object",
      properties: {
        answer: { type: "string" },
        citations: { type: "array", items: { type: "integer" } },
      },
      required: ["answer", "citations"],
    },
    maxTokens: 1400,
    temperature: 0.2,
  }
}

export function parseAnswer(value: unknown): { answer: string; citations: number[] } | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  const answer = typeof record.answer === "string" ? record.answer.trim() : ""
  if (!answer) return null
  const citations = Array.isArray(record.citations)
    ? record.citations.filter((n): n is number => typeof n === "number" && Number.isInteger(n) && n >= 1)
    : []
  return { answer, citations: [...new Set(citations)] }
}
