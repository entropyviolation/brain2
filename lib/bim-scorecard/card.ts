/**
 * lib/bim-scorecard/card.ts — The dated scorecard: totals, per lane, per stage, and what changed since the last one
 *
 * `summarize` turns a `ReplayRun` into the record kept in `data/bim-scorecards/` (gitignored): the three bench
 * scorecards whole (so `compareCards` can line two runs up case by case), a table per expected lane, and the
 * stage times. `diffRuns` names the lines gained and lost on each check. `formatCard` prints it. Pure.
 */

import { compareCards, type Comparison, type Scorecard } from "@/lib/agents/bench"
import type { ReplayRow, ReplayRun } from "./replay"
import type { Trace } from "@/lib/agents/trace"
import { writeExpects, type LineScore, type Observed, type PlannedEffect, type SocialScore, type Stages } from "./score"
import { diffNeurons, summarizeDiff, type WriteCheck } from "./snapshot"
import { FIELDS, fieldTable, type Field, type FieldStat } from "./fields"
import type { JudgeVerdict } from "./judge"

export interface LaneStat {
  n: number
  lane: number
  action: number
  clean: number
  /** Observed lanes for the misses, most common first: where these lines went instead. */
  wentTo: Record<string, number>
  /** Shadow picks on this lane, and how many named an accepted kind. Absent when the turn recorded none. */
  gateRight?: number
  gateOf?: number
}

/** Per chat lane (`lib/ingest/bim-lanes.ts`), over lines that name `expectedChatLane`. */
export interface ChatLaneStat {
  n: number
  right: number
  /** The chat lane that took each miss ("none" when no lane did), most common first. */
  wentTo: Record<string, number>
  /** Lines of this lane that carried a write expectation, and how many met it. */
  writeOf: number
  write: number
}

const STAGE_KEYS = ["turnMs", "lanesMs", "crewMs", "routerMs", "askMs", "chatMs", "executorMs", "followMs", "cuesMs", "modelMs", "loadMs"] as const
export type StageKey = (typeof STAGE_KEYS)[number]

export interface SavedCard {
  version: 1
  variant: string
  at: string
  /** Where the lines came from ("fixture" or the data file) and how many there were. */
  source: string
  llm: boolean
  n: number
  skipped: number
  totals: {
    lane: number
    action: number
    clean: number
    chatLane?: { right: number; of: number }
    write?: { right: number; of: number }
    /** Per field, over the lines that expect it (`fields.ts`). Absent on cards from before 2026-12-04. */
    fields?: Partial<Record<Field, FieldStat>>
    /** Lines kept as a plain Text log and nothing else, not meant as a plain log. Absent on older cards. */
    silentDrops?: number
    /** The learned gate's shadow column: kind right, and right among the turns it would have narrowed. Absent when no turn recorded a pick. */
    gate?: { right: number; of: number; acted: number; actedRight: number }
  }
  byLane: Record<string, LaneStat>
  /** Set when any line names `expectedChatLane`. */
  byChatLane?: Record<string, ChatLaneStat>
  stages: Record<StageKey, { p50: number; p95: number; max: number }>
  modelCalls: { total: number; perTurn: number; byStage: Record<string, number> }
  /** The bench scorecards, whole. */
  cards: { lane: Scorecard; action: Scorecard; clean: Scorecard; chatLane?: Scorecard; write?: Scorecard }
  /** One line per case: what was said, meant and done. */
  rows: { id: string; text: string; expected: string; expectedAction?: string; observed: string; laneRight: boolean; actionRight: boolean; invented: string[]; route?: string; reply: string; ms: number; stages: Stages; priority?: boolean; social?: SocialScore; status?: string; kind?: string; writes?: Observed["writes"]; cards?: string[]; plan?: PlannedEffect[]; neurons?: Neuron[]; expectedChatLane?: string; chatLane?: string; chatLaneRight?: boolean; writeRight?: boolean; writeChecks?: WriteCheck[]; diff?: string[]; missedAs?: string; waitsOn?: string; user?: string; fieldsExpected?: Field[]; fieldsCaught?: Field[]; silentDrop?: boolean; gate?: LineScore["gate"]; convo?: ConvoRef; checks?: { name: string; ok: boolean; want: string; got: string }[]; judge?: JudgeVerdict }[]
  /** `convo` for a conversation run (`convo.ts`): one row per scored turn. Absent for a line run. */
  kind?: "convo"
  /** Conversations whose every scored turn was right. Conversation runs only. */
  convos?: { right: number; of: number }
  /** The judge's grades over the rows it read (`judge.ts`). Absent when the run did not ask for it. */
  judged?: { pass: number; partial: number; fail: number; model: string; asked?: number }
}

/** Where a conversation row sits: its conversation, turn number, skills and the turns said before it. */
export interface ConvoRef {
  id: string
  title: string
  turn: number
  of: number
  tags: string[]
  before: string[]
}

/**
 * One step of the turn's Trace, kept with the row so the Test runs page (`/lab/bim-tests`) can show every lane
 * tried, the router, each model call with its prompt and reply, and the write, each with its time. `data` is cut
 * to `NEURON_DATA` characters so a card of a hundred long lines stays a few MB.
 */
export interface Neuron {
  id: string
  parent?: string
  kind: string
  actor: string
  agent?: string
  t0: number
  t1: number
  status: string
  note?: string
  model?: string
  data?: string
}

const NEURON_DATA = 4000

export function neuronsOf(trace: Trace | undefined): Neuron[] {
  if (!trace) return []
  return trace.events.map((e) => {
    const raw = e.data === undefined ? undefined : typeof e.data === "string" ? e.data : JSON.stringify(e.data)
    return {
      id: e.id,
      ...(e.parent ? { parent: e.parent } : {}),
      kind: e.kind,
      actor: e.actor,
      ...(e.agent ? { agent: e.agent } : {}),
      t0: e.t0,
      t1: e.t1,
      status: e.status,
      ...(e.note ? { note: e.note } : {}),
      ...(e.model ? { model: e.model } : {}),
      ...(raw ? { data: raw.length > NEURON_DATA ? `${raw.slice(0, NEURON_DATA)}…[+${raw.length - NEURON_DATA}]` : raw } : {}),
    }
  })
}

function pct(values: number[], p: number): number {
  if (!values.length) return 0
  const v = [...values].sort((a, b) => a - b)
  const k = (v.length - 1) * p
  const f = Math.floor(k)
  const c = Math.min(f + 1, v.length - 1)
  return Math.round(v[f]! + (v[c]! - v[f]!) * (k - f))
}

export function laneTable(rows: ReplayRow[]): Record<string, LaneStat> {
  const out: Record<string, LaneStat> = {}
  for (const r of rows) {
    const s = (out[r.line.expectedLane] ??= { n: 0, lane: 0, action: 0, clean: 0, wentTo: {} })
    s.n++
    if (r.score.laneRight) s.lane++
    else s.wentTo[r.score.lane] = (s.wentTo[r.score.lane] ?? 0) + 1
    if (r.score.gate) {
      s.gateOf = (s.gateOf ?? 0) + 1
      s.gateRight = (s.gateRight ?? 0) + (r.score.gate.right ? 1 : 0)
    }
    if (r.score.actionRight) s.action++
    if (!r.score.invented.length) s.clean++
  }
  return out
}

export function chatLaneTable(rows: ReplayRow[]): Record<string, ChatLaneStat> {
  const out: Record<string, ChatLaneStat> = {}
  for (const r of rows) {
    const want = r.line.expectedChatLane
    if (!want) continue
    const s = (out[want] ??= { n: 0, right: 0, wentTo: {}, writeOf: 0, write: 0 })
    s.n++
    if (r.score.chatLaneRight) s.right++
    else {
      const k = r.score.chatLane ?? "none"
      s.wentTo[k] = (s.wentTo[k] ?? 0) + 1
    }
    if (r.score.write) {
      s.writeOf++
      if (r.score.write.ok) s.write++
    }
  }
  return out
}

/** p50, p95 and max per stage, and the model calls, over a run's turns. Pure. */
export function stageTable(list: readonly Stages[]): { stages: SavedCard["stages"]; modelCalls: SavedCard["modelCalls"] } {
  const stages = Object.fromEntries(
    STAGE_KEYS.map((k) => {
      const v = list.map((st) => st[k])
      return [k, { p50: pct(v, 0.5), p95: pct(v, 0.95), max: v.length ? Math.max(...v) : 0 }]
    }),
  ) as SavedCard["stages"]
  const byStage: Record<string, number> = {}
  let calls = 0
  for (const st of list) {
    calls += st.modelCalls
    for (const [k, n] of Object.entries(st.callsBy)) byStage[k] = (byStage[k] ?? 0) + n
  }
  return { stages, modelCalls: { total: calls, perTurn: list.length ? Math.round((calls / list.length) * 100) / 100 : 0, byStage } }
}

export function summarize(run: ReplayRun, source: string, llm: boolean): SavedCard {
  const { stages, modelCalls } = stageTable(run.rows.map((r) => r.stages))
  const n = run.rows.length
  const chatRows = run.rows.filter((r) => r.line.expectedChatLane)
  const writeRows = run.rows.filter((r) => r.score.write)
  const gated = run.rows.filter((r) => r.score.gate)
  return {
    version: 1,
    variant: run.variant,
    at: run.at,
    source,
    llm,
    n,
    skipped: run.skipped,
    totals: {
      lane: run.lane.passed,
      action: run.action.passed,
      clean: run.clean.passed,
      ...(chatRows.length ? { chatLane: { right: chatRows.filter((r) => r.score.chatLaneRight).length, of: chatRows.length } } : {}),
      ...(writeRows.length ? { write: { right: writeRows.filter((r) => r.score.write!.ok).length, of: writeRows.length } } : {}),
      fields: fieldTable(run.rows.map((r) => r.score)),
      silentDrops: run.rows.filter((r) => r.score.silentDrop).length,
      ...(gated.length
        ? {
            gate: {
              right: gated.filter((r) => r.score.gate!.right).length,
              of: gated.length,
              acted: gated.filter((r) => r.score.gate!.acted).length,
              actedRight: gated.filter((r) => r.score.gate!.acted && r.score.gate!.right).length,
            },
          }
        : {}),
    },
    byLane: laneTable(run.rows),
    ...(chatRows.length ? { byChatLane: chatLaneTable(run.rows) } : {}),
    stages,
    modelCalls,
    cards: { lane: run.lane, action: run.action, clean: run.clean, ...(run.chatLane ? { chatLane: run.chatLane } : {}), ...(run.write ? { write: run.write } : {}) },
    rows: run.rows.map((r) => ({
      id: r.id,
      text: r.line.text,
      expected: r.line.expectedLane,
      observed: r.score.lane,
      laneRight: r.score.laneRight,
      actionRight: r.score.actionRight,
      invented: r.score.invented,
      ...(r.observed.route ? { route: r.observed.route } : {}),
      ...(r.line.expectedAction ? { expectedAction: r.line.expectedAction } : {}),
      reply: r.observed.text,
      ms: r.observed.ms,
      stages: r.stages,
      status: r.observed.status,
      ...(r.observed.kind ? { kind: r.observed.kind } : {}),
      writes: r.observed.writes,
      cards: r.observed.cards,
      ...(r.observed.plan ? { plan: r.observed.plan } : {}),
      // The Trace's steps, then one `check` neuron per store that changed or was expected to (`store · lists`).
      neurons: [...neuronsOf(r.observed.trace), ...(r.observed.diff ? diffNeurons(r.observed.diff, writeExpects(r.line), r.observed.ms, r.observed.present) : [])],
      ...(r.line.expectedChatLane ? { expectedChatLane: r.line.expectedChatLane } : {}),
      ...(r.score.chatLane ? { chatLane: r.score.chatLane } : {}),
      ...(r.score.chatLaneRight !== undefined ? { chatLaneRight: r.score.chatLaneRight } : {}),
      ...(r.score.write ? { writeRight: r.score.write.ok, writeChecks: r.score.write.checks } : {}),
      ...(r.observed.diff && Object.keys(r.observed.diff).length ? { diff: summarizeDiff(r.observed.diff) } : {}),
      ...(r.line.missedAs ? { missedAs: r.line.missedAs } : {}),
      ...(r.line.waitsOn ? { waitsOn: r.line.waitsOn } : {}),
      ...(r.line.user ? { user: r.line.user } : {}),
      ...(r.score.fields.expected.length ? { fieldsExpected: r.score.fields.expected } : {}),
      ...(r.score.fields.caught.length ? { fieldsCaught: r.score.fields.caught } : {}),
      ...(r.score.silentDrop ? { silentDrop: true } : {}),
      ...(r.score.gate ? { gate: r.score.gate } : {}),
      ...(r.line.priority ? { priority: true } : {}),
      ...(r.social ? { social: r.social } : {}),
    })),
  }
}

export interface RunDiff {
  lane: Comparison
  action: Comparison
  clean: Comparison
  /** Only when both runs graded it. */
  chatLane?: Comparison
  write?: Comparison
}

/** What changed from `before` to `after`, check by check, over the cases both ran. */
export function diffRuns(before: SavedCard, after: SavedCard): RunDiff {
  return {
    lane: compareCards(before.cards.lane, after.cards.lane),
    action: compareCards(before.cards.action, after.cards.action),
    clean: compareCards(before.cards.clean, after.cards.clean),
    ...(before.cards.chatLane && after.cards.chatLane ? { chatLane: compareCards(before.cards.chatLane, after.cards.chatLane) } : {}),
    ...(before.cards.write && after.cards.write ? { write: compareCards(before.cards.write, after.cards.write) } : {}),
  }
}

const share = (a: number, n: number) => (n ? `${a}/${n} (${Math.round((100 * a) / n)}%)` : "0/0")
const sec = (ms: number) => `${(ms / 1000).toFixed(1)}s`

/** The printed scorecard: totals, the lane table, stage times, and the gained / lost lines when there is a last run. */
export function formatCard(card: SavedCard, diff?: RunDiff | null, last?: SavedCard | null): string {
  const out: string[] = []
  out.push(`BIM scorecard · ${card.variant} · ${card.at.slice(0, 16)} · ${card.source}`)
  out.push(card.kind === "convo" ? `turns ${card.n} scored (${card.skipped} context only) · LLM ${card.llm ? "on" : "off"}` : `lines ${card.n} (photo lines left out: ${card.skipped}) · LLM ${card.llm ? "on" : "off"}`)
  out.push(`lane right   ${share(card.totals.lane, card.n)}`)
  out.push(`action right ${share(card.totals.action, card.n)}`)
  out.push(`no invented  ${share(card.totals.clean, card.n)}`)
  if (card.totals.chatLane) out.push(`chat lane    ${share(card.totals.chatLane.right, card.totals.chatLane.of)}`)
  if (card.totals.write) out.push(`store diff   ${share(card.totals.write.right, card.totals.write.of)}`)
  if (card.totals.silentDrops !== undefined) out.push(`silent drops ${card.totals.silentDrops} (kept as a plain Text log and nothing else)`)
  if (card.totals.gate) {
    const g = card.totals.gate
    out.push(`gate kind    ${share(g.right, g.of)} · would act ${g.acted}, right ${g.actedRight}`)
  }
  const fields = FIELDS.filter((f) => card.totals.fields?.[f])
  if (fields.length) out.push(`fields       ${fields.map((f) => `${f} ${share(card.totals.fields![f]!.caught, card.totals.fields![f]!.of)}`).join(" · ")}`)
  const social = card.rows.filter((r) => r.social)
  if (social.length) {
    out.push("")
    out.push("social lines (many people in one line):")
    for (const r of social) {
      const s = r.social!
      const yn = (b: boolean | null) => (b === null ? "–" : b ? "yes" : "no")
      out.push(`${r.priority ? "  ★ " : "    "}${s.passed}/${s.of} · people ${s.named}/${s.namedOf} · new ${s.newPeople}/${s.newOf} · birthday ${yn(s.birthday)} · event ${yn(s.event)} · place ${yn(s.place)} · asks back ${yn(s.followUp)} · ${r.text.slice(0, 40)}…`)
    }
  }
  out.push("")
  const gateCol = Object.values(card.byLane).some((s) => s.gateOf)
  out.push(gateCol ? "lane          n   lane  action  clean    gate  misses went to" : "lane          n   lane  action  clean  misses went to")
  for (const [lane, s] of Object.entries(card.byLane).sort((a, b) => b[1].n - a[1].n)) {
    const went = Object.entries(s.wentTo)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([k, v]) => `${k} ${v}`)
      .join(", ")
    const gate = gateCol ? `  ${(s.gateOf ? `${s.gateRight}/${s.gateOf}` : "–").padStart(6)}` : ""
    out.push(`${lane.padEnd(12)} ${String(s.n).padStart(3)}  ${String(s.lane).padStart(4)}  ${String(s.action).padStart(6)}  ${String(s.clean).padStart(5)}${gate}  ${went}`)
  }
  if (card.byChatLane) {
    out.push("")
    out.push("chat lane         n  right  write  misses went to")
    for (const [lane, s] of Object.entries(card.byChatLane).sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0]))) {
      const went = Object.entries(s.wentTo)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([k, v]) => `${k} ${v}`)
        .join(", ")
      out.push(`${lane.padEnd(15)} ${String(s.n).padStart(3)}  ${String(s.right).padStart(5)}  ${(s.writeOf ? `${s.write}/${s.writeOf}` : "–").padStart(5)}  ${went}`)
    }
  }
  const writeMisses = card.rows.filter((r) => r.writeRight === false)
  if (writeMisses.length) {
    out.push("")
    out.push("store diff misses:")
    for (const r of writeMisses.slice(0, 20)) {
      const want = (r.writeChecks ?? []).filter((c) => !c.ok).map((c) => `${c.expect} (got ${c.got})`).join(", ")
      out.push(`  ${r.text.slice(0, 50).padEnd(50)} want ${want} · wrote ${(r.diff ?? []).join(" | ").slice(0, 90) || "nothing"}`)
    }
  }
  const drops = card.rows.filter((r) => r.silentDrop)
  if (drops.length) {
    out.push("")
    out.push("silent drops:")
    for (const r of drops.slice(0, 20)) out.push(`  ${r.expected.padEnd(10)} ${r.text.slice(0, 70)}`)
  }
  const fieldMisses = card.rows.filter((r) => r.fieldsExpected?.some((f) => !r.fieldsCaught?.includes(f)))
  if (fieldMisses.length) {
    out.push("")
    out.push("field misses:")
    for (const r of fieldMisses.slice(0, 20)) out.push(`  missed ${r.fieldsExpected!.filter((f) => !r.fieldsCaught?.includes(f)).join(", ").padEnd(16)} ${r.text.slice(0, 60)}`)
  }
  out.push("")
  out.push("stage        p50     p95     max")
  for (const [k, v] of Object.entries(card.stages)) if (v.max) out.push(`${k.replace(/Ms$/, "").padEnd(10)} ${sec(v.p50).padStart(6)}  ${sec(v.p95).padStart(6)}  ${sec(v.max).padStart(6)}`)
  out.push(`model calls ${card.modelCalls.total} (${card.modelCalls.perTurn} a turn)${Object.keys(card.modelCalls.byStage).length ? ` · ${Object.entries(card.modelCalls.byStage).map(([k, v]) => `${k} ${v}`).join(", ")}` : ""}`)
  if (diff && last) {
    out.push("")
    out.push(`since ${last.at.slice(0, 16)} (${last.variant}):`)
    const text = new Map(card.rows.map((r) => [r.id, r.text]))
    for (const [name, c] of Object.entries(diff).filter(([, c]) => c) as [string, Comparison][]) {
      out.push(`  ${name.padEnd(6)} ${c.delta >= 0 ? "+" : ""}${Math.round(c.delta * 1000) / 10} pts over ${c.shared} · gained ${c.gained.length} · lost ${c.lost.length}`)
      for (const id of c.lost.slice(0, 8)) out.push(`    lost: ${(text.get(id) ?? id).slice(0, 70)}`)
    }
  }
  return out.join("\n")
}
