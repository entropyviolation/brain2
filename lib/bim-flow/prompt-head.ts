/**
 * lib/bim-flow/prompt-head.ts — One stable head in front of every schema prompt
 *
 * C1 of `docs/AGENT_COST_PLAN.md`. The head is the house rules that are true for every call.
 * The suffix is the lane. The cache key stays the whole prompt, so a suffix change still misses,
 * and the head is what a later server-side cache can hold.
 *
 * Off unless `BRAIN2_PROMPT_HEAD=1`. Off is today's prompt, byte for byte.
 */

/** Closed schema, no prose, local, the accept door. Stable across lanes. */
export const PROMPT_HEAD = "Closed schema. No prose. Local. The accept door writes."

export interface SplitPrompt {
  /** Empty when the switch is off. */
  head: string
  /** The lane's own system prompt. */
  suffix: string
  /** What the model is sent. The suffix alone when the switch is off. */
  system: string
}

/** The one switch. Default off, so a turn keeps today's prompt until this is set. */
export function promptHeadOn(): boolean {
  try {
    return typeof process !== "undefined" && process.env.BRAIN2_PROMPT_HEAD === "1"
  } catch {
    return false
  }
}

/**
 * Put the head in front of a lane prompt. A prompt that already starts with the head is not doubled.
 * `on` defaults to the switch, so a test can force either path.
 */
export function splitPrompt(system: string, on: boolean = promptHeadOn()): SplitPrompt {
  if (!on) return { head: "", suffix: system, system }
  const suffix = system.startsWith(PROMPT_HEAD) ? system.slice(PROMPT_HEAD.length).replace(/^\n+/, "") : system
  const joined = suffix ? `${PROMPT_HEAD}\n\n${suffix}` : PROMPT_HEAD
  return { head: PROMPT_HEAD, suffix, system: joined }
}
