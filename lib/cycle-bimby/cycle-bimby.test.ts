import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { sendToBim, useBimChatStore } from "@/lib/ingest/bim-chat"
import { useReportStore } from "@/lib/report-bimby/store"
import { fieldValue } from "@/lib/report-bimby/types"
import { readCycle } from "./read"

const now = new Date(2026, 11, 9, 21, 0)
const later = (min: number) => new Date(now.getTime() + min * 60_000)
const marks = (id: string) => useReportStore.getState().plans[id]!.effects.map((e) => `${fieldValue(e, "flag")} ${fieldValue(e, "date")}`)

describe("readCycle", () => {
  it("reads plain cycle lines with the day said", () => {
    expect(readCycle("started my period yesterday")).toMatchObject({ kind: "marks", marks: [{ flag: "bleeding", dayOffset: -1, start: true }] })
    expect(readCycle("also bleeding today")).toMatchObject({ kind: "marks", follow: true, marks: [{ flag: "bleeding", dayOffset: 0 }] })
    expect(readCycle("spotting a little this morning")).toMatchObject({ kind: "marks", marks: [{ flag: "spotting" }] })
    expect(readCycle("on my period")).toMatchObject({ kind: "marks", marks: [{ flag: "bleeding" }] })
  })

  it("asks about a bare bleeding, and leaves cuts, questions and longer reports alone", () => {
    expect(readCycle("bleeding today")).toEqual({ kind: "ask", dayOffset: 0 })
    expect(readCycle("my finger is bleeding")).toBeNull()
    expect(readCycle("when will my period start?")).toBeNull()
    expect(readCycle("period is late")).toBeNull()
    expect(readCycle("started my period, took 1 ibuprofen, only 3 left")).toBeNull()
    expect(readCycle("period piece movie with marilyn monroe")).toBeNull()
  })
})

describe("Cycle BIMBY in chat", () => {
  beforeEach(() => {
    resetAllStores()
    useReportStore.setState({ plans: {}, order: [] })
    useBimChatStore.setState({ lines: [], busy: false })
  })

  it("puts the start on a card and joins the follow-up to it", async () => {
    const first = await sendToBim("started my period yesterday", now, { llm: false })
    expect(first.route).toBe("CYCLE · card · code")
    expect(marks(first.reportId!)).toEqual(["bleeding 2026-12-08"])
    const next = await sendToBim("also bleeding today", later(5), { llm: false })
    expect(next.route).toBe("CYCLE · joined · code")
    expect(next.reportId).toBe(first.reportId)
    expect(marks(first.reportId!)).toEqual(["bleeding 2026-12-08", "bleeding 2026-12-09"])
  })

  it("asks a bare bleeding with keys", async () => {
    const r = await sendToBim("bleeding today", now, { llm: false })
    expect(r.route).toBe("CYCLE · asked · code")
    expect(r.choices?.map((c) => c.label)).toEqual(["Period", "Something else"])
  })
})
