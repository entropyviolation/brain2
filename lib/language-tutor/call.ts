/**
 * lib/language-tutor/call.ts — One structured question to the tutor model
 *
 * Uses the same crew as BIM chat. No model means the room says so and keeps
 * the sentences the learner already wrote. A reply that is not the asked
 * shape is refused, the same as an empty one.
 */

import { chatCrew } from "@/lib/bim-flow/chat-models"
import { ollamaCall } from "@/lib/bim-flow/ollama"
import type { TutorRequest } from "@/lib/language-tutor/prompts"

export class TutorOffline extends Error {
  constructor() {
    super("tutor offline")
    this.name = "TutorOffline"
  }
}

export async function tutorAsk<T>(
  request: TutorRequest,
  parse: (value: unknown) => T | null,
  signal?: AbortSignal,
): Promise<T> {
  const crew = await chatCrew()
  const model = crew?.prose[0] || crew?.main
  if (!model) throw new TutorOffline()
  const call = ollamaCall(model, signal)
  const raw = await call({
    model,
    system: request.system,
    user: request.user,
    schema: request.schema,
    maxTokens: request.maxTokens,
    temperature: request.temperature,
  })
  const parsed = parse(raw)
  if (!parsed) throw new TutorOffline()
  return parsed
}
