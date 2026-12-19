/**
 * lib/ingest/line-reply.test.ts — the Line Reply BIMBY
 */
import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { useTaskStore } from "@/lib/task-store"
import { applyTodoToday } from "./apply-todos"
import { readResolution, replyToLine, todoNamesIn } from "./line-reply"
import { sendToBim, useBimChatStore } from "./bim-chat"
import { replyStillOn } from "./loop-reply"
import type { OpenLoop } from "@/lib/open-loops/loops"
import type { List } from "@/lib/types"

const NOW = new Date(2026, 10, 24, 9, 34, 0)
const LATER = new Date(2026, 10, 24, 10, 5, 0)

beforeEach(() => {
  resetAllStores()
})

const task = () => useTaskStore.getState().tasks.find((t) => t.description === "find another usb-c to usb-c" || (t as { title?: string }).title === "find another usb-c to usb-c") ?? useTaskStore.getState().tasks[0]!

describe("readResolution", () => {
  it("reads done, dropped and unsure", () => {
    expect(readResolution("found one, headphones charging now")).toBe("done")
    expect(readResolution("never mind, don't need it")).toBe("dropped")
    expect(readResolution("couldn't find one yet")).toBeNull()
    expect(readResolution("headphones charging now")).toBeNull()
    expect(readResolution("I did")).toBe("done")
    expect(readResolution("I did. omfg")).toBe("done")
    // 2026-12-17: telling someone about it, or a hedge, is not done.
    expect(readResolution("lol that's funny because I think i did mention that to a coding agent today")).toBeNull()
    expect(readResolution("i did mention it to Ada")).toBeNull()
    expect(readResolution("I did it yesterday")).toBe("done")
  })
})

describe("todoNamesIn", () => {
  it("reads the to-do BIM said back", () => {
    expect(todoNamesIn("To do today: find another usb-c to usb-c")).toEqual(["find another usb-c to usb-c"])
  })
})

describe("replyToLine", () => {
  it("ticks off the to-do your quoted line made and notes the reply", async () => {
    applyTodoToday("find another usb-c to usb-c", NOW)
    const out = await replyToLine("found one, headphones charging now", { id: "a", who: "you", text: "need to find another usb-c to usb-c", pair: "To do today: find another usb-c to usb-c" }, LATER)
    expect(out?.route).toBe("REPLY · to-do done · code")
    expect(out?.text).toContain("Done: find another usb-c to usb-c")
    const t = task()
    expect(t.completed).toBe(true)
    expect(t.noteLog?.[0]?.text).toBe("found one, headphones charging now")
  })

  it("works from BIM's line too, and without the pair", async () => {
    applyTodoToday("find another usb-c to usb-c", NOW)
    const out = await replyToLine("got one", { id: "b", who: "bim", text: "To do today: find another usb-c to usb-c" }, LATER)
    expect(out?.taskId).toBe(task().id)
    expect(task().completed).toBe(true)
  })

  it("takes a dropped to-do off To Do without deleting it", async () => {
    applyTodoToday("find another usb-c to usb-c", NOW)
    const out = await replyToLine("never mind, don't need it", { id: "a", who: "you", text: "need to find another usb-c to usb-c" }, LATER)
    expect(out?.route).toContain("dropped")
    expect(task().hiddenFromTodo).toBe(true)
    expect(task().completed).toBeFalsy()
  })

  it("asks the gate when code is unsure, and leaves it when nothing is said", async () => {
    applyTodoToday("find another usb-c to usb-c", NOW)
    const ref = { id: "a", who: "you" as const, text: "need to find another usb-c to usb-c" }
    expect(await replyToLine("headphones charging now", ref, LATER)).toBeNull()
    const out = await replyToLine("headphones charging now", ref, LATER, async () => "done")
    expect(out?.route).toBe("REPLY · to-do done · model")
  })

  it("never takes a Tracking log's mirror item for a to-do", async () => {
    const line = "More app work *fix the rim on the friend *redesign the docs tab"
    // Shaped like a real item, under the id `mirrorTrackingEntry` gives it.
    applyTodoToday(line, NOW)
    const made = useTaskStore.getState().tasks[0]!
    useTaskStore.setState({ tasks: [{ ...made, id: "tracking-entry-te-1" }] })
    const ref = { id: "d", who: "bim" as const, text: `Logged: ${line} · 9:36 PM` }
    expect(await replyToLine("^*fix the rituals *improve the phone chat colors", ref, LATER, async () => "dropped")).toBeNull()
    expect(useTaskStore.getState().tasks.find((t) => t.id === "tracking-entry-te-1")?.hiddenFromTodo).toBeFalsy()
  })

  it("does not ask the gate about a long or list-shaped reply", async () => {
    applyTodoToday("find another usb-c to usb-c", NOW)
    const ref = { id: "a", who: "you" as const, text: "need to find another usb-c to usb-c" }
    expect(await replyToLine("*also a usb-a one *and a wall plug", ref, LATER, async () => "dropped")).toBeNull()
    expect(task().hiddenFromTodo).toBeFalsy()
  })

  it("passes when the quoted line made no to-do", async () => {
    expect(await replyToLine("found one", { id: "c", who: "bim", text: "How are you feeling right now?" }, LATER)).toBeNull()
  })

  it("keeps the to-do, takes it off today, sets $99/year, and puts it on Expenses", async () => {
    useTaskStore.setState({ lists: [{ id: "exp", name: "Expenses" } as never] })
    applyTodoToday("enroll in apple developer program", NOW)
    const out = await replyToLine(
      'while it is a to do item, it doesnt necessarily need to be done today. also attach price of 99$ per year and add that to "expenses" list.',
      { id: "b", who: "bim", text: "To do today: enroll in apple developer program" },
      LATER,
    )
    expect(out?.route).toBe("REPLY · to-do amended · code")
    expect(out?.text).toMatch(/not pinned to today/)
    expect(out?.text).toMatch(/\$99 \/ year/)
    expect(out?.text).toMatch(/On Expenses/)
    const t = useTaskStore.getState().tasks[0]!
    expect(t.scheduledDate).toBeUndefined()
    expect(t.completed).toBeFalsy()
    expect(t.attributes).toMatchObject({ price: 99, pricePeriod: "year" })
    expect(t.lists).toContain("exp")
  })

  it("amends the last to-do BIM filed without Reply to", async () => {
    resetAllStores()
    useBimChatStore.setState({ lines: [], busy: false, queued: 0 })
    useTaskStore.setState({ lists: [{ id: "exp", name: "Expenses" } as never] })
    applyTodoToday("enroll in apple developer program", NOW)
    const line = await sendToBim(
      'it doesnt necessarily need to be done today. also attach price of 99$ per year and add that to "expenses" list.',
      LATER,
      { llm: false, lastBim: "To do today: enroll in apple developer program" },
    )
    expect(line.route).toBe("REPLY · to-do amended · code")
    const t = useTaskStore.getState().tasks[0]!
    expect(t.scheduledDate).toBeUndefined()
    expect(t.attributes).toMatchObject({ price: 99, pricePeriod: "year" })
    expect(t.lists).toContain("exp")
  })
})

describe("a reply to a recap", () => {
  it("never touches a To Do the recap quotes (2026-12-01: “also did practice language” took one off To Do)", async () => {
    applyTodoToday("call the fox people about bandana cost", NOW)
    const recap = `Yesterday, Monday, Nov 30: 215 rows from 11 sources, 28 habits, 0 To Dos.\n\nACTIVITY\nE179 21:59 Text log · call the fox people about bandana cost`
    const gate = async () => "dropped" as const
    expect(await replyToLine("also definitely did practice language yesterday", { id: "r", who: "bim", text: recap }, LATER, gate)).toBeNull()
    expect(task().hiddenFromTodo).toBeFalsy()
  })

  it("does not match a To Do by the words of a very long quoted line", async () => {
    applyTodoToday("call the fox people about bandana cost", NOW)
    const long = `${"filler words about the day ".repeat(30)} call the fox people about bandana cost`
    expect(await replyToLine("never mind", { id: "r", who: "bim", text: long }, LATER)).toBeNull()
  })
})

describe("after an open-loop cue (2026-12-18)", () => {
  const CUE = "Open loop: you said you would check out all shopping carts final spend (13 days ago)."
  const seed = () => {
    useTaskStore.setState({
      lists: [{ id: "xmas", name: "Christmas list", color: "#999", createdAt: new Date(2026, 0, 1) } as List],
      tasks: [{ id: "carts", title: "check out all shopping carts final spend", description: "check out all shopping carts final spend", type: "todo", completed: false, lists: [], createdAt: new Date(2026, 11, 5) } as never],
    })
  }

  it("files \"add to christmas list: a, b\" as two items, and leaves the cue's to-do alone", async () => {
    seed()
    const last = await sendToBim("add to christmas list: hummingbird feeder, external harddrive", NOW, { llm: false, lastBim: CUE })
    expect(last.route).toBe("LIST · add 2 · code")
    expect(last.text).toContain("Added to Christmas list:")
    const tasks = useTaskStore.getState().tasks
    expect(tasks.filter((t) => t.lists?.includes("xmas")).map((t) => (t as { title?: string }).title)).toEqual(["Hummingbird feeder", "External harddrive"])
    expect(tasks.find((t) => t.id === "carts")?.noteLog ?? []).toEqual([])
  })

  it("a still-on reply keeps the loop and puts it on today", () => {
    seed()
    const loop = { id: "l1", key: "intend|christmas finish list", kind: "intend", what: "finish my christmas list", status: "open", mentions: [{ address: "message:bim:demo-1", at: "2026-12-05T10:00:00", day: "2026-12-05", text: "finish my christmas list" }], days: 2, hedge: "will", soon: false, age: 13, quiet: 13, closeBy: {} } as unknown as OpenLoop
    const cue = "Open loop: you said you would finish my christmas list (13 days ago, said on 2 days)."
    const r = replyStillOn("lol yes it is a very very open loop i plan to finish today i really hope", cue, NOW, false, [loop])
    expect(r?.route).toBe("REPLY · loop still on · code")
    expect(r?.text).toContain("New To Do for today: Finish my christmas list")
    const made = useTaskStore.getState().tasks.find((t) => t.id === r!.taskId)!
    expect(new Date(made.scheduledDate as Date).getDate()).toBe(NOW.getDate())
    expect(made.noteLog?.[0]?.text).toContain("plan to finish today")
  })
})
