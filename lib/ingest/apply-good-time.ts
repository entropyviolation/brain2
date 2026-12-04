/**
 * lib/ingest/apply-good-time.ts — `gt:` Good Time Journal line
 *
 * `gt: rewrote the intro e5 +2 flow` saves one entry to the Life Design
 * store (`lib/life-design/store.ts`). The reply echoes the marks. When the
 * entry is too general to learn from, the reply adds one AEIOU question so
 * the next line can be sharper. The question is a nudge, not a hold: the
 * entry is already saved, and nothing waits for an answer.
 */
import {
  formatGoodTime,
  isVagueEntry,
  parseGoodTimeLine,
  sharpenQuestion,
} from "@/lib/life-design/good-time"
import { useLifeDesignStore } from "@/lib/life-design/store"
import type { ApplyResult } from "./types"

export const GOOD_TIME_EXAMPLE = "gt: rewrote the intro e5 +2 flow"

export function applyGoodTime(payload: string, now = new Date()): ApplyResult {
  const parsed = parseGoodTimeLine(payload)
  if (!parsed) {
    return {
      status: "error",
      kind: "good-time",
      reply: `Good time what? Example: ${GOOD_TIME_EXAMPLE} (e1–e5 engaged, +2..-2 energy, flow).`,
    }
  }
  const store = useLifeDesignStore.getState()
  const row = store.addGoodTime({ ...parsed, at: now.toISOString(), source: "bim" })
  const lines = [`Good time: ${formatGoodTime(row)}`]
  if (row.engagement == null || row.energy == null) {
    lines.push("Rate it next time: e1–e5 for engaged, +2..-2 for energy.")
  }
  if (isVagueEntry(row)) {
    lines.push(`Sharper: ${sharpenQuestion(row, store.goodTime.length).question}`)
  }
  return {
    status: "ok",
    kind: "good-time",
    reply: lines.join("\n"),
    summary: `Good time → ${row.activity}`,
    itemIds: [row.id],
  }
}
