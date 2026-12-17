/**
 * lib/agents/bench-variants.ts — Ready-made ways to answer a BIMBY's "pick one tool" question
 *
 * Every BIMBY with a closed tool list asks the same thing: which tool does this line mean? These variants answer
 * it differently so `bench.ts` can score them on the same cases: a free code baseline (the floor any model has to
 * beat), one small model, one resident voter that climbs once when the margin is thin, and a swarm of voters
 * with an option to decline when the vote splits. A new idea from `docs/BIMBY_IDEAS.md` joins by returning
 * another `Variant`. Nothing here writes. Chat does not call the swarm (`docs/AGENT_COST_PLAN.md` C4).
 */

import type { ModelCall } from "@/lib/bim-flow/ollama"
import { escalate } from "@/lib/bim-flow/crew"
import { rankingSchema, runSwarm, type SwarmVoter } from "@/lib/swarm-vote/run"
import { cleanBallot, survivors, tally, type TallyOptions } from "@/lib/swarm-vote/tally"
import type { Answer, Variant } from "./bench"

export interface ClosedList {
  actions: readonly string[]
  /** One sentence per action, in the same order, for the baseline and for prompts. */
  does: readonly string[]
  system: string
}

const STOP = new Set("a an and are as at be by for from i in is it its of on or that the this to with all my me do does into than then them they".split(/\s+/))
const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w))
const stem = (w: string) => w.replace(/(ing|es|s|ed)$/, "")

/** Words in common between the line and each action's name and sentence. No model. Declines on no overlap or a tie. */
export function keywordBaseline(list: ClosedList): Variant {
  const bags = list.actions.map((a, i) => new Set([...words(a), ...words(list.does[i] ?? "")].map(stem)))
  return {
    id: "code-keywords",
    label: "Code keywords",
    about: "Word overlap with each tool's sentence. Free. The floor a model must beat.",
    run: async (input) => {
      const w = words(input).map(stem)
      const scores = bags.map((b) => w.filter((x) => b.has(x)).length)
      const best = Math.max(0, ...scores)
      if (!best) return { pick: null, note: "no word in common" }
      const tied = scores.filter((s) => s === best).length
      if (tied > 1) return { pick: null, note: `${tied}-way tie` }
      return { pick: list.actions[scores.indexOf(best)]!, confidence: best / Math.max(1, w.length) }
    },
  }
}

/** The best-agreeing pick of one or many voters. With `declineOnSplit`, a `split` or `empty` tally is a decline. */
export function swarmVariant(id: string, label: string, list: ClosedList, voters: SwarmVoter[], opts: { declineOnSplit?: boolean; timeoutMs?: number; maxTokens?: number; stopEarly?: boolean; about?: string } = {}): Variant {
  return {
    id,
    label,
    about: opts.about ?? `${voters.length} voter${voters.length === 1 ? "" : "s"}, Borda merged${opts.declineOnSplit ? ", declines on a split" : ""}.`,
    run: async (input): Promise<Answer> => {
      const r = await runSwarm(voters, { actions: list.actions, system: list.system, line: input, timeoutMs: opts.timeoutMs, maxTokens: opts.maxTokens, stopEarly: opts.stopEarly })
      const top = r.tally.standings[0]
      const note = `${r.tally.verdict} · agree ${Math.round(r.tally.agreement * 100)}% · ${r.tally.voters}/${voters.length} answered`
      if (!top || r.tally.verdict === "empty") return { pick: null, note }
      if (opts.declineOnSplit && r.tally.verdict !== "clear") return { pick: null, confidence: r.tally.agreement, note }
      return { pick: top.action, confidence: r.tally.agreement, note }
    },
  }
}

/** One model, one ballot. The control for "does the swarm add anything?". */
export function singleModelVariant(model: string, call: ModelCall, list: ClosedList, family = model.split(/[:/-]/)[0] ?? model, opts: { id?: string; label?: string; temperature?: number; timeoutMs?: number; maxTokens?: number } = {}): Variant {
  return swarmVariant(opts.id ?? `one:${model}`, opts.label ?? `One ${model}`, list, [{ voter: { id: `${model}#1`, family }, call, model, temperature: opts.temperature }], { about: "One small model, one ranking.", timeoutMs: opts.timeoutMs, maxTokens: opts.maxTokens })
}

/** One model on a closed-list ranking. A second model is the climb, and only when its name differs. */
export interface ClimbVoter {
  model: string
  call: ModelCall
  family?: string
}

/**
 * The production shape for a closed list (`docs/AGENT_COST_PLAN.md` C4). One voter. When the existing tally
 * would not call that ballot clear, one climb through `escalate`, then keys. Two model calls is the cap.
 * Keys are the surviving action names: a reword would be a third call. `earlyStop` stays on `runSwarm`.
 * The voter carries no weight. Chat does not call this.
 */
export function oneThenClimb(list: ClosedList, resident: ClimbVoter, climb: ClimbVoter | null = null, opts: { id?: string; label?: string; temperature?: number; timeoutMs?: number; maxTokens?: number; clearAgreement?: number; clearMargin?: number } = {}): Variant {
  const ladder = [resident.model]
  if (climb && climb.model !== resident.model) ladder.push(climb.model)
  const tallyOpts: TallyOptions = { clearAgreement: opts.clearAgreement, clearMargin: opts.clearMargin }
  return {
    id: opts.id ?? "one-then-climb",
    label: opts.label ?? "One, then climb",
    about: "One resident voter. A thin margin climbs once, then keys. At most two calls.",
    run: async (input): Promise<Answer> => {
      let calls = 0
      const ask: ModelCall = (req) => {
        calls += 1
        if (calls > 2) return Promise.reject(new Error("two model calls is the cap"))
        const who = climb && req.model === climb.model && climb.model !== resident.model ? climb.call : resident.call
        return bounded(who, opts.timeoutMs)(req)
      }
      const { out, hops } = await escalate(ask, ladder, {
        system: list.system,
        user: input,
        schema: rankingSchema(list.actions),
        maxTokens: opts.maxTokens ?? 400,
        temperature: opts.temperature,
      }, (raw) => {
        const read = ballotOf(resident, raw, list.actions, tallyOpts)
        return read.t.verdict === "clear" ? null : read.t.verdict === "empty" ? "empty" : "thin margin"
      })
      const read = ballotOf(resident, out, list.actions, tallyOpts)
      const top = read.t.standings[0]
      const climbed = hops.length > 1
      const keys = read.t.verdict === "clear" ? [] : survivors(read.t).slice(0, 4)
      const note = [
        read.t.verdict,
        `margin ${Math.round(read.t.margin * 100)}%`,
        `${hops.length} call${hops.length === 1 ? "" : "s"}`,
        climbed ? "climbed" : null,
        keys.length ? `keys ${keys.join(", ")}` : read.t.verdict === "clear" ? null : "ask",
      ].filter(Boolean).join(" · ")
      if (!top || read.t.verdict !== "clear") return { pick: null, confidence: read.t.agreement, note }
      return { pick: top.action, confidence: read.t.agreement, note }
    },
  }
}

function ballotOf(voter: ClimbVoter, raw: unknown, actions: readonly string[], opts: TallyOptions) {
  const ranking = cleanBallot((raw as { ranking?: unknown } | null)?.ranking, actions)
  const t = tally([{ voter: { id: voter.model, family: voter.family ?? "resident" }, ranking, ms: 0 }], opts)
  return { ranking, t }
}

function bounded(call: ModelCall, timeoutMs: number | undefined): ModelCall {
  if (!timeoutMs) return call
  return (req) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), timeoutMs)
    call(req).then(
      (v) => { clearTimeout(timer); resolve(v) },
      (e) => { clearTimeout(timer); reject(e) },
    )
  })
}
