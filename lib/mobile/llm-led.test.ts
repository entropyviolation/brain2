import { afterEach, describe, expect, it, vi } from "vitest"
import { BLINK_HOLD_MS, llmLedState, llmLedWords, type LlmStatus } from "@/lib/mobile/llm-led"
import { modelActivity, modelFetch, resetCircuit, watchModelActivity } from "@/lib/bim-flow/ollama"

const base: LlmStatus = { reachable: true, up: true, busy: 0, idleMs: null, localBusy: 0, localIdleMs: null }

describe("llmLedState", () => {
  it("is off when the Mac does not answer", () => {
    expect(llmLedState({ ...base, reachable: false, up: false })).toBe("off")
  })

  it("is down when the Mac answers and Ollama does not", () => {
    expect(llmLedState({ ...base, up: false })).toBe("down")
  })

  it("is idle when Ollama is up and nothing ran lately", () => {
    expect(llmLedState({ ...base, idleMs: BLINK_HOLD_MS + 1 })).toBe("idle")
  })

  it("blinks while a call runs on the Mac, and a moment after a short one", () => {
    expect(llmLedState({ ...base, busy: 1 })).toBe("busy")
    expect(llmLedState({ ...base, idleMs: 200 })).toBe("busy")
  })

  it("blinks for this phone's own call even before the Mac is reached", () => {
    expect(llmLedState({ ...base, reachable: false, localBusy: 1 })).toBe("busy")
  })

  it("words each state", () => {
    expect(llmLedWords("down", { error: "fetch failed" })).toContain("not running")
    expect(llmLedWords("idle", { models: 3 })).toContain("3 models")
    expect(llmLedWords("off")).toContain("did not answer")
    expect(llmLedWords("off", undefined, "groq/openai/gpt-oss-120b")).toContain("asks groq/openai/gpt-oss-120b from this phone")
    expect(llmLedWords("idle", { models: 3 }, "groq/openai/gpt-oss-120b")).toContain("Ollama is up")
  })
})

describe("modelFetch activity", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    resetCircuit()
  })

  it("counts a call in flight and tells watchers when it starts and ends", async () => {
    let release: (r: Response) => void = () => {}
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((done) => (release = done))))
    const seen: number[] = []
    const off = watchModelActivity(() => seen.push(modelActivity().inFlight))
    const before = modelActivity().inFlight
    const call = modelFetch("http://x/api/chat", { method: "POST" })
    expect(modelActivity().inFlight).toBe(before + 1)
    release(new Response("{}", { status: 200 }))
    await call
    off()
    expect(modelActivity().inFlight).toBe(before)
    expect(seen).toEqual([before + 1, before])
    expect(modelActivity().lastAt).toBeGreaterThan(0)
  })
})
