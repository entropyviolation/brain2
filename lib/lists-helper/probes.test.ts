/**
 * lib/lists-helper/probes.test.ts — The Lists BIMBY probe set (soft parse plan S0)
 *
 * Several wordings per Lists tool, famous names only. Each probe says which tool a person meant. The parser
 * may miss one (`none`, `error`, a question): that is a miss, counted, not a failure. It may never pick a
 * different tool: that is a wrong write, and the test fails. The hit floor only rises: when the parser reads
 * more probes, raise `HIT_FLOOR` to the new count. Plan: `docs/BIMBY_SOFT_PARSE_PLAN.md` S0.
 */

import { describe, expect, it } from "vitest"
import { parseIntent, type Intent } from "./parse"
import { PROBES } from "./probe-lines"
import { probeWorld as world } from "./probe-world"
import type { ToolCall } from "./types"

type ToolName = ToolCall["tool"]

type Outcome = "hit" | "miss" | "wrong"

function outcome(intent: Intent, want: ToolName): { outcome: Outcome; got: string } {
  if (intent.kind !== "tool") return { outcome: "miss", got: intent.kind }
  const got = intent.call.tool
  return { outcome: got === want ? "hit" : "wrong", got }
}

/**
 * Probes read right today. Raise this when the parser reads more; never lower it. A drop means a change made
 * the parser read fewer of these wordings.
 */
const HIT_FLOOR = 18

/**
 * Probes that today read as another tool. Each is a known wrong write the soft parse plan must remove; the
 * test fails on any wrong write not listed here, and on any listed one that has since been fixed (so the list
 * only shrinks).
 */
const KNOWN_WRONG: string[] = [
  "combine the lists Groceries and Wishlist into one → shopping-list (meant merge-lists)",
  "what's the id of the item Dune → find-items (meant lookup-id)",
  "make every item on Wishlist a gift → shopping-list (meant retype-items)",
]

describe("Lists BIMBY probe set", () => {
  const rows = PROBES.map((p) => ({ ...p, ...outcome(parseIntent(world, p.line, { listId: p.listId, now: new Date(2026, 10, 2, 12) }), p.tool) }))

  it("has five or more wordings for each probed tool", () => {
    const by = new Map<string, number>()
    for (const p of PROBES) by.set(p.tool, (by.get(p.tool) ?? 0) + 1)
    for (const [, n] of by) expect(n).toBeGreaterThanOrEqual(5)
  })

  it("never reads a probe as a different tool, except the known ones", () => {
    const wrong = rows.filter((r) => r.outcome === "wrong").map((r) => `${r.line} → ${r.got} (meant ${r.tool})`)
    expect(wrong).toEqual(KNOWN_WRONG)
  })

  it("reads at least the hit floor", () => {
    const hits = rows.filter((r) => r.outcome === "hit").length
    if (process.env.PROBE_REPORT) {
      for (const r of rows) console.log(`${r.outcome.padEnd(5)} ${r.tool.padEnd(16)} ${r.got.padEnd(16)} ${r.line}`)
      console.log(`hits ${hits} / ${rows.length}`)
    }
    expect(hits).toBeGreaterThanOrEqual(HIT_FLOOR)
  })
})
