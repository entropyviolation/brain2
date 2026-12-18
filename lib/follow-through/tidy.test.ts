import { beforeEach, describe, expect, it } from "vitest"
import { merge, proposeLinks, staleSteps } from "./link"
import { readPieces, splitSteps } from "./read"
import { resplitPlans, sweepTidy, tidyPlanId, waitingCounts } from "./tidy"
import { useFollowStore } from "./store"
import { useReportStore } from "@/lib/report-bimby/store"
import { rejectEffect } from "@/lib/report-bimby/decide"
import { allSteps, emptyLedger, type Step } from "./types"

const GIFTS = 'create an operation "operation gifts", i need to get gifts for ada, carl, marilyn, ben\'s 4 kids, mary lou'

describe("splitting a plan (2026-12-16)", () => {
  it("keeps a list of names inside the step that opened it", () => {
    expect(splitSteps(GIFTS)).toEqual([
      { what: 'create an operation "operation gifts"', hedge: "will" },
      { what: "get gifts for ada, carl, marilyn, ben's 4 kids, mary lou", hedge: "must" },
    ])
  })
  it("does not split on 'before then', and reads past a 'what I plan to do:' lead-in", () => {
    expect(splitSteps("what I plan to do before then: ideally get the shop stuff done to a basic level.")).toEqual([{ what: "get the shop stuff done to a basic level", hedge: "maybe" }])
  })
  it("a state is not a step", () => {
    expect(splitSteps("about to have hit limit on both accounts.")).toEqual([])
    expect(splitSteps("i still need to proof the border and add the dates, everything else is done").map((s) => s.what)).toEqual(["proof the border and add the dates"])
    expect(splitSteps(": work on the bridge").map((s) => s.what)).toEqual(["work on the bridge"])
  })
  it("still splits real steps", () => {
    expect(splitSteps("need to measure my ring size, finish my list, check out all carts").map((s) => s.what)).toEqual(["measure my ring size", "finish my list", "check out all carts"])
  })
})

const DEC14 = new Date(2026, 11, 14, 9, 0)
const DEC16 = new Date(2026, 11, 16, 18, 13)
const DEC19 = new Date(2026, 11, 19, 9, 0)
const DEC21 = new Date(2026, 11, 21, 9, 0)

describe("old open steps go to Tidy up, not onto the next message (2026-12-16)", () => {
  it("the linker no longer drops an old step", () => {
    const r = readPieces([{ text: "gonna call carl", route: "plan", hhmm: "09:00" }], DEC14, "chat")
    const { changes, ledger } = proposeLinks(merge(emptyLedger(), r), DEC19)
    expect(changes).toEqual([])
    expect(allSteps(ledger)[0]!.verdict).toBe("open")
    expect(staleSteps(ledger, DEC19).map((s) => s.night)).toEqual(["2026-12-18"])
  })
  it("a step kept open is not stale until its time passes", () => {
    const r = readPieces([{ text: "gonna call carl", route: "plan", hhmm: "09:00" }], DEC14, "chat")
    const ledger = merge(emptyLedger(), r)
    ledger.intentions[0]!.steps[0] = { ...ledger.intentions[0]!.steps[0]!, tidyAfter: new Date(2026, 11, 20).toISOString() } as Step
    expect(staleSteps(ledger, DEC19)).toEqual([])
  })
})

describe("sweepTidy", () => {
  beforeEach(() => {
    useFollowStore.setState({ ...emptyLedger() })
    useReportStore.setState({ plans: {}, order: [] })
  })

  it("re-splits an over-split plan, batches stale steps by night, and moves old drop cards off the chat card", () => {
    // How the old rules read the gift line: one step per name.
    const id = "in_gifts"
    const old = ["create an operation", "get gifts for ada", "carl", "marilyn"].map((what, order) => ({ id: `${id}_${order}`, intentionId: id, order, what, hedge: "will" as const, verdict: "dropped" as const, standing: "proposed" as const, repeats: [], asked: [] }))
    useFollowStore.setState({ intentions: [{ id, at: DEC14.toISOString(), day: "2026-12-14", said: 'create an operation, i need to get gifts for ada, carl, marilyn', steps: old, source: "chat" }] })
    useReportStore.getState().put({
      id: "r1", text: "took 2 pills", at: DEC16.toISOString(), trace: [],
      effects: [
        { id: "r1-a", kind: "intake", title: "Intake", reasoning: [], evidence: [], fields: [], status: "pending" },
        ...old.map((s, n) => ({ id: `r1-ft-${n}`, kind: "verdict" as const, ref: s.id, title: s.what, reasoning: [], evidence: [], fields: [{ key: "verdict", label: "v", type: "select" as const, value: "dropped" }], status: "pending" as const })),
      ],
    })
    expect(resplitPlans(useFollowStore.getState()).length).toBe(1)
    const colon = { id: "in_c", at: DEC14.toISOString(), day: "2026-12-14", said: "plan for today: work on the bridge", source: "chat" as const, steps: [{ ...old[0]!, id: "in_c_0", intentionId: "in_c", what: ": work on the bridge" }] }
    expect(resplitPlans({ intentions: [colon], actions: [], feelings: [] })[0]!.steps.map((s) => s.what)).toEqual(["work on the bridge"])
    expect(sweepTidy(DEC21)).toBe(2)
    expect(allSteps(useFollowStore.getState()).map((s) => s.what)).toEqual(["create an operation", "get gifts for ada, carl, marilyn"])
    const plans = useReportStore.getState().plans
    expect(plans.r1!.effects.map((e) => e.id)).toEqual(["r1-a"])
    expect(plans[tidyPlanId("2026-12-18")]!.effects.length).toBe(1)
    expect(plans[tidyPlanId("2026-12-21")]!.effects.length).toBe(1)
    expect(waitingCounts(plans)).toEqual({ tidy: 2, approve: 1 })
    // Again: nothing new.
    expect(sweepTidy(DEC21)).toBe(0)
  })

  it("nights stack up, and Reject keeps a step open and off the board", () => {
    const plan = (id: string, at: Date, what: string) => ({ id, at: at.toISOString(), day: "x", said: what, source: "chat" as const, steps: [{ id: `${id}_0`, intentionId: id, order: 0, what, hedge: "will" as const, verdict: "open" as const, standing: "proposed" as const, repeats: [], asked: [] }] })
    useFollowStore.setState({ intentions: [plan("a", new Date(2026, 11, 12, 9), "call carl"), plan("b", DEC14, "email ada")] })
    sweepTidy(DEC19)
    const nights = Object.keys(useReportStore.getState().plans).sort()
    expect(nights).toEqual([tidyPlanId("2026-12-16"), tidyPlanId("2026-12-18")])
    const p = useReportStore.getState().plans[tidyPlanId("2026-12-18")]!
    rejectEffect(p.id, p.effects[0]!.id)
    const step = allSteps(useFollowStore.getState()).find((s) => s.id === "b_0")!
    expect(step.verdict).toBe("open")
    expect(step.tidyAfter).toBeTruthy()
    sweepTidy(DEC19)
    expect(waitingCounts(useReportStore.getState().plans).tidy).toBe(1)
  })

  it("retires noise steps on sweep without putting them on the board", () => {
    useFollowStore.setState({
      intentions: [
        {
          id: "frag",
          at: DEC14.toISOString(),
          day: "2026-12-14",
          said: "So basically I'm tweaking",
          source: "chat",
          steps: [{ id: "frag_0", intentionId: "frag", order: 0, what: "So basically", hedge: "will", verdict: "open", standing: "proposed", repeats: [], asked: [] }],
        },
      ],
    })
    expect(sweepTidy(DEC19)).toBe(0)
    expect(allSteps(useFollowStore.getState())[0]).toMatchObject({ verdict: "dropped", standing: "confirmed" })
    expect(waitingCounts(useReportStore.getState().plans).tidy).toBe(0)
  })
})
