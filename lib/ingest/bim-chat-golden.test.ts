/**
 * lib/ingest/bim-chat-golden.test.ts — The seven turns of 2026-12-04, as they must be handled
 *
 * The transcript is paraphrased in `docs/BIM_CHAT_GOLDEN_TURNS.md`. This file pins what the code owns:
 * a question about the app is answered (3), a bare prefix asks (4), habits come from the board (2),
 * a deadline is one required to-do (1), and a requirement said again amends (6).
 */
import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { formatLocalDateKey } from "@/lib/date-utils"
import { useHabitsStore } from "@/lib/habits-store"
import { useTaskStore } from "@/lib/task-store"
import { TaskType, type WeeklyTask } from "@/lib/types"
import { isBrain2IdeaLine } from "./brain2-chat-idea"
import { acceptEffect } from "@/lib/report-bimby/decide"
import { useReportStore } from "@/lib/report-bimby/store"
import { fieldValue } from "@/lib/report-bimby/types"
import { sendToBim, useBimChatStore } from "./bim-chat"
import { askWhichReading, fixOnlyWhenFixShaped } from "./bim-chat-ladder"
import { canonicalPrefix, carriedPrefix, emptyPrefixReply, readLinePrefix } from "./bim-chat-prefix"
import { habitsAnswer, readHabitsAsk, readHabitsQuery } from "./bim-chat-habits"
import { readKeyAsk } from "@/lib/key-help"
import { readPatterns } from "@/lib/thought-patterns/patterns"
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

  it("files a prefixed idea about keys instead of answering it", async () => {
    const line = await sendToBim("brain2: create a shortcut in bimchat for creating a new chat", NOW, { llm: false })
    expect(line.route ?? "").not.toMatch(/^KEYS/)
    expect(line.text).not.toContain("⌘J")
  })
})

describe("a prefix with a kind word", () => {
  it("reads \"brain2 note:\" as \"brain2:\"", () => {
    expect(canonicalPrefix("brain2 note: test the phone build")).toBe("brain2: test the phone build")
    expect(canonicalPrefix("Brain2 bug: scroll jumps")).toBe("brain2: scroll jumps")
    expect(canonicalPrefix("brain2 is great")).toBe("brain2 is great")
    expect(readLinePrefix("brain2 idea: a darker keypad")).toMatchObject({ name: "brain2", body: "a darker keypad" })
  })

  it("files it on the Brain2 list, not Inbox", async () => {
    await sendToBim("brain2 note: phone build untested", NOW, { llm: false })
    const filed = useTaskStore.getState().tasks.find((t) => /phone build untested/i.test(t.title ?? ""))
    const lists = useTaskStore.getState().lists
    expect(filed?.lists?.map((id) => lists.find((l) => l.id === id)?.name.toLowerCase())).toContain("brain2")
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

describe("turn 4, the line after: the item takes the prefix BIM asked about", () => {
  const ASKED = "Nothing after “brain2:”. What's the item?"

  it("carries the prefix to the next line, and only then", () => {
    expect(carriedPrefix(ASKED, "habit settings need to be way simpler")).toBe("brain2")
    expect(carriedPrefix(ASKED, "log: walked")).toBeNull()
    expect(carriedPrefix(ASKED, "never mind")).toBeNull()
    expect(carriedPrefix("Added 1 to Grocery list: Eggs.", "habit settings need to be way simpler")).toBeNull()
    expect(carriedPrefix(undefined, "habit settings")).toBeNull()
  })

  it("files the item as a brain2 line, never the habits lane", async () => {
    const line = await sendToBim("habit settings need to be way simpler", NOW, { llm: false, lastBim: ASKED })
    expect(line.text).not.toContain("No habit matches")
    expect(line.route ?? "").not.toMatch(/^CORRECT/)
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

  it("reads a router fix with nothing fix-shaped as unclear", () => {
    const sure = { ...BOARD, sure: true }
    for (const line of ["resubmit ebt", "Selecting thing totally fixed"]) {
      const read = fixOnlyWhenFixShaped(sure, line)
      expect(read.intent).toBe("unclear")
      expect(askWhichReading(read, line)?.text).not.toContain("reads as a fix")
    }
    for (const line of ["remove E5", "make that Thursday instead", "no that was yesterday", "undo that"]) expect(fixOnlyWhenFixShaped(sure, line).intent).toBe("correct")
  })

  it("reads a router fix as unclear when there is no recent turn to fix", () => {
    const sure = { ...BOARD, sure: true }
    for (const line of ["MUST FIX ON IOS: dictation starts over and erases everything", "actually I was working on the art for a long time"]) {
      const read = fixOnlyWhenFixShaped(sure, line, false)
      expect(read.intent).toBe("unclear")
      expect(read.route).toContain("nothing to fix")
      expect(askWhichReading(read, line)?.text).not.toContain("reads as a fix")
    }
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

  it("reads the day a question names, and lists only the misses when asked", async () => {
    seedBoard()
    // NOW is Friday 2026-12-04, so "thursday" is yesterday, 2026-12-03: Skincare and Make bed were done then.
    expect(readHabitsQuery("which daily habits did i not complete on thursday ?", NOW)).toEqual({ scope: "daily", day: "2026-12-03", filter: "missed" })
    expect(readHabitsQuery("what are my daily habits", NOW)).toEqual({ scope: "daily", filter: "all" })
    const line = await sendToBim("which daily habits did i not complete on thursday ?", NOW, { llm: false })
    expect(line.route).toBe("HABITS · daily · 2026-12-03 · missed · board · code")
    expect(line.text).toContain("2 of 4 daily habits not met yesterday (Thursday, Dec 3)")
    expect(line.text).toContain("• Water — 0 of 8 glasses")
    expect(line.text).toContain("• Read — 0 of 5 pages")
    expect(line.text).not.toContain("Skincare")
    expect(line.text).toContain("2 of 4 met yesterday (Thursday, Dec 3) (50%)")
    const met = habitsAnswer(NOW, { scope: "daily", day: "2026-12-03", filter: "met" })
    expect(met).toContain("• Skincare — done")
    expect(met).not.toContain("Water")
  })

  it("answers which habits did I miss on a weekday for that day (2026-12-21)", async () => {
    seedBoard()
    expect(readHabitsQuery("which habits did I miss on Thursday", NOW)).toEqual({ scope: "daily", day: "2026-12-03", filter: "missed" })
    const line = await sendToBim("which habits did I miss on Thursday", NOW, { llm: false })
    expect(line.route).toBe("HABITS · daily · 2026-12-03 · missed · board · code")
    expect(line.text).toContain("• Water — 0 of 8 glasses")
    expect(line.text).not.toContain("Skincare")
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

  it("files one goal with a deadline and leaves the quoted block out", async () => {
    const line = await sendToBim(DEADLINE, NOW, { llm: false })
    expect(line.route).toContain("DUMP")
    expect(line.route ?? "").not.toMatch(/^COMMANDS/)
    expect(line.text).toBe(
      "One goal with a deadline: ship the CDs by midnight — done when the 3D CD file opens on a double-click. The quoted block isn't yours, so I left it out.\n\nNothing is filed until you accept.",
    )
    expect(line.text).not.toMatch(/brain dump/i)
    expect(line.choices).toEqual([{ label: "break it down", text: "break it down" }])
    expect(useTaskStore.getState().tasks).toHaveLength(0)
    const row = useReportStore.getState().plans[line.reportId!]!.effects[0]!
    expect(fieldValue(row, "line")).toBe("to do today: Ship the CDs")
    expect(fieldValue(row, "required")).toBe("yes")
    expect(fieldValue(row, "by")).toBe("2026-12-04T23:59")
    expect(fieldValue(row, "note")).toBe("Done when the 3D CD file opens on a double-click.")
    expect(row.fields.find((f) => f.key === "break")?.label).toBe("Break it down")
    await acceptEffect(line.reportId!, row.id)
    const filed = useTaskStore.getState().tasks.find((t) => /ship the cds/i.test(`${t.title ?? ""} ${t.description ?? ""}`))
    expect(filed?.todoMarks?.[0]).toMatchObject({ required: true })
    expect(new Date(filed!.deadline!).getHours()).toBe(23)
    expect(new Date(filed!.deadline!).getMinutes()).toBe(59)
    expect(filed?.noteLog?.some((n) => /double-click/i.test(n.text))).toBe(true)
  })

  it("files a redesign brief on the brain2 list, nothing until Accept", async () => {
    const line = await sendToBim(BRIEF, NOW, { llm: false })
    expect(line.route).toContain("DUMP")
    expect(line.text).toContain("briefs kept whole")
    expect(useTaskStore.getState().tasks).toHaveLength(0)
  })
})

/**
 * The same evening, at full length. The pins above use trimmed lines; these keep every clause the person said
 * (paraphrased, example names only), because the trimmed lines hid the misroutes. Added 2026-12-05.
 * `it.todo` is the handling in `docs/BIM_CHAT_GOLDEN_TURNS.md` not yet built.
 */
describe("the full lines of 2026-12-04", () => {
  const TURN_1 = "Ada just left a little bit ago to go to Carl's to record with the band. I hit the model limit on both of my accounts. So I'm going to be forced to work on the CD art until at least midnight. My goals are to fully finish and ship the CDs, including the 3D CD file that anybody can open just by double-clicking it. Then at 12:10 once the limit resets, i want to 1. implement always listening phone that serves as a mic to record all conversations. and make it so the ios app records phone calls by default. 2. continue improving bim chat. I can start by doing some daily habits maybe like cleaning for 30 min, use speedreader to read 5 pages, work req... what are my other habits?"
  const TURN_5 = "brain2: need to fix habits habit settings for surreeeeeeee need to simplify it way way way wayyy down and fix and improve the ui (dont like the leds ) for some reason i feel like it may have even been better in the past. also add more to double clicking habit box button for more info, like info on those completions or for derived completions like in weekly/monthly when it's daily habit completion above 50% or whatever you set it as. Now im getting reallllly pumped on that particular redesign. I have so many freaking texts to send. ugh. But yeah habits redesign for sure and making sure to work with the starter example data shown for new users."
  const TURN_6 = "brain2: much to do prior to first multiuser rollout, like make bim chat actually totallyyyyy work like for real because bim chat makes setup maintenance and input so so so so easy for brain2 overall and also would theoretically be the dispenser of advice if desired"
  const TURN_7 = "also premultiuser want to bring back the tutorial work and have optional guiding tutorial that shows all around app and how to use it w cartoon bim in the corner saying all that. need to first make sure that bim consistently works for the types of inputs theyd be doing and ideally for me as well. AND find some way to get it to work for others on other devices and wifi networks. i guess that's really the big other part of the rollout is finding out how to host the whole thing and have the server and the llms available 24/7 for many users"

  // Fixed 2026-12-05: a recall is a short question (`RECALL_MAX` in `lib/commands-bimby/read.ts`), so a long plan that
  // ends in "?" and says "open" or "start" is no longer answered with the iPhone reinstall command.
  it("turn 1: an evening plan that mentions the ios app is not a command recall", async () => {
    const line = await sendToBim(TURN_1, NOW, { llm: false })
    expect(line.route ?? "").not.toMatch(/^COMMANDS/)
    expect(line.text).not.toContain("ios:reinstall")
  })
  it.todo("turn 1: the question at the end (“what are my other habits?”) is answered from the board inside the dump reply")
  it("turn 1: the CDs goal is a required To Do due 11:59 PM, done when the 3D CD file opens on a double-click", async () => {
    const line = await sendToBim(TURN_1, NOW, { llm: false })
    expect(line.route).toContain("DUMP")
    expect(line.route ?? "").not.toMatch(/^COMMANDS/)
    expect(line.text).not.toContain("ios:reinstall")
    expect(line.text).not.toMatch(/brain dump/i)
    expect(line.text).toBe(
      "One goal with a deadline: ship the CDs by midnight — done when the 3D CD file opens on a double-click.\n\nNothing is filed until you accept.",
    )
    expect(useTaskStore.getState().tasks).toHaveLength(0)
    const row = useReportStore.getState().plans[line.reportId!]!.effects.find((e) => e.kind === "line")!
    expect(fieldValue(row, "line")).toBe("to do today: Ship the CDs")
    expect(fieldValue(row, "required")).toBe("yes")
    expect(fieldValue(row, "by")).toBe("2026-12-04T23:59")
    expect(fieldValue(row, "note")).toContain("3D CD file opens on a double-click")
    expect(line.choices?.map((c) => c.label)).toContain("break it down")
    expect(useReportStore.getState().plans[line.reportId!]!.effects.filter((e) => e.kind === "line")).toHaveLength(1)
  })
  it.todo("turn 1: “at 12:10 once the limit resets” becomes a reminder at 12:10 AM holding the after-reset list")
  it.todo("turn 1: company and place are logged: alone at home from about the time the bandmate left")

  it("turn 5: enthusiasm and a side to-do are not a Deferral", () => {
    expect(readPatterns(TURN_5).map((h) => h.pattern)).not.toContain("deferral")
  })
  it("turn 5: the full brief is a dump of briefs, nothing written until Accept", async () => {
    const line = await sendToBim(TURN_5, NOW, { llm: false })
    expect(line.route).toContain("DUMP")
    expect(line.text).toContain("briefs kept whole")
    expect(line.text).not.toMatch(/\b0 plans\b/)
    expect(useTaskStore.getState().tasks).toHaveLength(0)
  })
  it.todo("turn 5: “so many texts to send” files as its own inbox task, not as part of the log line")
  it.todo("turn 5: the card splits into the five items, the double-click one after the settings one")

  it("turn 6: through the whole chat, a prefixed requirement is never a correction", async () => {
    const line = await sendToBim(TURN_6, NOW, { llm: false })
    expect(line.route ?? "").not.toMatch(/CORRECT/)
    expect(line.text).not.toContain("reads as a fix")
    expect(line.status).not.toBe("needs_clarify")
  })
  it("turn 6: said before, it amends the rollout goal instead of adding a twin", async () => {
    const first = await sendToBim(TURN_6, NOW, { llm: false })
    expect(first.route ?? "").not.toMatch(/CORRECT/)
    expect(first.text).not.toContain("reads as a fix")
    const open = () => useTaskStore.getState().tasks.filter((t) => !t.completed)
    expect(open().length).toBeGreaterThan(0)
    const before = open().length
    const line = await sendToBim(TURN_6, new Date(NOW.getTime() + 3 * 60_000), { llm: false })
    expect(line.route).toBe("DUMP · amend · code")
    expect(line.text).toBe(
      "Not a fix — a rollout requirement. Kept once: “BIM chat actually works, for real, before the first multiuser rollout — and it's where the advice comes from.”\n\nYou've said this before, so it amends that goal instead of adding a twin. Nothing is filed until you accept.",
    )
    expect(open()).toHaveLength(before)
    const plan = useReportStore.getState().plans[line.reportId!]!
    expect(plan.effects.map((e) => e.kind)).toEqual(["amend"])
    expect(plan.effects[0]!.ref).toBe(open()[0]!.id)
  })

  it("turn 7: tutorial and hosting are a dump with briefs, never “0 plans”", async () => {
    const line = await sendToBim(TURN_7, NOW, { llm: false })
    expect(line.route).toContain("DUMP")
    expect(line.text).toContain("briefs kept whole")
    expect(line.text).not.toMatch(/\b0 plans\b/)
    expect(useTaskStore.getState().tasks).toHaveLength(0)
  })
  it.todo("turn 7: “need to first” puts BIM consistency first on the card, and hosting is its own item")
})
