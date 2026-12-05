/**
 * lib/bim-scorecard/gate.test.ts — The gate: LLM on never scores below LLM off, and silent drops never rise
 *
 * Both committed sets (`fixture.ts`, `fixture-s1.ts`) run twice through the real BIM chat turn, LLM off and LLM
 * on. In CI there is no model (fetch throws), so the LLM-on turn must fall back to the code lanes and lose nothing:
 * a model path that drops a line the code lanes kept fails here. Every score the card prints is compared (lane,
 * action, no invented write, chat lane, store diff, each field caught). Then the silent drops of each run are held
 * to `SILENT_DROP_BASELINE`, which only shrinks. `BIM_SCORECARD_PRINT=1` prints both whole cards. The live
 * model comparison is `npm run bim:scorecard -- --llm`, which prints the same numbers.
 */

import { beforeEach, describe, expect, it, vi } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { useBimChatStore } from "@/lib/ingest/bim-chat"
import { createListItem } from "@/lib/item-utils"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { formatCard, summarize, type SavedCard } from "./card"
import { FIELDS } from "./fields"
import { FIXTURE_LINES } from "./fixture"
import { S1_FIXTURE_LINES } from "./fixture-s1"
import { SILENT_DROP_BASELINE } from "./gate-baseline"
import { holdFloors } from "./floors-ci"
import { replayLines } from "./replay"
import type { LabelledLine } from "./score"

const PRINT = !!process.env.BIM_SCORECARD_PRINT

/** The same small vault `s1-regression.test.ts` seeds, so the list questions have a list to find. */
function seedS1() {
  const store = useTaskStore.getState()
  for (const [id, name, items] of [
    ["s1-books", "Books I Own", ["The Bell Jar", "Middlemarch"]],
    ["s1-cooking", "Cooking ideas", ["Miso soup", "Roast squash"]],
  ] as const) {
    store.addList({ id, name, color: "#888888", createdAt: new Date("2026-11-01") })
    for (const t of items) store.addTask(createListItem(t, [id]) as Task)
  }
}

const SETS: { name: keyof typeof SILENT_DROP_BASELINE; lines: LabelledLine[]; seed?: () => void }[] = [
  { name: "fixture", lines: FIXTURE_LINES },
  { name: "fixture-s1", lines: S1_FIXTURE_LINES, seed: seedS1 },
]

/** Every score on the card, as right-of-total, so LLM on and off line up one by one. */
function scores(card: SavedCard): Record<string, [number, number]> {
  const t = card.totals
  const out: Record<string, [number, number]> = { lane: [t.lane, card.n], action: [t.action, card.n], clean: [t.clean, card.n] }
  if (t.chatLane) out["chat lane"] = [t.chatLane.right, t.chatLane.of]
  if (t.write) out["store diff"] = [t.write.right, t.write.of]
  for (const f of FIELDS) if (t.fields?.[f]) out[`field ${f}`] = [t.fields[f]!.caught, t.fields[f]!.of]
  return out
}

describe("BIM gate: LLM on ≥ LLM off, silent drops ≤ baseline", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", async () => {
      throw new Error("no network in tests")
    })
  })

  for (const set of SETS) {
    it(set.name, async () => {
      const reset = () => {
        resetAllStores()
        useBimChatStore.getState().clear()
        set.seed?.()
      }
      const off = summarize(await replayLines(set.lines, { variant: "code", label: "LLM off", llm: false, reset }), set.name, false)
      const on = summarize(await replayLines(set.lines, { variant: "llm", label: "LLM on", llm: true, reset }), set.name, true)
      const a = scores(off)
      const b = scores(on)
      const table = Object.keys(a).map((k) => `  ${k.padEnd(14)} off ${a[k]![0]}/${a[k]![1]}  on ${b[k]?.[0] ?? "–"}/${b[k]?.[1] ?? "–"}`)
      const drops = (c: SavedCard) => c.rows.filter((r) => r.silentDrop).map((r) => r.text)
      process.stdout.write(`gate ${set.name}\n${table.join("\n")}\n  silent drops   off ${drops(off).length}  on ${drops(on).length}\n`)
      if (PRINT) process.stdout.write(`${formatCard(off)}\n\n${formatCard(on)}\n`)

      // Every area (each lane, chat lane, field, check) keeps the lines it had right (`areas.ts`).
      holdFloors(set.name, off)

      for (const [k, [right]] of Object.entries(a)) expect(b[k]?.[0] ?? 0, `${set.name}: LLM on scores below LLM off on ${k}`).toBeGreaterThanOrEqual(right)

      const baseline = SILENT_DROP_BASELINE[set.name]
      for (const [variant, card] of [["LLM off", off], ["LLM on", on]] as const) {
        const now = drops(card)
        for (const text of now) expect(text in baseline, `${set.name} · ${variant}: new silent drop "${text}" (kept only a plain Text log)`).toBe(true)
        // A drop the model run fixes is not a reason to fail the code run; only LLM off must still drop a listed line.
        if (variant === "LLM off") for (const text of Object.keys(baseline)) expect(now.includes(text), `${set.name}: "${text}" no longer drops, remove it from SILENT_DROP_BASELINE`).toBe(true)
      }
      vi.unstubAllGlobals()
    }, 120_000)
  }
})
