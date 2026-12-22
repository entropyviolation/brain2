/**
 * The 2026-12-19 review, as demo fiction: a sad day told in BIM chat, run through the real lanes with the model off.
 * Names and places are fiction (the approved list); the shapes of the lines are the ones that lost information.
 */
import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { sendToBim, useBimChatStore } from "@/lib/ingest/bim-chat"
import { resetPhoneUndoForTests } from "@/lib/ingest/phone-undo"
import { useTaskStore } from "@/lib/task-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { itemTitle } from "@/lib/item-utils"
import { useReportStore } from "@/lib/report-bimby/store"
import { parseReport } from "@/lib/report-bimby/parse"
import { readPassing } from "@/lib/passing-bimby/parse"
import { activityHead } from "./apply-activity-span"
import { readDayStream } from "./bim-grammar"
import { closeLoopByWord, readLoopClose, resetLoopReplyForTests } from "./loop-reply"
import { loopOfCue } from "./loop-reply-read"
import { cueLine, cueWhat } from "@/lib/open-loops/cues"
import type { OpenLoop } from "@/lib/open-loops/loops"

const NOW = new Date(2026, 11, 18, 17, 32)

const NAP =
  "dozed off right after the concert ended at like 9 something then carl woke me up at around 11ish to say that the old piano (a treasured gift from my first teacher) had been dropped by the movers and ruined. Cried for most of the night. Total shock and gloom. feeling very sad. i loved that old piano"
const CARD =
  "currently painting a sign for her 'crew' my teacher who the whole street looks up to. She was so patient. We've been weeping all morning. carl is devastated. She was my mentor and it is strange that the shop is closed."

beforeEach(() => {
  resetAllStores()
  resetLoopReplyForTests()
  resetPhoneUndoForTests()
  useBimChatStore.setState({ lines: [], busy: false })
  useTaskStore.setState({ tasks: [] })
})

describe("two errands after one 'need to'", () => {
  it("files one To Do each", async () => {
    const out = await sendToBim("need to pack for camp, wrap all the birthday presents", NOW, { llm: false })
    expect(out.text).toBe("To do: pack for camp\nTo do: wrap all the birthday presents")
    expect(useTaskStore.getState().tasks.map(itemTitle)).toEqual(["pack for camp", "wrap all the birthday presents"])
  })

  it("keeps one To Do when the commas list parts of one thing", () => {
    for (const line of ["need to get dressed, shower and eat", "need to clean the kitchen, the bathroom and the bedroom", "need to buy eggs, milk, bread"]) {
      expect(readDayStream(line)?.filter((p) => p.kind === "todo" || p.kind === "want")).toHaveLength(1)
    }
  })
})

describe("a nap told inside a sad story", () => {
  it("reads the bedtime and the wake, even when someone else woke you", () => {
    const p = parseReport(NAP)
    expect(p.bed?.minute).toBe(9 * 60)
    expect(p.wake).toMatchObject({ minute: 11 * 60, approx: true })
    expect(parseReport("fell asleep then woke up at 11").bed).toBeUndefined()
    expect(parseReport("fell asleep for 2 hours on the couch").bed).toBeUndefined()
  })

  it("proposes the sleep on a card and keeps the crying and the sadness on today's Tracking", async () => {
    const out = await sendToBim(NAP, NOW, { llm: false })
    expect(out.reportId).toBeTruthy()
    const kinds = useReportStore.getState().plans[out.reportId!]!.effects.map((e) => e.kind)
    expect(kinds).toContain("sleep")
    expect(out.text).toMatch(/Noted on today's Tracking: crying · sad\./)
  })
})

describe("'currently' with a paragraph after it", () => {
  it("names the activity, not the paragraph, and keeps the rest as its note", () => {
    expect(activityHead("painting a sign for her 'crew' my teacher who the whole street looks up to. She was so patient.").name).toBe("painting a sign")
    expect(activityHead("deep work").rest).toBe("")
    expect(activityHead("working on brain2 with ada").name).toBe("working on brain2 with ada")
  })

  it("paints one short pen, notes the paragraph on the block, and keeps the mood", async () => {
    const out = await sendToBim(CARD, NOW, { llm: false })
    expect(out.text).toMatch(/^Currently: painting a sign\nThe rest is kept as its note\./)
    expect(out.text).toMatch(/Noted on today's Tracking: crying\./)
    const s = useTimeTrackingStore.getState()
    const pens = s.scopes.find((x) => x.id === "activity")!.pens.map((p) => p.name)
    expect(pens).toContain("painting a sign")
    expect(pens.every((n) => n.length < 40)).toBe(true)
    const block = s.entries.find((e) => e.scopeId === "activity" && e.title === "painting a sign")!
    expect(block.notes).toMatch(/We've been weeping all morning/)
  })

  it("does not take someone else's feelings as yours", () => {
    expect(readPassing("carl is devastated", NOW)).toEqual([])
    expect(readPassing("i didn't cry", NOW).filter((n) => n.kind === "mood")).toEqual([])
  })
})

describe("a reply that closes an open loop", () => {
  const loop = {
    id: "l1",
    key: "intend|ada dear phone",
    kind: "intend",
    what: "phone my dear ada etc etc etc",
    status: "open",
    mentions: [{ address: "message:bim:1", at: "2026-12-13T12:00:00.000Z", day: "2026-12-13", text: "i will phone my dear ada etc etc etc" }],
    days: 1,
    hedge: "will",
    soon: false,
    age: 5,
    quiet: 5,
    closeBy: {},
  } as unknown as OpenLoop

  it("says the loop back in your words turned to 'your', and still finds it", () => {
    expect(cueWhat("phone my dear ada etc etc etc")).toBe("phone your dear ada")
    const cue = cueLine({ loop, hit: [] }, NOW)
    expect(cue).toBe("Open loop: you said you would phone your dear ada (5 days ago).")
    expect(loopOfCue(cue, [loop])?.id).toBe("l1")
  })

  it("reads close words, and leaves done and still-on replies to their own readers", () => {
    for (const t of ["close this", "dismiss", "pls close it", "never mind", "already happened"]) expect(readLoopClose(t)).toBe("close")
    expect(readLoopClose("that wasn't a real promise")).toBe("not-a-loop")
    for (const t of ["sent it yesterday", "close to done", "I'll do it today", "closing the shop at 5"]) expect(readLoopClose(t)).toBeNull()
  })

  it("closes the loop on 'close this' and touches no To Do", () => {
    useTaskStore.setState({ tasks: [{ id: "t", title: "Phone Ada", description: "Phone Ada", type: "task", stage: "clarified", createdAt: new Date(2026, 11, 1), completed: false, lists: [], links: [] }] as never })
    const out = closeLoopByWord("close this", "Open loop: you said you would phone your dear ada (5 days ago).", NOW, [loop])!
    expect(out.route).toBe("REPLY · loop closed · code")
    expect(out.text).toMatch(/^Loop closed: phone my dear ada etc etc etc\. It will not be cued again\.\nNothing on To Do was changed\./)
    expect(useTaskStore.getState().tasks.find((t) => t.id === "t")?.completed).toBe(false)
  })
})
