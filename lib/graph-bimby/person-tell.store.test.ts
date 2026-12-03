import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { sendToBim } from "@/lib/ingest/bim-chat"
import { applyEffect } from "@/lib/report-bimby/apply"
import { useReportStore } from "@/lib/report-bimby/store"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"

const person = (id: string, title: string, extra: Partial<Task> = {}): Task =>
  ({ id, title, description: title, type: "person", stage: "clarified", tags: [], lists: [], subtasks: [], completed: false, createdAt: new Date("2026-10-10"), ...extra }) as Task

const SAID =
  "there is only one Carl, Carl Jung, my boyfriend who i met on June 6th 2021 and have been dating ever since, we were moved in together by the 4th of July that year. And we live together currently. He is the lead singer in a band called Foxtide."

describe("BIM chat: telling BIM about Carl, end to end", () => {
  beforeEach(() => {
    resetAllStores()
    useTaskStore.setState({
      tasks: [
        person("egc", "Carl Jung", {
          personProfile: { fullName: "Carl Jung", nicknames: ["Carl", "Mongoose"], relation: "boyfriend", dateMet: "2021-06-06", dateMetEstimated: true, phones: ["+16192515621"] },
        }),
        person("stub", "Carl", { noteLog: [{ id: "n1", date: "2026-11-21", time: "23:44", text: "Saw Carl in NYC (2026-11-12 to 2026-11-18)." }] }),
        person("hugh", "Hugh Carl Friend"),
        person("tidy", "have carl help repair w stanley", { type: "item", links: [{ id: "l1", relation: "about", targetId: "stub" }] }),
      ],
    })
  })

  it("makes a person card, logs nothing to Tracking, and Accept writes the page and merges the stub", async () => {
    const line = await sendToBim(SAID, new Date(2026, 11, 1, 0, 14), { llm: false })
    expect(line.route).toMatch(/^PERSON · tell · code/)
    expect(line.text).not.toMatch(/Noted on today's Tracking|Logged/)
    expect(line.choices ?? []).toEqual([])
    const plan = useReportStore.getState().plans[line.reportId!]!
    expect(plan.effects.map((e) => e.kind)).toEqual(["item-note", "met", "fact", "fact", "fact", "merge"])

    for (const e of plan.effects) expect(applyEffect(e).ok, e.title).toBe(true)

    const tasks = useTaskStore.getState().tasks
    expect(tasks.find((t) => t.id === "stub")).toBeUndefined()
    const carl = tasks.find((t) => t.id === "egc")!
    expect(carl.personProfile?.dateMet).toBe("2021-06-06")
    expect(carl.personProfile?.dateMetEstimated).toBeUndefined()
    expect(carl.personProfile?.relation).toBe("boyfriend")
    expect(String(carl.attributes?.notes).split("\n")).toEqual([
      "You and Carl moved in together by July 4, 2021",
      "You and Carl live together currently",
      "Carl is the lead singer in a band called Foxtide",
    ])
    // The stub's note and the link that pointed at it now belong to Carl Jung.
    expect(carl.noteLog?.map((n) => n.text)).toEqual(expect.arrayContaining(["Saw Carl in NYC (2026-11-12 to 2026-11-18).", SAID]))
    expect(tasks.find((t) => t.id === "tidy")?.links?.[0]?.targetId).toBe("egc")
    expect(tasks.find((t) => t.id === "hugh")).toBeTruthy()
  })
})
