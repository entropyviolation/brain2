/**
 * lib/bim-scorecard/convos.test.ts — CI: the committed conversations, turn by turn, with what came before
 *
 * Every conversation in `fixture-convos.ts` runs through the chat store's own `send`, LLM off and no network. A turn
 * that misses must be listed in `CONVO_BASELINE` with why; a listed turn that now passes fails too ("take it out"), so
 * the list only shrinks. Then the area floors (`floors-ci.ts`) hold every skill's passes. `BIM_SCORECARD_PRINT=1`
 * prints every turn.
 */
import { describe, expect, it, vi } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { useBimChatStore } from "@/lib/ingest/bim-chat"
import { replayConvos, summarizeConvos, turnMiss } from "./convo"
import { FIXTURE_CONVOS } from "./fixture-convos"
import { holdFloors } from "./floors-ci"

/** Turns that miss today, by id, and why. Only shrinks: fix one, take it out. Measured 2026-12-05. */
export const CONVO_BASELINE: Record<string, string> = {
  "prefix-then-item#2": "the line after a bare “brain2:” is not merged with it; the habits lane takes “habit settings…”",
  "evening-plan#1": "“ios app … phone” in a long plan matches the iPhone reinstall command (Commands lane)",
  "evening-plan#2": "after the evening plan, the hotkey question goes to the Heard lane, not Keys",
}

describe("BIM conversations (code only, fixture)", () => {
  it("every turn is right or listed, and no area loses a turn", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new Error("no network in tests")
    })
    const rows = await replayConvos(FIXTURE_CONVOS, {
      llm: false,
      reset: () => {
        resetAllStores()
        useBimChatStore.getState().clear()
      },
    })
    vi.unstubAllGlobals()
    if (process.env.BIM_SCORECARD_PRINT) for (const r of rows) process.stdout.write(`${r.scored ? (r.pass ? "ok  " : "MISS") : "ctx "} ${r.id} ${r.observed.route ?? ""} | ${r.observed.text.slice(0, 80).replace(/\n/g, " ")}\n`)
    const missed = rows.filter((r) => r.scored && !r.pass)
    const fresh = missed.filter((r) => !(r.id in CONVO_BASELINE))
    expect(fresh.map(turnMiss), "a turn missed that is not in CONVO_BASELINE").toEqual([])
    const fixed = Object.keys(CONVO_BASELINE).filter((id) => rows.some((r) => r.id === id && r.pass))
    expect(fixed, "these turns pass now: take them out of CONVO_BASELINE").toEqual([])
    holdFloors("convos", summarizeConvos(rows, { variant: "code", source: "fixture-convos", llm: false }))
  }, 120_000)
})
