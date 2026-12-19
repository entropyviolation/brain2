/**
 * lib/docschat/ask.ts — One grounded answer over retrieved passages
 *
 * Uses the same crew as BIM chat, on the prose model when one is installed.
 * No model means the room says so and keeps the question in the log. A reply
 * that is not the asked shape is refused, the same as an empty one.
 */
import { chatCrew } from "@/lib/bim-flow/chat-models"
import { ollamaCall } from "@/lib/bim-flow/ollama"
import { buildAnswerRequest, parseAnswer, type Passage } from "@/lib/docschat/prompts"
import type { DocsAnswer } from "@/lib/docschat/types"

export class DocsOffline extends Error {
  constructor() {
    super("no model to answer")
    this.name = "DocsOffline"
  }
}

export async function docsAsk(
  question: string,
  history: ReadonlyArray<{ role: "user" | "assistant"; text: string }>,
  passages: readonly Passage[],
  signal?: AbortSignal,
): Promise<DocsAnswer> {
  const crew = await chatCrew()
  const model = crew?.prose[0] || crew?.main
  if (!model) throw new DocsOffline()
  const request = buildAnswerRequest(question, history, passages)
  const call = ollamaCall(model, signal)
  const raw = await call({
    model,
    system: request.system,
    user: request.user,
    schema: request.schema,
    maxTokens: request.maxTokens,
    temperature: request.temperature,
  })
  const parsed = parseAnswer(raw)
  if (!parsed) throw new DocsOffline()
  return parsed
}
