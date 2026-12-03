import { beforeEach, describe, expect, it } from "vitest"
import { useMeStore } from "@/lib/coach-bimby/me-store"
import { useGoalsStore } from "@/lib/goals-store"
import { useHabitsStore } from "@/lib/habits-store"
import { useTaskStore } from "@/lib/task-store"
import { useHomeStore } from "@/lib/bim-flow/web-ask"
import { firstRunIntro, trySetup } from "./run"
import { STEPS, TOTAL_ASKED } from "./script"
import { useSetupStore } from "./store"

const now = new Date(2026, 10, 30, 10, 0)
const say = (text: string) => {
  const r = trySetup(text, now)
  if (!r) throw new Error(`setup did not take "${text}"`)
  return r
}
const stepId = () => STEPS[useSetupStore.getState().step]!.id
const openRows = () => {
  const st = useSetupStore.getState()
  return st.openId ? st.proposals[st.openId]!.rows : []
}

beforeEach(() => {
  useSetupStore.getState().reset()
  useMeStore.setState({ notes: [] })
  useHabitsStore.setState({ tasks: [] })
  useGoalsStore.setState({ objectives: [], goals: [] })
  useTaskStore.setState({ tasks: [] })
  useHomeStore.setState({ home: null })
})

describe("the setup walk", () => {
  it("is not running until asked, and leaves ordinary lines alone", () => {
    expect(trySetup("log: walked the dog", now)).toBeNull()
    expect(trySetup("no", now)).toBeNull()
  })

  it("walks every step and writes only what was added", () => {
    const intro = say("setup")
    expect(intro.text).toMatch(/what should I call you/i)
    expect(intro.route).toBe(`SETUP · name 1/${TOTAL_ASKED} · code`)

    // Name → focus card.
    const focus = say("call me Ada")
    expect(stepId()).toBe("focus")
    expect(focus.onboardId).toBeTruthy()
    expect(useMeStore.getState().notes.map((n) => n.text)).toContain("My name is Ada")

    // Focus typed → pitch tailored, then "about".
    const pitch = say("habits and goals")
    expect(pitch.text).toMatch(/Good, Ada/)
    expect(useSetupStore.getState().profile.focus).toEqual(["habits", "goals"])
    expect(stepId()).toBe("about")

    say("I'm a graphic designer. I live in Silver Lake, Los Angeles with Carl.")
    expect(useHomeStore.getState().home).toBe("Silver Lake, Los Angeles")
    expect(useMeStore.getState().notes.some((n) => n.text === "I'm a graphic designer")).toBe(true)
    expect(stepId()).toBe("values")

    // Values → card → Add.
    const card = say("health, creativity")
    expect(card.onboardId).toBeTruthy()
    expect(openRows().map((r) => r.text)).toEqual(["Health", "Creativity"])
    const added = say("add them")
    expect(added.text).toMatch(/Added 2 values as Objectives/)
    expect(added.go?.[0]?.page).toBe("goals")
    expect(useGoalsStore.getState().objectives.map((o) => o.title)).toEqual(["Health", "Creativity"])

    say("skip") // beliefs
    expect(stepId()).toBe("goals")

    // Goals: a horizon fixed on the card, more typed onto the same card, one unchecked.
    say("this year: run a half marathon\nthis month: finish the portfolio")
    const id = useSetupStore.getState().openId!
    say("launch my creative shop")
    expect(useSetupStore.getState().openId).toBe(id)
    const rows = openRows()
    expect(rows.map((r) => [r.text, r.when])).toEqual([
      ["Run a half marathon", "year"],
      ["Finish the portfolio", "month"],
      ["Launch my creative shop", "year"],
    ])
    useSetupStore.getState().patchRow(id, rows[0]!.id, { checked: false })
    say("looks good")
    const goals = useGoalsStore.getState().goals
    expect(goals.map((g) => [g.title, g.periodKind])).toEqual([
      ["Finish the portfolio", "month"],
      ["Launch my creative shop", "year"],
    ])
    // "creative shop" shares a word with Creativity? No: "creative" ≠ "creativity", so it serves the first value.
    const health = useGoalsStore.getState().objectives.find((o) => o.title === "Health")!
    expect(goals.every((g) => g.objectiveIds.length === 1)).toBe(true)
    expect(goals[0]!.objectiveIds).toEqual([health.id])

    // Daily habits, one already there.
    useHabitsStore.getState().addTask({ id: "task-1", name: "Make bed", type: "BOOLEAN" as never, frequency: "daily" })
    say("make bed, read 10 pages")
    expect(openRows().map((r) => [r.text, r.checked, r.note])).toEqual([
      ["Make bed", false, "you already have this habit"],
      ["Read 10 pages", true, undefined],
    ])
    const habitsAdded = say("add")
    expect(habitsAdded.text).toMatch(/Added 1 daily habit/)
    const read = useHabitsStore.getState().tasks.find((t) => t.name === "Read 10 pages")!
    expect(read).toMatchObject({ frequency: "daily", type: "GOAL", goal: 10, unit: "pages" })
    expect(read.id).toMatch(/^task-\d+$/)

    say("gym 3x")
    say("yes")
    expect(useHabitsStore.getState().tasks.find((t) => t.name === "Gym 3x")).toMatchObject({ frequency: "weekly", goal: 3, unit: "times" })
    say("nothing") // month habits
    say("nothing") // season habits
    expect(stepId()).toBe("todo-today")

    say("call the dentist, buy paint")
    say("add them")
    say("pack for NYC")
    say("add them")
    const todos = useTaskStore.getState().tasks
    expect(todos.map((t) => t.description)).toEqual(["Call the dentist", "Buy paint", "Pack for NYC"])
    const tomorrow = new Date(now)
    tomorrow.setDate(tomorrow.getDate() + 1)
    expect(new Date(todos[2]!.scheduledDate!).getDate()).toBe(tomorrow.getDate())

    say("skip") // week
    say("skip") // month
    expect(stepId()).toBe("lists")
    say("Books to read: Piranesi, Dune")
    say("add them")
    const list = useTaskStore.getState().lists.find((l) => l.name === "Books to read")
    expect(list).toBeTruthy()
    expect(useTaskStore.getState().tasks.filter((t) => t.lists.includes(list!.id)).map((t) => t.description)).toEqual(["Piranesi", "Dune"])

    say("Marilyn - best friend")
    say("add them")
    expect(useMeStore.getState().notes.map((n) => n.text)).toContain("Marilyn is my best friend")

    const done = say("8am and 10pm")
    expect(useMeStore.getState().prefs).toMatchObject({ on: true, morning: "08:00", evening: "22:00", morningOn: true, eveningOn: true })
    expect(useSetupStore.getState().status).toBe("done")
    expect(done.text).toMatch(/That's setup, Ada/)
    // Their focus comes first in the tour: habits, then the goals pages.
    expect(done.go?.slice(0, 2).map((g) => g.page)).toEqual(["habits", "goals"])

    // After setup, lines are not taken.
    expect(trySetup("log: walked the dog", now)).toBeNull()
  })

  it("files a numbered belief answer as one note each when Add is pressed", () => {
    const step = STEPS.findIndex((s) => s.id === "beliefs")
    useSetupStore.getState().set({ status: "active", step, awaiting: "answer", startedAt: now.getTime() })
    const said =
      '1. I believe that what you believe shapes "reality" and what is and will be (I believe in "projecting" thoughts into reality, or the primacy of mental phenomena, like at base level reality is mental and what we call physical is a subset of possible higher dimensions of conscious state configurations and beyond. so also that. i have a quantum mechanical basis for believing this. in this way, i believe reality is "torus" shaped. 2. i tend to display patterns that are labeled in our era with \'adhd\' and find the debilitating aspects of this very mitageted by associated medication (label may be less helpful) 3. i work best when i get up early'
    const card = say(said)
    expect(card.onboardId).toBeTruthy()
    expect(card.choices?.map((c) => c.text)).toContain("add them")
    expect(openRows()).toHaveLength(3)
    expect(openRows().map((r) => r.text)).toEqual([
      'I believe that what you believe shapes "reality" and what is and will be (I believe in "projecting" thoughts into reality, or the primacy of mental phenomena, like at base level reality is mental and what we call physical is a subset of possible higher dimensions of conscious state configurations and beyond. so also that. i have a quantum mechanical basis for believing this. in this way, i believe reality is "torus" shaped',
      "I tend to display patterns that are labeled in our era with 'adhd' and find the debilitating aspects of this very mitageted by associated medication (label may be less helpful)",
      "I work best when i get up early",
    ])
    const added = say("add them")
    expect(added.text).toMatch(/Added 3 beliefs/)
    expect(useMeStore.getState().notes.map((n) => n.text)).toEqual([
      'I believe that what you believe shapes "reality" and what is and will be (I believe in "projecting" thoughts into reality, or the primacy of mental phenomena, like at base level reality is mental and what we call physical is a subset of possible higher dimensions of conscious state configurations and beyond. so also that. i have a quantum mechanical basis for believing this. in this way, i believe reality is "torus" shaped',
      "I tend to display patterns that are labeled in our era with 'adhd' and find the debilitating aspects of this very mitageted by associated medication (label may be less helpful)",
      "I work best when i get up early",
    ])
  })

  it("undo takes back the last card, back drops an open card, pause and resume keep the place", () => {
    say("setup")
    say("skip") // name
    say("continue") // focus, none picked
    say("skip") // about
    say("honesty, family")
    say("add them")
    expect(useGoalsStore.getState().objectives).toHaveLength(2)
    const undone = say("undo")
    expect(undone.text).toMatch(/Took back 2 things from your values/)
    expect(useGoalsStore.getState().objectives).toHaveLength(0)
    expect(stepId()).toBe("values")

    say("honesty")
    expect(useSetupStore.getState().awaiting).toBe("confirm")
    say("back")
    expect(useSetupStore.getState().awaiting).toBe("answer")
    expect(stepId()).toBe("values")
    expect(useGoalsStore.getState().objectives).toHaveLength(0)

    const paused = say("pause setup")
    expect(paused.text).toMatch(/Paused at step/)
    expect(trySetup("log: walked the dog", now)).toBeNull()
    const back = say("resume setup")
    expect(back.text).toMatch(/Picking up where we stopped/)
    expect(stepId()).toBe("values")
  })

  it("asks again on an answer it cannot read, and never writes it", () => {
    say("setup")
    say("Ada")
    say("all of it")
    say("skip")
    const r = say("yes") // values step wants the values themselves
    expect(r.status).toBe("needs_clarify")
    expect(stepId()).toBe("values")
    expect(useGoalsStore.getState().objectives).toHaveLength(0)
  })

  it("keeps a name it already has on yes, and asks on no", () => {
    useMeStore.getState().addNote({ kind: "who", text: "My name is Ada", source: "said" })
    const intro = say("setup")
    expect(intro.text).toMatch(/I have you down as Ada/)
    const no = say("no")
    expect(no.text).toMatch(/What should I call you, then/)
    say("Al")
    expect(useSetupStore.getState().profile.name).toBe("Al")
    expect(useMeStore.getState().notes.map((n) => n.text)).toEqual(["My name is Al"])
  })

  it("offers itself once on a brand-new chat, and starts only on a yes", () => {
    const offer = firstRunIntro(now)
    expect(offer?.text).toMatch(/I'm BIM/)
    expect(offer?.choices?.[0]?.text).toBe("let's go")
    expect(useSetupStore.getState().status).toBe("offered")
    expect(firstRunIntro(now)).toBeNull()
    const go = say("let's go")
    expect(go.text).toMatch(/what should I call you/i)
    // The pitch was just on screen; it is not said twice.
    expect(go.text).not.toMatch(/I'm BIM/)
    expect(useSetupStore.getState().status).toBe("active")
  })

  it("steps aside when the first line after the offer is anything else", () => {
    firstRunIntro(now)
    expect(trySetup("ping", now)).toBeNull()
    expect(useSetupStore.getState().status).toBe("paused")
    expect(useMeStore.getState().notes).toEqual([])
    expect(say("setup").text).toMatch(/what should I call you/i)
  })

  it("lives in its own chat: another chat is never caught in the walk", () => {
    expect(trySetup("setup", now, "chat-a")).toBeTruthy()
    trySetup("call me Ada", now, "chat-a")
    const step = useSetupStore.getState().step
    const notes = useMeStore.getState().notes.length
    // Another chat (or Telegram, with no chat id): answered as usual, and the walk does not move.
    expect(trySetup("I need to help Carl with his lease paperwork. Add it to today.", now, "chat-b")).toBeNull()
    expect(trySetup("keep going", now, "chat-b")).toBeNull()
    expect(trySetup("no", now)).toBeNull()
    expect(useSetupStore.getState().step).toBe(step)
    expect(useMeStore.getState().notes.length).toBe(notes)
    expect(useSetupStore.getState().status).toBe("active")
    // Its own chat still owns its lines.
    expect(trySetup("skip", now, "chat-a")).toBeTruthy()
    // "resume setup" in another chat moves the walk there.
    const moved = trySetup("resume setup", now, "chat-b")
    expect(moved?.text).toMatch(/picking up/i)
    expect(useSetupStore.getState().chatId).toBe("chat-b")
    expect(trySetup("anything at all", now, "chat-a")).toBeNull()
  })

  it("never takes a line holding a task, and never a keyboard mash (Patch 3)", () => {
    // The first-run offer never starts on a task line, even one that begins with "ok".
    firstRunIntro(now)
    expect(trySetup("ok help Marilyn with paperwork ASAP, add to to do today", now)).toBeNull()
    expect(useSetupStore.getState().status).toBe("paused")

    say("setup")
    expect(stepId()).toBe("name")
    // A keyboard mash is asked again, not taken as a name.
    const mash = say("sdfghjkl")
    expect(mash.status).toBe("needs_clarify")
    expect(mash.text).toMatch(/didn't catch that/i)
    expect(stepId()).toBe("name")
    expect(useMeStore.getState().notes).toEqual([])
    // A task line runs as usual and the walk waits on its step.
    expect(trySetup("help Marilyn with paperwork ASAP, add to to do today", now)).toBeNull()
    expect(trySetup("add to grocery list: sweet potato", now)).toBeNull()
    expect(stepId()).toBe("name")
    expect(useMeStore.getState().notes).toEqual([])
    expect(useTaskStore.getState().tasks).toEqual([])
  })

  it("still takes a to-do at a To Do step", () => {
    say("setup")
    const at = STEPS.findIndex((s) => s.row?.kind === "todo")
    useSetupStore.getState().set({ step: at, awaiting: "answer" })
    const r = say("call the dentist asap, add to to do: buy stamps")
    expect(r.onboardId).toBeTruthy()
  })

  it("leaves the first-run offer in the chat that showed it", () => {
    expect(firstRunIntro(now, "chat-a")).toBeTruthy()
    expect(trySetup("let's go", now, "chat-b")).toBeNull()
    expect(useSetupStore.getState().status).toBe("offered")
  })

  it("answers tours any time, and goes on 'take me to'", () => {
    const tour = trySetup("tour habits", now)
    expect(tour?.text).toMatch(/Habits/)
    expect(tour?.go?.[0]?.page).toBe("habits")
    expect(trySetup("take me to goals", now)?.goNow).toBe("goals")
    expect(useSetupStore.getState().status).toBe("new")
  })
})
