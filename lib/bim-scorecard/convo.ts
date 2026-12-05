/**
 * lib/bim-scorecard/convo.ts — Conversations: several turns replayed in one chat, each scored with the turns before it
 *
 * A labelled line (`score.ts`) is scored alone, from reset stores. Many misses only show with what came before: a bare
 * `brain2:` and the line that completes it, `undo` after a filing, `2` answering BIM's own question, "no, it was
 * yesterday", "also milk", the same question asked twice. A `Conversation` holds those turns. `replayConvo` resets the
 * stores once, then sends every turn through the chat store's own `send` (`useBimChatStore`), the path the console
 * and the phone use, so each turn gets the real `lastBim`, the chat's memory and its transcript. The clock is set to
 * each turn's time (only `Date` is faked), so "yesterday" and "at 12:10" mean what they meant.
 *
 * Each turn names what it expects (`TurnExpect`): the chat lane, a route pattern, words the reply must or must not
 * hold, the store change, a status, and a written rubric for the judge (`judge.ts`). A turn with no expectation is
 * context only. `summarizeConvos` makes a `SavedCard` with one row per scored turn, so `/lab/bim-tests` shows a
 * conversation run like any other. Sets: `fixture-convos.ts` (committed, paraphrased) and
 * `data/bim-test-sets/convos/*.jsonl` (gitignored, real). Run in vitest (jsdom): the stores need it.
 */

import { scorecardOf, type Row, type Scorecard } from "@/lib/agents/bench"
import { getTrace } from "@/lib/agents/trace-store"
import { useBimChatStore, type BimLine } from "@/lib/ingest/bim-chat"
import { useIngestStore } from "@/lib/ingest/ingest-store"
import { useBimLlmMode } from "@/lib/ingest/bim-switchboard"
import { useReportStore } from "@/lib/report-bimby/store"
import { neuronsOf, stageTable, type SavedCard } from "./card"
import { observedChatLane, observedLane, stagesOf, type Observed, type PlannedEffect, type Stages } from "./score"
import { diffSnapshots, presentCounts, readStores } from "./store-diff"
import { diffNeurons, gradeDiff, parseWriteExpect, summarizeDiff, type WriteCheck } from "./snapshot"
import { resetLaneMemory, writesAfter } from "./replay"
import type { JudgeVerdict } from "./judge"

/**
 * The skills a conversation tests, each an area on the floors (`areas.ts`) and the coverage map (`coverage.ts`).
 * A turn's `tags` (or its conversation's) name them.
 */
export const CONVO_SKILLS = {
  "prefix-merge": "A bare prefix (`brain2:`) and the line that completes it",
  undo: "`undo` reverses the last filing, and only that",
  "answer-question": "A short answer (`2`, `yes`, a name) to BIM's own question",
  correction: "A fix to BIM's last reply (\"no, it was yesterday\")",
  "follow-on": "A line that leans on the one before (\"also milk\", \"and for search?\")",
  "repeat-question": "The same question asked again: answered, and the miss owned",
  "long-dump": "A long spoken line: every plan, person and question in it",
  "plan-then-act": "A plan said early that later lines are read against",
  "multi-user": "A line from a user whose use differs from the owner's",
} as const
export type ConvoSkill = keyof typeof CONVO_SKILLS

export interface TurnExpect {
  /** The chat lane that should take the turn (`lib/ingest/bim-lanes.ts`). */
  chatLane?: string
  /** A pattern the route chip must match (`^HABITS`). Prefix `!` for one it must not match (`!^CORRECT`). */
  route?: string
  /** Words the reply must hold, case aside. */
  replyHas?: string[]
  /** Words the reply must not hold, case aside. */
  replyNot?: string[]
  /** The store change over this turn, in the short form of `parseWriteExpect` (`"lists +1 grocery 'milk'"`, `"none"`). */
  writes?: string[]
  /** `ok`, `needs_clarify`, `error`. */
  status?: string
  /** What a good reply does, in words: graded by the judge (`judge.ts`) when a run asks for it. */
  judge?: string
}

export interface ConvoTurn {
  text: string
  /** An ISO time, or `+3m` / `+2h` after the turn before. Default one minute after it. */
  at?: string
  expect?: TurnExpect
  tags?: ConvoSkill[]
}

export interface Conversation {
  id: string
  title: string
  /** When the first turn is sent (ISO). */
  start: string
  turns: ConvoTurn[]
  tags?: ConvoSkill[]
  source?: string
  /** The Brain2 user whose chat it came from. */
  user?: string
  priority?: boolean
}

export interface TurnCheck {
  name: string
  ok: boolean
  want: string
  got: string
}

export interface ConvoTurnRow {
  /** `<convo id>#<turn number>`, 1-based. */
  id: string
  convo: Conversation
  turn: number
  text: string
  tags: ConvoSkill[]
  observed: Observed
  checks: TurnCheck[]
  /** Every check passed. A turn with no checks is context and is not scored. */
  pass: boolean
  scored: boolean
  stages: Stages
  writeChecks?: WriteCheck[]
  judge?: JudgeVerdict
}

const UNIT: Record<string, number> = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }

/** The send time of every turn. Pure. */
export function turnTimes(convo: Pick<Conversation, "start" | "turns">): Date[] {
  let t = Date.parse(convo.start)
  if (Number.isNaN(t)) throw new Error(`bad start time: ${convo.start}`)
  return convo.turns.map((turn, i) => {
    const rel = turn.at?.match(/^\+(\d+(?:\.\d+)?)([smhd])$/)
    if (turn.at && !rel) {
      const abs = Date.parse(turn.at)
      if (Number.isNaN(abs)) throw new Error(`bad turn time: ${turn.at}`)
      t = abs
    } else if (rel) t += Number(rel[1]) * UNIT[rel[2]!]!
    else if (i > 0) t += 60_000
    return new Date(t)
  })
}

const has = (hay: string, needle: string) => hay.toLowerCase().includes(needle.toLowerCase())

/** Grade one turn against its expectation. Pure. The judge's rubric is graded apart (`judge.ts`). */
export function scoreTurn(want: TurnExpect | undefined, o: Observed): { checks: TurnCheck[]; writeChecks?: WriteCheck[] } {
  const checks: TurnCheck[] = []
  if (!want) return { checks }
  if (want.chatLane) {
    const got = observedChatLane(o.trace) ?? "none"
    checks.push({ name: "chat lane", ok: got === want.chatLane, want: want.chatLane, got })
  }
  if (want.route) {
    const not = want.route.startsWith("!")
    const re = new RegExp(not ? want.route.slice(1) : want.route, "i")
    const got = o.route ?? o.kind ?? "none"
    checks.push({ name: "route", ok: re.test(got) !== not, want: want.route, got })
  }
  for (const w of want.replyHas ?? []) checks.push({ name: "reply has", ok: has(o.text, w), want: w, got: o.text.slice(0, 160) })
  for (const w of want.replyNot ?? []) checks.push({ name: "reply not", ok: !has(o.text, w), want: `not “${w}”`, got: o.text.slice(0, 160) })
  if (want.status) checks.push({ name: "status", ok: o.status === want.status, want: want.status, got: o.status })
  let writeChecks: WriteCheck[] | undefined
  if (want.writes?.length && o.diff) {
    const grade = gradeDiff(o.diff, want.writes.map(parseWriteExpect), o.present)
    writeChecks = grade.checks
    checks.push({ name: "store diff", ok: grade.ok, want: want.writes.join(", "), got: grade.summary.join("; ") || "nothing changed" })
  }
  return { checks, ...(writeChecks ? { writeChecks } : {}) }
}

/**
 * The store change over one turn, without the chat itself: in a conversation the chat store always changes (the
 * transcript, the title), which says nothing about what the turn filed.
 */
function turnDiff(was: ReturnType<typeof readStores>, now: ReturnType<typeof readStores>) {
  const diff = diffSnapshots(was, now)
  delete (diff as Record<string, unknown>).chats
  return diff
}

/** The reply to the line sent last: the BIM line whose `replyTo` is it. */
function replyOf(mineId: string | undefined): BimLine | undefined {
  const lines = useBimChatStore.getState().lines
  return mineId ? lines.find((l) => l.who === "bim" && l.replyTo === mineId && !l.waiting) : undefined
}

/**
 * Replay one conversation: `reset` once, then every turn in order in one chat. Never throws: a turn that throws is
 * an `error` reply. Must run inside vitest (it fakes `Date` per turn and restores it).
 */
export async function replayConvo(convo: Conversation, opts: { llm: boolean; reset: () => void | Promise<void> }): Promise<ConvoTurnRow[]> {
  await opts.reset()
  resetLaneMemory()
  useBimLlmMode.setState({ on: opts.llm })
  const times = turnTimes(convo)
  const rows: ConvoTurnRow[] = []
  // Imported here, not at the top: the coverage map and the loop read this file's types outside vitest.
  const { vi } = await import("vitest")
  vi.useFakeTimers({ toFake: ["Date"] })
  try {
    for (let i = 0; i < convo.turns.length; i++) {
      const turn = convo.turns[i]!
      vi.setSystemTime(times[i]!)
      const before = useIngestStore.getState().events[0]?.id
      const was = readStores()
      const t0 = performance.now()
      let observed: Observed
      try {
        await useBimChatStore.getState().send(turn.text)
        const mine = [...useBimChatStore.getState().lines].reverse().find((l) => l.who === "you")
        const reply = replyOf(mine?.id)
        const card = reply?.reportId ? useReportStore.getState().plans[reply.reportId] : undefined
        const plan: PlannedEffect[] | undefined = card?.effects.map((e) => ({ kind: e.kind, title: e.title, fields: Object.fromEntries(e.fields.map((f) => [f.key, f.value])) }))
        const now = readStores()
        const expects = turn.expect?.writes?.map(parseWriteExpect).filter((w) => w.op === "=")
        observed = {
          text: reply?.text ?? "(no reply)",
          status: reply?.status ?? (reply ? "ok" : "error"),
          ...(reply?.kind ? { kind: reply.kind } : {}),
          ...(reply?.route ? { route: reply.route } : {}),
          cards: [reply?.reportId, reply?.wireId, reply?.dayId, reply?.habitLineId ? `habit:${reply.habitLineId}` : undefined].filter((c): c is string => !!c),
          writes: writesAfter(before),
          trace: reply?.traceId ? getTrace(reply.traceId) : undefined,
          ms: Math.round(performance.now() - t0),
          ...(plan ? { plan } : {}),
          ...(reply?.choices?.length ? { choices: reply.choices.length } : {}),
          diff: turnDiff(was, now),
          ...(expects?.length ? { present: presentCounts(now, expects) } : {}),
        }
      } catch (error) {
        observed = { text: error instanceof Error ? error.message : String(error), status: "error", cards: [], writes: writesAfter(before), ms: Math.round(performance.now() - t0), diff: turnDiff(was, readStores()) }
      }
      const { checks, writeChecks } = scoreTurn(turn.expect, observed)
      rows.push({
        id: `${convo.id}#${i + 1}`,
        convo,
        turn: i + 1,
        text: turn.text,
        tags: [...new Set([...(turn.tags ?? []), ...(convo.tags ?? [])])],
        observed,
        checks,
        pass: checks.every((c) => c.ok),
        scored: checks.length > 0 || !!turn.expect?.judge,
        stages: stagesOf(observed.trace, observed.ms),
        ...(writeChecks ? { writeChecks } : {}),
      })
    }
  } finally {
    vi.useRealTimers()
  }
  return rows
}

/** Every conversation in order; `onConvo` hears each one's rows. */
export async function replayConvos(convos: readonly Conversation[], opts: { llm: boolean; reset: () => void | Promise<void>; onConvo?: (rows: ConvoTurnRow[], done: number) => void }): Promise<ConvoTurnRow[]> {
  const all: ConvoTurnRow[] = []
  for (const c of convos) {
    const rows = await replayConvo(c, opts)
    all.push(...rows)
    opts.onConvo?.(rows, all.length)
  }
  return all
}

/** The turn's pass, with the judge's verdict counted when it graded the turn. */
export const turnRight = (r: Pick<ConvoTurnRow, "pass" | "judge">) => r.pass && (!r.judge || r.judge.verdict !== "fail")

/** A conversation run as a `SavedCard`, one row per scored turn, so the Test runs page and the floors read it. Pure. */
export function summarizeConvos(rows: readonly ConvoTurnRow[], o: { variant: string; source: string; llm: boolean; at?: string }): SavedCard {
  const at = o.at ?? new Date().toISOString()
  const scored = rows.filter((r) => r.scored)
  const laneOk = (r: ConvoTurnRow) => r.checks.filter((c) => c.name === "chat lane" || c.name === "route").every((c) => c.ok)
  const bench = (suffix: string, label: string, pass: (r: ConvoTurnRow) => boolean): Scorecard =>
    scorecardOf(
      { id: `${o.variant}:convo-${suffix}`, label: `conversations · ${label}` },
      at,
      scored.map((r): Row => ({ caseId: r.id, input: r.text, expect: r.tags[0] ?? "turn", pick: pass(r) ? (r.tags[0] ?? "turn") : `not ${suffix}`, pass: pass(r), ms: r.observed.ms, tags: [...r.tags] })),
    )
  const convoIds = [...new Set(scored.map((r) => r.convo.id))]
  const whole = convoIds.filter((id) => scored.filter((r) => r.convo.id === id).every(turnRight)).length
  const write = scored.filter((r) => r.writeChecks)
  const card: SavedCard & { kind: "convo"; convos: { right: number; of: number } } = {
    version: 1,
    kind: "convo",
    variant: o.variant,
    at,
    source: o.source,
    llm: o.llm,
    n: scored.length,
    skipped: rows.length - scored.length,
    convos: { right: whole, of: convoIds.length },
    totals: {
      lane: scored.filter(laneOk).length,
      action: scored.filter(turnRight).length,
      clean: scored.filter((r) => r.observed.status !== "error").length,
      ...(write.length ? { write: { right: write.filter((r) => r.writeChecks!.every((c) => c.ok)).length, of: write.length } } : {}),
    },
    byLane: {},
    ...stageTable(scored.map((r) => r.stages)),
    cards: { lane: bench("lane", "lane and route", laneOk), action: bench("turn", "turn right", turnRight), clean: bench("clean", "no error", (r) => r.observed.status !== "error") },
    rows: scored.map((r) => ({
      id: r.id,
      text: r.text,
      expected: r.tags.join(" ") || "turn",
      expectedAction: [r.convo.turns[r.turn - 1]?.expect?.judge, ...r.checks.filter((c) => !c.ok).map((c) => `${c.name}: ${c.want}`)].filter(Boolean).join(" · ") || undefined,
      observed: observedLane(r.observed),
      laneRight: laneOk(r),
      actionRight: turnRight(r),
      invented: [],
      ...(r.observed.route ? { route: r.observed.route } : {}),
      reply: r.observed.text,
      ms: r.observed.ms,
      stages: r.stages,
      status: r.observed.status,
      writes: r.observed.writes,
      cards: r.observed.cards,
      ...(r.observed.plan ? { plan: r.observed.plan } : {}),
      neurons: [...neuronsOf(r.observed.trace), ...(r.observed.diff ? diffNeurons(r.observed.diff, r.convo.turns[r.turn - 1]?.expect?.writes?.map(parseWriteExpect), r.observed.ms, r.observed.present) : [])],
      ...(observedChatLane(r.observed.trace) ? { chatLane: observedChatLane(r.observed.trace) } : {}),
      ...(r.writeChecks ? { writeRight: r.writeChecks.every((c) => c.ok), writeChecks: r.writeChecks } : {}),
      ...(r.observed.diff && Object.keys(r.observed.diff).length ? { diff: summarizeDiff(r.observed.diff) } : {}),
      ...(r.convo.priority ? { priority: true } : {}),
      convo: { id: r.convo.id, title: r.convo.title, turn: r.turn, of: r.convo.turns.length, tags: r.tags, before: r.convo.turns.slice(0, r.turn - 1).map((t) => t.text) },
      checks: r.checks,
      ...(r.judge ? { judge: r.judge } : {}),
    })),
  }
  return card
}

/** The one-line read of a failed turn, for printouts and the CI message. Pure. */
export const turnMiss = (r: ConvoTurnRow) =>
  `${r.id} “${r.text.slice(0, 60)}”: ${r.checks
    .filter((c) => !c.ok)
    .map((c) => `${c.name} wanted ${c.want}, got ${c.got.slice(0, 80)}`)
    .join("; ")}`
