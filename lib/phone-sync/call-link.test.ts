/**
 * lib/phone-sync/call-link.test.ts — A call's row and its Activity side move and go together
 */
import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import type { TimeEntry } from "@/lib/time-entries"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { CALL_PEN_ID } from "./call-blocks"
import { removeWithCall, retimeWithCall } from "./call-link"

const row: TimeEntry = {
  id: "row",
  date: "2026-12-13",
  scopeId: "iphone-calls",
  penId: "iphone-call-ada",
  startMin: 600,
  endMin: 630,
  generatedBy: { kind: "phone-sync", id: "calls:A" },
  activityLinked: true,
}
const block: TimeEntry = {
  id: "row-act-600",
  date: "2026-12-13",
  scopeId: "activity",
  penId: CALL_PEN_ID,
  startMin: 600,
  endMin: 630,
  callId: "calls:A",
  generatedBy: { kind: "phone-sync", id: "calls:A:activity" },
}
const host: TimeEntry = { id: "h", date: "2026-12-13", scopeId: "activity", penId: "work", startMin: 600, endMin: 610, secondaryPenIds: [CALL_PEN_ID], callId: "calls:A" }
const other: TimeEntry = { id: "o", date: "2026-12-13", scopeId: "activity", penId: "work", startMin: 700, endMin: 720 }

describe("removeWithCall", () => {
  it("deleting the row takes its Phone call blocks and unshares the rest", () => {
    const out = removeWithCall([row, { ...block, startMin: 610 }, host, other], row, CALL_PEN_ID)!
    expect(out.map((e) => e.id)).toEqual(["h", "o"])
    expect(out[0]!.secondaryPenIds).toBeUndefined()
    expect(out[0]!.callId).toBeUndefined()
  })
  it("deleting the Phone call block takes the row", () => {
    expect(removeWithCall([row, block, other], block, CALL_PEN_ID)!.map((e) => e.id)).toEqual(["o"])
  })
  it("deleting a block that only shared the call is an ordinary delete", () => {
    expect(removeWithCall([row, host], host, CALL_PEN_ID)).toBeNull()
    expect(removeWithCall([other], other, CALL_PEN_ID)).toBeNull()
  })
})

describe("retimeWithCall", () => {
  it("moves the row when the block moves", () => {
    const after = { ...block, startMin: 605, endMin: 640 }
    const out = retimeWithCall([row, after], block, after)
    expect(out.find((e) => e.id === "row")).toMatchObject({ startMin: 605, endMin: 640 })
  })
  it("moves the block when the row moves onto free minutes, and not onto painted ones", () => {
    const after = { ...row, startMin: 650, endMin: 660 }
    expect(retimeWithCall([after, block, other], row, after).find((e) => e.id === block.id)).toMatchObject({ startMin: 650, endMin: 660 })
    const onto = { ...row, startMin: 705, endMin: 715 }
    const list = [onto, block, other]
    expect(retimeWithCall(list, row, onto)).toBe(list)
  })
  it("leaves a call that shares blocks alone", () => {
    const after = { ...block, startMin: 605 }
    const list = [row, after, host]
    expect(retimeWithCall(list, block, after)).toBe(list)
  })
})

describe("in the Tracking store", () => {
  beforeEach(() => resetAllStores())
  it("removeEntry deletes both sides, updateEntry retimes both", () => {
    useTimeTrackingStore.setState({ entries: [row, block, other] })
    useTimeTrackingStore.getState().updateEntry(block.id, { startMin: 590, endMin: 625 })
    expect(useTimeTrackingStore.getState().entries.find((e) => e.id === "row")).toMatchObject({ startMin: 590, endMin: 625 })
    useTimeTrackingStore.getState().removeEntry("row")
    const { entries, removedEntryIds } = useTimeTrackingStore.getState()
    expect(entries.map((e) => e.id)).toEqual(["o"])
    expect(removedEntryIds).toEqual(expect.arrayContaining(["row", block.id]))
  })
})
