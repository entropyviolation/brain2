import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { formatLocalDateKey } from "@/lib/date-utils"
import { useHabitsStore } from "@/lib/habits-store"
import { sendToBim, useBimChatStore } from "@/lib/ingest/bim-chat"
import { acceptEffect } from "@/lib/report-bimby/decide"
import { useReportStore } from "@/lib/report-bimby/store"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { TaskType } from "@/lib/types"
import { closeRecap } from "./run"

/** The person's own line, end to end through BIM chat: the recap, a correction, a card, an accept. */
describe("Recap BIMBY in BIM chat", () => {
  const now = new Date()
  const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  const Y = formatLocalDateKey(y)

  beforeEach(() => {
    resetAllStores()
    closeRecap()
    useBimChatStore.setState({ lines: [], busy: false })
    const tt = useTimeTrackingStore.getState()
    useTimeTrackingStore.setState({
      scopes: [
        ...tt.scopes.filter((s) => s.id !== "activity"),
        { ...(tt.scopes.find((s) => s.id === "activity") ?? { id: "activity", name: "Activity" }), id: "activity", name: "Activity", pens: [{ id: "act-work", name: "Work", color: "#888" }, { id: "act-cook", name: "Cooking", color: "#777" }] },
      ] as never,
      entries: [{ id: "w1", date: Y, scopeId: "activity", penId: "act-work", startMin: 9 * 60 + 10, endMin: 11 * 60 + 40 }] as never,
    })
    useHabitsStore.setState({ tasks: [{ id: "skin", name: "Skincare", type: TaskType.BOOLEAN, rewardValue: 1, frequency: "daily" }] as never, weeklyData: { [Y]: { skin: { completed: true } } } as never })
    useTaskStore.setState({ tasks: [{ id: "taxes", title: "File taxes", stage: "scheduled", scheduledDate: y, createdAt: y, completed: false, lists: [], links: [] }] as never })
  })

  it("says yesterday back, then corrects a row, a habit and a To Do through cards", async () => {
    const recap = await sendToBim("give me a rundown of ALL the tracking data that you have from yesterday", now, { llm: false })
    expect(recap.route).toMatch(/^RECAP · /)
    expect(recap.text).toContain("09:10–11:40 Work")
    expect(recap.text).toContain("H1 done: Skincare")
    expect(recap.text).toContain("T1 open: File taxes (planned for this day)")
    const ref = /(E\d+) 09:10–11:40 Work/.exec(recap.text)![1]!

    const fix = await sendToBim(`${ref} was cooking and it was 10 to 12. I didn't do skincare. T1 was done at 4`, now, { llm: false })
    expect(fix.route).toMatch(/^RECAP · correct · code/)
    const plan = useReportStore.getState().plans[fix.reportId!]!
    expect(plan.effects.map((e) => e.kind)).toEqual(["entry-edit", "habit-cell", "todo-done"])

    // Nothing is written before Accept.
    expect(useTimeTrackingStore.getState().entries.find((e) => e.id === "w1")!.penId).toBe("act-work")
    for (const e of plan.effects) await acceptEffect(plan.id, e.id)
    const after = useReportStore.getState().plans[plan.id]!
    expect(after.effects.map((e) => `${e.status}${e.status === "failed" ? `: ${e.result}` : ""}`)).toEqual(["applied", "applied", "applied"])

    const w1 = useTimeTrackingStore.getState().entries.find((e) => e.id === "w1")!
    expect([w1.penId, w1.startMin, w1.endMin]).toEqual(["act-cook", 600, 720])
    expect(useHabitsStore.getState().weeklyData[Y]?.skin?.completed).toBe(false)
    const taxes = useTaskStore.getState().tasks.find((t) => t.id === "taxes")!
    expect(taxes.completed).toBe(true)
    expect(formatLocalDateKey(new Date(taxes.completedDate as unknown as string))).toBe(Y)
    expect(new Date(taxes.completedDate as unknown as string).getHours()).toBe(16)
  })

  it("splits a told day into food, a dose and the day log, and does not note it on today (2026-12-01)", async () => {
    await sendToBim("give me a rundown of ALL the tracking data that you have from yesterday", now, { llm: false })
    const told =
      "worked on the essay most of the morning then Ada called and we had a rough talk about money, but then we walked for a bit and got pho then ate it. Then i took ibuprofen and filed forms until late"
    const said = await sendToBim(told, now, { llm: false })
    expect(said.route).toMatch(/^RECAP · correct · code/)
    expect(said.text).toMatch(/as I read it/)
    expect(said.text).not.toMatch(/Noted on today's Tracking/)
    const plan = useReportStore.getState().plans[said.reportId!]!
    expect(plan.effects.some((e) => e.kind === "intake" && e.fields.some((f) => f.value === "Pho"))).toBe(true)
    expect(plan.effects.some((e) => e.kind === "intake" && e.fields.some((f) => f.value === "Ibuprofen"))).toBe(true)
    expect(plan.effects.some((e) => e.fields.some((f) => f.value === "Cleaning"))).toBe(false)
  })

  it("reads a hedged, misspelled habit line, even as a reply to the recap, and never drops a To Do it quotes (2026-12-01)", async () => {
    useHabitsStore.setState({
      tasks: [
        { id: "lang", name: "Practice language", type: TaskType.BOOLEAN, rewardValue: 1, frequency: "daily" },
        { id: "unf", name: "Unfollow 50 people on instagram ", type: TaskType.BOOLEAN, rewardValue: 1, frequency: "daily" },
      ] as never,
      weeklyData: {} as never,
    })
    // A To Do whose words the recap quotes: a reply to the recap must not take it off To Do.
    useTaskStore.setState({ tasks: [{ id: "fox", title: "call the fox people about bandana cost", stage: "scheduled", scheduledDate: y, createdAt: y, completed: false, lists: [], links: [] }] as never })
    const recap = await sendToBim("give me a rundown of ALL the tracking data that you have from yesterday", now, { llm: false })
    expect(recap.text).toMatch(/H\d not done: Practice language/)

    const plain = await sendToBim("i think i did unfollow on instagram yesterday", now, { llm: false })
    expect(plain.route).toMatch(/^RECAP · correct/)
    expect(useReportStore.getState().plans[plain.reportId!]!.effects.map((e) => e.kind)).toEqual(["habit-cell"])

    const reply = await sendToBim("also definitely did practice langugage yesterday", now, { llm: false, line: { id: "r", who: "bim", text: recap.text } })
    expect(reply.route).toMatch(/^RECAP · correct/)
    expect(useTaskStore.getState().tasks.find((t) => t.id === "fox")!.hiddenFromTodo).toBeFalsy()
  })

  it("answers follow-up questions about the open day instead of the fact lane", async () => {
    await sendToBim("recap yesterday", now, { llm: false })
    const sleep = await sendToBim("how much did I sleep and when", now, { llm: false })
    expect(sleep.route).toBe("RECAP · sleep · code")
    expect(sleep.text).toContain("No sleep row was recorded")
    const places = await sendToBim("also where all did i go and when", now, { llm: false })
    expect(places.route).toBe("RECAP · places · code")
    expect(places.text).toContain("No place was recorded")
  })

  it("leaves other chat to the other lanes while a recap is open", async () => {
    await sendToBim("recap yesterday", now, { llm: false })
    const other = await sendToBim("need to buy milk", now, { llm: false })
    expect(other.route ?? "").not.toMatch(/^RECAP/)
  })

  it("does not read a new idea or a one-clause message as a correction (2026-12-21)", async () => {
    await sendToBim("recap yesterday", now, { llm: false })
    const idea = await sendToBim("idea: an alarm that reads your plan out when you wake up at 8", now, { llm: false })
    expect(idea.route ?? "").not.toMatch(/^RECAP|^REPORT/)
    const one = await sendToBim("it was a nice walk", now, { llm: false })
    expect(one.route ?? "").not.toMatch(/^RECAP/)
  })
})
