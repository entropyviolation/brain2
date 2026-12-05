import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { sendToBim } from "@/lib/ingest/bim-chat"
import { useTaskStore } from "@/lib/task-store"
import { useReframeStore } from "./store"

describe("Reframe BIMBY through BIM chat", () => {
  beforeEach(() => {
    resetAllStores()
    useReframeStore.setState({ reframes: [] })
  })

  it("walks the three questions in chat and a tapped route files a to-do", async () => {
    const t0 = new Date()
    const at = (s: number) => new Date(t0.getTime() + s * 1000)
    const start = await sendToBim("reframe: build the perfect garage", at(0), { llm: false })
    expect(start.route).toBe("REFRAME · goal · code")
    expect(start.choices?.map((c) => c.text)).toEqual(["skip", "cancel"])
    expect((await sendToBim("a calm place to make things", at(1), { llm: false })).route).toBe("REFRAME · kind · code")
    expect((await sendToBim("design", at(2), { llm: false })).route).toBe("REFRAME · routes · code")
    const done = await sendToBim("share Nikola Tesla's workshop or clear one corner", at(3), { llm: false })
    expect(done.route).toBe("REFRAME · done · code")
    expect(done.text).toContain("Not “build the perfect garage”, but “a calm place to make things”")
    const before = useTaskStore.getState().tasks.length
    const filed = await sendToBim(done.choices![1]!.text, at(4), { llm: false })
    expect(filed.route ?? "").not.toMatch(/^REFRAME/)
    expect(useTaskStore.getState().tasks.length).toBe(before + 1)
    expect(useTaskStore.getState().tasks.some((t) => /clear one corner/i.test(t.description ?? ""))).toBe(true)
  })
})
