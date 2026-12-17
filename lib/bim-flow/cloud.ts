/**
 * lib/bim-flow/cloud.ts — When BIM may ask a big free cloud model, and how
 *
 * A cloud model is named `provider/id` (`groq/…`, `cerebras/…`, `openrouter/…`) and goes on a crew ladder like
 * any Ollama name. `ollamaCall` sends it to the Mac's `/api/cloud-llm/chat` (`lib/bim-flow/cloud-llm.mjs`), which
 * holds the keys. Off by default: a free tier may log or train on what it reads.
 *
 * The BIG setting (BIM's side panel) says when one is asked:
 * - `off`: never.
 * - `ask`: only when you ask, with `big:` in front of a line, or "ask a big model" under a reply you marked down.
 * - `unsure`: also when the last local rung of a ladder is still unsure (`escalate` climbs to it).
 * - `always`: every chat step that thinks (pick, extract, prose, check, critic) runs on it first.
 *
 * Route and gate stay local: they are quick yes/no reads, and the resident (`qwen3.5:4b`) does them.
 * Background jobs (Day Log, learning) never call a cloud model: free quotas are for the line you are waiting on.
 */

import { create } from "zustand"
import { createJSONStorage, persist } from "zustand/middleware"
import type { Crew, CrewRole } from "./crew"

export type CloudMode = "off" | "ask" | "unsure" | "always"
export const CLOUD_MODES: CloudMode[] = ["off", "ask", "unsure", "always"]

export const CLOUD_MODE_HINT: Record<CloudMode, string> = {
  off: "Local models only",
  ask: "A big cloud model only when you write big: or ask after a thumbs down",
  unsure: "Also when the local models stay unsure",
  always: "Every thinking step asks the big model first",
}

/** One pick per provider until the Mac lists live ids. */
export const CLOUD_FALLBACK_MODELS = ["groq/openai/gpt-oss-120b", "cerebras/gpt-oss-120b", "openrouter/nvidia/nemotron-3-ultra-550b-a55b:free"]

interface CloudState {
  mode: CloudMode
  model: string
  setMode: (mode: CloudMode) => void
  setModel: (model: string) => void
}

export const useCloudModels = create<CloudState>()(
  persist((set) => ({ mode: "off", model: CLOUD_FALLBACK_MODELS[0]!, setMode: (mode) => set({ mode }), setModel: (model) => set({ model }) }), {
    name: "bim-cloud-models",
    storage: createJSONStorage(() => localStorage),
  }),
)

export const isCloudModel = (name: string | undefined): boolean => /^(groq|cerebras|openrouter)\//.test(name ?? "")

/** True when a big model is set and BIG is not off. */
export function cloudReady(state: Pick<CloudState, "mode" | "model"> = useCloudModels.getState()): boolean {
  return state.mode !== "off" && isCloudModel(state.model)
}

// ---------------------------------------------------------------- one turn asks big

let boosted = 0

/** True while a turn you asked to go big runs (`withBigModel`). */
export const bigTurn = (): boolean => boosted > 0

/** Run one chat turn with the big model first on every thinking step. */
export async function withBigModel<T>(run: () => Promise<T>): Promise<T> {
  boosted++
  try {
    return await run()
  } finally {
    boosted--
  }
}

const BIG_PREFIX = /^\s*(?:big|cloud)\s*:\s*/i

/** `big: what should I cook` → `what should I cook`. Null when the line has no such prefix. */
export function readBigAsk(text: string): { body: string } | null {
  const m = BIG_PREFIX.exec(text)
  return m ? { body: text.slice(m[0].length).trim() } : null
}

/** The choice put under a reply you marked down: send your line again on the big model. */
export const BIG_RETRY_LABEL = "ask a big model"
export const bigRetryText = (yours: string): string => `big: ${(readBigAsk(yours)?.body ?? yours).trim()}`

// ---------------------------------------------------------------- the crew with a cloud rung

const THINKING: CrewRole[] = ["pick", "extract", "prose", "check", "critic"]
const ALL: CrewRole[] = ["route", "gate", ...THINKING]

/**
 * The crew this turn runs with. `always` or a big turn: thinking steps run on the cloud model alone, and it is
 * `main`. `unsure`: it is the last rung of each thinking ladder. With no local models, a big turn still runs on
 * the cloud model for every step.
 */
export function withCloudRung(crew: Crew | null, state: Pick<CloudState, "mode" | "model"> = useCloudModels.getState(), big = bigTurn()): Crew | null {
  if (!cloudReady(state)) return crew
  const model = state.model
  const first = big || state.mode === "always"
  if (!crew) return first ? cloudOnlyCrew(model) : null
  if (!first && state.mode !== "unsure") return crew
  const out: Crew = { ...crew }
  for (const role of THINKING) out[role] = first ? [model] : [...crew[role].filter((m) => m !== model), model]
  if (first) out.main = model
  return out
}

/** Every step on one cloud model: a big turn with no local models, or the iPhone with the Mac off (`phone-cloud.ts`). */
export function cloudOnlyCrew(model: string): Crew {
  return { ...(Object.fromEntries(ALL.map((r) => [r, [model]])) as Record<CrewRole, string[]>), main: model }
}

// ---------------------------------------------------------------- the call

/**
 * One structured call to a cloud model through the Mac. `hub` is where the Mac's API is (`""` on the Mac itself),
 * `headers` the hub token on the phone.
 */
export async function askCloud(
  req: { model: string; system: string; user: string; schema: Record<string, unknown>; maxTokens: number; temperature: number },
  where: { hub: string; headers?: Record<string, string> },
  signal?: AbortSignal,
): Promise<unknown> {
  const timeout = AbortSignal.timeout(90_000)
  const res = await fetch(`${where.hub}/api/cloud-llm/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...where.headers },
    body: JSON.stringify(req),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  })
  const body = (await res.json().catch(() => ({}))) as { ok?: boolean; parsed?: unknown; error?: string }
  if (!res.ok || !body.ok) throw new Error(body.error ?? `cloud ${res.status}`)
  return body.parsed
}

/** The keyed providers' chat models, from the Mac. Empty when the Mac does not answer. */
export async function listCloudChatModels(where: { hub: string; headers?: Record<string, string> } = { hub: "" }): Promise<{ providers: string[]; models: string[] }> {
  try {
    const res = await fetch(`${where.hub}/api/cloud-llm/models`, { headers: where.headers, signal: AbortSignal.timeout(15_000) })
    const body = (await res.json()) as { providers?: string[]; models?: { name: string }[] }
    return { providers: body.providers ?? [], models: (body.models ?? []).map((m) => m.name) }
  } catch {
    return { providers: [], models: [] }
  }
}
