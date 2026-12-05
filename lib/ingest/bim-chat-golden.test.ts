/**
 * lib/ingest/bim-chat-golden.test.ts — The seven turns of 2026-12-04, as they must be handled
 *
 * The transcript is paraphrased in `docs/BIM_CHAT_GOLDEN_TURNS.md`. This file pins the four the code owns:
 * a question about the app is answered (3), a bare prefix asks (4), a prefixed requirement is not a correction (6),
 * and habits come from the board (2).
 */
import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { formatLocalDateKey } from "@/lib/date-utils"
import { useHabitsStore } from "@/lib/habits-store"
import { useTaskStore } from "@/lib/task-store"
import { TaskType, type WeeklyTask } from "@/lib/types"
import { isBrain2IdeaLine } from "./brain2-chat-idea"
import { sendToBim, useBimChatStore } from "./bim-chat"
import { askWhichReading } from "./bim-chat-ladder"
import { emptyPrefixReply, readLinePrefix } from "./bim-chat-prefix"
import { habitsAnswer, readHabitsAsk } from "./bim-chat-habits"
import { readKeyAsk } from "@/lib/key-help"
import type { SwitchboardResult } from "./bim-switchboard"

const NOW = new Date(2026, 11, 4, 21, 20)

beforeEach(() => {
  resetAllStores()
  useBimChatStore.setState({ lines: [], busy: false, queued: 0 })
})

const habit = (id: string, name: string, more: Partial<WeeklyTask> = {}): WeeklyTask => ({ id, name, type: TaskType.BOOLEAN, ...more })

function seedBoard(): void {
  const today = formatLocalDateKey(NOW)
  const yesterday = formatLocalDateKey(new Date(2026, 11, 3, 12))
  const task = (id: string) => useHabitsStore.getState().weeklyData[today]?.[id]
  useHabitsStore.setState({
    tasks: [habit("h-skin", "Skincare"), habit("h-bed", "Make bed"), habit("h-water", "Water", { type: TaskType.GOAL, goal: 8, unit: "glasses" }), habit("h-read", "Read", { type: TaskType.GOAL, goal: 5, unit: "pages" })],
    weeklyData: {
      [today]: { "h-skin": { completed: true }, "h-bed": { completed: true }, "h-water": { value: 5 } },
      [yesterday]: { "h-skin": { completed: true }, "h-bed": { completed: true } },
    },
  })
  void task
}

describe("turn 3: a question about the app is answered, never filed", () => {
  const ASKED = "what's the hotkey to pull up bim chat in the app or like keyboard shortcut i mean"

  it("answers ⌘J and writes nothing", async () => {
    const line = await sendToBim(ASKED, NOW, { llm: false })
    expect(line.route).toBe("KEYS · bim · code")
    expect(line.text).toContain("⌘J")
    expect(useTaskStore.getState().tasks).toHaveLength(0)
  })

  it("is never a Brain2 idea", () => {
    expect(isBrain2IdeaLine(ASKED)).toBe(false)
    expect(isBrain2IdeaLine("the phone keyboard is broken on the lists screen")).toBe(true)
  })

  it("leaves a page question to the lanes that open pages", () => {
    expect(readKeyAsk("how do I open the kitchen list")).toBeNull()
    expect(readKeyAsk("what keyboard shortcuts are there?")).toBe("all")
    expect(readKeyAsk("add a hotkey for habits")).toBeNull()
  })
})

describe("turn 4: a bare prefix asks what the item is", () => {
  it("reads an empty prefix", () => {
    const prefix = readLinePrefix("brain2 :")
    expect(prefix).toMatchObject({ name: "brain2", empty: true })
    expect(emptyPrefixReply(prefix!)).toBe("Nothing after “brain2:”. What's the item?")
  })

  it("answers it without filing or correcting", async () => {
    const line = await sendToBim("brain2 :", NOW, { llm: false })
    expect(line.route).toBe("PREFIX · code")
    expect(line.text).toBe("Nothing after “brain2:”. What's the item?")
    expect(useTaskStore.getState().tasks).toHaveLength(0)
  })
})

describe("turn 6: a prefixed requirement is not a fix to the last reply", () => {
  const BOARD = { intent: "correct", passThrough: true, route: "SWITCHBOARD · correct · code" } as SwitchboardResult

  it("does not ask what to change on a prefixed line", () => {
    const text = "brain2: much to do prior to first multiuser rollout, like make bim chat actually totallyyyyy work like for real because bim chat makes setup maintenance and input so so so so easy"
    expect(askWhichReading(BOARD, text)).toBeNull()
  })

  it("still asks on a short, unprefixed correction", () => {
    expect(askWhichReading(BOARD, "no that was yesterday")?.text).toContain("reads as a fix")
  })
})

describe("turn 2: habits come from the board", () => {
  it("reads the question and nothing else", () => {
    expect(readHabitsAsk("what are my daily habits")).toBe("daily")
    expect(readHabitsAsk("what habits do I have?")).toBe("all")
    expect(readHabitsAsk("delete all existing habits")).toBeNull()
    expect(readHabitsAsk("did skincare, stretched")).toBeNull()
    expect(readHabitsAsk("what are my daily habits")).toBe("daily")
  })

  it("lists the board, today's value against the goal, the score and the streak", () => {
    seedBoard()
    const text = habitsAnswer(NOW, "daily")
    expect(text).toContain("4 daily habits")
    expect(text).toContain("• Skincare — done")
    expect(text).toContain("• Water — 5 of 8 glasses")
    expect(text).toContain("2 of 4 met today (50%)")
    expect(text).toContain("Longest streak:")
  })

  it("says so when the board is empty", () => {
    expect(habitsAnswer(NOW, "daily")).toContain("no habits on the board")
  })

  it("is answered in code, with the Habits key", async () => {
    seedBoard()
    const line = await sendToBim("what are my daily habits", NOW, { llm: false })
    expect(line.route).toBe("HABITS · daily · board · code")
    expect(line.text).toContain("Skincare")
    expect(line.go).toEqual([{ page: "habits" }])
    expect(useTaskStore.getState().tasks).toHaveLength(0)
  })
})

describe("turns 1 and 5: a brief is kept whole, never “0 plans”", () => {
  const DEADLINE = 'A bandmate just left to record with the band. I hit the model limit on both accounts. So I am going to be forced to work on the CD art like I honestly have to, until at least midnight. My goals are to fully finish and ship the CDs, including the 3D CD file that anybody can open just by double-clicking it. "and then a long quoted block that is clearly not the person\'s own words, running on for more than forty characters"'
  const BRIEF = "brain2: need to fix habit settings for surreeeeeee need to simplify it way way way way down and fix and improve the ui (dont like the leds). also add more to double clicking habit box for more info, like the completions."

  it("files a deadline dump as one brief and leaves the quoted block out", async () => {
    const line = await sendToBim(DEADLINE, NOW, { llm: false })
    expect(line.route).toContain("DUMP")
    expect(line.text).toContain("1 brief kept whole")
    expect(line.text).toContain("quoted block")
  })

  it("files a redesign brief on the brain2 list, nothing until Accept", async () => {
    const line = await sendToBim(BRIEF, NOW, { llm: false })
    expect(line.route).toContain("DUMP")
    expect(line.text).toContain("briefs kept whole")
    expect(useTaskStore.getState().tasks).toHaveLength(0)
  })
})
