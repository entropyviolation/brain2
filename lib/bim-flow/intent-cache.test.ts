/**
 * lib/bim-flow/intent-cache.test.ts — A paraphrase hits once, a different operation misses, a secret misses
 *
 * C3 of `docs/AGENT_COST_PLAN.md`. No daemon: `fetch` is stubbed.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { featuresOf } from "@/lib/bim-gate/features"
import { modelEvent } from "@/lib/ingest/bim-chat-models"
import { costOf, recorder } from "@/lib/agents/trace"
import { featureHash, intentCacheKey, intentCacheOn } from "./intent-cache"
import { clearPromptCaches, ollamaCall, resetCircuit, watchModelCalls, type ModelCallSeen } from "./ollama"

const SCHEMA = { type: "object", properties: { slot: { type: "string" } }, required: ["slot"] }
const SYSTEM = "Intent cache probe."
const SAME = "Add milk to the list"
const PARAPHRASE = "add milk to the list!"
const OTHER_WORDS = "file the milk tonight"

function reply(slot: string) {
  return new Response(JSON.stringify({ message: { content: JSON.stringify({ slot }) }, done: true, prompt_eval_count: 8, eval_count: 2 }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  })
}

describe("the intent key", () => {
  const prev = process.env.BRAIN2_INTENT_CACHE
  afterEach(() => {
    if (prev === undefined) delete process.env.BRAIN2_INTENT_CACHE
    else process.env.BRAIN2_INTENT_CACHE = prev
  })

  it("is off by default, and the hash does not keep the line or the operation id", () => {
    delete process.env.BRAIN2_INTENT_CACHE
    expect(intentCacheOn()).toBe(false)
    const features = featuresOf(SAME)
    expect(featuresOf(PARAPHRASE)).toEqual(features)
    const key = intentCacheKey("qwen3.5:4b", { schema: "keep", features, ids: { operation: "op-film" } })
    expect(key).toMatch(/^[0-9a-f]{64}$/)
    expect(key).not.toContain("milk")
    expect(key).not.toContain("op-film")
    expect(featureHash(features)).not.toContain("milk")
    const other = intentCacheKey("qwen3.5:4b", { schema: "keep", features, ids: { operation: "op-gifts" } })
    expect(other).not.toBe(key)
    const day = intentCacheKey("qwen3.5:4b", { schema: "keep", features, ids: { operation: "op-film", day: "2026-12-16" } })
    expect(day).not.toBe(key)
  })
})

describe("ollamaCall intent cache", () => {
  const prev = process.env.BRAIN2_INTENT_CACHE
  const realFetch = globalThis.fetch
  let calls = 0
  let seen: ModelCallSeen[] = []
  let stop = () => {}

  beforeEach(() => {
    clearPromptCaches()
    resetCircuit()
    calls = 0
    seen = []
    stop = watchModelCalls((call) => seen.push(call))
    globalThis.fetch = async () => {
      calls += 1
      return reply(calls === 1 ? "first" : `call-${calls}`)
    }
  })

  afterEach(() => {
    stop()
    globalThis.fetch = realFetch
    clearPromptCaches()
    if (prev === undefined) delete process.env.BRAIN2_INTENT_CACHE
    else process.env.BRAIN2_INTENT_CACHE = prev
  })

  const ask = (user: string, operation: string, features = featuresOf(SAME)) =>
    ollamaCall("qwen3.5:4b")({
      system: SYSTEM,
      user,
      schema: SCHEMA,
      intent: { schema: "keep", features, ids: { operation } },
    })

  it("does not answer a paraphrase from the intent cache while the switch is off", async () => {
    delete process.env.BRAIN2_INTENT_CACHE
    await ask(SAME, "op-film")
    await ask(PARAPHRASE, "op-film")
    expect(calls).toBe(2)
    expect(seen.every((c) => !c.cached)).toBe(true)
  })

  it("hits once for two wordings with the same features and operation, misses a different operation, and misses a secret span", async () => {
    process.env.BRAIN2_INTENT_CACHE = "1"
    const features = featuresOf(SAME)
    const first = await ask(SAME, "op-film", features)
    const second = await ask(PARAPHRASE, "op-film", features)
    expect(second).toEqual(first)
    expect(calls).toBe(1)
    expect(seen.at(-1)?.cache).toBe("intent")

    const other = await ask(OTHER_WORDS, "op-gifts", features)
    expect(other).not.toEqual(first)
    expect(calls).toBe(2)

    const secret = "buy oat milk \\secret the code \\secret"
    const leaked = await ask(secret, "op-film", features)
    expect(calls).toBe(3)
    expect(leaked).not.toEqual(first)
    expect(seen.at(-1)?.cached).toBeUndefined()

    const again = await ask("ADD MILK TO THE LIST", "op-film", features)
    expect(again).toEqual(first)
    expect(calls).toBe(3)
    expect(seen.at(-1)?.cache).toBe("intent")

    const event = modelEvent(seen.find((c) => c.cache === "intent")!, "keep", 10)
    expect(event.data).toMatchObject({ cached: true, cache: "intent" })
    expect(event.note).toContain("cached intent")
    const trace = recorder({ blueprint: { id: "bim-chat", rev: "1" }, input: "milk", origin: "test" })
    trace.add(event)
    expect(costOf(trace.finish("done").events, 1).cached).toBe(1)
  })

  it("still skips the intent cache when secrets are included on a line that has a span", async () => {
    process.env.BRAIN2_INTENT_CACHE = "1"
    const features = featuresOf(SAME)
    await ask(SAME, "op-film", features)
    const kept = await ollamaCall("qwen3.5:4b", undefined, { secrets: "included" })({
      system: SYSTEM,
      user: "add milk \\secret the code \\secret please",
      schema: SCHEMA,
      intent: { schema: "keep", features, ids: { operation: "op-film" } },
    })
    expect(calls).toBe(2)
    expect(kept).toEqual({ slot: "call-2" })
    const after = await ask(PARAPHRASE, "op-film", features)
    expect(after).toEqual({ slot: "first" })
    expect(calls).toBe(2)
  })

  it("names an identical prompt exact, and fresh skips both caches", async () => {
    process.env.BRAIN2_INTENT_CACHE = "1"
    await ask(SAME, "op-film")
    seen = []
    await ask(SAME, "op-film")
    expect(calls).toBe(1)
    expect(seen[0]?.cache).toBe("exact")
    const event = modelEvent(seen[0]!, "keep", 1)
    expect(event.data).toMatchObject({ cached: true, cache: "exact" })

    await ollamaCall("qwen3.5:4b", undefined, { fresh: true })({
      system: SYSTEM,
      user: PARAPHRASE,
      schema: SCHEMA,
      intent: { schema: "keep", features: featuresOf(SAME), ids: { operation: "op-film" } },
    })
    expect(calls).toBe(2)
  })
})
