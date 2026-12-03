/**
 * S1 regression replay, code only, on the paraphrased fixture (`fixture-s1.ts`): the Nov 22 – Dec 1 misses, graded
 * on the chat lane that now owns each line and on the store diff after it. A drop below the floor fails CI. Raise
 * the floor when a fix lands. The real set runs with
 * `npm run bim:scorecard -- --file data/bim-test-sets/2026-12-01-s1-regression.jsonl`.
 */

import { beforeEach, describe, expect, it, vi } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { useBimChatStore } from "@/lib/ingest/bim-chat"
import { createListItem } from "@/lib/item-utils"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { formatCard, summarize } from "./card"
import { S1_FIXTURE_LINES } from "./fixture-s1"
import { replayLines } from "./replay"

/** Code only, 2026-12-01 baseline: chat lane 16 of 23, store diff 19 of 23. Floors, not targets. */
export const S1_FLOOR = { chatLane: 16, write: 19 }

/** A small vault, so the list questions have a list to find: two books and two cooking ideas. */
function seed() {
  const store = useTaskStore.getState()
  for (const [id, name, items] of [
    ["s1-books", "Books I Own", ["The Bell Jar", "Middlemarch"]],
    ["s1-cooking", "Cooking ideas", ["Miso soup", "Roast squash"]],
  ] as const) {
    store.addList({ id, name, color: "#888888", createdAt: new Date("2026-11-01") })
    for (const t of items) store.addTask(createListItem(t, [id]) as Task)
  }
}

function reset() {
  resetAllStores()
  useBimChatStore.getState().clear()
  seed()
}

describe("BIM S1 regression (code only, fixture)", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", async () => {
      throw new Error("no network in tests")
    })
  })

  it("keeps chat lane and store diff at or above the floor, with one store neuron per changed store", async () => {
    const run = await replayLines(S1_FIXTURE_LINES, { variant: "code", label: "Code only", llm: false, reset })
    const card = summarize(run, "fixture-s1", false)
    if (process.env.BIM_SCORECARD_PRINT) {
      process.stdout.write(`${formatCard(card)}\n`)
      for (const r of card.rows) process.stdout.write(`  ${r.chatLaneRight ? "ok  " : "MISS"} ${r.expectedChatLane} → ${r.chatLane ?? "none"} · write ${r.writeRight ?? "–"} · ${r.text.slice(0, 45)} | ${(r.diff ?? []).join(" | ").slice(0, 80)} | ${r.reply.slice(0, 60).replace(/\n/g, " ")}\n`)
    }
    expect(card.n).toBe(S1_FIXTURE_LINES.length)
    expect(card.totals.chatLane?.of).toBe(S1_FIXTURE_LINES.length)
    expect(card.totals.chatLane!.right).toBeGreaterThanOrEqual(S1_FLOOR.chatLane)
    expect(card.totals.write!.right).toBeGreaterThanOrEqual(S1_FLOOR.write)
    expect(card.byChatLane?.kitchen?.n).toBeGreaterThan(0)
    // Every row that changed a store carries a `store · <name>` check neuron.
    for (const r of card.rows) if (r.diff?.length) expect(r.neurons?.some((n) => n.kind === "check" && n.actor.startsWith("store · "))).toBe(true)
    vi.unstubAllGlobals()
  }, 60_000)
})
