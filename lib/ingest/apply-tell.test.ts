import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { useEventStore } from "@/lib/event-store"
import { useHomeDaysUntilStore } from "@/lib/home-days-until-store"
import { taskScheduledOnDay } from "@/lib/date-utils"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import type { Task } from "@/lib/types"
import { openTellQuestion, sendToBim, useBimChatStore } from "./bim-chat"

const NOW = new Date(2026, 9, 30, 12, 0)

function task(over: Partial<Task> & { id: string; title: string }): Task {
  return {
    description: over.title,
    type: "task",
    stage: "clarified",
    createdAt: new Date(2026, 9, 1),
    completed: false,
    lists: [],
    ...over,
  } as Task
}

const tasks = () => useTaskStore.getState().tasks
const byId = (id: string) => tasks().find((t) => t.id === id)!

describe("BIM Chat: told facts, questions, commands", () => {
  beforeEach(async () => {
    resetAllStores()
    useEventStore.setState({ events: [] })
    useHomeDaysUntilStore.setState({ items: [] })
    useBimChatStore.setState({ lines: [] } as never)
    useTaskStore.setState({
      tasks: [
        task({ id: "p-marilyn", title: "Marilyn", type: "person" }),
        task({ id: "p-eli1", title: "Carl Moss", type: "person", personProfile: { nicknames: ["Carl"] } }),
        task({ id: "p-eli2", title: "Carl Park", type: "person", personProfile: { nicknames: ["Carl"] } }),
        task({ id: "t-fox", title: "Foxtide CDs", urgency: 2, importance: 3 }),
      ],
    } as never)
    await sendToBim("nothing", NOW) // settle any pending question from a prior test
  })

  it("files 'the last time I saw Marilyn' as Last seen", async () => {
    const line = await sendToBim("The last time I saw Marilyn was July 5th", NOW)
    expect(line.kind).toBe("tell")
    expect(line.text).toContain("Marilyn: last seen July 5")
    const row = byId("p-marilyn").personProfile?.interactions?.[0]
    expect(row).toMatchObject({ date: "2026-07-05", saw: true })
  })

  it("answers a last-seen question, and asks when it does not know", async () => {
    const asked = await sendToBim("when was the last time i saw marilyn?", NOW)
    expect(asked.status).toBe("needs_clarify")
    expect(asked.text).toBe("I don't have any info on that. When do you remember last seeing Marilyn?")
    expect(openTellQuestion()).not.toBeNull()
    const filled = await sendToBim("it was july 5th I think", NOW)
    expect(filled.text).toContain("last seen July 5")
    expect(byId("p-marilyn").personProfile?.interactions?.[0]?.date).toBe("2026-07-05")
    expect(openTellQuestion()).toBeNull()
    const again = await sendToBim("when did I last see marilyn", NOW)
    expect(again.text).toContain("You last saw Marilyn on July 5")
  })

  it("an unrelated line after a question drops the question and runs normally", async () => {
    await sendToBim("when was the last time i saw marilyn?", NOW)
    const line = await sendToBim("inbox: buy stamps", NOW)
    expect(line.kind).not.toBe("tell")
    expect(openTellQuestion()).toBeNull()
  })

  it("an unknown person falls through to the log, not swallowed", async () => {
    const line = await sendToBim("I saw a movie yesterday", NOW)
    expect(line.kind).not.toBe("tell")
  })

  it("asks which when two people share a name", async () => {
    const asked = await sendToBim("I saw Carl yesterday", NOW)
    expect(asked.status).toBe("needs_clarify")
    expect(asked.text).toContain("1. Carl Moss")
    const done = await sendToBim("2", NOW)
    expect(done.text).toContain("Carl Park: last seen October 29")
    expect(byId("p-eli2").personProfile?.interactions?.[0]?.date).toBe("2026-10-29")
    expect(byId("p-eli1").personProfile?.interactions).toBeUndefined()
  })

  it("an overdue task goes to the top of today, with a note", async () => {
    const line = await sendToBim("The Foxtide CDs are extremely overdue and need to be done immediately", NOW)
    expect(line.text).toContain("Foxtide CDs: top priority")
    const fox = byId("t-fox")
    expect(fox.urgency).toBe(5)
    expect(fox.importance).toBe(5)
    expect(taskScheduledOnDay(fox, NOW)).toBe(true)
    expect(fox.noteLog?.at(-1)?.text).toContain("Extremely overdue")
  })

  it("a person named as late is not an overdue task, and never asks which item", async () => {
    useTaskStore.setState({
      tasks: [
        ...tasks(),
        task({ id: "p-ada", title: "Ada", type: "person" }),
        task({ id: "t-ada1", title: "Ada and I flights" }),
        task({ id: "t-ada2", title: "Ada paperwork stuff" }),
      ],
    } as never)
    const late = await sendToBim("Ada is late", NOW)
    expect(late.text).not.toMatch(/Which/)
    expect(late.kind).not.toBe("tell")
    const vent = await sendToBim("ada is reallyyyy on me about the engine notes (im multiple weeks behind) really wants the foxtide stuff done now", NOW)
    expect(vent.text).not.toMatch(/Which/)
    expect(vent.kind).not.toBe("tell")
  })

  it("an overdue thing with no task becomes a top to do today", async () => {
    await sendToBim("taxes are extremely overdue", NOW)
    const made = tasks().find((t) => /taxes/i.test(t.description))!
    expect(made.urgency).toBe(5)
    expect(taskScheduledOnDay(made, NOW)).toBe(true)
  })

  it("'Carl comes home on nov 18th' plans an event, then a countdown command uses it", async () => {
    const planned = await sendToBim("Carl comes home on nov 18th", NOW)
    expect(planned.text).toContain("Planned: Carl comes home, November 18")
    expect(useEventStore.getState().events.map((e) => e.title)).toContain("Carl comes home")
    const made = await sendToBim("create a countdown widget to when carl comes home", NOW)
    expect(made.text).toContain("Countdown widget made: Carl comes home, 19 days")
    const marks = useHomeDaysUntilStore.getState().items
    expect(marks).toHaveLength(1)
    expect(marks[0]).toMatchObject({ label: "Carl comes home", date: "2026-11-18", mode: "countdown" })
  })

  it("a countdown with no known date asks, then files the date AND makes the countdown", async () => {
    const asked = await sendToBim("create a countdown widget to when carl comes home", NOW)
    expect(asked.text).toBe("I don't seem to have any future dates associated with carl comes home, do you have any more information for me?")
    const done = await sendToBim("he lands on nov 18th", NOW)
    expect(done.text).toContain("Countdown widget made: Carl comes home, 19 days")
    expect(done.text).toContain("Added it to Plan")
    expect(useEventStore.getState().events.map((e) => e.title)).toContain("Carl comes home")
    expect(useHomeDaysUntilStore.getState().items[0]?.eventId).toBeTruthy()
  })

  it("saying 'skip' to a question drops it", async () => {
    await sendToBim("when was the last time i saw marilyn?", NOW)
    const line = await sendToBim("I don't remember", NOW)
    expect(line.text).toBe("I'll leave it blank.")
    expect(byId("p-marilyn").personProfile?.interactions).toBeUndefined()
  })

  it("answers 'when does my cursor limit reset' from a logged 'blocked until' line", async () => {
    useTimeTrackingStore.setState({
      entries: [
        {
          id: "te-cursor",
          date: "2026-10-28",
          scopeId: "activity",
          penId: "pen-text",
          startMin: 1238,
          endMin: 1238,
          kind: "instant",
          title: "Hit weekly cursor limit btw blocked until Nov 3rd",
          generatedBy: { kind: "text", id: "2026-10-28" },
        },
      ],
    } as never)
    const line = await sendToBim("When does my cursor limit reset?", NOW)
    expect(line.status).toBe("ok")
    expect(line.text).toContain("November 3 (4 days away)")
    expect(line.text).toContain("Hit weekly cursor limit")
  })

  it("answers 'when does …' from a line you said earlier in this chat", async () => {
    useBimChatStore.setState({
      lines: [{ id: "y1", at: new Date(2026, 9, 30, 11, 50).toISOString(), who: "you", text: "Hit weekly cursor limit btw blocked until Nov 3rd" }],
    } as never)
    const line = await sendToBim("When does my cursor limit reset?", NOW)
    expect(line.status).toBe("ok")
    expect(line.text).toContain("November 3 (4 days away)")
  })

  it("a new question under 'Do you know when?' is not taken as the date", async () => {
    const asked = await sendToBim("When does my cursor limit reset?", NOW)
    expect(asked.status).toBe("needs_clarify")
    const next = await sendToBim("What have we talked about today?", NOW)
    expect(next.text).not.toMatch(/^Planned:/)
    expect(useEventStore.getState().events).toHaveLength(0)
  })

  it("an unknown date asks in the second person", async () => {
    const line = await sendToBim("When does my cursor limit reset?", NOW)
    expect(line.status).toBe("needs_clarify")
    expect(line.text).toBe("I don't have a date for your cursor limit reset. Do you know when?")
  })

  it("names only the event when a two-part question finds no date", async () => {
    const line = await sendToBim("when is my flight to LAX and what's the confirmation number?", NOW)
    expect(line.text).toBe("I don't have a date for your flight to LAX. Do you know when?")
  })

  it("answers 'when is my flight' from a dated item in a list, with its code", async () => {
    useTaskStore.setState((st) => ({
      tasks: [
        ...st.tasks,
        task({ id: "i-flight", title: "Flight DEN to LAX 7:05am conf QX7R2B", type: "item", attachedDate: new Date(2026, 10, 14), scheduledTime: "07:05" } as never),
        task({ id: "i-old", title: "Flight DEN to LAX", type: "item", attachedDate: new Date(2026, 5, 1), completed: true } as never),
      ],
    }) as never)
    const line = await sendToBim("when is my flight to LAX and what's the confirmation number?", NOW)
    expect(line.status).toBe("ok")
    expect(line.text).toContain("Flight DEN to LAX 7:05am conf QX7R2B: ")
    expect(line.text).toContain("November 14 at 07:05")
  })
})

