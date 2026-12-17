/**
 * lib/bim-flow/crew.ts — Which local model does which job
 *
 * A role is a kind of step, not a model. Schema roles share one resident
 * (`qwen3.5:4b`). A step moves up a ladder only when the answer is unsure,
 * off its options, or fails its schema (`escalate`). With the resident
 * installed those ladders have one rung, so a turn does not swap weights.
 * Code still does the counting; the models only route, pick, pull, and phrase.
 * Plan: `docs/archive/BIM_CHAT_SWITCHBOARD_PLAN.md` §4.
 */

import type { ModelCall } from "./ollama"
import type { ModelPlan } from "./types"

/** The one local model chat keeps loaded. Qwen 3.5 thinks unless the call sends `think: false` (`askOllama`). */
export const RESIDENT_MODEL = "qwen3.5:4b"

export type CrewRole = "route" | "gate" | "pick" | "extract" | "prose" | "check" | "critic"

/**
 * Stock prose. Not a schema model. Chat leaves it unloaded while the resident is installed
 * (`residentCrew` in `chat-models.ts`): loading it pushes the resident out, and the next turn pays the reload.
 * It runs only when it is the only model on the machine.
 */
export const PROSE_MODEL = "qwen3:30b-a3b"

/**
 * One rung. The stock prose model is not on a ladder: loading it pushes the resident out.
 * It is still the model a machine uses when the resident is not installed (`crewFor`).
 */
export const CREW_LADDERS: Record<CrewRole, string[]> = {
  route: [RESIDENT_MODEL],
  gate: [RESIDENT_MODEL],
  pick: [RESIDENT_MODEL],
  extract: [RESIDENT_MODEL],
  prose: [RESIDENT_MODEL],
  check: [RESIDENT_MODEL],
  /** The second look (`lib/critic-bimby/`). Same model as the step it checks, so a turn does not swap. */
  critic: [RESIDENT_MODEL],
}

export type Crew = Record<CrewRole, string[]> & { main: string }

/**
 * The ladders cut to what is installed. When the resident is installed it is `main`,
 * even if a lab last saved a bigger model: that save is what used to evict it.
 * A role whose named models are all missing uses that one model, so a machine
 * without the resident still answers. It does not grow a second rung.
 */
export function crewFor(installed: string[], main?: string): Crew | null {
  if (!installed.length) return null
  const has = new Set(installed)
  const named = (role: CrewRole) => CREW_LADDERS[role].filter((m) => has.has(m))
  const chosen =
    (has.has(RESIDENT_MODEL) ? RESIDENT_MODEL : undefined) ??
    (main && has.has(main) ? main : undefined) ??
    named("prose")[0] ??
    installed.find((m) => !/embed/i.test(m)) ??
    installed[0]!
  const orChosen = (role: CrewRole) => {
    const names = named(role)
    return names.length ? names : [chosen]
  }
  return {
    route: orChosen("route"),
    gate: orChosen("gate"),
    pick: orChosen("pick"),
    extract: orChosen("extract"),
    prose: orChosen("prose"),
    check: orChosen("check"),
    critic: orChosen("critic"),
    main: chosen,
  }
}

/** The flow engine's two tiers, from the crew. Extract and the rest stay on `main`. */
export function crewModelPlan(crew: Crew): ModelPlan {
  return { gates: crew.gate[0], prose: crew.prose[0] }
}

export interface Hop {
  model: string
  ms: number
  /** Why the next rung was asked, when it was. */
  why?: string
}

/**
 * Ask each rung in turn until `accept` says the answer is good. `accept`
 * returns null to keep the answer, or a short reason to climb. A throw (bad
 * JSON, daemon error) climbs too. The last rung's answer is kept either way.
 */
export async function escalate<T>(
  call: ModelCall,
  ladder: string[],
  req: Omit<Parameters<ModelCall>[0], "model">,
  accept: (out: T) => string | null,
): Promise<{ out: T | null; hops: Hop[] }> {
  const hops: Hop[] = []
  let last: T | null = null
  for (const [i, model] of ladder.entries()) {
    const t0 = Date.now()
    try {
      const out = (await call({ ...req, model })) as T
      last = out
      const why = i < ladder.length - 1 ? accept(out) : null
      hops.push({ model, ms: Date.now() - t0, ...(why ? { why } : {}) })
      if (!why) return { out, hops }
    } catch (error) {
      hops.push({ model, ms: Date.now() - t0, why: error instanceof Error ? error.message : String(error) })
    }
  }
  return { out: last, hops }
}
