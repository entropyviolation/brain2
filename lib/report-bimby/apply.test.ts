import { beforeEach, describe, expect, it } from "vitest"
import { readCycleMarks } from "@/lib/cycle-marks"
import { INVENTORY_QTY_ATTR, findInventoryList } from "@/lib/ingest/apply-inventory"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { acceptAll, acceptEffect, rejectEffect } from "./decide"
import type { Effect, ReportPlan } from "./types"
import { parseReport } from "./parse"
import { buildPlan } from "./plan"
import { storeDeps, tryReport } from "./run"
import { useReportStore } from "./store"

const MSG = "started my period today. have been working on baby animal game for a while, and before that mostly watching youtube videos and scrolling. had a coffee earlier and also took 1 ibuprofen, only 3 left now."

function ibuprofenQty(): number | undefined {
  const list = findInventoryList()
  const item = useTaskStore.getState().tasks.find((t) => t.lists?.includes(list?.id ?? "") && /ibuprofen/i.test(t.description ?? ""))
  return item ? Number(item.attributes?.[INVENTORY_QTY_ATTR]) : undefined
}

describe("Report BIMBY end to end", () => {
  beforeEach(() => {
    useReportStore.setState({ plans: {}, order: [] })
  })

  it("writes nothing until an effect is accepted, then writes with edited fields", async () => {
    const now = new Date()
    now.setHours(18, 0, 0, 0)
    const reply = await tryReport(MSG, now)
    expect(reply?.reportId).toBeTruthy()
    const plan = useReportStore.getState().plans[reply!.reportId]!
    expect(ibuprofenQty()).toBeUndefined()
    expect(Object.keys(readCycleMarks())).not.toContain(plan.effects[0]!.fields[0]!.value)

    const inv = plan.effects.find((e) => e.kind === "inventory")!
    useReportStore.getState().setField(plan.id, inv.id, "qty", "2")
    await acceptEffect(plan.id, inv.id)
    expect(ibuprofenQty()).toBe(2)

    const cycle = plan.effects.find((e) => e.kind === "cycle")!
    await acceptEffect(plan.id, cycle.id)
    expect(readCycleMarks()[cycle.fields[0]!.value]?.bleeding).toBe(true)

    const blocks = plan.effects.filter((e) => e.kind === "timeblock")
    rejectEffect(plan.id, blocks[1]!.id)
    await acceptAll(plan.id)
    const after = useReportStore.getState().plans[plan.id]!
    expect(after.effects.find((e) => e.id === blocks[1]!.id)!.status).toBe("rejected")
    expect(after.effects.filter((e) => e.kind !== "timeblock" || e.id !== blocks[1]!.id).every((e) => e.status === "applied")).toBe(true)
    const painted = useTimeTrackingStore.getState().entries.filter((e) => e.scopeId === "activity" && e.generatedBy?.kind === "llm")
    expect(painted).toHaveLength(1)
    expect(painted[0]!.endMin - painted[0]!.startMin).toBe(180)
  })

  it("refuses a bad edit and keeps the effect retryable", async () => {
    const plan = buildPlan("took 1 ibuprofen", parseReport("took 1 ibuprofen"), new Date(), storeDeps(null))
    useReportStore.getState().put(plan)
    const inv = plan.effects[0]!
    useReportStore.getState().setField(plan.id, inv.id, "qty", "-4")
    await acceptEffect(plan.id, inv.id)
    const got = useReportStore.getState().plans[plan.id]!.effects[0]!
    expect(got.status).toBe("failed")
    expect(got.result).toMatch(/0 or more/)
  })
})

describe("a refill", () => {
  it("adds to the current count when Count is left blank", async () => {
    const name = "Cypress Test Med"
    const plan = (id: string, effect: Effect): ReportPlan => ({ id, text: "refill", at: new Date().toISOString(), trace: [], effects: [effect] })
    const set: Effect = { id: "set", kind: "inventory", title: "set", reasoning: [], evidence: [], status: "pending", fields: [{ key: "name", label: "Item", type: "text", value: name }, { key: "qty", label: "Count", type: "number", value: "5" }] }
    useReportStore.getState().put(plan("refill-set", set))
    await acceptEffect("refill-set", "set")
    const add: Effect = { id: "add", kind: "inventory", title: "add", reasoning: [], evidence: [], status: "pending", fields: [{ key: "name", label: "Item", type: "text", value: name }, { key: "delta", label: "Add", type: "number", value: "30" }, { key: "qty", label: "Count", type: "number", value: "" }] }
    useReportStore.getState().put(plan("refill-add", add))
    await acceptEffect("refill-add", "add")
    const list = findInventoryList()
    const item = useTaskStore.getState().tasks.find((t) => t.lists?.includes(list?.id ?? "") && t.description === name)
    expect(Number(item?.attributes?.[INVENTORY_QTY_ATTR])).toBe(35)
  })
})

describe("accept does not block", () => {
  it("honors a field edit made while the card shows saving", async () => {
    const plan = buildPlan("took 1 ibuprofen", parseReport("took 1 ibuprofen"), new Date(), storeDeps(null))
    useReportStore.getState().put(plan)
    const inv = plan.effects.find((e) => e.kind === "inventory")!
    const pending = acceptEffect(plan.id, inv.id)
    useReportStore.getState().setField(plan.id, inv.id, "qty", "9")
    await pending
    expect(ibuprofenQty()).toBe(9)
  })

  it("shows saving at once and lets the screen paint before it writes", async () => {
    const plan = buildPlan("took 1 ibuprofen", parseReport("took 1 ibuprofen"), new Date(), storeDeps(null))
    useReportStore.getState().put(plan)
    const pending = acceptEffect(plan.id, plan.effects[0]!.id)
    expect(useReportStore.getState().plans[plan.id]!.effects[0]!.status).toBe("working")
    await pending
    expect(useReportStore.getState().plans[plan.id]!.effects[0]!.status).toBe("applied")
  })
})
