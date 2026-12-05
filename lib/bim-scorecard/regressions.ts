/**
 * lib/bim-scorecard/regressions.ts — The regressions set: corrected lines the person confirmed as tests (pure)
 *
 * The standing way in. A line the person corrected in BIM chat (sent again, skipped, undone, a rejected card, a
 * corrected route; `lib/verdict-replay/`) is kept on the Resends view as a draft. The person says what BIM should
 * have done (the lane, maybe the chat lane, the action, maybe the store change) and it becomes one row of
 * `data/bim-test-sets/regressions.jsonl` (gitignored). Every scorecard run adds that file to its lines
 * (`real-lines.live.test.ts`), each row a priority line, so a fixed miss stays fixed.
 */

import type { Correction } from "@/lib/verdict-replay/find"
import { CHAT_LANES } from "@/lib/ingest/bim-lanes"
import { ACCEPTS, type LabelledLine } from "./score"
import { parseWriteExpect } from "./snapshot"

export const REGRESSIONS_FILE = "data/bim-test-sets/regressions.jsonl"

/** The coarse lanes a line can be labelled with: every lane the scorer knows, but photo (a text replay has none). */
export const LABEL_LANES: readonly string[] = Object.keys(ACCEPTS).filter((l) => l !== "photo")

export interface RegressionLabel {
  expectedLane: string
  expectedAction: string
  expectedChatLane?: string
  /** The short form of `parseWriteExpect`, one per entry (`"todo +1 'tix'"`, `"none"`). */
  expectWrites?: string[]
  notes?: string
}

/** One row of the regressions file: a labelled line plus the correction it came from. */
export type RegressionLine = LabelledLine & { caseId: string; missedAs: string; confirmedAt: string }

/** What is wrong with a label, in plain words; empty when it can be saved. */
export function labelProblems(l: RegressionLabel): string[] {
  const out: string[] = []
  if (!LABEL_LANES.includes(l.expectedLane)) out.push("Pick the lane BIM should have taken.")
  if (!l.expectedAction.trim()) out.push("Say what BIM should have done.")
  if (l.expectedChatLane && !CHAT_LANES.some((c) => c.id === l.expectedChatLane)) out.push(`No chat lane is called "${l.expectedChatLane}".`)
  for (const w of l.expectWrites ?? []) {
    try {
      parseWriteExpect(w)
    } catch {
      out.push(`Cannot read the store change "${w}". Try "todo +1 'tix'" or "none".`)
    }
  }
  return out
}

/** The draft label a correction suggests: a corrected route names its lane; the rest start blank but for the action. */
export function draftLabel(c: Correction): RegressionLabel {
  const lane = c.why === "route" && LABEL_LANES.includes(c.expected) ? c.expected : ""
  return { expectedLane: lane, expectedAction: c.why === "skip" ? "no card or question" : "" }
}

export function regressionLine(c: Correction, label: RegressionLabel, confirmedAt: string): RegressionLine {
  const writes = (label.expectWrites ?? []).map((w) => w.trim()).filter(Boolean)
  return {
    text: c.line,
    ts: new Date(c.at || Date.parse(confirmedAt)).toISOString(),
    source: "regression",
    expectedLane: label.expectedLane,
    expectedAction: label.expectedAction.trim(),
    ...(label.expectedChatLane ? { expectedChatLane: label.expectedChatLane as LabelledLine["expectedChatLane"] } : {}),
    ...(writes.length ? { expectWrites: writes } : {}),
    labelConfidence: 1,
    priority: true,
    missedAs: c.why,
    caseId: c.id,
    confirmedAt,
    notes: [label.notes?.trim(), `BIM did: ${c.got.slice(0, 200)}`].filter(Boolean).join(" · "),
  }
}

/** Adds the regressions to a run's lines: a line already in the run (same words) is not added twice. */
export function withRegressions<T extends { text: string }>(lines: readonly T[], regressions: readonly T[]): T[] {
  const have = new Set(lines.map((l) => l.text.trim().toLowerCase()))
  return [...lines, ...regressions.filter((r) => !have.has(r.text.trim().toLowerCase()))]
}
