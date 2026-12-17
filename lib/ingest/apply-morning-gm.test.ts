/**
 * lib/ingest/apply-morning-gm.test.ts — the text morning review driven step by step (node)
 *
 * `apply-morning-gm.walk.test.ts` covers the to-do walk through the executor.
 * This file drives `startMorningReviewGm` / `advanceMorningGm` directly and
 * covers every step, the start menu, jumps, skips, STOP, and resume.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

// Node project: the store reset clears localStorage, so give it an in-memory one.
const ls = new Map<string, string>()
vi.stubGlobal("localStorage", {
  getItem: (k: string) => ls.get(k) ?? null,
  setItem: (k: string, v: string) => void ls.set(k, String(v)),
  removeItem: (k: string) => void ls.delete(k),
  clear: () => ls.clear(),
  key: (i: number) => [...ls.keys()][i] ?? null,
  get length() {
    return ls.size
  },
})

import { resetAllStores } from "@/tests/test-utils"
import { createScheduledTodoTask } from "@/components/Home/ToDo/todo-utils"
import { useHabitsStore } from "@/lib/habits-store"
import { useReviewsStore } from "@/lib/reviews-store"
import { useSleepStore } from "@/lib/sleep-store"
import { useTaskStore } from "@/lib/task-store"
import { taskIsRequired } from "@/lib/todo-commitment"
import { TaskType, type WeeklyTask } from "@/lib/types"
import {
  advanceMorningGm,
  holdMorningReview,
  isMorningStop,
  isMorningVoiceAdvance,
  isTelegramLocationPin,
  MORNING_JUMP_QUESTIONS,
  startMorningReviewGm,
  stopMorningReview,
  type MorningGmDraft,
} from "./apply-morning-gm"
import type { ApplyResult } from "./types"

const NOW = new Date(2026, 9, 14, 8, 0, 0)
const DAY = "2026-10-14"
const STOP_LINE = "Send STOP in all caps to quit and save. Other shortcuts stay off until then."

function ritualOf(r: ApplyResult): MorningGmDraft {
  if (r.status !== "needs_clarify" || !r.pending?.ritual) throw new Error(`expected an open ritual: ${JSON.stringify(r)}`)
  const raw = r.pending.ritual
  return { flow: "morning", periodKey: raw.periodKey, step: raw.step as MorningGmDraft["step"], draft: raw.draft as MorningGmDraft["draft"] }
}
const say = (r: ApplyResult, text: string) => advanceMorningGm(ritualOf(r), text, NOW)
const stepOf = (r: ApplyResult) => ritualOf(r).step
const replyOf = (r: ApplyResult) => (r as { reply: string }).reply
const stored = () => useReviewsStore.getState().getMorningReview(DAY)

function addTodo(title: string): string {
  const t = createScheduledTodoTask({ description: title, period: "day", date: NOW })
  useTaskStore.getState().addTask(t)
  return t.id
}

/** Answer the sleep, dream, and affirmation steps. */
function throughAffirmations(start = startMorningReviewGm(NOW)): ApplyResult {
  let r = say(start, "11:30pm")
  r = say(r, "7:00")
  r = say(r, "flying over a city")
  while (stepOf(r) === "affirmation") r = say(r, "said it")
  return r
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {})
  resetAllStores()
  useReviewsStore.setState({ reviews: [] } as never)
  useHabitsStore.setState({
    tasks: [
      { id: "h1", name: "Floss", type: TaskType.BOOLEAN, rewardValue: 1 } as WeeklyTask,
      { id: "h2", name: "Stretch", type: TaskType.BOOLEAN, rewardValue: 1 } as WeeklyTask,
      { id: "h3", name: "Walk", type: TaskType.BOOLEAN, rewardValue: 1 } as WeeklyTask,
      { id: "h4", name: "Read", type: TaskType.BOOLEAN, rewardValue: 1 } as WeeklyTask,
      { id: "hw", name: "Weekly review", type: TaskType.BOOLEAN, rewardValue: 1, frequency: "weekly" } as WeeklyTask,
    ],
  })
})

describe("small predicates", () => {
  it("isMorningStop is STOP in caps only", () => {
    expect(isMorningStop(" STOP ")).toBe(true)
    expect(isMorningStop("stop")).toBe(false)
    expect(isMorningStop("Stop")).toBe(false)
  })

  it("isTelegramLocationPin reads gps / geo lines with a lat,lon", () => {
    expect(isTelegramLocationPin("gps: 40.7, -74.0")).toBe(true)
    expect(isTelegramLocationPin("﻿geo：\n40.7128,-74.0060")).toBe(true)
    expect(isTelegramLocationPin("GPS: home")).toBe(false)
    expect(isTelegramLocationPin("40.7, -74.0")).toBe(false)
    expect(isTelegramLocationPin("   ")).toBe(false)
  })

  it("isMorningVoiceAdvance needs a voice or audio attachment", () => {
    expect(isMorningVoiceAdvance(undefined)).toBe(false)
    expect(isMorningVoiceAdvance([])).toBe(false)
    expect(isMorningVoiceAdvance([{ kind: "photo" }])).toBe(false)
    expect(isMorningVoiceAdvance([{ kind: "photo" }, { kind: "audio" }])).toBe(true)
    expect(isMorningVoiceAdvance([{ kind: "voice" }])).toBe(true)
  })

  it("the jump menu has thirteen questions", () => {
    expect(MORNING_JUMP_QUESTIONS).toHaveLength(13)
    expect(MORNING_JUMP_QUESTIONS[0]).toEqual({ step: "bed", label: "Bedtime" })
  })
})

describe("start", () => {
  it("a fresh day asks bedtime with the STOP line", () => {
    const r = startMorningReviewGm(NOW)
    expect(r.status).toBe("needs_clarify")
    expect(r.kind).toBe("morning")
    expect(stepOf(r)).toBe("bed")
    expect(ritualOf(r).periodKey).toBe(DAY)
    expect(replyOf(r)).toContain("Bedtime? Send a clock (e.g. 11:30), skip, or all nighter.")
    expect(replyOf(r).endsWith(STOP_LINE)).toBe(true)
  })

  it("a bedtime already logged is offered as a prefill", () => {
    useSleepStore.getState().setBedtime(DAY, -30)
    const r = startMorningReviewGm(NOW)
    expect(replyOf(r)).toContain("Bedtime? Prefill 23:30 — reply ok")
    const next = say(r, "ok")
    expect(ritualOf(next).draft.bedTime).toBe("23:30")
  })

  it("lists deadlines in the preface", () => {
    const id = addTodo("Submit grant")
    const t = useTaskStore.getState().tasks.find((x) => x.id === id)!
    useTaskStore.getState().updateTask({ ...t, deadline: new Date(2026, 9, 17) })
    expect(replyOf(startMorningReviewGm(NOW))).toMatch(/Deadlines: 1 due within a week \(next: Submit grant/)
  })
})

describe("sleep steps", () => {
  it("bed then wake are stored on the sleep store as they are answered", () => {
    let r = say(startMorningReviewGm(NOW), "11:30pm")
    expect(stepOf(r)).toBe("wake")
    expect(useSleepStore.getState().getNight(DAY)?.sleptMin).toBe(-30)
    r = say(r, "7:15")
    expect(stepOf(r)).toBe("dream")
    expect(useSleepStore.getState().getNight(DAY)?.wokeMin).toBe(7 * 60 + 15)
    expect(stored()?.resumeStep).toBe("dream")
  })

  it("a bad clock asks again on the same step", () => {
    const r = say(startMorningReviewGm(NOW), "whenever")
    expect(stepOf(r)).toBe("bed")
    expect(replyOf(r).startsWith("Could not parse bedtime.")).toBe(true)
    const w = say(say(startMorningReviewGm(NOW), "skip"), "lunchtime")
    expect(stepOf(w)).toBe("wake")
    expect(replyOf(w).startsWith("Could not parse wake time.")).toBe(true)
  })

  it("skip leaves bed and wake open", () => {
    let r = say(startMorningReviewGm(NOW), "skip")
    r = say(r, "skip")
    expect(stepOf(r)).toBe("dream")
    expect(ritualOf(r).draft.bedTime).toBeUndefined()
    expect(ritualOf(r).draft.wakeTime).toBeUndefined()
  })

  it("ok with no prefill leaves the time open", () => {
    const r = say(startMorningReviewGm(NOW), "ok")
    expect(ritualOf(r).draft.bedTime).toBeUndefined()
  })

  it("all nighter skips wake and dream and marks the night", () => {
    const r = say(startMorningReviewGm(NOW), "All-Nighter")
    expect(stepOf(r)).toBe("affirmation")
    expect(ritualOf(r).draft.allNighter).toBe(true)
    expect(ritualOf(r).draft.shownAffirmations?.length).toBeGreaterThan(0)
    expect(replyOf(r)).toMatch(/^Affirmation 1 of \d+:/)
  })

  it("blank text and a live-location pin wait silently", () => {
    const start = startMorningReviewGm(NOW)
    for (const text of ["   ", "gps: 40.7, -74.0"]) {
      const r = say(start, text)
      expect(r).toMatchObject({ status: "needs_clarify", reply: "" })
      expect(stepOf(r)).toBe("bed")
    }
  })
})

describe("affirmations", () => {
  it("a dream is kept, then each affirmation in turn", () => {
    let r = say(say(say(startMorningReviewGm(NOW), "11pm"), "7am"), "a red door")
    expect(ritualOf(r).draft.dream).toBe("a red door")
    const shown = ritualOf(r).draft.shownAffirmations!
    expect(shown.length).toBeGreaterThan(0)
    expect(replyOf(r)).toContain(shown[0]!)
    for (let i = 0; i < shown.length; i++) {
      expect(stepOf(r)).toBe("affirmation")
      r = say(r, "skip")
    }
    expect(stepOf(r)).toBe("todo-show")
    expect(ritualOf(r).draft.affirmations).toEqual(shown)
    expect(useTaskStore.getState().lists.some((l) => /affirmation/i.test(l.name))).toBe(true)
  })
})

describe("to-do steps", () => {
  it("adds lines, removes with rm, marks required, picks priorities", () => {
    const keep = addTodo("Call Ada Lovelace")
    const drop = addTodo("Old errand")
    let r = throughAffirmations()
    expect(stepOf(r)).toBe("todo-show")
    expect(replyOf(r)).toContain("Here is what is on your to do list for the day:")
    expect(replyOf(r)).toContain("1. Call Ada Lovelace")

    r = say(r, "Buy stamps\nrm 2\nWater plants")
    expect(stepOf(r)).toBe("todo-required")
    const added = ritualOf(r).draft.todosAddedIds!
    expect(added).toHaveLength(2)
    const tasks = useTaskStore.getState().tasks
    expect(tasks.find((t) => t.id === added[0])?.notes).toContain("logged from text")
    expect(tasks.find((t) => t.id === drop)?.scheduledDate).toBeUndefined()
    expect(replyOf(r)).toContain("Nothing is required yet.")

    r = say(r, "1\nPay rent")
    expect(stepOf(r)).toBe("todo-priorities")
    const required = ritualOf(r).draft.requiredTaskIds!
    expect(required).toContain(keep)
    expect(required).toHaveLength(2)
    expect(taskIsRequired(useTaskStore.getState().tasks.find((t) => t.id === keep)!, "day", DAY)).toBe(true)

    r = say(r, "1 2 2 9 3 4 5 6")
    expect(stepOf(r)).toBe("habit-priorities")
    expect(ritualOf(r).draft.priorityTaskIds!.length).toBeLessThanOrEqual(5)
    expect(new Set(ritualOf(r).draft.priorityTaskIds).size).toBe(ritualOf(r).draft.priorityTaskIds!.length)

    expect(replyOf(r)).toContain("1. Floss")
    expect(replyOf(r)).not.toContain("Weekly review")
    r = say(r, "1 2 3 4")
    expect(ritualOf(r).draft.priorityHabitIds).toEqual(["h1", "h2", "h3"])
    expect(stepOf(r)).toBe("todo-walk")
    expect(replyOf(r)).toMatch(/item 1 of \d+:/)
  })

  it("no or skip leaves to-dos alone and an empty day skips the walk", () => {
    let r = throughAffirmations()
    expect(replyOf(r)).toContain("There is nothing on your to do list for today yet.")
    r = say(r, "no")
    r = say(r, "n")
    expect(ritualOf(r).draft.requiredTaskIds).toBeUndefined()
    expect(replyOf(r)).toContain("Still nothing on to do today.")
    r = say(r, "skip")
    expect(ritualOf(r).draft.priorityTaskIds).toBeUndefined()
    r = say(r, "skip")
    expect(stepOf(r)).toBe("day-plan")
  })

  it("SKIP ALL leaves the walk; a skip keeps one item untouched", () => {
    addTodo("One")
    addTodo("Two")
    let r = throughAffirmations()
    r = say(say(say(say(r, "no"), "no"), "skip"), "skip")
    expect(stepOf(r)).toBe("todo-walk")
    r = say(r, "skip")
    expect(stepOf(r)).toBe("todo-walk")
    expect(ritualOf(r).draft.walkIndex).toBe(1)
    r = say(r, "skip all")
    expect(stepOf(r)).toBe("day-plan")
  })

  it("a bad walk line holds the same item", () => {
    addTodo("One")
    let r = throughAffirmations()
    r = say(say(say(say(r, "no"), "no"), "skip"), "skip")
    r = say(r, "this is not six slots at all")
    expect(stepOf(r)).toBe("todo-walk")
    expect(ritualOf(r).draft.walkClarify).toBe(true)
    expect(replyOf(r)).toContain("Same item — send the six slots again.")
  })
})

describe("closing steps", () => {
  function atDayPlan(): ApplyResult {
    let r = throughAffirmations()
    r = say(say(say(say(r, "no"), "no"), "skip"), "skip")
    expect(stepOf(r)).toBe("day-plan")
    return r
  }

  it("day plan is appended to the Plan log once", () => {
    const asked = say(atDayPlan(), "write, then gym, then dinner")
    // Three things is a heavier day, so the likely day is asked before the plan is left as written.
    expect(stepOf(asked)).toBe("likely-day")
    const r = say(asked, "1")
    expect(stepOf(r)).toBe("circumstances")
    expect(ritualOf(r).draft.dayPlanText).toBe("write, then gym, then dinner")
    expect(ritualOf(r).draft.dayPlanLogged).toBe(true)
    expect(ritualOf(r).draft.likelyChoice).toBe("keep")
    expect(stored()?.dayPlanText).toBe("write, then gym, then dinner")
  })

  it("a heavier plan asks the likely day, and using it keeps the moves", () => {
    const asked = say(atDayPlan(), "must: paint shelf for 90 min, sand the frame. maybe: water plants, plan outfits")
    expect(stepOf(asked)).toBe("likely-day")
    expect(replyOf(asked)).toMatch(/Likely day: about/)
    expect(replyOf(asked)).not.toMatch(/0\.\d/)
    const used = say(asked, "2")
    expect(stepOf(used)).toBe("circumstances")
    expect(ritualOf(used).draft.likelyChoice).toBe("use")
    expect(ritualOf(used).draft.dayPlanText).toMatch(/Drop "/)
    expect(stored()?.likelyChoice).toBe("use")
  })

  it("keeping the likely day leaves the plan text alone", () => {
    const asked = say(atDayPlan(), "must: call Hedy, pack the merch. maybe: water plants")
    const kept = say(asked, "keep as is")
    expect(stepOf(kept)).toBe("circumstances")
    expect(ritualOf(kept).draft.likelyChoice).toBe("keep")
    expect(ritualOf(kept).draft.dayPlanText).toBe("must: call Hedy, pack the merch. maybe: water plants")
  })

  it("circumstances route through each picked branch, then best day and gratitude, then save", () => {
    let r = say(atDayPlan(), "skip")
    r = say(r, "3 1 7")
    expect(ritualOf(r).draft.circumstanceNums).toEqual([3, 1])
    expect(stepOf(r)).toBe("must-not-do")
    r = say(r, "no sugar")
    expect(stepOf(r)).toBe("excited")
    r = say(r, "the concert")
    expect(stepOf(r)).toBe("best-day")
    r = say(r, "because it is sunny")
    expect(stepOf(r)).toBe("gratitude")
    r = say(r, "coffee\n\n friends \nsunlight")
    expect(r.status).toBe("ok")
    expect(replyOf(r)).toContain("Morning review saved")
    expect(replyOf(r)).toContain("3 grateful")
    expect(replyOf(r)).toContain("wake 07:00")
    const m = stored()!
    expect(m).toMatchObject({ completed: true, mustNotDo: "no sugar", excitedAbout: "the concert", bestDayWhy: "because it is sunny" })
    expect(m.gratitude).toEqual(["coffee", "friends", "sunlight"])
    expect(m.resumeStep).toBeUndefined()
  })

  it("no circumstances go straight to best day", () => {
    expect(stepOf(say(say(atDayPlan(), "skip"), "no"))).toBe("best-day")
  })

  it("new events branch", () => {
    const r = say(say(atDayPlan(), "skip"), "2")
    expect(stepOf(r)).toBe("new-events")
    expect(stepOf(say(r, "lunch with Carl Jung"))).toBe("best-day")
  })
})

describe("STOP, hold, and the start menu", () => {
  it("STOP saves and names the step", () => {
    const r = say(say(startMorningReviewGm(NOW), "11pm"), "STOP")
    expect(r).toMatchObject({ status: "ok", kind: "morning" })
    expect(replyOf(r)).toBe("Morning review saved. Left off at Wake time. Text gm to start over, continue, or jump. Shortcuts are back on.")
    expect(stored()?.resumeStep).toBe("wake")
  })

  it("stopMorningReview at the menu does not overwrite", () => {
    const r = stopMorningReview({ flow: "morning", periodKey: DAY, step: "jump", draft: {} }, NOW)
    expect(replyOf(r)).toContain("Left off at the start menu.")
    expect(stored()).toBeUndefined()
  })

  it("holdMorningReview keeps the question open, or errors without a ritual", () => {
    const start = startMorningReviewGm(NOW)
    const held = holdMorningReview((start as unknown as { pending: never }).pending, NOW)
    expect(held.status).toBe("needs_clarify")
    expect(replyOf(held).startsWith("Photos and files wait until you send STOP.")).toBe(true)
    expect(holdMorningReview({ kind: "ritual", query: "", candidates: [], createdAt: NOW.toISOString() }, NOW)).toMatchObject({
      status: "error",
    })
  })

  it("gm again opens the menu; skip leaves it as it is", () => {
    say(say(startMorningReviewGm(NOW), "11pm"), "STOP")
    const menu = startMorningReviewGm(NOW)
    expect(stepOf(menu)).toBe("again")
    expect(replyOf(menu)).toContain("Morning review for today is in progress.")
    expect(replyOf(menu)).toContain("2 continue — Wake time")
    expect(say(menu, "skip")).toMatchObject({ status: "ok", summary: "Morning review unchanged" })
  })

  it("an unknown menu answer asks again", () => {
    say(say(startMorningReviewGm(NOW), "11pm"), "STOP")
    const r = say(startMorningReviewGm(NOW), "maybe")
    expect(stepOf(r)).toBe("again")
    expect(replyOf(r).startsWith("Reply 1 to start over, 2 to continue, or 3 to jump.")).toBe(true)
  })

  it("continue resumes at the saved step", () => {
    say(say(startMorningReviewGm(NOW), "11pm"), "STOP")
    expect(stepOf(say(startMorningReviewGm(NOW), "continue"))).toBe("wake")
  })

  it("start over clears the stored review and the all-nighter", () => {
    say(say(startMorningReviewGm(NOW), "all nighter"), "STOP")
    const r = say(startMorningReviewGm(NOW), "1")
    expect(stepOf(r)).toBe("bed")
    expect(ritualOf(r).draft).toEqual({ source: "telegram" })
    expect(stored()).toBeUndefined()
  })

  it("jump by number or label; a bad pick asks again", () => {
    say(say(startMorningReviewGm(NOW), "11pm"), "STOP")
    const jump = say(startMorningReviewGm(NOW), "3")
    expect(stepOf(jump)).toBe("jump")
    expect(replyOf(jump)).toContain("13 Gratitude")
    expect(stepOf(say(jump, "13"))).toBe("gratitude")
    expect(stepOf(say(jump, "dream"))).toBe("dream")
    expect(stepOf(say(jump, "Best day"))).toBe("best-day")
    const bad = say(jump, "99")
    expect(stepOf(bad)).toBe("jump")
    expect(replyOf(bad).startsWith("Reply a number from 1 to 13.")).toBe(true)
  })

  it("jumping to the walk with nothing on today lands on the day plan", () => {
    say(say(startMorningReviewGm(NOW), "11pm"), "STOP")
    const r = say(say(startMorningReviewGm(NOW), "jump"), "9")
    expect(stepOf(r)).toBe("day-plan")
  })

  it("a finished review says so; continue has nothing left open", () => {
    let r = throughAffirmations()
    r = say(say(say(say(r, "no"), "no"), "skip"), "skip")
    r = say(say(say(say(r, "plan"), "no"), "why"), "thanks")
    expect(r.status).toBe("ok")
    const menu = startMorningReviewGm(NOW)
    expect(replyOf(menu)).toContain("Morning review for today is already saved.")
    expect(replyOf(menu)).toContain("2 continue — the end")
    const cont = say(menu, "2")
    expect(stepOf(cont)).toBe("again")
    expect(replyOf(cont).startsWith("Nothing left open on today's morning review.")).toBe(true)
  })
})
