import { describe, expect, it } from "vitest"
import { bigRetryText, cloudReady, readBigAsk, withCloudRung } from "./cloud"
import { readJsonReply, splitCloudModel, cloudChat } from "./cloud-llm.mjs"
import type { Crew } from "./crew"

const local: Crew = {
  route: ["qwen2.5:3b-instruct"],
  gate: ["qwen2.5:3b-instruct"],
  pick: ["qwen2.5:14b-instruct"],
  extract: ["qwen2.5:14b-instruct"],
  prose: ["qwen2.5:14b-instruct"],
  check: ["qwen2.5:14b-instruct"],
  critic: ["qwen2.5:14b-instruct"],
  main: "qwen2.5:14b-instruct",
}
const big = "groq/llama-3.3-70b-versatile"

describe("withCloudRung", () => {
  it("leaves the crew alone when BIG is off or no cloud model is set", () => {
    expect(withCloudRung(local, { mode: "off", model: big }, true)).toBe(local)
    expect(withCloudRung(local, { mode: "always", model: "qwen2.5:14b-instruct" }, true)).toBe(local)
  })

  it("ask: only a big turn uses it, alone on thinking steps; route and gate stay local", () => {
    expect(withCloudRung(local, { mode: "ask", model: big }, false)).toBe(local)
    const c = withCloudRung(local, { mode: "ask", model: big }, true)!
    expect(c.main).toBe(big)
    expect(c.extract).toEqual([big])
    expect(c.route).toEqual(local.route)
    expect(c.gate).toEqual(local.gate)
  })

  it("unsure: the cloud model is the last rung of each thinking ladder", () => {
    const c = withCloudRung(local, { mode: "unsure", model: big }, false)!
    expect(c.pick).toEqual(["qwen2.5:14b-instruct", big])
    expect(c.main).toBe(local.main)
    expect(c.route).toEqual(local.route)
  })

  it("with no local models, a big turn still runs every step on the cloud model", () => {
    expect(withCloudRung(null, { mode: "unsure", model: big }, false)).toBeNull()
    const c = withCloudRung(null, { mode: "ask", model: big }, true)!
    expect(c.route).toEqual([big])
    expect(c.main).toBe(big)
  })
})

describe("big: lines", () => {
  it("reads the prefix and keeps the words", () => {
    expect(readBigAsk("big: what should I cook tonight")).toEqual({ body: "what should I cook tonight" })
    expect(readBigAsk("Cloud:  plan my week")).toEqual({ body: "plan my week" })
    expect(readBigAsk("a big day")).toBeNull()
  })

  it("the retry text never stacks prefixes", () => {
    expect(bigRetryText("big: hi")).toBe("big: hi")
    expect(bigRetryText("hi")).toBe("big: hi")
  })

  it("is ready only with a mode on and a cloud name", () => {
    expect(cloudReady({ mode: "ask", model: big })).toBe(true)
    expect(cloudReady({ mode: "off", model: big })).toBe(false)
  })
})

describe("cloud-llm.mjs", () => {
  it("splits provider names", () => {
    expect(splitCloudModel("openrouter/deepseek/deepseek-chat-v3-0324:free")).toEqual({ provider: "openrouter", id: "deepseek/deepseek-chat-v3-0324:free" })
    expect(splitCloudModel("qwen2.5:14b-instruct")).toBeNull()
  })

  it("reads JSON plain, fenced, or after words", () => {
    expect(readJsonReply('{"a":1}')).toEqual({ a: 1 })
    expect(readJsonReply('```json\n{"a":2}\n```')).toEqual({ a: 2 })
    expect(readJsonReply('Sure! {"a":3} hope that helps')).toEqual({ a: 3 })
    expect(readJsonReply("no json")).toBeUndefined()
  })

  it("asks again without JSON mode when the model refuses it, and reports a free limit", async () => {
    const bodies: Record<string, unknown>[] = []
    const fetchImpl = (async (_url: string, init: { body: string }) => {
      const body = JSON.parse(init.body)
      bodies.push(body)
      if (body.response_format) return new Response(JSON.stringify({ error: { message: "json mode not supported" } }), { status: 400 })
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Here: {"answer":"ok"}' } }] }), { status: 200 })
    }) as unknown as typeof fetch
    const env = { GROQ_API_KEY: "test-key" } as unknown as NodeJS.ProcessEnv
    const out = await cloudChat({ model: big, system: "s", user: "u", schema: { type: "object" } }, { fetchImpl, env, root: "/nonexistent" })
    expect(out.parsed).toEqual({ answer: "ok" })
    expect(bodies).toHaveLength(2)
    expect(bodies[0]!.model).toBe("llama-3.3-70b-versatile")

    const limited = (async () => new Response(JSON.stringify({ error: { message: "rate limit" } }), { status: 429 })) as unknown as typeof fetch
    await expect(cloudChat({ model: big, system: "s", user: "u", schema: { type: "object" } }, { fetchImpl: limited, env, root: "/nonexistent" })).rejects.toMatchObject({ status: 429 })
  })

  it("refuses a provider with no key", async () => {
    await expect(cloudChat({ model: big, system: "s", user: "u", schema: null }, { env: {} as NodeJS.ProcessEnv, root: "/nonexistent" })).rejects.toMatchObject({ status: 400 })
  })
})
