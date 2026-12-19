import { beforeEach, describe, expect, it } from "vitest"
import { undoLastAction } from "@/lib/action-history"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { useWorkSessionStore } from "@/lib/work-session-store"
import { resetAllStores } from "@/tests/test-utils"
import type { Task } from "@/lib/types"
import { askOperationBimby } from "./run"
import { readWorkingNow, splitClauses, startFromChat, type ChatLine } from "./work-now"

const now = new Date(2026, 11, 18, 13, 20)
const at = (h: number, m: number) => new Date(2026, 11, 18, h, m).toISOString()

// Fiction: a lighthouse postcard shop. Lines in BIM chat before the line told to its BIMBY.
const CHAT: ChatLine[] = [
  { who: "you", text: "bought milk", at: at(9, 2) },
  { who: "you", text: "to do next for lighthouse postcards operation (doing rn): domain, resend, stripe", at: at(11, 51) },
  { who: "bim", text: "Added 1 to your To Do", at: at(11, 52) },
  { who: "you", text: "finished buying domain ($11), doing resend stripe rn", at: at(11, 58) },
  { who: "you", text: "should a same-day plan ask the next day? next day, then drop", at: at(12, 10) },
]

const SAID = `change name of this operation to "Lighthouse Reel" :) also I'm working on this now and have been for a bit (see bim chat)`

function todo(id: string, description: string): Task {
  return { id, description, stage: "list", createdAt: now, completed: false, lists: ["op-list-op1"] }
}

beforeEach(() => {
  resetAllStores()
  useTaskStore.setState({
    tasks: [
      { id: "op1", description: "lighthouse postcards", type: "operation", stage: "clarified", createdAt: now, completed: false, lists: [], attributes: { stage: "planning", taskListId: "op-list-op1" } },
      { id: "op2", description: "Tide clock", type: "operation", stage: "clarified", createdAt: now, completed: false, lists: [], attributes: { stage: "planning" } },
      todo("t-resend", "Resend"),
      todo("t-stripe", "Stripe checkout"),
    ],
    lists: [{ id: "op-list-op1", name: "lighthouse postcards", createdAt: now } as never],
  })
})

const task = (id: string) => useTaskStore.getState().tasks.find((row) => row.id === id)!
const blocksOn = (taskId: string) => useTimeTrackingStore.getState().entries.filter((e) => e.taskId === taskId || (e.title ?? "") === task(taskId).description)

describe("reading working-now lines", () => {
  it("splits a line with two asks", () => {
    expect(splitClauses(SAID)).toEqual([`change name of this operation to "Lighthouse Reel"`, "I'm working on this now and have been for a bit (see bim chat)"])
  })

  it("reads now, a told start, and a look back", () => {
    expect(readWorkingNow(SAID, now)).toEqual({ lookBack: true })
    expect(readWorkingNow("i'm working on this now, for 2 hours", now)?.start).toEqual(new Date(2026, 11, 18, 11, 20))
    expect(readWorkingNow("been working on this since 11:50", now)?.start).toEqual(new Date(2026, 11, 18, 11, 50))
    expect(readWorkingNow("I'm working on this now", now)).toEqual({ lookBack: false })
    expect(readWorkingNow("worked on this for a few hours yesterday", now)).toBeNull()
  })

  it("finds where the run began in BIM chat", () => {
    const start = startFromChat(CHAT, { names: ["lighthouse postcards"], todos: ["Resend", "Stripe checkout"] }, now)
    expect(start?.at).toEqual(new Date(2026, 11, 18, 11, 51))
    expect(startFromChat(CHAT, { names: ["Tide clock"], todos: [] }, now)).toBeNull()
  })
})

describe("a rename and working now, in the BIMBY tab", () => {
  it("renames and starts the clock where BIM chat says the work began, in one undo step", async () => {
    const reply = await askOperationBimby({ operationId: "op1", thread: [], said: SAID, now, chat: CHAT })
    expect(reply.by).toBe("code")
    expect(task("op1").description).toBe("Lighthouse Reel")
    expect(reply.text).toMatch(/^Renamed “lighthouse postcards” to “Lighthouse Reel”/)
    expect(reply.wrote).toContain("Name: lighthouse postcards → Lighthouse Reel")
    expect(reply.choices).toBeUndefined()
    expect(reply.text).toMatch(/Started the clock on this at 11:51 AM/)
    expect(reply.wrote?.[0]).toMatch(/since 11:51 AM \(1 h 29 min so far\), from BIM chat/)
    const session = useWorkSessionStore.getState().session
    expect(session?.operationId).toBe("op1")
    expect(session?.startedAt).toBe(at(11, 51))
    const painted = useTimeTrackingStore.getState().entries.filter((e) => session?.trackingEntryIds.includes(e.id))
    expect(painted.map((e) => [e.startMin, e.endMin])).toEqual([[11 * 60 + 51, 13 * 60 + 20]])

    undoLastAction()
    expect(task("op1").description).toBe("lighthouse postcards")
    expect(useWorkSessionStore.getState().session).toBeNull()
  })

  it("renames with other asks even when no clock starts", async () => {
    const reply = await askOperationBimby({ operationId: "op1", thread: [], said: `rename it to "Lighthouse Reel" :) also I'm working on this now and have been for a while`, now, chat: [] })
    expect(task("op1").description).toBe("Lighthouse Reel")
    expect(reply.text).toMatch(/When did you start/)
    expect(reply.undoLabel).toMatch(/rename/)
  })

  it("says the clock is already running the second time", async () => {
    await askOperationBimby({ operationId: "op1", thread: [], said: SAID, now, chat: CHAT })
    const again = await askOperationBimby({ operationId: "op1", thread: [], said: "I'm working on this now", now, chat: CHAT })
    expect(again.text).toMatch(/already|has been running on this since 11:51 AM/)
    expect(again.wrote).toBeUndefined()
  })

  it("stops a clock on another operation where this one starts, and Undo takes it all back", async () => {
    const { startWorkingOnOperation } = await import("@/lib/operation-work-session")
    startWorkingOnOperation("op2", new Date(2026, 11, 18, 11, 0))
    const reply = await askOperationBimby({ operationId: "op1", thread: [], said: SAID, now, chat: CHAT })
    expect(reply.wrote?.[0]).toBe("Stopped the clock on Tide clock at 11:51 AM")
    expect(useWorkSessionStore.getState().session?.operationId).toBe("op1")
    expect(task("op2").timeLogs?.reduce((n, l) => n + l.durationMinutes, 0)).toBe(51)
    undoLastAction()
    expect(useWorkSessionStore.getState().session?.operationId).toBe("op2")
    expect(task("op2").timeLogs ?? []).toHaveLength(0)
  })

  it("asks when it began when BIM chat does not say", async () => {
    const reply = await askOperationBimby({ operationId: "op1", thread: [], said: "I'm working on this now and have been for a while", now, chat: [] })
    expect(reply.text).toMatch(/When did you start/)
    expect(reply.choices?.map((c) => c.label)).toEqual(["30 min ago", "1 h ago", "2 h ago", "From now"])
    expect(useWorkSessionStore.getState().session).toBeNull()
    const tapped = await askOperationBimby({ operationId: "op1", thread: [], said: reply.choices![1]!.text, now, chat: [] })
    expect(tapped.text).toMatch(/Started the clock on this at 12:20 PM/)
    expect(blocksOn("op1").length).toBeGreaterThan(0)
  })
})
