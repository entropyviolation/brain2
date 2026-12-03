import { beforeEach, describe, expect, it } from "vitest"
import { formatLocalDateKey } from "@/lib/date-utils"
import { useBimFactsStore, sendToBim, useBimChatStore } from "@/lib/ingest/bim-chat"
import { useFollowStore } from "@/lib/follow-through/store"
import { useHabitsStore } from "@/lib/habits-store"
import { createListItem } from "@/lib/item-utils"
import { PERSON_TYPE_ID } from "@/lib/person-types"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore, SCREENTIME_SCOPE_ID } from "@/lib/time-tracking-store"
import { TaskType } from "@/lib/types"
import { resetAllStores } from "@/tests/test-utils"
import { addLocalDays } from "@/lib/ingest/times"

const NOW = new Date(2026, 11, 2, 18, 30)
const TAKE =
  "NEED TO TAKE KELP, have been taking it consistently other days recently, at least 2 or 3, and it freaking workssss counteracts the worst side effect of the pill."
const RESET =
  "now about an hour out from that particular cursor reset I'm using as an excuse to indulge my overwhelming desire to just keep working on Brain2 even though Ada has believed I've been working on her permit stuff for foreverrrrrrr"
const COFFEE = "all ive eaten or drank today is 2 cups of holiday coffee (mostly black) provided by ada (so cute i love her)"
const ENROLL =
  "need to enroll in apple developer program to get apps on the app store ($99/year damn. Need to make some other apps to compensate for this one)"

describe("yield lane", () => {
  beforeEach(() => {
    resetAllStores()
    useBimChatStore.setState({ lines: [], busy: false })
    useBimFactsStore.setState({ facts: [] })
    useHabitsStore.setState({
      tasks: [{ id: "kelp", name: "Kelp", type: TaskType.BOOLEAN, rewardValue: 1, frequency: "daily" }],
      weeklyData: {},
    })
    useTaskStore.setState({
      tasks: [{ ...createListItem("Ada Lovelace"), id: "ada", type: PERSON_TYPE_ID, title: "Ada Lovelace" }],
      lists: [{ id: "exp", name: "Expenses" } as never],
    })
    useTimeTrackingStore.setState({
      scopes: [
        {
          id: SCREENTIME_SCOPE_ID,
          name: "Screen Time",
          pens: [{ id: "st-app-brain", name: "brain2", color: "#888" }],
        },
      ],
      entries: [
        {
          id: "s1",
          date: formatLocalDateKey(NOW),
          scopeId: SCREENTIME_SCOPE_ID,
          penId: "st-app-brain",
          startMin: 16 * 60 + 10,
          endMin: 18 * 60 + 25,
          tagIds: [],
        },
      ],
    })
  })

  it("files the dose, the idea, and the two past days with the message on the square", async () => {
    const line = await sendToBim(TAKE, NOW, { llm: false })
    expect(line.route).toBe("YIELD · code")
    expect(line.text).toMatch(/To do today: take kelp/)
    expect(line.text).toMatch(/Imminent: take kelp/)
    expect(line.text).toMatch(/it freaking workssss/)
    expect(line.text).toMatch(/yesterday and the day before/)
    const idea = useTaskStore.getState().tasks.find((t) => (t.title || "").toLowerCase() === "kelp")
    expect(idea?.noteLog?.[0]?.text).toContain("it freaking workssss counteracts the worst side effect of the pill")
    const note = `Autochecked from BIM chat: the message said this was already done on other recent days (at least 2). Message: "${TAKE}"`
    for (const back of [1, 2]) {
      const cell = useHabitsStore.getState().weeklyData[formatLocalDateKey(addLocalDays(NOW, -back))]?.kelp
      expect(cell?.completed).toBe(true)
      expect(cell?.changes?.some((c) => c.note === note && c.source === "llm-suggestion")).toBe(true)
    }
    expect(useFollowStore.getState().intentions.some((i) => i.steps.some((s) => s.what === "take kelp" && s.hedge === "must"))).toBe(true)
  })

  it("keeps the reset, the pull, who expects the other work, and offers the screen block", async () => {
    const line = await sendToBim(RESET, NOW, { llm: false })
    expect(line.route).toBe("YIELD · code")
    expect(line.text).toMatch(/Cursor reset \(about\)/)
    expect(line.text).toMatch(/Waiting on Cursor reset before work on permit stuff/)
    expect(line.text).toMatch(/Ada Lovelace expects work on permit stuff/)
    expect(line.text).toMatch(/Motivation to work on Brain2: very high/)
    expect(line.text).toMatch(/Now: working on Brain2/)
    expect(line.text).toMatch(/4:10 pm–6:30 pm/)
    expect(line.choices?.[0]?.text).toMatch(/^log: Brain2 4:10 pm - 6:30 pm est/)
    const ada = useTaskStore.getState().tasks.find((t) => t.id === "ada")
    expect(ada?.noteLog?.some((n) => /permit stuff/.test(n.text))).toBe(true)
    expect(useFollowStore.getState().feelings.some((f) => f.excitement === 4 && f.aboutWords === "working on Brain2")).toBe(true)
    expect(useBimFactsStore.getState().facts.some((f) => f.label === "Cursor reset")).toBe(true)
    expect(useTimeTrackingStore.getState().entries.some((e) => e.scopeId !== SCREENTIME_SCOPE_ID && /brain2/i.test(e.title ?? ""))).toBe(false)
  })

  it("logs the drink as the only thing consumed, with the quote and the warmth", async () => {
    const line = await sendToBim(COFFEE, NOW, { llm: false })
    expect(line.route).toBe("YIELD · code")
    expect(line.text).toMatch(/2 cups of holiday coffee/)
    expect(line.text).toMatch(/Nothing else eaten or drunk/)
    expect(line.text).toMatch(/Made by Ada/)
    expect(line.text).toMatch(/Warmth toward Ada Lovelace/)
    const entry = useTimeTrackingStore.getState().entries.find((e) => /holiday coffee/i.test(e.title ?? ""))
    expect(entry?.notes).toMatch(/Autologged from BIM chat/)
    expect(entry?.notes).toMatch(/Quote: "all ive eaten/)
    expect(entry?.notes).toMatch(/exclusive-intake: nothing else eaten or drunk on 2026-12-02 before 18:30/)
    expect(entry?.notes).toMatch(/Feeling toward Ada: warm/)
    expect(entry?.clockCertainty).toBe("unknown")
    const ada = useTaskStore.getState().tasks.find((t) => t.id === "ada")
    expect(ada?.noteLog?.some((n) => /so cute i love her/.test(n.text))).toBe(true)
  })

  it("files a yearly cost as a to-do that is not today, with the price, on Expenses", async () => {
    const line = await sendToBim(ENROLL, NOW, { llm: false })
    expect(line.route).toBe("YIELD · code")
    expect(line.text).toMatch(/To do: enroll in apple developer program/)
    expect(line.text).not.toMatch(/To do today/)
    expect(line.text).not.toMatch(/Next actions/)
    expect(line.text).toMatch(/\$99 \/ year/)
    expect(line.text).toMatch(/On Expenses/)
    const task = useTaskStore.getState().tasks.find((t) => /apple developer/i.test(t.title ?? t.description ?? ""))
    expect(task?.scheduledDate).toBeFalsy()
    expect(task?.type).toBe("task")
    expect(task?.hiddenFromTodo).toBe(false)
    expect(task?.attributes).toMatchObject({ price: 99, pricePeriod: "year" })
    expect(task?.lists).toContain("exp")
    expect(task?.completed).toBeFalsy()
  })

  it("files booking a train as a later to-do on Expenses, with no price", async () => {
    const line = await sendToBim("need to book the train tickets", NOW, { llm: false })
    expect(line.route).toBe("YIELD · code")
    expect(line.text).toMatch(/To do: book the train tickets/)
    expect(line.text).not.toMatch(/To do today/)
    expect(line.text).not.toMatch(/Next actions/)
    expect(line.text).toMatch(/On Expenses/)
    const task = useTaskStore.getState().tasks.find((t) => /train tickets/i.test(t.title ?? t.description ?? ""))
    expect(task?.scheduledDate).toBeFalsy()
    expect(task?.type).toBe("task")
    expect(task?.hiddenFromTodo).toBe(false)
    expect(task?.attributes?.price).toBeUndefined()
    expect(task?.lists).toContain("exp")
  })
})
