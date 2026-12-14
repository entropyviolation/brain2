// @vitest-environment jsdom
/**
 * lib/self-ask/self-ask.test.ts — The three questions of 2026-12-13 (`docs/BRAIN_MODEL_PLAN.md` Appendix A), as demo fiction
 */
import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { useEventStore } from "@/lib/event-store"
import { sendToBim, useBimChatStore } from "@/lib/ingest/bim-chat"
import { forgetBetweenTurns } from "@/lib/ingest/bim-chat-memory"
import { createScheduledTodoTask } from "@/components/Home/ToDo/todo-utils"
import { useTaskStore } from "@/lib/task-store"
import { detectResistance } from "@/lib/overcome-bimby/detect"
import { holidayWindow, matchWhen } from "./answer"
import { readSelfAsk } from "./read"

const NOW = new Date(2026, 11, 13, 14)
const DAY = 86_400_000

beforeEach(() => {
  resetAllStores()
  forgetBetweenTurns()
  useBimChatStore.setState({ lines: [], busy: false, queued: 0 })
})

function todo(id: string, description: string, more: Record<string, unknown> = {}) {
  const t = createScheduledTodoTask({ description, period: "day", date: NOW })
  t.id = id
  useTaskStore.getState().addTask({ ...t, ...more })
}

describe("readSelfAsk", () => {
  it("reads the three shapes, typos and all", () => {
    expect(readSelfAsk("what are my most important to dos")?.kind).toBe("important")
    expect(readSelfAsk("whats most important today?")?.kind).toBe("important")
    expect(readSelfAsk("what have i been putting off")?.kind).toBe("putting-off")
    expect(readSelfAsk("what am I avoiding? a")?.kind).toBe("putting-off")
    expect(readSelfAsk("what am I forgetting")).toEqual({ kind: "forgetting" })
    expect(readSelfAsk("what am I waiting on?")).toEqual({ kind: "waiting" })
    expect(readSelfAsk("how good are my predictions")).toEqual({ kind: "predictions" })
    expect(readSelfAsk("was I right?")).toEqual({ kind: "predictions" })
    expect(readSelfAsk("what did I say I'd do for Ada Lovelace?")).toEqual({ kind: "forgetting", about: "Ada Lovelace" })
    expect(readSelfAsk("anything I'm forgetting about the merch?")).toEqual({ kind: "forgetting", about: "the merch" })
    expect(readSelfAsk("When am I going home for Christmas")).toEqual({ kind: "when", verb: "going", rest: "home for Christmas" })
  })
  it("leaves statements and other questions alone", () => {
    for (const t of ["I keep putting off the taxes", "important: call the label", "what did I eat today", "when is sunset", "buy milk", "I forgot about the oven", "dont let me forget the keys"]) expect(readSelfAsk(t)).toBeNull()
  })
  it("a question about putting off is never resistance; a statement still is", () => {
    expect(detectResistance("what have i been putting off").hit).toBe(false)
    expect(detectResistance("i keep putting off the taxes").hit).toBe(true)
  })
})

describe("matchWhen", () => {
  it("finds a travel row inside the holiday window, not one outside it", () => {
    const things = [
      { title: "Flight to Boston", date: "2026-12-20", from: "calendar" as const },
      { title: "Flight to Paris", date: "2027-03-02", from: "calendar" as const },
      { title: "Dentist", date: "2026-12-19", from: "calendar" as const },
    ]
    expect(holidayWindow("christmas", NOW)).toEqual(["2026-12-12", "2027-01-02"])
    expect(matchWhen("going home for christmas", things, NOW).map((t) => t.title)).toEqual(["Flight to Boston"])
  })
})

describe("in BIM chat, LLM off", () => {
  it("ranks important To Dos with a reason on each line", async () => {
    todo("a", "water the plants")
    todo("b", "send the mixes to the label", { deadline: new Date(NOW.getTime() + DAY), importance: 5 })
    const r = await sendToBim("what are my most important to dos", NOW, { llm: false })
    expect(r.route).toMatch(/^SELF-ASK · important/)
    const lines = r.text.split("\n")
    expect(lines[1]).toMatch(/^1\. send the mixes to the label \(due in 1 day, importance 5/)
    expect(lines[2]).toMatch(/^2\. water the plants \(on today's To Do\)/)
  })

  it("lists what was pushed, with no coaching push", async () => {
    todo("a", "redo the merch site", { daysPushed: 6, createdAt: new Date(NOW.getTime() - 20 * DAY) })
    todo("b", "water the plants")
    const r = await sendToBim("what have i been putting off", NOW, { llm: false })
    expect(r.route).toMatch(/^SELF-ASK · putting off/)
    expect(r.text).toMatch(/redo the merch site: pushed 6 days/)
    expect(r.text).not.toMatch(/water the plants/)
  })

  it("answers when from the calendar", async () => {
    useEventStore.getState().addEvent({ id: "e1", title: "Fly home", date: new Date(2026, 11, 20), startTime: "09:30", endTime: "12:00", type: "event", isScheduled: true } as never)
    const r = await sendToBim("When am I going home for Christmas", NOW, { llm: false })
    expect(r.route).toMatch(/^SELF-ASK · when · 1 found/)
    expect(r.text).toMatch(/Fly home: Sunday, December 20 \(in 7 days\) at 09:30/)
  })

  it("asks once when nothing is found, and files the answer as a Plan event", async () => {
    const q = await sendToBim("When am I going home for Christmas", NOW, { llm: false })
    expect(q.route).toMatch(/none · asked/)
    expect(q.text).not.toMatch(/Logged/)
    await sendToBim("the 20th", NOW, { llm: false })
    const ev = useEventStore.getState().events.find((e) => /home/i.test(e.title))
    expect(ev).toBeTruthy()
    expect(new Date(ev!.date).getDate()).toBe(20)
    const again = await sendToBim("when am i going home for christmas?", NOW, { llm: false })
    expect(again.route).toMatch(/^SELF-ASK · when · 1 found/)
  })
})
