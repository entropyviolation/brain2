import { beforeEach, describe, expect, it } from "vitest"
import { taskScheduledOnDay } from "@/lib/date-utils"
import { usePredictStore } from "@/lib/follow-through/predict-store"
import { useFollowStore } from "@/lib/follow-through/store"
import { allSteps, emptyLedger } from "@/lib/follow-through/types"
import { looksLikeVerb } from "@/lib/ingest/parse-message"
import { sendToBim, useBimChatStore } from "@/lib/ingest/bim-chat"
import { balanceBrackets, readDay as readDayLine } from "./read"
import { useTaskStore } from "@/lib/task-store"
import { taskIsRequired, todoPeriodKey } from "@/lib/todo-commitment"
import { usePlanRunStore } from "../store"
import { fileDay, startDayRun } from "./apply"
import { nextAsk, readDayAnswer } from "./ask"
import { estimateFor, fromHistory, type PastRun } from "./estimate"
import { notesFromModel } from "./llm"
import { looksLikeDayPlan, readDay, wantsDayPlan } from "./read"
import { buildDayPlan, countdownWindow, tryDay } from "./run"
import { useTimerStore } from "@/lib/timer-bimby/store"
import { layout, windowUntil } from "./schedule"
import { useDayPlanStore } from "./store"
import { tweakDay } from "./tweak"

const MSG =
  "what I have to do for the rest of the day: order paint and anything else from walmart (tape comes to mind) asap, paint shelf, sand the frame, water plants, pack (my stuff and carls) and plan outfits, finish foxtide stuff, and plan ny, and read marilyn text and reply. MUST be done is paint shelf (and thus order paint) sand the frame and pack, and text marilyn. and then foxtide stuff and planning ny is important as well. "

const at = (h: number, m = 0) => {
  const d = new Date(2026, 10, 11, h, m, 0, 0)
  return d
}

beforeEach(() => {
  useDayPlanStore.setState({ plans: {}, order: [] })
  useFollowStore.setState(emptyLedger())
  usePlanRunStore.setState({ run: null })
  useBimChatStore.setState({ lines: [], busy: false })
})

describe("reading the day", () => {
  it("is a day plan, not a command, and ordinary lines are not", () => {
    expect(looksLikeDayPlan(MSG)).toBe(true)
    expect(looksLikeVerb(MSG)).toBe(false)
    expect(looksLikeDayPlan("today I need to buy milk, eggs, and bread")).toBe(false)
    expect(looksLikeDayPlan("had a coffee and took a nap today")).toBe(false)
    expect(looksLikeDayPlan("to do today: call mom, pack, shave")).toBe(false)
    expect(wantsDayPlan("help me plan the rest of my day")).toBe(true)
  })

  it("splits the list in the person's words", () => {
    const { items } = readDay(MSG)
    expect(items.map((i) => i.title)).toEqual([
      "order paint and anything else from walmart",
      "paint shelf",
      "sand the frame",
      "water plants",
      "pack",
      "plan outfits",
      "finish foxtide stuff",
      "plan ny",
      "read marilyn text and reply",
    ])
    const order = items[0]!
    expect(order.urgent).toBe(true)
    expect(order.note).toBe("tape comes to mind")
    expect(items[4]!.subtasks).toEqual(["my stuff", "carls"])
  })

  it("weighs them from the later sentences and links order before dye", () => {
    const { items } = readDay(MSG)
    const tier = Object.fromEntries(items.map((i) => [i.title, i.tier]))
    expect(tier).toEqual({
      "order paint and anything else from walmart": "must",
      "paint shelf": "must",
      "sand the frame": "must",
      "water plants": "rest",
      pack: "must",
      "plan outfits": "rest",
      "finish foxtide stuff": "important",
      "plan ny": "important",
      "read marilyn text and reply": "must",
    })
    expect(items[1]!.after).toBe(0)
  })
})

describe("estimates", () => {
  const past: PastRun[] = [
    { title: "Paint shelf", minutes: 100, from: "To Do" },
    { title: "paint my shelf", minutes: 120, from: "Tracking" },
    { title: "Pack for Portland", minutes: 70, from: "To Do" },
  ]
  it("uses your own history first and says so", () => {
    const e = fromHistory("paint shelf", past)!
    expect(e.source).toBe("history")
    expect(e.minutes).toBe(110)
    expect(e.basis).toMatch(/2 times/)
    expect(estimateFor("pack", undefined, past).minutes).toBe(70)
  })
  it("falls back to a labelled rule of thumb, and your words win", () => {
    expect(estimateFor("sand the frame", undefined, past)).toMatchObject({ source: "rule", minutes: 25 })
    expect(estimateFor("order paint and anything else from walmart", undefined, []).minutes).toBe(15)
    expect(estimateFor("stare at wall", undefined, []).source).toBe("default")
    expect(estimateFor("clean", 15, past)).toMatchObject({ source: "said", minutes: 15 })
  })
})

describe("the plan", () => {
  it("orders urgent and must first, keeps the wait, and says whether it fits", () => {
    const plan = buildDayPlan(MSG, at(15))!
    expect(plan.items[0]!.title).toMatch(/^order paint/)
    expect(plan.items[1]!.title).toBe("paint shelf")
    expect(plan.items.slice(0, 5).every((i) => i.tier === "must")).toBe(true)
    expect(plan.items.at(-1)!.tier).toBe("rest")
    const lay = layout(plan, at(15))
    expect(lay.left).toBe(8 * 60)
    expect(lay.lines.join(" ")).toMatch(/It fits/)
    const late = layout(plan, at(20))
    expect(late.lines.join(" ")).toMatch(/does not all fit|do not fit/)
    expect(late.overflow).toContain("plan outfits")
  })

  it("takes changes in words", () => {
    let plan = buildDayPlan(MSG, at(15))!
    const step = (line: string) => {
      const tw = tweakDay(plan, line)
      expect(tw, line).not.toBeNull()
      plan = tw!.plan
      return tw!
    }
    step("pack will take 2 hours")
    expect(plan.items.find((i) => i.title === "pack")!.estimate).toMatchObject({ minutes: 120, source: "you" })
    step("drop water plants")
    expect(plan.items.some((i) => i.title === "water plants")).toBe(false)
    step("plan outfits is a must")
    expect(plan.items.find((i) => i.title === "plan outfits")!.tier).toBe("must")
    step("foxtide first")
    expect(plan.items[0]!.title).toBe("finish foxtide stuff")
    step("why paint shelf: I want it fresh for New York")
    expect(plan.items.find((i) => i.title === "paint shelf")!.why).toBe("I want it fresh for New York")
    step("also call mom")
    expect(plan.items.at(-1)!.title).toBe("call mom")
    step("until 11:30pm")
    expect(plan.until).toBe("23:30")
    expect(tweakDay(plan, "had a coffee")).toBeNull()
    expect(tweakDay(plan, "also I am hungry")).toBeNull()
    expect(tweakDay(plan, "done with work")).toBeNull()
    expect(tweakDay(plan, "done paint shelf")?.act).toMatchObject({ kind: "done" })
  })

  it("asks for the reasons one at a time and keeps your words", () => {
    let plan = buildDayPlan(MSG, at(15))!
    const q1 = nextAsk(plan)!
    expect(q1.key).toBe("why")
    plan = { ...plan, asking: { itemId: q1.itemId, key: q1.key } }
    plan = readDayAnswer(plan, "so the color is set before the trip")!.plan
    expect(plan.items.find((i) => i.id === q1.itemId)!.why).toBe("so the color is set before the trip")
    const q2 = nextAsk(plan)!
    expect(q2).toMatchObject({ itemId: q1.itemId, key: "resistance" })
    plan = readDayAnswer({ ...plan, asking: { itemId: q2.itemId, key: q2.key } }, "resistance 3")!.plan
    expect(nextAsk(plan)!.key).toBe("blocker")
    const quiet = readDayAnswer({ ...plan, asking: { itemId: q2.itemId, key: "blocker" } }, "stop asking")!.plan
    expect(nextAsk(quiet)).toBeNull()
  })

  it("checks a model's answer before using it", () => {
    const plan = buildDayPlan(MSG, at(15), [{ title: "paint shelf", minutes: 100, from: "To Do" }])!
    const dye = plan.items.findIndex((i) => i.title === "paint shelf") + 1
    const brows = plan.items.findIndex((i) => i.title === "sand the frame") + 1
    const notes = notesFromModel(
      {
        items: [
          { n: dye, minutes: 45, minutesWhy: "quick", why: "wants it done before New York", ifNot: "" },
          { n: brows, minutes: 20, minutesWhy: "apply and wait", why: "", ifNot: "" },
          { n: 99, minutes: 10, minutesWhy: "", why: "", ifNot: "" },
          { n: 3, minutes: 9000, minutesWhy: "", why: "", ifNot: "" },
        ],
        missed: [{ title: "buy tights", source: "tape comes to mind" }, { title: "wash car", source: "wash the car" }],
      },
      plan,
    )
    // History outranks the model; a rule of thumb does not.
    expect(notes.items[dye - 1]!.estimate).toMatchObject({ source: "history", minutes: 100 })
    expect(notes.items[dye - 1]!.guess?.why).toMatch(/New York/)
    expect(notes.items[brows - 1]!.estimate).toMatchObject({ source: "model", minutes: 20 })
    expect(notes.added).toEqual(["buy tights"])
    expect(notes.dropped.length).toBe(3)
  })
})

describe("in BIM chat, end to end", () => {
  it("writes nothing until filed, then files tasks, weights, reasons and the intention", async () => {
    const now = at(15)
    const before = useTaskStore.getState().tasks.length
    const reply = await tryDay(MSG, now, { llm: false })
    expect(reply?.dayId).toBeTruthy()
    expect(reply!.text).toMatch(/9 things/)
    expect(reply!.choices?.length).toBeGreaterThan(0)
    expect(useTaskStore.getState().tasks.length).toBe(before)
    expect(allSteps(useFollowStore.getState()).length).toBe(0)

    // The open question is answered in chat; a tweak is taken in chat.
    const answered = await tryDay("so it is fresh for the trip", now, { llm: false, lastBim: reply!.text })
    expect(answered?.text).toMatch(/Why .* matters: so it is fresh for the trip/)
    const tweaked = await tryDay("pack will take 90 min", now, { llm: false })
    expect(tweaked?.text).toMatch(/"pack" is now 1h 30m/)
    expect(await tryDay("had a coffee", now, { llm: false, lastBim: "something else." })).toBeNull()

    const id = reply!.dayId!
    const filed = fileDay(id, now)
    expect(filed.ok).toBe(true)
    const plan = useDayPlanStore.getState().plans[id]!
    const tasks = useTaskStore.getState().tasks
    expect(tasks.length).toBe(before + 9)
    const pack = tasks.find((t) => t.id === plan.items.find((i) => i.title === "pack")!.filedTaskId)!
    expect(pack.estimatedDuration).toBe(90)
    expect(pack.subtasks?.map((s) => s.description)).toEqual(["my stuff", "carls"])
    expect(taskScheduledOnDay(pack, now)).toBe(true)
    expect(taskIsRequired(pack, "day", todoPeriodKey("day", now))).toBe(true)
    const first = tasks.find((t) => t.id === plan.items[0]!.filedTaskId)!
    expect(first.why).toBe("so it is fresh for the trip")
    const shave = tasks.find((t) => t.id === plan.items.find((i) => i.title === "water plants")!.filedTaskId)!
    expect(taskIsRequired(shave, "day", todoPeriodKey("day", now))).toBe(false)
    const steps = allSteps(useFollowStore.getState())
    expect(steps.length).toBe(9)
    expect(steps.filter((s) => s.hedge === "must").length).toBe(5)

    // The forecast was in the reply. That fact stays on the plan, not on the held guesses.
    expect(plan.likely?.shown).toBe(true)
    const held = usePredictStore.getState().predictions.filter((p) => steps.some((s) => s.id === p.stepId))
    expect(held).toHaveLength(9)
    expect(held.every((p) => p.shown)).toBe(false)

    // Filing again makes no copies.
    fileDay(id, now)
    expect(useTaskStore.getState().tasks.length).toBe(before + 9)
    expect(allSteps(useFollowStore.getState()).length).toBe(9)
  })

  it("runs in the Plan BIMBY and writes back what happened", async () => {
    const now = at(15)
    const reply = await tryDay(MSG, now, { llm: false })
    const id = reply!.dayId!
    expect(startDayRun(id, now).ok).toBe(true)
    const run = usePlanRunStore.getState().run!
    expect(run.items.length).toBe(9)
    const item = useDayPlanStore.getState().plans[id]!.items.find((i) => i.title === "sand the frame")!
    usePlanRunStore.getState().play(item.id, at(15, 10))
    usePlanRunStore.getState().complete(item.id, at(15, 40))
    const after = useDayPlanStore.getState().plans[id]!.items.find((i) => i.id === item.id)!
    expect(after.actualMin).toBe(30)
    const task = useTaskStore.getState().tasks.find((t) => t.id === item.filedTaskId)!
    expect(task.completed).toBe(true)
    expect(task.actualDuration).toBe(30)
    expect(task.timeLogs?.reduce((n, l) => n + l.durationMinutes, 0)).toBe(30)
    const step = allSteps(useFollowStore.getState()).find((s) => s.id === after.stepId)!
    expect(step).toMatchObject({ verdict: "done", standing: "confirmed" })
    expect(usePlanRunStore.getState().run!.items.find((i) => i.id === item.id)!.effects.join(" ")).toMatch(/Took 30 min \(planned 25\)/)

    // "done paint shelf" in chat finishes that row too.
    const said = await tryDay("done paint shelf", at(16), { llm: false })
    expect(said?.text).toMatch(/Done: "paint shelf"/)
    expect(useDayPlanStore.getState().plans[id]!.items.find((i) => i.title === "paint shelf")!.doneAt).toBeTruthy()
  })

  it("goes through sendToBim as a card line", async () => {
    const line = await sendToBim(MSG, at(15), { llm: false })
    expect(line.dayId).toBeTruthy()
    expect(line.route).toMatch(/^DAY/)
  })
})

describe("an asap list with a lead and a deadline", () => {
  const text = "also need to do asapppp probs today def this week - make full christmas list pick what i want for christmas and book tickets home and plan ark"
  const now = new Date(2026, 11, 1, 2, 0)

  it("reads four things in the person's words, all important, urgent and due this week", () => {
    expect(looksLikeDayPlan(text)).toBe(true)
    const plan = buildDayPlan(text, now, [{ title: "planning", minutes: 10, from: "Tracking" }])!
    expect(plan.items.map((i) => i.title)).toEqual(["make full christmas list", "pick what i want for christmas", "book tickets home", "plan ark"])
    for (const i of plan.items) {
      expect(i.tier).toBe("important")
      expect(i.urgent).toBe(true)
      expect(i.due).toEqual({ said: "this week", date: "2026-12-06" })
      expect(i.reasons[0]).toMatch(/end of this week/)
    }
    // A lone "planning" block is not a time for "plan ark"; booking travel is not a 15 min order.
    const est = Object.fromEntries(plan.items.map((i) => [i.title, i.estimate]))
    expect(est["plan ark"]!.source).toBe("rule")
    expect(est["book tickets home"]!.minutes).toBe(45)
  })

  it("starts after sleep when made after midnight, and the start can be said", () => {
    const plan = buildDayPlan(text, now)!
    expect(plan.from).toBe("10:00")
    const lay = layout(plan, now)
    expect(lay.rows[0]!.start).toBe(10 * 60)
    expect(lay.lines[0]).not.toMatch(/musts/)
    expect(tweakDay(plan, "start at 9am", [])!.plan.from).toBe("09:00")
  })

  it("starts now when a night plan says it runs now", () => {
    const at = new Date(2026, 11, 9, 4, 32)
    for (const said of ["plan for now: finish the painting, book the trip, do the forms today (staying up all night)", "finish the painting before ada wakes up, then mail the zine"]) {
      const plan = buildDayPlan(said, at)
      expect(plan, said).not.toBeNull()
      expect(plan!.from, said).toBeUndefined()
    }
    expect(buildDayPlan("finish the painting, book the trip, do the forms", at)!.from).toBe("10:00")
  })

  it("files the deadline on the task", () => {
    const plan = buildDayPlan(text, now)!
    useDayPlanStore.getState().put(plan)
    expect(fileDay(plan.id, now).ok).toBe(true)
    const task = useTaskStore.getState().tasks.find((t) => t.description === "book tickets home")!
    expect(new Date(task.deadline!).getDate()).toBe(6)
  })
})

describe("touring review: labels and time windows", () => {
  it("keeps must / important / maybe labels as tiers, with no colon left in a title", () => {
    const read = readDay("must: restring guitar, call Hedy about load-in. important: send stage plot to Bellhouse, email Brian Eno. maybe: work on Salt Road bridge")
    const tiers = Object.fromEntries(read.items.map((i) => [i.title, i.tier]))
    expect(tiers).toEqual({
      "restring guitar": "must",
      "call Hedy about load-in": "must",
      "send stage plot to Bellhouse": "important",
      "email Brian Eno": "important",
      "work on Salt Road bridge": "rest",
    })
    expect(read.items.some((i) => i.title.startsWith(":"))).toBe(false)
    expect(looksLikeDayPlan("must: restring guitar, call Hedy about load-in. maybe: work on Salt Road bridge, fix the merch table")).toBe(true)
  })

  it("reads a window as the plan's end", () => {
    expect(windowUntil("what should I do now? I have 40 minutes before soundcheck", at(16, 50))).toMatchObject({ until: "17:30" })
    expect(windowUntil("got an hour", at(13))).toMatchObject({ until: "14:00" })
    expect(windowUntil("before soundcheck at 5:30", at(16))).toMatchObject({ until: "17:30" })
    expect(windowUntil("until 6pm", at(16))).toMatchObject({ until: "18:00" })
    expect(windowUntil("paint shelf, sand the frame and pack", at(16))).toBeNull()
    expect(windowUntil("due before 12/7", at(16))).toBeNull()
  })

  it("plans only until the window said with the list", () => {
    const plan = buildDayPlan("I have 40 minutes before soundcheck and need to do this today: restring guitar, call Hedy, pack the merch", at(16, 50))!
    expect(plan.until).toBe("17:30")
  })

  it("keeps the window said with the ask for the list that follows", async () => {
    const ask = await tryDay("what should I do now? I have 40 minutes before soundcheck", at(16, 50))
    expect(ask?.text).toContain("until 17:30")
    const reply = await tryDay("restring guitar, call Hedy, pack the merch", at(16, 51))
    expect(reply?.dayId).toBeTruthy()
    expect(useDayPlanStore.getState().plans[reply!.dayId!]!.until).toBe("17:30")
  })

  it("keeps the likely-day choice and drops the if-time steps when it is used", async () => {
    const now = at(15)
    const reply = await tryDay("must: paint shelf for 90 min, sand the frame. maybe: water plants, plan outfits", now, { llm: false })
    expect(reply!.text).toMatch(/Likely day: about \d of \d/)
    expect(reply!.text).not.toMatch(/0\.\d/)
    expect(reply!.choices?.some((c) => c.label === "Use the likely day")).toBe(true)
    const used = await tryDay("use the likely day", now, { llm: false, lastBim: reply!.text })
    expect(used!.text).toMatch(/Dropped on purpose: /)
    const plan = useDayPlanStore.getState().plans[reply!.dayId!]!
    expect(plan.likely?.choice).toBe("use")
    expect(plan.items.map((i) => i.title)).not.toContain("water plants")
    expect(plan.likely?.dropped).toContain("water plants")
    const kept = await tryDay("must: call Hedy, pack the merch. maybe: water plants", at(16), { llm: false })
    const stay = await tryDay("keep the plan as is", at(16), { llm: false, lastBim: kept!.text })
    expect(stay!.text).toMatch(/Kept as it is/)
    expect(useDayPlanStore.getState().plans[kept!.dayId!]!.likely?.choice).toBe("keep")
    expect(useDayPlanStore.getState().plans[kept!.dayId!]!.items.map((i) => i.title)).toContain("water plants")
  })
})

describe("a plan said under a countdown (2026-12-18)", () => {
  const text =
    "what I'd like to finish before then is stretch, finish amazon order, build long comprehensive christmas list, start planning what to get for others, respond to texts and dms (some pretty important ones to hit), write public bad texting apology."
  const now = new Date(2026, 11, 18, 15, 11)

  beforeEach(() => {
    useTimerStore.setState({ timers: [] })
    useTimerStore.getState().start({ label: "timer", minutes: 69, until: "16:20" }, now)
  })

  it("reads six things in the person's words, the texts important from its bracket", () => {
    expect(looksLikeDayPlan(text)).toBe(true)
    const titles = readDay(text).items.map((i) => i.title)
    expect(titles).toEqual([
      "stretch",
      "finish amazon order",
      "build long comprehensive christmas list",
      "start planning what to get for others",
      "respond to texts and dms",
      "write public bad texting apology",
    ])
    expect(readDay(text).items[4]!.tier).toBe("important")
  })

  it("ends at the countdown and links an open task of the same name", () => {
    const open = [{ id: "t-xmas", title: "Christmas list", completed: false }] as unknown as Parameters<typeof buildDayPlan>[3]
    const plan = buildDayPlan(text, now, [], open, countdownWindow(text, now))!
    expect(plan.until).toBe("16:20")
    expect(plan.items.find((i) => /christmas/.test(i.title))?.taskId).toBe("t-xmas")
  })

  it("goes to the day card in BIM chat, not to a note about you", async () => {
    const line = await sendToBim(text, now, { llm: false })
    expect(line.route).toMatch(/^DAY/)
    expect(line.dayId).toBeTruthy()
    expect(useDayPlanStore.getState().plans[line.dayId!]!.until).toBe("16:20")
  })

  it("has no window with no countdown running", () => {
    useTimerStore.setState({ timers: [] })
    expect(countdownWindow(text, now)).toBeNull()
  })
})

describe("a bracket left open (2026-12-18)", () => {
  const LINE =
    "in the meantime (before 6:20 I intend to close window, make a lists of texts to reply to at leastttt, do christmas present, finish amazon order (add tights and orderrr) cleaning house helps u realize what things u need to. Only 1 hour sooo let's hop it to!"
  it("drops the open bracket and keeps the closed one", () => {
    expect(balanceBrackets("a (b, c (d) e")).toBe("a b, c (d) e")
    expect(balanceBrackets("a) b")).toBe("a b")
  })
  it("reads four things, the bracket as steps, and the rest as remarks", () => {
    const read = readDayLine(LINE)
    expect(read.items.map((i) => i.title)).toEqual(["close window", "make a lists of texts to reply to at leastttt", "do christmas present", "finish amazon order"])
    expect(read.items[3]!.subtasks).toEqual(["add tights", "orderrr"])
    expect(read.items.some((i) => i.minutes === 60)).toBe(false)
    expect(read.remarks.join(" ")).toContain("cleaning house helps u realize")
  })
})
