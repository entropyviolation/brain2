/**
 * lib/ingest/bim-chat-models.ts — The small model calls a BIM chat turn makes beside its lanes
 *
 * Split out of `bim-chat.ts` on 2026-12-03. Each never throws and never holds the turn: no model, a slow one or a
 * throw means no. Also how a model call becomes a Trace event.
 */
import { escalate } from "@/lib/bim-flow/crew"
import { clip, type EventDraft } from "@/lib/agents/trace"
import { chatCrew } from "@/lib/bim-flow/chat-models"
import { ollamaCall, type ModelCallSeen } from "@/lib/bim-flow/ollama"
import type { Resolution } from "./line-reply"
import { LEARN_PROMPT } from "@/lib/learn-bimby/run"
import type { Learned } from "@/lib/learn-bimby/read"
import { learnFromLine } from "@/lib/coach-bimby/learn"

/**
 * The Coach BIMBY's quiet read of one line, on the main model (the 3B returned nothing for "i'm a freelance
 * illustrator and my sister dana is visiting"; the 14B kept both and nothing from moods or errands). Never throws,
 * never holds the turn.
 */
export async function learnQuietly(text: string, now: Date): Promise<void> {
  try {
    const crew = await chatCrew()
    if (!crew) return
    const model = crew.main
    await learnFromLine(text, ollamaCall(model, AbortSignal.timeout(180_000), { background: true }), model, now)
  } catch {
    /* learning is a bonus */
  }
}

/** A model call as a Trace event: `t0` is when it started, the note says why it took that long (load, prompt, answer). */
export function modelEvent(call: ModelCallSeen, actor: string, at: number): EventDraft {
  const parts = [call.task]
  if (call.cached) parts.push(call.cache ? `cached ${call.cache}` : "cached")
  if (call.loadMs) parts.push(`load ${call.loadMs}ms`)
  if (call.promptMs) parts.push(`prompt ${call.promptMs}ms`)
  if (call.evalMs) parts.push(`answer ${call.evalMs}ms`)
  if (call.tokensIn !== undefined || call.tokensOut !== undefined) parts.push(`${call.tokensIn ?? 0} in / ${call.tokensOut ?? 0} out tokens`)
  if (call.error) parts.push(call.error)
  return {
    kind: "model-reply",
    actor,
    model: call.model,
    status: call.ok ? "ok" : "error",
    t0: Math.max(0, at - call.ms),
    t1: at,
    note: parts.join(" · "),
    data: { ...(call.loadMs !== undefined ? { loadMs: call.loadMs } : {}), ...(call.promptMs !== undefined ? { promptMs: call.promptMs } : {}), ...(call.evalMs !== undefined ? { evalMs: call.evalMs } : {}), ...(call.tokensIn !== undefined ? { tokensIn: call.tokensIn } : {}), ...(call.tokensOut !== undefined ? { tokensOut: call.tokensOut } : {}), ...(call.cached ? { cached: true, ...(call.cache ? { cache: call.cache } : {}) } : {}), ...(call.system ? { system: clip(call.system, 4000) } : {}), ...(call.user ? { user: clip(call.user, 4000) } : {}), ...(call.output !== undefined ? { output: clip(call.output, 3000) } : {}) },
  }
}

/** With LLM on, the main local model reads the paste too (`LEARN_PROMPT`). Null when no model answers. */
export async function learnModelRead(text: string, topic: string): Promise<Partial<Learned> | null> {
  const crew = await chatCrew().catch(() => null)
  if (!crew) return null
  const out = await ollamaCall(crew.main)({ system: LEARN_PROMPT.system, user: `Topic: ${topic}\n\n${text.slice(0, 6000)}`, schema: LEARN_PROMPT.schema, maxTokens: 1200 })
  return out && typeof out === "object" ? (out as Partial<Learned>) : null
}

/** The Line Reply BIMBY's one model read when code is unsure: does this reply say the to-do is done, dropped, or neither? */
export async function resolveGate(reply: string, todo: string): Promise<Resolution | "neither" | null> {
  const crew = await chatCrew().catch(() => null)
  if (!crew) return null
  const prompt = {
    system: 'A to-do and a reply the user wrote about it. Say "done" if the reply says it is done or no longer needs doing because it happened, "dropped" if they no longer want or need to do it, else "neither".',
    user: `To-do: ${todo}\nReply: ${reply}`,
    schema: { type: "object", properties: { status: { type: "string", enum: ["done", "dropped", "neither"] } }, required: ["status"] },
    maxTokens: 20,
  }
  const asked = escalate<{ status?: string }>(ollamaCall(crew.main), crew.gate.length ? crew.gate : [crew.main], prompt, () => null)
  const slow = new Promise<null>((resolve) => setTimeout(() => resolve(null), 20_000))
  const got = await Promise.race([asked, slow])
  const status = got?.out?.status
  return status === "done" || status === "dropped" || status === "neither" ? status : null
}

/** One yes/no to a small model: is this line the situation a cue waits for? No model, a slow one or a throw means no. */
export async function cueGate(prompt: { system: string; user: string; schema: Record<string, unknown> }): Promise<boolean> {
  const crew = await chatCrew().catch(() => null)
  if (!crew) return false
  const asked = escalate<{ fits?: boolean }>(ollamaCall(crew.main), crew.gate.length ? crew.gate : [crew.main], { ...prompt, maxTokens: 20 }, () => null)
  const slow = new Promise<null>((resolve) => setTimeout(() => resolve(null), 20_000))
  const got = await Promise.race([asked, slow])
  return got?.out?.fits === true
}
