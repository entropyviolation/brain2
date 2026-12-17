// @vitest-environment jsdom
/**
 * Correction reach (R4, `docs/RULE_LADDER_PLAN.md`). Demo fiction only.
 */
import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { resetActionHistory } from "@/lib/action-history"
import { allItemActivity } from "@/lib/item-activity"
import { useTaskStore } from "@/lib/task-store"
import { CLAIM_ATTR, CLAIM_TYPE_ID } from "@/lib/modas/claim-type"
import { placeClaim } from "@/lib/modas/self-image/place"
import { applyCorrection } from "@/lib/correct/apply"
import { backAim } from "@/lib/selves/act"
import type { MirrorLine } from "@/lib/selves/mirror"
import { claimExposure, correctionReach, correctionsIn, CORRECT_WRITER_NAME, formatReach, names, type ReachItem, type ReachRow } from "./reach"

const TODAY = "2026-12-16"

const claimItem = (id: string, text: string, attrs: Record<string, unknown> = {}): ReachItem => ({
  id,
  title: text,
  type: CLAIM_TYPE_ID,
  attributes: { [CLAIM_ATTR.text]: text, [CLAIM_ATTR.status]: "held", ...attrs } as ReachItem["attributes"],
})

describe("names", () => {
  it("reads an id bare, prefixed, or with a day", () => {
    expect(names("c1", "c1")).toBe(true)
    expect(names("person:c1", "c1")).toBe(true)
    expect(names("mirror:c1@2026-12-16", "c1")).toBe(true)
    expect(names("c10", "c1")).toBe(false)
    expect(names("message:bim:c1x", "c1")).toBe(false)
  })
})

describe("correctionReach (pure)", () => {
  const at = "2026-12-16T10:00:00.000Z"
  const items: ReachItem[] = [
    claimItem("a", "I love hoodies", { [CLAIM_ATTR.status]: "rejected" }),
    claimItem("b", "Wears hoodies to work", { [CLAIM_ATTR.standsOn]: ["a"], [CLAIM_ATTR.status]: "proposed", [CLAIM_ATTR.recheck]: "stands on a corrected claim" }),
    claimItem("c", "Dresses casually", { [CLAIM_ATTR.standsOn]: ["b"] }),
    { id: "todo", title: "Buy a hoodie", type: "task" },
    { id: "gift", title: "Hoodie for the trip", type: "gift-idea", completed: true },
    { id: "note", title: "Packing list" },
    { id: "fixed", title: "Hoodie note", type: "note" },
  ]
  const ledger: Record<string, ReachRow[]> = {
    todo: [{ at: "2026-12-01T00:00:00.000Z", derivedFrom: ["mirror:m1@2026-12-01", "a"] }],
    gift: [{ at: "2026-12-02T00:00:00.000Z", derivedFrom: ["a"] }],
    note: [{ at: "2026-12-03T00:00:00.000Z", derivedFrom: ["todo"] }],
    fixed: [
      { at: "2026-12-04T00:00:00.000Z", derivedFrom: ["a"] },
      { at: "2026-12-16T10:00:00.000Z", attribution: { name: CORRECT_WRITER_NAME } },
    ],
    ghost: [{ at: "2026-12-05T00:00:00.000Z", derivedFrom: ["a"] }],
  }
  const rep = correctionReach({ id: "said", corrects: ["a"], at }, items, ledger, TODAY)

  it("walks standsOn and derivedFrom at any depth", () => {
    expect(rep.reached.map((r) => [r.id, r.edge, r.via, r.depth])).toEqual([
      ["b", "stands-on", "a", 1],
      ["fixed", "derived-from", "a", 1],
      ["ghost", "derived-from", "a", 1],
      ["gift", "derived-from", "a", 1],
      ["todo", "derived-from", "a", 1],
      ["c", "stands-on", "b", 2],
      ["note", "derived-from", "todo", 2],
    ])
  })

  it("says which still hold the old belief", () => {
    expect(rep.holding.map((r) => [r.id, r.room, r.why])).toEqual([
      ["todo", "task", "nothing changed it after the correction"],
      ["c", "claim", "still held, no recheck"],
      ["note", "item", "nothing changed it after the correction"],
    ])
    const why = Object.fromEntries(rep.reached.filter((r) => !r.holds).map((r) => [r.id, r.why]))
    expect(why).toEqual({ b: "waits on recheck", fixed: "the Correct BIMBY wrote to it", ghost: "no longer in the vault", gift: "done" })
  })

  it("writes the report", () => {
    const md = formatReach([rep])
    expect(md).toContain("1 corrections, 7 records reached, 3 still hold the old belief.")
    expect(md).toContain("| said | Buy a hoodie | task | derived-from a (depth 1) | nothing changed it after the correction |")
    expect(formatReach([])).toContain("Every reached record changed with its correction.")
  })
})

describe("correction reach on the real write door", () => {
  const NOW = new Date(2026, 11, 16, 14)
  beforeEach(() => {
    resetAllStores()
    resetActionHistory()
  })

  it("the Correct BIMBY reaches the claims that stand on it and the Mirror To Do backed from the claim", () => {
    const told = placeClaim({ text: "I love hoodies", me: "material", kind: "pattern", order: "said", by: "told", supportedBy: ["message:bim:1"], seenFirst: "2026-10-01", seenLast: "2026-12-01" }, NOW).itemId!
    const leans = placeClaim({ text: "Dresses casually at work", me: "material", kind: "pattern", order: "inferred", by: "derived", supportedBy: ["message:bim:2"], standsOn: [told], seenFirst: "2026-10-02", seenLast: "2026-12-01" }, NOW).itemId!
    const line: MirrorLine = { id: "m1", kind: "lean", text: "You lean toward hoodies", quotes: [], counts: {}, aim: "Find a better hoodie", me: "material", claimKind: "values", claimId: told }
    const todo = backAim(line, NOW).id

    const done = applyCorrection({ kind: "wrong", topic: "like hoodies", said: "stop assuming I like hoodies" }, NOW)
    expect(done.ok).toBe(true)

    const items = useTaskStore.getState().tasks as ReachItem[]
    const ledger = allItemActivity() as Record<string, ReachRow[]>
    const [correction] = correctionsIn(items, ledger)
    expect(correction.corrects).toEqual([told])

    const rep = correctionReach(correction, items, ledger, "2026-12-16")
    expect(rep.reached.map((r) => r.id).sort()).toEqual([leans, todo].sort())
    // The law holds: the Correct BIMBY marked the To Do it backed (R4's gap, closed 2026-12-16).
    expect(rep.holding).toEqual([])
    expect(rep.reached.find((r) => r.id === todo)?.why).toBe("the Correct BIMBY wrote to it")
  })
})

describe("claimExposure", () => {
  it("lists the records that stand on any claim, not the claims", () => {
    const items: ReachItem[] = [claimItem("a", "x"), claimItem("b", "y", { [CLAIM_ATTR.standsOn]: ["a"] }), { id: "t", title: "t" }]
    expect(claimExposure(items, { t: [{ at: "2026-12-01", derivedFrom: ["b"] }] }, TODAY).map((r) => r.id)).toEqual(["t"])
  })
})
