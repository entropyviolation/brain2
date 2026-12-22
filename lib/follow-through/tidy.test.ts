import { beforeEach, describe, expect, it } from "vitest"
import { merge, proposeLinks, staleSteps } from "./link"
import { readPieces, splitSteps } from "./read"
import { resplitPlans, sweepTidy, tidyPlanId, waitingCounts } from "./tidy"
import { dayBound, doneLater, madeExists, sameThread, standingRule, stepNoise } from "./tidy-read"
import { acceptEffect } from "@/lib/report-bimby/decide"
import { useFollowStore } from "./store"
import { useReportStore } from "@/lib/report-bimby/store"
import { rejectEffect } from "@/lib/report-bimby/decide"
import { allSteps, emptyLedger, type Step } from "./types"
import { fieldValue } from "@/lib/report-bimby/types"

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
    // Never a plan: the reading is rejected, not a dropped plan in the findings (2026-12-19).
    expect(allSteps(useFollowStore.getState())[0]).toMatchObject({ verdict: "open", standing: "rejected", retired: "noise" })
    expect(waitingCounts(useReportStore.getState().plans).tidy).toBe(0)
  })
})

// ── 2026-12-19: Tidy up asks only about real plans, once per thread ─────

describe("what Tidy up asks about", () => {
  it("a step that is not a plan is noise", () => {
    for (const what of [
      "what do i still need for the garden",
      "what are the records i want to buy",
      "things i want to paint list",
      "Ada will be over at around 4pm today",
      "def stretched",
      "ive been sorting the photos for a few hrs already it seems",
      "errand finally done with (bike pump returned)",
      "starting now",
      "struggling to focus (but i think for more than 20), made tea gonna drink it",
      "I honestly should be out more and it will help",
      "do/been doing / doing rn - reading ada's notes",
      "now only like 5 more min until the wash is done so im gonna do that",
      "in terms of next week I am excited to see hedy",
      "using the scanner to redo scans) and before did a lil cleanup",
    ]) expect(stepNoise(what), what).not.toBeNull()
    for (const what of ["fix the printer driver", "book lisbon tickets also", "measure my shoe size asap", "make a christmas list", "finish my christmas list", "call carl for his birthday", "feed the cat", "find another usb-c to usb-c", "get all the garden stuff done to a basic level", "what I absolutely need to do before carl gets back: clean the house"]) expect(stepNoise(what), what).toBeNull()
  })
  it("a standing want is not a dated step", () => {
    expect(standingRule("make myself do 1 scary thing per day")).toBe(true)
    expect(standingRule("make it a goal to read one paper every single week")).toBe(true)
    expect(standingRule("i want the garden to feed us all summer")).toBe(true)
    expect(standingRule("call ada")).toBe(false)
  })
  it("a day plan is day-bound", () => {
    expect(dayBound("shower and get ready (45 minutes)")).toBe(true)
    expect(dayBound("clean until my limit resets at")).toBe(true)
    expect(dayBound("shower probs before carl wakes up")).toBe(true)
    expect(dayBound("today i have to call my sister")).toBe(true)
    expect(dayBound("book lisbon tickets")).toBe(false)
    // A one-step plan carries its line's day: "before carl gets back: clean the house".
    expect(dayBound("clean the house", "what I need to do before carl gets back: clean the house")).toBe(true)
    expect(dayBound("clean the house", "today: call ada, clean the house", 2)).toBe(false)
  })
  it("the same thing said twice is one thread, typos and all", () => {
    expect(sameThread("make a christmas list", "finish my christmas list")).toBe(true)
    expect(sameThread("make/get chrsitmas gifts for everyone", 'create an operation "operation christmas gifts"')).toBe(true)
    expect(sameThread("make a christmas list", "make/get chrsitmas gifts for everyone")).toBe(false)
    expect(sameThread("call carl", "call ada")).toBe(false)
  })
  it("a record named for it settles a make step", () => {
    expect(madeExists('create an operation "operation christmas gifts"', ["Groceries", "Operation Christmas Gifts"])).toBe("Operation Christmas Gifts")
    expect(madeExists("make a christmas list", ["Christmas list"])).toBe("Christmas list")
    expect(madeExists("make bread", ["bread"])).toBeNull()
    expect(madeExists("make a christmas list", ["Groceries"])).toBeNull()
  })
  it("an aside in brackets stays one step", () => {
    expect(splitSteps("enroll in the developer program ($99/year, then make some other apps to compensate)").map((s) => s.what)).toEqual(["enroll in the developer program ($99/year, then make some other apps to compensate)"])
    expect(splitSteps("go to the dentist (is this covered???, must) and the ortho, then call ada").map((s) => s.what)).toEqual(["go to the dentist (is this covered???, must) and the ortho", "call ada"])
  })
})

describe("sweepTidy threads, settles and lets go (2026-12-19)", () => {
  const step = (intentionId: string, what: string, hedge: "will" | "must" | "maybe" = "will") => ({ id: `${intentionId}_0`, intentionId, order: 0, what, hedge, verdict: "open" as const, standing: "proposed" as const, repeats: [], asked: [] })
  const plan = (id: string, at: Date, what: string, hedge: "will" | "must" | "maybe" = "will") => ({ id, at: at.toISOString(), day: "x", said: what, source: "chat" as const, steps: [step(id, what, hedge)] })
  beforeEach(() => {
    useFollowStore.setState({ ...emptyLedger() })
    useReportStore.setState({ plans: {}, order: [] })
  })

  it("the same plan said three times is one card, and Accept decides all three", async () => {
    useFollowStore.setState({ intentions: [plan("a", new Date(2026, 10, 24, 9), "make a christmas list"), plan("b", new Date(2026, 11, 5, 9), "finish my christmas list"), plan("c", new Date(2026, 11, 10, 9), "finish the christmas list")] })
    expect(sweepTidy(DEC19, { titles: [] })).toBe(1)
    const card = Object.values(useReportStore.getState().plans).flatMap((p) => p.effects)[0]!
    expect(card.ref).toBe("c_0")
    expect(card.also).toEqual(["b_0", "a_0"])
    expect(card.evidence.filter((e) => e.startsWith("Also said"))).toHaveLength(2)
    const planId = Object.keys(useReportStore.getState().plans)[0]!
    await acceptEffect(planId, card.id)
    expect(allSteps(useFollowStore.getState()).every((s) => s.standing === "confirmed" && s.verdict === "dropped")).toBe(true)
    expect(sweepTidy(DEC19, { titles: [] })).toBe(0)
  })

  it("a later line that says it happened proposes done, with the quote", () => {
    useFollowStore.setState({ intentions: [plan("k", new Date(2026, 11, 10, 7, 36), "actually i should return the pump first", "must"), plan("l", new Date(2026, 11, 10, 8, 11), "need to pack, and bike pump returned finally", "must")] })
    const ledger = useFollowStore.getState()
    expect(doneLater(ledger.intentions[0]!.steps[0]!, ledger.intentions[0]!.at, ledger)?.quote).toBe("and bike pump returned finally")
    sweepTidy(DEC19, { titles: [] })
    const cards = Object.values(useReportStore.getState().plans).flatMap((p) => p.effects)
    const key = cards.find((c) => c.ref === "k_0")!
    expect(key.title).toContain("done")
    expect(key.evidence[0]).toContain("bike pump returned")
  })

  it("a record you keep settles a create step", () => {
    useFollowStore.setState({ intentions: [plan("o", DEC14, 'create an operation "operation christmas gifts"')] })
    sweepTidy(DEC19, { titles: ["Operation Christmas Gifts"] })
    const card = Object.values(useReportStore.getState().plans).flatMap((p) => p.effects)[0]!
    expect(fieldValue(card, "verdict")).toBe("done")
  })

  it("noise, standing wants and old day plans leave without a card; a fresh day plan is asked the next day", () => {
    useFollowStore.setState({
      intentions: [
        plan("q", DEC14, "what do i still need for the garden"),
        plan("s", DEC14, "make myself do 1 scary thing per day"),
        plan("d", DEC14, "shower and get ready (45 minutes)", "must"),
        plan("f", new Date(2026, 11, 18, 9), "call carl today for his birthday", "must"),
      ],
    })
    expect(sweepTidy(DEC19, { titles: [] })).toBe(1)
    const byId = new Map(allSteps(useFollowStore.getState()).map((s) => [s.intentionId, s]))
    expect(byId.get("q")).toMatchObject({ retired: "noise", standing: "rejected" })
    expect(byId.get("s")).toMatchObject({ retired: "standing", verdict: "open" })
    expect(byId.get("d")).toMatchObject({ retired: "lapsed" })
    expect(byId.get("f")!.retired).toBeUndefined()
    expect(Object.values(useReportStore.getState().plans).flatMap((p) => p.effects).map((e) => e.ref)).toEqual(["f_0"])
  })

  it("an old card for a step now read as noise leaves the board, and an auto-confirmed noise drop is undone", () => {
    useFollowStore.setState({ intentions: [{ ...plan("n", DEC14, "def stretched"), steps: [{ ...step("n", "def stretched"), verdict: "dropped", standing: "confirmed" }] }, plan("m", DEC14, "Ada will be over at around 4pm")] })
    useReportStore.getState().put({ id: tidyPlanId("2026-12-18"), text: "Tidy up · x", at: DEC16.toISOString(), tidy: true, trace: [], effects: [{ id: "x", kind: "verdict", ref: "m_0", title: "m", reasoning: [], evidence: [], fields: [{ key: "verdict", label: "v", type: "select", value: "dropped" }], status: "pending" }] })
    sweepTidy(DEC19, { titles: [] })
    expect(waitingCounts(useReportStore.getState().plans).tidy).toBe(0)
    expect(allSteps(useFollowStore.getState()).every((s) => s.retired === "noise" && s.standing === "rejected")).toBe(true)
  })
})

describe("few drop cards (2026-12-21)", () => {
  beforeEach(() => {
    useFollowStore.setState({ ...emptyLedger() })
    useReportStore.setState({ plans: {}, order: [] })
  })
  const plan = (...said: string[]) => useFollowStore.setState(merge(emptyLedger(), readPieces(said.map((text, i) => ({ text, route: "plan", hhmm: `0${i + 1}:00` })), DEC14, "chat")))
  const waiting = () => Object.values(useReportStore.getState().plans).flatMap((p) => p.effects).filter((e) => e.status === "pending")

  it("a step already on your to-do list is not asked about", () => {
    plan("gonna help ada with her passport")
    sweepTidy(DEC21, { titles: [], todos: ["Ada passport stuff"] })
    expect(waiting()).toEqual([])
    expect(allSteps(useFollowStore.getState())[0]).toMatchObject({ retired: "tracked", verdict: "open" })
  })
  it("three wait at once, and the next comes when one is settled", () => {
    plan("gonna call marilyn", "gonna fix the lantern", "gonna mail the parcel", "gonna wash the knives", "gonna paint the table")
    sweepTidy(DEC21, { titles: [], todos: [] })
    const first = waiting().map((e) => e.id)
    expect(first).toHaveLength(3)
    sweepTidy(DEC21, { titles: [], todos: [] })
    expect(waiting().map((e) => e.id)).toEqual(first)
    rejectEffect(Object.keys(useReportStore.getState().plans)[0]!, first[0]!)
    sweepTidy(DEC21, { titles: [], todos: [] })
    expect(waiting()).toHaveLength(3)
  })
})
