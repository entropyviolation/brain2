/**
 * lib/rule-ladder/core.ts — The proven core, as exhaustive checks (slice R6 of `docs/RULE_LADDER_PLAN.md`)
 *
 * The plan's four laws are checked on small finite models of the real code, before any Lean:
 *
 * 1. The gate graph always ends: every decision path through every shipped flow (`flows.test` in `core.test.ts`).
 * 2. Every line gets exactly one outcome: the real `runLanes` over the real lane table, for every first lane that
 *    answers and every guard state.
 * 3. A rule suggests and never blocks a save: every rule action on every trigger, saved through the real store.
 * 4. A correction reaches every room that held the belief: every small claim world, through the Correct BIMBY's plan.
 *
 * This file holds only the enumerator. The models and the laws are in `core.test.ts`, so they run in the unit run.
 */

/** One decision made on a path: the option taken and how many there were. */
export interface Choice {
  took: number
  of: number
}

/**
 * Every path through a run that makes choices. `run` calls `choose(n)` at each decision, in run order, and gets an
 * option from 0 to n - 1. The first run takes 0 everywhere; each next run moves the last decision that has an option
 * left and takes 0 after it. So every reachable sequence of decisions is run exactly once, and a path that skips a
 * decision (a gate said no) never counts that decision's options. Throws past `cap` paths, so a model that grew too
 * large fails loudly instead of running for an hour.
 */
export async function everyPath<T>(run: (choose: (options: number) => number) => Promise<T> | T, cap = 50_000): Promise<{ choices: Choice[]; result: T }[]> {
  const out: { choices: Choice[]; result: T }[] = []
  let prefix: number[] = []
  for (;;) {
    const choices: Choice[] = []
    const choose = (of: number) => {
      if (!Number.isInteger(of) || of < 1) throw new Error(`a decision needs at least one option, got ${of}`)
      const took = choices.length < prefix.length ? prefix[choices.length]! : 0
      choices.push({ took, of })
      return took
    }
    out.push({ choices, result: await run(choose) })
    if (out.length > cap) throw new Error(`more than ${cap} paths`)
    let i = choices.length - 1
    while (i >= 0 && choices[i]!.took >= choices[i]!.of - 1) i -= 1
    if (i < 0) return out
    prefix = [...choices.slice(0, i).map((c) => c.took), choices[i]!.took + 1]
  }
}

/** Every subset of `xs`, smallest first. */
export function subsets<T>(xs: readonly T[]): T[][] {
  const out: T[][] = [[]]
  for (const x of xs) for (const s of [...out]) out.push([...s, x])
  return out.sort((a, b) => a.length - b.length)
}
