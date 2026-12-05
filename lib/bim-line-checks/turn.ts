/**
 * lib/bim-line-checks/turn.ts — One line through the real BIM chat turn, with the store diff and the questions
 *
 * The turn is `replayLine` from `lib/bim-scorecard/replay.ts` (`sendToBim`, origin `eval`, LLM off here). Around
 * it, a store snapshot before and after (`store-diff.ts`), so a check reads what was written, not the reply chip.
 * The caller resets the stores before each line.
 */

import { replayLine } from "@/lib/bim-scorecard/replay"
import { FIELDS, fieldsCaught, isPlainLogOnly, type Field } from "@/lib/bim-scorecard/fields"
import type { Observed } from "@/lib/bim-scorecard/score"
import { diffSnapshots, snapshot, type StoreDiff } from "./store-diff"

export interface Turn {
  text: string
  reply: string
  status: string
  kind?: string
  route?: string
  diff: StoreDiff
  /** Changes a card proposed and did not file yet (a Report or stream card). */
  plan: { kind: string; title: string }[]
  /** Question sentences the reply asked (`questionsIn`). */
  questions: string[]
  /** A pick-one prompt ("Which mood for …? 1. Great 2. Good"). */
  picker: boolean
  /** Fields the turn wrote or proposed (`lib/bim-scorecard/fields.ts`). */
  fields: Field[]
  /** The turn kept only a plain Text log. Every committed case means more than that, so this is a silent drop. */
  silentDrop: boolean
}

/**
 * Pure: the question sentences in a reply. A sentence ending in "?" counts once. Quoted words the person sent
 * ("Kept: … slowcook maybe ?") are cut out first, so a question mark that is the person's own is not BIM asking.
 */
export function questionsIn(reply: string): string[] {
  const cut = reply.replace(/“[^”]*”|"[^"]*"/g, "\"…\"")
  const out: string[] = []
  for (const raw of cut.split(/\n+|(?<=[?.!])\s+/)) {
    const s = raw.trim()
    if (s.endsWith("?") && s.length > 1) out.push(s)
  }
  return out
}

/** Pure: a numbered pick-one prompt. */
export function isPicker(reply: string): boolean {
  return /^\s*1\.\s/m.test(reply) && /\?\s*$/m.test(reply.split(/\n\s*1\./)[0] ?? "")
}

export async function runTurn(text: string, now = new Date("2026-11-28T15:00:00")): Promise<Turn> {
  const before = snapshot()
  // `replayLine` reads the scorecard's stores around the turn for `o.diff` (fields, silent drop); `diff` here is this
  // folder's own record diff, which the checks read.
  const o: Observed = await replayLine({ text, ts: now.toISOString(), source: "line-checks", expectedLane: "", expectedAction: "", labelConfidence: 1 }, { llm: false, now })
  const diff = diffSnapshots(before, snapshot())
  return {
    text,
    reply: o.text,
    status: o.status,
    ...(o.kind ? { kind: o.kind } : {}),
    ...(o.route ? { route: o.route } : {}),
    diff,
    plan: (o.plan ?? []).map((e) => ({ kind: e.kind, title: e.title })),
    questions: questionsIn(o.text),
    picker: isPicker(o.text),
    fields: FIELDS.filter((f) => fieldsCaught(o).has(f)),
    silentDrop: isPlainLogOnly(o),
  }
}
