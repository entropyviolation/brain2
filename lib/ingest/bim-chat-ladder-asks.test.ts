// @vitest-environment jsdom
/**
 * lib/ingest/bim-chat-ladder-asks.test.ts — The last lane asks instead of ending in "Logged" or "declined" (2026-12-16 loop)
 *
 * Demo fiction only. Every line ends filed, asked or logged (rule ladder R5): a question no code lane answers is asked
 * back with keys, and a want with no clock is asked To Do or note.
 */
import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { sendToBim, useBimChatStore } from "./bim-chat"
import { forgetBetweenTurns } from "./bim-chat-memory"
import { useIngestStore } from "./ingest-store"
import { declinedAsAsk, wantAsk } from "./bim-chat-ladder"

const NOW = new Date(2026, 11, 16, 15)

beforeEach(() => {
  resetAllStores()
  forgetBetweenTurns()
  useBimChatStore.setState({ lines: [], busy: false, queued: 0 })
})

describe("wantAsk", () => {
  it("asks a want with no clock, with To Do, later and log keys", () => {
    const line = wantAsk("i wanna make confit and bread and keep the recipes")!
    expect(line.status).toBe("needs_clarify")
    expect(line.choices?.map((c) => c.text)).toEqual(["todo today: Make confit and bread and keep the recipes", "inbox: Make confit and bread and keep the recipes", "log: i wanna make confit and bread and keep the recipes"])
  })
  it("leaves clocks, questions, feelings and one-word wants alone", () => {
    expect(wantAsk("gonna shower at 9pm")).toBeNull()
    expect(wantAsk("gonna start dishes now")).toBeNull()
    expect(wantAsk("should i call Ada Lovelace?")).toBeNull()
    expect(wantAsk("i wanna sleep forever")).toBeNull()
    expect(wantAsk("i wanna pizza")).toBeNull()
  })
})

describe("through BIM chat, LLM off", () => {
  it("a question no lane answers is asked back, never declined, and nothing is written", async () => {
    const before = useIngestStore.getState().events.length
    const line = await sendToBim("which planets did Carl Jung like most?", NOW)
    expect(line.text).not.toMatch(/so I did not log it/)
    expect(line.status).toBe("needs_clarify")
    expect(line.choices?.[0]?.text).toBe("log: which planets did Carl Jung like most")
    expect(useIngestStore.getState().events.length).toBe(before)
  })
  it("every turn carries its write run", async () => {
    const line = await sendToBim("which planets did Carl Jung like most?", NOW)
    expect(line.runId).toMatch(/^run-/)
  })
  it("declinedAsAsk keeps the words for the log key", () => {
    expect(declinedAsAsk("why is the sky blue?").choices?.[0]).toEqual({ label: "log it", text: "log: why is the sky blue" })
  })
})
