// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest"
import { resetLocalStorage } from "@/tests/test-utils"
import { allItemActivity } from "@/lib/item-activity"
import { useTaskStore } from "@/lib/task-store"
import type { StreamRow } from "@/lib/stream/stream"
import { CLAIM_TYPE_ID } from "@/lib/self-image/claim-type"
import { decideLoop, decisionsFrom, keepLoops, useLoopReadersStore } from "./keep"
import { readLoops } from "./loops"

const at = (day: string) => new Date(`${day}T09:00:00`).toISOString()
const said = (id: string, day: string, text: string): StreamRow => ({ id, address: `message:bim:${id}`, source: "chat", order: "said", day, at: at(day), text })
const now = new Date("2026-12-13T20:00:00")
const rows = [said("a", "2026-12-01", "I need to fix the bike brakes"), said("b", "2026-12-08", "ugh I still need to fix the bike brakes"), said("c", "2026-12-09", "I bet the show will sell out")]

describe("loop keeper and decisions", () => {
  beforeEach(() => {
    resetLocalStorage()
    useTaskStore.setState({ tasks: [] })
    useLoopReadersStore.setState({ keep: true, cues: true, cued: {} })
  })
  const claims = () => useTaskStore.getState().tasks.filter((t) => t.type === CLAIM_TYPE_ID)

  it("keeps a duty said twice and a forecast as proposed claims, once", () => {
    const loops = readLoops(rows, now)
    expect(keepLoops(loops, now)).toBe(2)
    expect(claims().map((c) => c.attributes?.claimStatus)).toEqual(["proposed", "proposed"])
    keepLoops(loops, now)
    expect(claims()).toHaveLength(2)
  })

  it("writes your word as a held claim the next read obeys, with its reasons on the ledger", () => {
    const [bet] = readLoops(rows, now).filter((l) => l.kind === "expect")
    const id = decideLoop(bet!, "right", now)!
    const again = readLoops(rows, now, decisionsFrom(useTaskStore.getState().tasks)).find((l) => l.kind === "expect")
    expect(again).toMatchObject({ status: "closed", verdict: "right" })
    expect(claims().find((c) => c.id === id)?.attributes?.claimStatus).toBe("held")
    expect((allItemActivity()[id] ?? []).some((line) => line.derivedFrom?.includes("message:bim:c"))).toBe(true)
  })

  it("Not a loop is a tombstone, and the same words never open a loop again", () => {
    const brakes = readLoops(rows, now).find((l) => l.kind === "intend")!
    decideLoop(brakes, "not-a-loop", now)
    const more = [...rows, said("d", "2026-12-12", "need to fix the bike brakes")]
    expect(readLoops(more, now, decisionsFrom(useTaskStore.getState().tasks)).some((l) => l.kind === "intend")).toBe(false)
  })
})
