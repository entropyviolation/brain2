/**
 * lib/test-runs/sources.ts — Turn each lab's finished test into a TestRun (pure)
 *
 * One builder per browser source: the Agent bench scorecard, a swarm vote on one line, a swarm bench, the Critic
 * gold bench, an Idea swarm score. The older disk records (BIM scorecards, BIM flow bench results, Traces, model
 * evals) are mapped on read by `scripts/test-runs-api.mjs`; vitest files by `tests/test-run-reporter.ts`.
 */

import type { Row, Scorecard } from "@/lib/agents/bench"
import type { Recorded, SweepRow } from "@/lib/swarm-vote/bench"
import type { SwarmDataset } from "@/lib/swarm-lab/types"
import type { Ballot, Tally } from "@/lib/swarm-vote/types"
import { cut } from "./ops"
import type { CaseStatus, TestCase, TestNeuron, TestRun } from "./types"

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "x"
const uniq = (xs: (string | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))]

/** `model#2` → `model`. */
export const modelOfVoter = (id: string) => id.replace(/#\d+$/, "")

// ── Agent bench ──────────────────────────────────────────────────────────────

function benchStatus(r: Row): CaseStatus {
  if (r.error) return "error"
  if (r.pass) return "pass"
  if (r.pick === null) return "decline"
  return "fail"
}

/** One Agent bench scorecard. `question` names the closed list asked (today the Lists BIMBY's tool). */
export function fromAgentScorecard(card: Scorecard, opts: { agent: string; question: string; models?: string[] }): TestRun {
  const models = opts.models ?? []
  return {
    v: 1,
    id: `agent-bench-${slug(card.variantId)}-${card.at}`,
    source: "agent-bench",
    set: `agent-bench:${opts.agent}:${slug(card.variantId)}`,
    title: `${opts.question} · ${card.label}`,
    agent: opts.agent,
    variant: card.label,
    at: card.at,
    ms: card.totalMs,
    models,
    tags: uniq(card.rows.flatMap((r) => r.tags)),
    origin: "lab",
    link: "/lab/agents",
    summary: { declined: card.declined, errors: card.errors, ...(card.rightWhenSure === null ? {} : { rightWhenSure: Math.round(card.rightWhenSure * 100) / 100 }) },
    cases: card.rows.map((r) => ({
      id: r.caseId,
      input: r.input,
      expected: r.expect,
      got: r.pick ?? "(declined)",
      status: benchStatus(r),
      ms: r.ms,
      models,
      tags: r.tags,
      note: r.error ?? (r.confidence !== undefined ? `confidence ${r.confidence.toFixed(2)}${r.note ? ` · ${r.note}` : ""}` : r.note),
      neurons: [
        {
          id: `${r.caseId}.1`,
          kind: "decision",
          actor: card.label,
          t0: 0,
          t1: r.ms,
          status: r.error ? "error" : r.pick === null ? "pass" : "ok",
          ...(r.note || r.error ? { note: r.error ?? r.note } : {}),
          data: cut({ pick: r.pick, confidence: r.confidence, note: r.note }),
        },
      ],
    })),
  }
}

// ── Swarm vote ───────────────────────────────────────────────────────────────

function ballotNeurons(prefix: string, ballots: Ballot[], missed: string[], t: Tally | null, timeoutMs?: number): TestNeuron[] {
  const out: TestNeuron[] = ballots.map((b, i) => ({
    id: `${prefix}.b${i + 1}`,
    kind: "ballot",
    actor: b.voter.id,
    t0: 0,
    t1: b.ms,
    status: b.ranking.length ? "ok" : "pass",
    model: modelOfVoter(b.voter.id),
    note: b.ranking.length ? `first: ${b.ranking[0]}` : "empty ballot",
    data: cut({ ranking: b.ranking, weight: b.voter.weight ?? 1, family: b.voter.family }),
  }))
  missed.forEach((id, i) =>
    out.push({ id: `${prefix}.m${i + 1}`, kind: "ballot", actor: id, t0: 0, t1: timeoutMs ?? 0, status: "error", model: modelOfVoter(id), note: "no ballot (timed out or bad reply)" }),
  )
  if (t) {
    const end = Math.max(0, ...ballots.map((b) => b.ms))
    out.push({
      id: `${prefix}.tally`,
      kind: "merge",
      actor: "tally",
      t0: end,
      t1: end,
      status: t.verdict === "empty" ? "pass" : "ok",
      note: `${t.verdict} · agreement ${Math.round(t.agreement * 100)}% · margin ${Math.round(t.margin * 100)}%`,
      data: cut(t.standings),
    })
  }
  return out
}

function voteStatus(t: Tally, expected: string | null | undefined): CaseStatus {
  const winner = t.standings[0]?.action
  if (!winner || t.verdict === "empty") return expected ? "decline" : "review"
  if (!expected) return "review"
  return winner === expected ? "pass" : "fail"
}

export interface SwarmLineInput {
  id: string
  at: number
  pointId: string
  pointLabel: string
  line: string
  expected: string | null
  voterIds: string[]
  ballots: Ballot[]
  missed: string[]
  ms: number
  tally: Tally
  keys?: { label: string; action?: string }[]
  rule: { clearAgreement: number; clearMargin: number }
}

/** One line voted on in the swarm lab. Its set is the vote point, so lines on one point read as one history. */
export function fromSwarmLine(r: SwarmLineInput): TestRun {
  const neurons = ballotNeurons(`sv-${r.id}`, r.ballots, r.missed, r.tally)
  if (r.keys?.length) neurons.push({ id: `sv-${r.id}.keys`, kind: "propose", actor: "reword", t0: r.ms, t1: r.ms, status: "ok", note: `${r.keys.length} keys`, data: cut(r.keys) })
  const models = uniq(r.voterIds.map(modelOfVoter))
  return {
    v: 1,
    id: `swarm-vote-${r.id}`,
    source: "swarm-vote",
    set: `swarm-vote:${r.pointId}`,
    title: `Swarm vote · ${r.pointLabel}`,
    agent: "swarm-vote",
    variant: `${r.voterIds.length} voters · clear at ${Math.round(r.rule.clearAgreement * 100)}% / ${Math.round(r.rule.clearMargin * 100)}%`,
    at: new Date(r.at).toISOString(),
    ms: r.ms,
    models,
    tags: [r.tally.verdict],
    origin: "lab",
    link: "/lab/swarm-vote",
    summary: { agreement: Math.round(r.tally.agreement * 100) / 100, margin: Math.round(r.tally.margin * 100) / 100, voters: r.tally.voters, families: r.tally.families, missed: r.missed.length },
    cases: [
      {
        id: slug(r.line),
        input: r.line,
        ...(r.expected ? { expected: r.expected } : {}),
        got: r.tally.standings[0]?.action ?? "(no winner)",
        status: voteStatus(r.tally, r.expected),
        ms: r.ms,
        models,
        tags: [r.tally.verdict],
        note: `${r.tally.verdict} · agreement ${Math.round(r.tally.agreement * 100)}%`,
        neurons,
      },
    ],
  }
}

export interface SwarmBenchInput {
  id: string
  at: number
  pointId: string
  pointLabel: string
  voters: number
  recorded: Recorded[]
  tallyOf: (ballots: Ballot[]) => Tally
  sweep: SweepRow[]
  ms: number
}

/** One swarm bench: every voter once per labelled line, the full swarm's verdict per line, and the sweep rows. */
export function fromSwarmBench(b: SwarmBenchInput): TestRun {
  const cases: TestCase[] = b.recorded.map((rec, i) => {
    const t = b.tallyOf(rec.ballots)
    const ms = Math.max(0, ...rec.ballots.map((x) => x.ms))
    return {
      id: slug(rec.case.line),
      input: rec.case.line,
      expected: rec.case.expected,
      got: t.standings[0]?.action ?? "(no winner)",
      status: voteStatus(t, rec.case.expected),
      ms,
      models: uniq(rec.ballots.map((x) => modelOfVoter(x.voter.id))),
      tags: [t.verdict],
      note: `${t.verdict} · agreement ${Math.round(t.agreement * 100)}%`,
      neurons: ballotNeurons(`sb-${b.id}-${i}`, rec.ballots, [], t),
    }
  })
  const summary: Record<string, number> = {}
  for (const row of b.sweep) summary[`borda@${row.voters} ${row.pick}`] = Math.round(row.borda * 100) / 100
  return {
    v: 1,
    id: `swarm-bench-${b.id}`,
    source: "swarm-bench",
    set: `swarm-bench:${b.pointId}`,
    title: `Swarm bench · ${b.pointLabel}`,
    agent: "swarm-vote",
    variant: `${b.voters} voters`,
    at: new Date(b.at).toISOString(),
    ms: b.ms,
    models: uniq(cases.flatMap((c) => c.models ?? [])),
    tags: [],
    origin: "lab",
    link: "/lab/swarm-vote",
    summary,
    cases,
  }
}

// ── Swarm lab ────────────────────────────────────────────────────────────────

/** One Swarm lab dataset: a case per (point, line) with the plurality first pick, one neuron per recorded sample. */
export function fromSwarmDataset(d: SwarmDataset): TestRun {
  const groups = new Map<string, typeof d.samples>()
  for (const x of d.samples) {
    const k = `${x.point}\u0000${x.line}`
    groups.set(k, [...(groups.get(k) ?? []), x])
  }
  const cases: TestCase[] = [...groups.values()].map((xs, i) => {
    const first = xs[0]!
    const votes = new Map<string, number>()
    for (const x of xs) if (!x.error && x.ranking[0]) votes.set(x.ranking[0], (votes.get(x.ranking[0]) ?? 0) + 1)
    const top = [...votes.entries()].sort((a, b) => b[1] - a[1])[0]
    const right = top ? top[0] === first.expected || !!first.also?.includes(top[0]) : false
    const status: CaseStatus = !top ? (xs.every((x) => x.error) ? "error" : "decline") : right ? "pass" : "fail"
    const rightN = xs.filter((x) => !x.error && (x.ranking[0] === first.expected || first.also?.includes(x.ranking[0] ?? ""))).length
    return {
      id: `${first.point}-${slug(first.line)}`,
      input: first.line,
      expected: first.expected,
      got: top ? `${top[0]} (${top[1]} of ${xs.length})` : "(no answer)",
      status,
      ms: Math.max(0, ...xs.map((x) => x.ms)),
      models: uniq(xs.map((x) => x.model)),
      tags: [first.point],
      note: `${rightN} of ${xs.length} samples first-pick right`,
      neurons: xs.map((x, j): TestNeuron => ({
        id: `sl-${i}.${j}`,
        kind: "ballot",
        actor: `${x.model}${x.copy !== undefined ? `#${x.copy}` : ""}`,
        t0: 0,
        t1: x.ms,
        status: x.error ? "error" : x.ranking[0] === first.expected || first.also?.includes(x.ranking[0] ?? "") ? "ok" : "miss",
        model: x.model,
        note: x.error ?? `${x.variant} · t=${x.temperature}${x.done === "length" ? " · cut by the token cap" : ""}`,
        data: cut({ ranking: x.ranking, tokensOut: x.tokensOut, raw: x.raw }),
      })),
    }
  })
  const models = uniq(d.samples.map((x) => x.model))
  return {
    v: 1,
    id: `swarm-lab-${d.id}`,
    source: "swarm-lab",
    set: `swarm-lab:${uniq(d.samples.map((x) => x.point)).sort().join("+")}`,
    title: `Swarm lab · ${d.title}`,
    agent: "swarm-vote",
    variant: `${d.samples.length} samples${d.where ? ` · ${d.where}` : ""}`,
    at: d.at,
    models,
    tags: uniq(d.samples.map((x) => x.point)),
    origin: d.origin === "script" ? "cli" : "lab",
    link: "/lab/swarm",
    summary: { samples: d.samples.length, errors: d.samples.filter((x) => x.error).length, ...(d.plan ? { concurrency: d.plan.concurrency, numCtx: d.plan.numCtx } : {}) },
    cases,
  }
}

// ── Critic gold bench ────────────────────────────────────────────────────────

export interface CriticCaseInput {
  name: string
  /** "clean" or the injected fault. */
  fault: string
  line: string
  expect?: { kind: string; where?: string }
  hit: boolean
  findings: { kind: string; where: string; reason: string; by: string; strength: string; quote?: string }[]
  verdict: string
  ms: number
  model?: string
  hops: { model: string; ms: number; why?: string }[]
  draftRows: string[]
}

/** The Critic gold bench: one case per gold plan (clean) and per injected fault, each with its findings. */
export function fromCriticBench(cases: CriticCaseInput[], opts: { model?: string; at?: string; ms?: number }): TestRun {
  const at = opts.at ?? new Date().toISOString()
  const variant = opts.model ? `code + ${opts.model}` : "code only"
  return {
    v: 1,
    id: `critic-gold-${slug(variant)}-${at}`,
    source: "critic-gold",
    set: `critic-gold:${slug(variant)}`,
    title: "Critic gold plans",
    agent: "critic-bimby",
    variant,
    at,
    ms: opts.ms,
    models: opts.model ? [opts.model] : [],
    tags: uniq(cases.map((c) => c.fault)),
    origin: "lab",
    link: "/lab/critic-bimby",
    cases: cases.map((c, i) => {
      const expected = c.fault === "clean" ? "no findings" : `${c.expect?.kind}${c.expect?.where ? ` at ${c.expect.where}` : ""}`
      const neurons: TestNeuron[] = [
        { id: `c${i}.draft`, kind: "sense", actor: "plan draft", t0: 0, t1: 0, status: "ok", note: `${c.draftRows.length} rows`, data: cut(c.draftRows) },
        ...c.hops.map((h, j) => ({ id: `c${i}.hop${j}`, kind: "model-reply", actor: "critic", t0: 0, t1: h.ms, status: h.why ? "pass" : "ok", model: h.model, ...(h.why ? { note: h.why } : {}) })),
        ...c.findings.map((f, j) => ({ id: `c${i}.f${j}`, kind: "check", actor: `finding · ${f.by}`, t0: c.ms, t1: c.ms, status: "ok", note: `${f.kind} at ${f.where} (${f.strength})`, data: cut(f) })),
        { id: `c${i}.verdict`, kind: "halt", actor: "verdict", t0: c.ms, t1: c.ms, status: "ok", note: c.verdict },
      ]
      return {
        id: `${slug(c.name)}:${c.fault}`,
        input: c.line,
        expected,
        got: c.findings.length ? c.findings.map((f) => `${f.kind} at ${f.where}`).join("; ") : "no findings",
        status: c.hit ? "pass" : "fail",
        ms: c.ms,
        models: uniq([c.model]),
        tags: [c.fault],
        note: `${c.name} · ${c.fault}`,
        neurons,
      }
    }),
  }
}

// ── Idea swarm ───────────────────────────────────────────────────────────────

export interface IdeaScoreInput {
  runId: string
  at: string
  title: string
  passageId: string
  passage: string
  goldVersion: string
  models: string[]
  /** One per scored output: what it was, the stage that made it, the gold field, the score. */
  targets: { key: string; label: string; stage: string; field: string; texts: string[]; f: number | null; coverage?: number; precision?: number; n?: number; gold?: number; prompt?: string; stageMs?: number; calls?: number; model?: string }[]
}

/** F at or above this counts as a pass, so a pass rate over time can be drawn. The F itself is in the note. */
export const IDEA_PASS_F = 0.5

/** One Idea swarm run scored against a gold version: a case per scored output. */
export function fromIdeaScore(s: IdeaScoreInput): TestRun {
  return {
    v: 1,
    id: `idea-swarm-${s.runId}-${slug(s.goldVersion)}`,
    source: "idea-swarm",
    set: `idea-swarm:${s.passageId}`,
    title: `Idea swarm · ${s.title}`,
    agent: "idea-swarm",
    variant: `gold ${s.goldVersion}`,
    at: s.at,
    models: s.models,
    tags: [],
    origin: "lab",
    link: "/lab/idea-swarm",
    cases: s.targets.map((t) => ({
      id: t.key,
      input: `${t.label}\n\n${s.passage}`,
      expected: `gold ${t.field}${t.gold !== undefined ? ` (${t.gold})` : ""}`,
      got: t.texts.join("\n"),
      status: t.f === null ? "review" : t.f >= IDEA_PASS_F ? "pass" : "fail",
      ms: t.stageMs,
      models: uniq([t.model]),
      tags: [t.stage, t.field],
      note: t.f === null ? "no gold for this field" : `F ${t.f.toFixed(2)} · coverage ${(t.coverage ?? 0).toFixed(2)} · precision ${(t.precision ?? 0).toFixed(2)}`,
      neurons: [
        { id: `${t.key}.stage`, kind: "model-reply", actor: t.stage, t0: 0, t1: t.stageMs ?? 0, status: "ok", ...(t.model ? { model: t.model } : {}), note: `${t.calls ?? 0} calls`, data: cut({ prompt: t.prompt, items: t.texts }) },
        { id: `${t.key}.score`, kind: "check", actor: "score", t0: t.stageMs ?? 0, t1: t.stageMs ?? 0, status: t.f === null ? "pass" : "ok", note: t.f === null ? "no gold" : `F ${t.f.toFixed(2)}`, data: cut({ coverage: t.coverage, precision: t.precision, n: t.n, gold: t.gold }) },
      ],
    })),
  }
}
