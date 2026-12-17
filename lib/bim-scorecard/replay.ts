/**
 * lib/bim-scorecard/replay.ts — Replay labelled lines through the real BIM chat turn and score them
 *
 * Each line goes through `sendToBim` (`lib/ingest/bim-chat.ts`), the same turn the console and the phone run:
 * every lane, the switchboard when `llm` is on, the executor, the follow-through read and the cues. Before each
 * line the caller's `reset` puts the stores back, so a line is scored alone, never on what the line before wrote.
 *
 * The bench is `lib/agents/bench.ts`: `runSuite` runs the lane check (pick = the observed lane, expect = the
 * labelled one), and `scorecardOf` makes the action and no-invented-write cards from the same turns. So the
 * scorecards compare with `compareCards` like any other bench run. Run in vitest (jsdom): the stores need it.
 */

import { mem } from "@/lib/ingest/bim-chat-memory"
import { runSuite, scorecardOf, type BenchCase, type Row, type Scorecard, type Variant } from "@/lib/agents/bench"
import { getTrace } from "@/lib/agents/trace-store"
import { BIM_CHAT_ID, sendToBim } from "@/lib/ingest/bim-chat"
import { useIngestStore } from "@/lib/ingest/ingest-store"
import { isWriteKind } from "@/lib/ingest/phone-undo"
import { useReportStore } from "@/lib/report-bimby/store"
import { resetCommandsForTests } from "@/lib/commands-bimby/run"
import { resetFinanceRunForTests } from "@/lib/finance-bimby/run"
import { resetPeriodSongMemory } from "@/lib/ingest/apply-period-song"
import { resetKeepForTests } from "@/lib/ingest/bim-keep"
import { resetRoomForTests } from "@/lib/room-bimby/run"
import { useTimerStore } from "@/lib/timer-bimby/store"
import { closeRecap } from "@/lib/recap-bimby/run"
import { resetNotesForTests } from "@/lib/notes-bimby/run"
import { useReframeStore } from "@/lib/reframe-bimby/store"
import { diffSnapshots, presentCounts, readStores } from "./store-diff"
import { writeExpects, scoreLine, scoreSocial, stagesOf, type LabelledLine, type LineScore, type Observed, type PlannedEffect, type SocialScore, type Stages } from "./score"

/** Lanes a text replay cannot judge: a photo line is only its caption here. */
export const SKIPPED_LANES = new Set(["photo"])

export interface ReplayRow {
  id: string
  line: LabelledLine
  observed: Observed
  score: LineScore
  stages: Stages
  /** Set for a line labelled with `expect.social`. */
  social?: SocialScore
}

export interface ReplayRun {
  variant: string
  at: string
  /** Lane, action and no-invented-write, each a bench scorecard. */
  lane: Scorecard
  action: Scorecard
  clean: Scorecard
  /** Over the lines that name `expectedChatLane` / `expectWrites` only; absent when none do. */
  chatLane?: Scorecard
  write?: Scorecard
  rows: ReplayRow[]
  skipped: number
}

/** A case id that stays the same when the file is reordered or grows: the minute and a short hash of the words. */
export function caseId(line: Pick<LabelledLine, "ts" | "text">): string {
  let h = 2166136261
  for (const ch of line.text) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619) >>> 0
  return `${line.ts.slice(0, 16)}#${h.toString(36)}`
}

/**
 * What lanes hold in memory between lines, outside the stores a caller's `reset` puts back: the commands lane
 * waiting for a paste, a running timer, the money lane's open question, the last room or To Do shown. Cleared
 * before each line, so "get soda water" is never kept as the command the line before asked for.
 */
export function resetLaneMemory(): void {
  resetCommandsForTests()
  resetFinanceRunForTests()
  resetKeepForTests()
  resetRoomForTests()
  resetPeriodSongMemory()
  closeRecap()
  resetNotesForTests()
  useReframeStore.setState({ reframes: [] })
  useReportStore.setState({ plans: {}, order: [] })
  useTimerStore.setState({ timers: [] })
  // An open "Where should … go?" (or any ask-back) must not take the next line as its answer.
  mem.ask = null
}

/** The applied writes of this chat newer than `before` (the newest event id when the turn began), oldest first. */
export function writesAfter(before: string | undefined): Observed["writes"] {
  const events = useIngestStore.getState().events
  const cut = before ? events.findIndex((e) => e.id === before) : -1
  const fresh = cut < 0 ? (before ? [] : events) : events.slice(0, cut)
  return fresh
    .filter((e) => e.chatId === BIM_CHAT_ID && e.status === "applied" && isWriteKind(e.kind))
    .reverse()
    .map((e) => ({ kind: e.kind, raw: e.raw, summary: e.summary }))
}

/** The store diff over the turn, and the counts the line's `=` expectations read from the stores after it. */
function settled(was: ReturnType<typeof readStores>, line: LabelledLine): Pick<Observed, "diff" | "present"> {
  const now = readStores()
  const expects = writeExpects(line)?.filter((w) => w.op === "=")
  return { diff: diffSnapshots(was, now), ...(expects?.length ? { present: presentCounts(now, expects) } : {}) }
}

/** One line through the real turn. Never throws: a throw is an `error` reply. */
export async function replayLine(line: LabelledLine, opts: { llm: boolean; now?: Date }): Promise<Observed> {
  const before = useIngestStore.getState().events[0]?.id
  const was = readStores()
  const t0 = Date.now()
  try {
    // A chat id per line. The Setup BIMBY owns every line in its chat (`trySetup`), so a "setup" line in a set
    // would otherwise swallow every line after it: 137 of 192 in the Dec 4 set. The id is unique per case, so
    // setup started by one line is "elsewhere" for the next, and the line is scored alone.
    const reply = await sendToBim(line.text, opts.now ?? new Date(line.ts), { llm: opts.llm, origin: "eval", chatId: `eval-${caseId(line)}` })
    const ms = Date.now() - t0
    const cards = [reply.reportId, reply.wireId, reply.dayId, reply.habitLineId ? `habit:${reply.habitLineId}` : undefined].filter((c): c is string => !!c)
    const card = reply.reportId ? useReportStore.getState().plans[reply.reportId] : undefined
    const plan: PlannedEffect[] | undefined = card?.effects.map((e) => ({ kind: e.kind, title: e.title, fields: Object.fromEntries(e.fields.map((f) => [f.key, f.value])) }))
    return {
      text: reply.text,
      status: reply.status ?? "ok",
      ...(reply.kind ? { kind: reply.kind } : {}),
      ...(reply.route ? { route: reply.route } : {}),
      cards,
      writes: writesAfter(before),
      trace: reply.traceId ? getTrace(reply.traceId) : undefined,
      ms,
      ...(plan ? { plan } : {}),
      ...(reply.choices?.length ? { choices: reply.choices.length } : {}),
      ...settled(was, line),
    }
  } catch (error) {
    return { text: error instanceof Error ? error.message : String(error), status: "error", cards: [], writes: writesAfter(before), ms: Date.now() - t0, ...settled(was, line) }
  }
}

/**
 * Replay every line and score it. `reset` runs before each line. `onRow` hears each scored line (for progress).
 * Photo lines are left out and counted in `skipped`.
 */
export async function replayLines(
  lines: LabelledLine[],
  opts: { variant: string; label?: string; llm: boolean; reset: (line?: LabelledLine) => void | Promise<void>; onRow?: (row: ReplayRow, done: number) => void },
): Promise<ReplayRun> {
  const kept = lines.map((line) => ({ line, id: caseId(line) })).filter((x) => !SKIPPED_LANES.has(x.line.expectedLane))
  const byId = new Map(kept.map((x) => [x.id, x]))
  const rows: ReplayRow[] = []
  // `runSuite` hands the variant the input only, so the cases carry the id as input and the text is looked up.
  const cases: BenchCase[] = kept.map((x) => ({ id: x.id, input: x.id, expect: x.line.expectedLane, tags: [x.line.expectedLane, x.line.source] }))
  const variant: Variant = {
    id: `${opts.variant}:lane`,
    label: `${opts.label ?? opts.variant} · lane`,
    run: async (id) => {
      const { line } = byId.get(id)!
      await opts.reset(line)
      resetLaneMemory()
      const observed = await replayLine(line, { llm: opts.llm })
      const score = scoreLine(line, observed)
      const row: ReplayRow = { id, line, observed, score, stages: stagesOf(observed.trace, observed.ms), ...(line.expect?.social ? { social: scoreSocial(line.expect.social, observed) } : {}) }
      rows.push(row)
      opts.onRow?.(row, rows.length)
      // The bench passes a pick that equals the expected lane; an accepted near-lane (a dream filed as a log) counts as that.
      return { pick: score.laneRight ? line.expectedLane : score.lane, note: [score.lane, observed.route ?? observed.kind].filter(Boolean).join(" · ") }
    },
  }
  const lane = await runSuite(variant, cases)
  const by = new Map(rows.map((r) => [r.id, r]))
  const derive = (suffix: string, label: string, pass: (r: ReplayRow) => boolean, only?: (r: ReplayRow) => boolean): Scorecard =>
    scorecardOf(
      { id: `${opts.variant}:${suffix}`, label: `${opts.label ?? opts.variant} · ${label}` },
      lane.at,
      lane.rows.filter((lr) => !only || (by.has(lr.caseId) && only(by.get(lr.caseId)!))).map((lr): Row => {
        const r = by.get(lr.caseId)
        return { ...lr, pick: r ? (pass(r) ? lr.expect : `not ${suffix}`) : null, pass: r ? pass(r) : false }
      }),
    )
  return {
    variant: opts.variant,
    at: lane.at,
    lane,
    action: derive("action", "action", (r) => r.score.actionRight),
    clean: derive("clean", "no invented write", (r) => !r.score.invented.length),
    ...(rows.some((r) => r.line.expectedChatLane) ? { chatLane: derive("chat-lane", "chat lane", (r) => !!r.score.chatLaneRight, (r) => !!r.line.expectedChatLane) } : {}),
    ...(rows.some((r) => r.score.write) ? { write: derive("write", "store diff", (r) => !!r.score.write?.ok, (r) => !!r.score.write) } : {}),
    rows,
    skipped: lines.length - kept.length,
  }
}
