/**
 * BIM chat answers time questions in code: the year, a weekday and clock, a period, and an item's own duration.
 * These go through the real turn (`sendToBim`), so the lane order and route chip are the ones the console shows.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import type { Task } from "@/lib/types"
import { sendToBim, useBimChatStore } from "./bim-chat"
import { useTaskStore } from "@/lib/task-store"

const at = (y: number, m: number, d: number, h: number, min: number) => new Date(y, m - 1, d, h, min)

beforeEach(() => {
  resetAllStores()
  useBimChatStore.getState().clear()
  vi.stubGlobal("fetch", () => Promise.reject(new Error("no network in tests")))
})
afterEach(() => vi.unstubAllGlobals())

describe("BIM chat time questions", () => {
  it("answers the days left in the year, the question that used to get 'I don't know'", async () => {
    const r = await sendToBim("how many days are left in 2026", at(2026, 12, 4, 22, 4), { llm: false })
    expect(r.text).toBe("28 days left in 2026.")
    expect(r.route).toBe("CLOCK · math · code")
    expect(r.status).toBe("ok")
  })

  it("answers with LLM on before any model lane", async () => {
    const r = await sendToBim("how many days are left in 2026", at(2026, 12, 4, 22, 4), { llm: true })
    expect(r.text).toBe("28 days left in 2026.")
    expect(r.route).toBe("CLOCK · math · code")
  })

  it("counts hours to a weekday and clock", async () => {
    const r = await sendToBim("how many hours until sunday 8am", at(2026, 12, 4, 22, 4), { llm: false })
    expect(r.text).toBe("33 hours 56 minutes until Sunday 8:00 am.")
    expect(r.route).toBe("CLOCK · math · code")
  })

  it("counts days to a holiday and to a bare year", async () => {
    const xmas = await sendToBim("how many days until christmas", at(2026, 12, 1, 11, 0), { llm: false })
    expect(xmas.text).toBe("24 days until Christmas.")
    const next = await sendToBim("how many days until 2027", at(2026, 12, 1, 11, 0), { llm: false })
    expect(next.text).toBe("31 days until Jan 1, 2027.")
  })

  it("counts the hours left today", async () => {
    const r = await sendToBim("how many hours left today", at(2026, 12, 1, 11, 0), { llm: false })
    expect(r.text).toBe("13 hours left today.")
  })

  it("says the time and the date", async () => {
    const time = await sendToBim("what time is it?", at(2026, 12, 1, 11, 0), { llm: false })
    expect(time.text).toBe("It's 11:00 am.")
    const day = await sendToBim("what day is it?", at(2026, 12, 1, 11, 0), { llm: false })
    expect(day.text).toBe("Tuesday, December 1, 2026.")
  })

  it("answers how long an item will take from its own estimate", async () => {
    useTaskStore.setState({
      tasks: [{ id: "laundry", title: "Laundry", lists: [], completed: false, createdAt: new Date(2026, 10, 1), estimatedDuration: 45 } as unknown as Task],
    })
    const r = await sendToBim("how long will the laundry take?", at(2026, 12, 1, 11, 0), { llm: false })
    expect(r.text).toBe("About 45 minutes: the estimate on Laundry.")
    expect(r.route).toBe("TIME · estimate · code")
  })
})
