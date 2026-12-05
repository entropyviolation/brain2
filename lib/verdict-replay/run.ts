/**
 * lib/verdict-replay/run.ts — Corrections as a `verdict-replay` TestRun, and the kept-case row (pure)
 *
 * One case per corrected line. `expected` is what the person said (a thumbs down and its comments, or a route);
 * `got` is what BIM showed; the status is `fail`, because the person said so. An older kept resend keeps one neuron per send, so the Tests page shows the eight
 * sends of one line in time order. Kept cases go to `data/verdict-replay/kept.jsonl` (gitignored), one
 * `KeptCase` per line, through `/api/bim-test-replay`.
 */

import type { TestCase, TestNeuron, TestRun } from "@/lib/test-runs/types"
import type { ChatMsg } from "./transcript"
import type { Correction } from "./find"

export const REPLAY_SET = "verdict-replay:bim-chat"
export const KEPT_FILE = "data/verdict-replay/kept.jsonl"

export const WHY_LABEL: Record<Correction["why"], string> = {
  down: "thumbs down",
  resend: "sent again",
  skip: "skipped",
  undo: "undone",
  reject: "card rejected",
  route: "route corrected",
}

export interface KeptCase {
  v: 1
  keptAt: string
  why: Correction["why"]
  case: TestCase
}

function neuronsOf(c: Correction): TestNeuron[] {
  if (c.sends?.length) {
    return c.sends.map((s, k) => ({
      id: `${c.id}.${k + 1}`,
      kind: "send",
      actor: "you",
      t0: s.at - c.at,
      t1: s.at - c.at,
      status: k < c.sends!.length - 1 ? "error" : "ok",
      note: `${s.status ? `{${s.status}}` : (s.kind ?? "reply")}: ${s.reply.slice(0, 140)}`,
      data: s.reply,
    }))
  }
  return [
    {
      id: `${c.id}.1`,
      kind: "reply",
      actor: c.gotKind ?? "bim",
      t0: 0,
      t1: 0,
      status: "error",
      note: c.got.slice(0, 140),
      data: c.got,
    },
    {
      id: `${c.id}.2`,
      kind: "verdict",
      actor: "you",
      t0: 0,
      t1: 0,
      status: "ok",
      note: WHY_LABEL[c.why],
      ...(c.note ? { data: c.note } : {}),
    },
  ]
}

export function toCase(c: Correction): TestCase {
  return {
    id: c.id,
    input: c.line,
    expected: c.expected,
    got: c.got,
    status: "fail",
    tags: [c.why, ...(c.gotKind ? [c.gotKind] : [])],
    note: [WHY_LABEL[c.why], c.note, c.chat].filter(Boolean).join(" · "),
    neurons: neuronsOf(c),
  }
}

export function toReplayRun(corrections: readonly Correction[], opts: { at: string; sources?: string[] }): TestRun {
  const by: Record<string, number> = {}
  for (const c of corrections) by[c.why] = (by[c.why] ?? 0) + 1
  return {
    v: 1,
    id: `verdict-replay-${opts.at}`,
    source: "verdict-replay",
    set: REPLAY_SET,
    title: "Lines the person corrected",
    variant: opts.sources?.join(" · "),
    at: opts.at,
    models: [],
    tags: Object.keys(by),
    origin: "lab",
    link: "/lab/bim-tests",
    summary: by,
    cases: corrections.map(toCase),
  }
}

export function keptRow(c: Correction, keptAt: string): KeptCase {
  return { v: 1, keptAt, why: c.why, case: toCase(c) }
}

/** The text export wins where both exports hold a time; the JSONL export adds only what came before it. */
export function mergeTranscripts(text: readonly ChatMsg[], rows: readonly ChatMsg[]): ChatMsg[] {
  const start = text.length ? Math.min(...text.map((m) => m.at)) : Infinity
  const older = rows.filter((m) => m.at < start)
  return [...older, ...text.map((m) => ({ ...m, i: m.i + older.length }))]
}
