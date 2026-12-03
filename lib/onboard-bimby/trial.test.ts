import { beforeEach, describe, expect, it } from "vitest"
import { useMeStore } from "@/lib/coach-bimby/me-store"
import { useGoalsStore } from "@/lib/goals-store"
import { useHabitsStore } from "@/lib/habits-store"
import { useTaskStore } from "@/lib/task-store"
import { useHomeStore } from "@/lib/bim-flow/web-ask"
import { TaskType } from "@/lib/types"
import { trySetup } from "./run"
import { useSetupStore } from "./store"
import { TRIAL_PHRASE } from "./trial"

const now = new Date(2026, 10, 30, 10, 0)
const say = (text: string) => {
  const r = trySetup(text, now)
  if (!r) throw new Error(`setup did not take "${text}"`)
  return r
}

/** An account that already has a name, a home, coach times, a habit, an objective and a finished setup. */
function seedMine() {
  useSetupStore.getState().reset()
  useSetupStore.getState().set({ status: "done", step: 18, profile: { name: "Ada", focus: ["habits"] }, finishedAt: 1 })
  useMeStore.setState({ notes: [] })
  useMeStore.getState().addNote({ kind: "who", text: "My name is Ada", source: "said" })
  useMeStore.getState().setPrefs({ on: true, morning: "07:00", evening: "21:00" })
  useHomeStore.setState({ home: "Oakland" })
  useHabitsStore.setState({ tasks: [{ id: "task-1", name: "Stretch", type: TaskType.BOOLEAN, frequency: "daily" }] })
  useGoalsStore.setState({ objectives: [], goals: [] })
  useGoalsStore.getState().addObjective({ title: "Health" })
  useTaskStore.setState({ tasks: [] })
}

function walkTest() {
  expect(say(TRIAL_PHRASE).text).toMatch(/Test run/)
  say("let's go")
  say("Marilyn") // a different name: the old note must stay
  say("all of it")
  say("I live in Paris. I like jazz.")
  say("Health, Courage")
  say("add them")
}

describe("the test run", () => {
  beforeEach(seedMine)

  it("is only the exact phrase", () => {
    useSetupStore.getState().reset()
    expect(trySetup(`${TRIAL_PHRASE} please`, now)).toBeNull()
    expect(trySetup(TRIAL_PHRASE.toUpperCase(), now)?.text).toMatch(/Test run/)
  })

  it("never changes or removes what was there, and take-back removes only what it added", () => {
    const habitsBefore = useHabitsStore.getState().tasks.length
    walkTest()
    expect(useMeStore.getState().notes.some((n) => n.text === "My name is Ada")).toBe(true)
    expect(useMeStore.getState().notes.some((n) => /My name is Marilyn/.test(n.text))).toBe(false)
    expect(useHomeStore.getState().home).toBe("Oakland")
    expect(useGoalsStore.getState().objectives.map((o) => o.title)).toContain("Courage")

    const end = say("finish")
    expect(end.text).toMatch(/test run/i)
    expect(end.choices?.map((c) => c.text)).toEqual(["keep test", "discard test"])
    expect(say("take it back").text).toMatch(/Took back/)

    expect(useGoalsStore.getState().objectives.map((o) => o.title)).toEqual(["Health"])
    expect(useMeStore.getState().notes.some((n) => /jazz/.test(n.text))).toBe(false)
    expect(useMeStore.getState().notes.some((n) => n.text === "My name is Ada")).toBe(true)
    expect(useMeStore.getState().prefs.morning).toBe("07:00")
    expect(useHabitsStore.getState().tasks.length).toBe(habitsBefore)
    const st = useSetupStore.getState()
    expect(st.trial).toBeUndefined()
    expect(st.status).toBe("done")
    expect(st.profile.name).toBe("Ada")
  })

  it("keeps what it added when asked, and the old walk comes back", () => {
    walkTest()
    say("stop setup")
    expect(say("keep").text).toMatch(/Kept/)
    expect(useGoalsStore.getState().objectives.map((o) => o.title)).toContain("Courage")
    expect(useMeStore.getState().notes.some((n) => /jazz/.test(n.text))).toBe(true)
    expect(useSetupStore.getState().profile.name).toBe("Ada")
    expect(useSetupStore.getState().trial).toBeUndefined()
  })

  it("can be taken back mid-walk, and a bare \"keep\" mid-walk is not an ending", () => {
    walkTest()
    expect(trySetup("keep", now)?.route ?? "").not.toMatch(/kept/)
    say("discard test")
    expect(useGoalsStore.getState().objectives.map((o) => o.title)).toEqual(["Health"])
  })

  it("starting it again keeps the first backup, so the real walk is never lost", () => {
    walkTest()
    say(TRIAL_PHRASE)
    say("discard test")
    expect(useSetupStore.getState().profile.name).toBe("Ada")
    expect(useGoalsStore.getState().objectives.map((o) => o.title)).toEqual(["Health"])
  })
})
