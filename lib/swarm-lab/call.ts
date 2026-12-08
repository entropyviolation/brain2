/**
 * lib/swarm-lab/call.ts — Ask one voter for one line, and run a whole plan with a few calls in flight
 *
 * A raw `/api/chat` call, not `ollamaCall`: an experiment needs every call fresh (no cache), the `done_reason`
 * (to see the token cap cut an answer), and no archive line per call (a plan can be thousands of calls).
 * Secret spans are cut the same way as `ollamaCall`. Works in the browser and in Node.
 */

import { stripSecretSpans } from "@/lib/secrets"
import { rankingSchema } from "@/lib/swarm-vote/run"
import { cleanBallot } from "@/lib/swarm-vote/tally"
import { jobsOf, type Job } from "./plan"
import type { SwarmPlan, SwarmSample } from "./types"

export interface Endpoint {
  base: string
  headers?: Record<string, string>
}

export async function askVoter(ep: Endpoint, job: Job, numCtx: number, signal?: AbortSignal): Promise<SwarmSample> {
  const c = job.point.cases[job.caseIndex]!
  const actions = job.point.actions.map((a) => a.name)
  const base: SwarmSample = {
    model: job.group.model,
    point: job.point.id,
    line: c.line,
    expected: c.expected,
    ...(c.also?.length ? { also: c.also } : {}),
    temperature: job.temperature,
    maxTokens: job.group.maxTokens,
    variant: String(job.group.variant),
    copy: job.copy,
    ranking: [],
    ms: 0,
  }
  const t0 = Date.now()
  try {
    const res = await fetch(`${ep.base}/api/chat`, {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json", ...ep.headers },
      body: JSON.stringify({
        model: job.group.model,
        stream: false,
        format: rankingSchema(actions, job.point.maxPicks),
        think: false,
        options: { temperature: job.temperature, num_ctx: numCtx, num_predict: job.group.maxTokens },
        messages: [
          { role: "system", content: stripSecretSpans(job.system) },
          { role: "user", content: stripSecretSpans(c.line) },
        ],
      }),
    })
    const ms = Date.now() - t0
    if (!res.ok) {
      // Keep the daemon's own reason (e.g. a schema it cannot build) so a 400 can be told from a bad request.
      const why = (await res.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 160)
      return { ...base, ms, error: why ? `HTTP ${res.status}: ${why}` : `HTTP ${res.status}` }
    }
    const b = (await res.json()) as { message?: { content?: string }; done_reason?: string; eval_count?: number }
    const content = b.message?.content?.trim() ?? ""
    const out = { ...base, ms, done: b.done_reason, tokensOut: b.eval_count, ...(content ? { raw: content.slice(0, 800) } : {}) }
    try {
      return { ...out, ranking: cleanBallot((JSON.parse(content) as { ranking?: unknown }).ranking, actions) }
    } catch {
      return { ...out, error: content ? (b.done_reason === "length" ? "cut off by the token cap" : "bad JSON") : "empty" }
    }
  } catch (e) {
    if (signal?.aborted) throw e
    return { ...base, ms: Date.now() - t0, error: e instanceof Error ? e.message.slice(0, 160) : String(e) }
  }
}

export async function runPlan(
  plan: SwarmPlan,
  ep: Endpoint,
  opts: { onSample?: (s: SwarmSample, done: number, total: number) => void; signal?: AbortSignal } = {},
): Promise<SwarmSample[]> {
  const jobs = jobsOf(plan)
  const out: SwarmSample[] = []
  let next = 0
  const worker = async () => {
    while (next < jobs.length && !opts.signal?.aborted) {
      const job = jobs[next++]!
      try {
        const s = await askVoter(ep, job, plan.numCtx, opts.signal)
        out.push(s)
        opts.onSample?.(s, out.length, jobs.length)
      } catch {
        return
      }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, plan.concurrency) }, worker))
  return out
}
