import { describe, expect, it } from "vitest"
import { readDump } from "@/lib/dump-bimby/parse"
import type { Task } from "@/lib/types"
import { answerBefore, beforeAppendix, itemsBefore, tryBefore } from "./run"

// The real morning of 2026-11-24 in BIM chat.
const at = (h: number, m: number) => new Date(2026, 10, 24, h, m).toISOString()
const NOW = new Date(2026, 10, 24, 10, 22)
const DUMP =
  "but anyway, charge headphones so I can listen to my INCREDIBLE new discover/mega playlist i spent a few hrs or whatever building this morning (can be seen from spotify usage and playlistlab; id label the activity of that time 'music discovery/making playlists'. and then ivebeen working on brain2 for a few hrs already it seems (testing if the secret escape works. ) and now im going to have to clean house before 2pmish when Carl gets home. Bare minimum - change sheets, open all window, put clothes away, clear surfaces, clear off couch. Best case maybe i just hit the laundromat and clean couch cushions and other stuff idk. idk.... oh shit our detergent is in the laundry room anyway. TO DO ASAP - get neighbor laundry key to make copy."
const LOGS = [
  { text: "what I absolutely need to do before Carl gets back: clean the house amap, shower and get ready (45 minutes).", at: at(9, 19) },
  { text: DUMP, at: at(9, 25) },
  { text: "how many minutes until carl gets back? and what do i have to do in the minutes", at: at(9, 26) },
  // Yesterday's line names him too, and is not today's.
  { text: "need to vacuum before carl gets home", at: new Date(2026, 10, 23, 9, 0).toISOString() },
]
const done: Task = { id: "t1", description: "Change sheets", type: "task", completed: true, completedDate: new Date(2026, 10, 24, 10, 0), scheduledDate: new Date(2026, 10, 24) } as Task
const data = { tasks: [done], logs: LOGS }

describe("the ask, from the real morning", () => {
  it("answers 'what do i have to do before carl gets home' with the time and every thing said", () => {
    const reply = tryBefore("what do i have to do before carl gets home", NOW, data)!
    expect(reply.route).toContain("BEFORE")
    expect(reply.text).toContain("Carl gets home around 2 PM: 3 hours 38 minutes from now")
    for (const t of ["Clean the house", "Shower and get ready · 45 min", "Put clothes away", "Clear surfaces", "Clear off couch", "Open all window"]) expect(reply.text).toContain(t)
    expect(reply.text).toMatch(/If time:\n• Hit the laundromat\n• Clean couch cushions/)
    expect(reply.text).toMatch(/Done:\n• Change sheets/)
    expect(reply.text).not.toContain("Vacuum")
  })
  it("reads clean house and clean the house as one thing", () => {
    const items = itemsBefore({ key: "carl:home", label: "Carl gets home" }, data, NOW)
    expect(items.filter((i) => /clean (?:the )?house/i.test(i.title))).toHaveLength(1)
  })
  it("answers the time question with the list too", () => {
    const reply = tryBefore("how many minutes until carl gets back?", NOW, data)!
    expect(reply.text).toMatch(/^Carl gets home around 2 PM: 3 hours 38 minutes/)
    expect(reply.text).toContain("Clean the house")
  })
  it("adds the list under a model answer", () => {
    expect(beforeAppendix("how many minutes until carl gets back?", NOW, data)).toMatch(/^Before Carl gets home, you said you have to:\n1\. Clean the house/)
  })
  it("answers a time question when nothing was said, so the lane keeps the line", () => {
    const reply = answerBefore({ key: "ada:home", label: "Ada gets home" }, { list: false, time: true }, data, NOW)!
    expect(reply).toContain("No time said today for when Ada gets home")
    expect(reply).toContain("Nothing said today that you have to do before Ada gets home")
    expect(tryBefore("how much longer until ada gets here?", NOW, { tasks: [], logs: [] })?.text).toContain("No time said today")
    expect(tryBefore("how long do I have until ada gets home?", NOW, { tasks: [], logs: [] })?.route).toContain("BEFORE")
  })
})

describe("the Dump BIMBY on the same dump", () => {
  it("reads the plans before the event, due at its clock", () => {
    const read = readDump(DUMP, new Date(2026, 10, 24, 9, 25))
    const tied = read.intentions.filter((i) => i.before === "Carl gets home")
    expect(tied.map((i) => i.title)).toEqual(["Clean house", "Change sheets", "Open all window", "Put clothes away", "Clear surfaces", "Clear off couch", "Hit the laundromat", "Clean couch cushions"])
    expect(new Date(tied[0]!.by!).getHours()).toBe(14)
    expect(read.intentions.some((i) => /laundry key/i.test(i.title))).toBe(true)
    expect(read.intentions.some((i) => /^Charge headphones/.test(i.title))).toBe(true)
    expect(read.rest.some((r) => /^Bare minimum/.test(r))).toBe(false)
  })
})

describe("the wake-up, replayed from 2026-12-01", () => {
  it("files Shower, asks when Carl wakes up, and puts the answer on it", async () => {
    const { resetAllStores } = await import("@/tests/test-utils")
    const { useTaskStore } = await import("@/lib/task-store")
    resetAllStores()
    const first = tryBefore("need to shower asap probs before carl wakes up", new Date(2026, 11, 1, 8, 1), { tasks: [], logs: [] })!
    expect(first.text).toContain("Before Carl wakes up: 1 on To Do today, marked required and urgent.")
    expect(first.text).toContain("• Shower\n")
    expect(first.text).toContain('When does Carl wake up? Say "Carl wakes up likely before 10am"')
    const now = new Date(2026, 11, 1, 8, 2)
    const second = tryBefore("carl could wake up any time but likely before 11am", now, { tasks: useTaskStore.getState().tasks, logs: [] })!
    expect(second.route).toBe("BEFORE · time · code")
    expect(second.text).toMatch(/^Carl could wake up any time, likely before 11 AM: 2 hours 58 minutes from now\./)
    expect(second.text).toContain("urgent, so do it first:\n• Shower")
    const shower = useTaskStore.getState().tasks.find((t) => t.description === "Shower")!
    expect(new Date(shower.deadline!).getHours()).toBe(11)
    expect(shower.urgency).toBeGreaterThanOrEqual(4)
  })
})
