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
import { holidayWindow, leanLines, matchWhen } from "./answer"
import { blindMap } from "@/lib/blind-map/map"
import { CLAIM_TYPE_ID } from "@/lib/modas/claim-type"
import { claimFields } from "@/lib/modas/claim"
import type { SourceBeat } from "@/lib/stream/stream"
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

describe("leanLines (S11)", () => {
  const beats = (source: string, off: number, days = 8) =>
    Array.from({ length: days }, (_, i) => ({ source, day: `2026-12-${String(i + 1).padStart(2, "0")}`, rows: i < off ? 0 : 4, usual: 4, state: i < off ? "off" : "on" }) as SourceBeat)
  const thinAda = {
    id: "c1",
    title: "Calls Ada Lovelace on Sundays",
    type: CLAIM_TYPE_ID,
    ...(() => {
      const f = claimFields({ text: "Calls Ada Lovelace on Sundays", me: "social:Ada Lovelace", kind: "pattern", order: "counted", by: "derived", seenLast: "2026-12-12", supportedBy: ["message:bim:x1"] })
      return { attributes: f.attributes, links: f.links }
    })(),
  }

  it("says when the chat a loop answer reads from was off, and when the person asked about is thin", () => {
    const map = blindMap([thinAda], NOW, { beats: beats("chat", 5) })
    const lines = leanLines("forgetting", "ada lovelace", map)
    expect(lines[0]).toMatch(/^BIM chat was off on 5 of the last 8 days/)
    expect(lines[1]).toBe("I know little about you and Ada Lovelace; this is from one chat line.")
  })

  it("adds nothing when sources were on, the name has no row, or the kind reads no Stream", () => {
    const map = blindMap([thinAda], NOW, { beats: beats("chat", 1) })
    expect(leanLines("forgetting", "the merch", map)).toEqual([])
    expect(leanLines("important", undefined, blindMap([], NOW, { beats: beats("chat", 8) }))).toEqual([])
    expect(leanLines("waiting", undefined, null)).toEqual([])
  })
})

describe("what was I just about to do (2026-12-16 loop)", () => {
  it("reads the shape, and leaves statements alone", () => {
    expect(readSelfAsk("what was i just about to do?")?.kind).toBe("about-to")
    expect(readSelfAsk("wait where was i")?.kind).toBe("about-to")
    expect(readSelfAsk("what was i doing")?.kind).toBe("about-to")
    expect(readSelfAsk("i was about to do the dishes")).toBeNull()
  })

  it("answers from your plan lines in the last three hours, then today's To Do, and writes nothing", async () => {
    const at = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString()
    useBimChatStore.setState({
      lines: [
        { id: "a", who: "you", text: "gonna call Ada Lovelace about the poster", at: at(400) },
        { id: "b", who: "you", text: "done with lunch", at: at(30) },
        { id: "c", who: "you", text: "about to email Carl Jung the draft, then laundry", at: at(10) },
      ] as never,
      busy: false,
      queued: 0,
    })
    todo("t1", "Pay rent", { urgency: 5 })
    const before = useTaskStore.getState().tasks.length
    const line = await sendToBim("what was i just about to do?", NOW)
    expect(line.route).toMatch(/SELF-ASK · about to/)
    expect(line.text).toContain("about to email Carl Jung")
    expect(line.text).not.toContain("call Ada Lovelace") // older than three hours
    expect(line.text).not.toContain("done with lunch") // not a plan
    expect(line.text).toContain("Pay rent")
    expect(useTaskStore.getState().tasks.length).toBe(before)
  })
})
