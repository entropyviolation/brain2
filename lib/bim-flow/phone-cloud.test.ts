import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cloudChatWithKey } from "./cloud-chat.mjs"
import { askCloudDirect, copyKeysFromMac, macOffModel, usePhoneCloud } from "./phone-cloud"

const big = "groq/llama-3.3-70b-versatile"

beforeEach(() => {
  usePhoneCloud.setState({ on: true, keys: {}, copiedAt: null })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("macOffModel", () => {
  it("is null with no key on the phone, or with MAC OFF set to router", () => {
    expect(macOffModel({ on: true, keys: {} }, big)).toBeNull()
    expect(macOffModel({ on: false, keys: { groq: "k" } }, big)).toBeNull()
  })

  it("uses the BIG model when its provider is keyed here", () => {
    expect(macOffModel({ on: true, keys: { groq: "k" } }, big)).toBe(big)
  })

  it("else the first keyed provider's default, Groq before OpenRouter", () => {
    expect(macOffModel({ on: true, keys: { openrouter: "k" } }, big)).toMatch(/^openrouter\//)
    expect(macOffModel({ on: true, keys: { openrouter: "k", cerebras: "k" } }, "openrouter/x:free")).toBe("openrouter/x:free")
    expect(macOffModel({ on: true, keys: { openrouter: "k", groq: "k" } }, "cerebras/gpt-oss-120b")).toMatch(/^groq\//)
  })
})

describe("copyKeysFromMac", () => {
  it("keeps the providers the Mac sends, with the hub token", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, keys: { groq: "gk", junk: "x", cerebras: "" } })))
    vi.stubGlobal("fetch", fetchMock)
    await copyKeysFromMac({ url: "http://mac:8787", headers: { Authorization: "Bearer t" } })
    expect(fetchMock).toHaveBeenCalledWith("http://mac:8787/api/cloud-llm/keys", expect.objectContaining({ headers: { Authorization: "Bearer t" } }))
    expect(usePhoneCloud.getState().keys).toEqual({ groq: "gk" })
    expect(usePhoneCloud.getState().copiedAt).toBeTypeOf("number")
  })

  it("keeps the old copy when the Mac refuses, and copies at most every 6 hours", async () => {
    usePhoneCloud.setState({ keys: { groq: "old" }, copiedAt: null })
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 401 })))
    await copyKeysFromMac({ url: "http://mac:8787", headers: {} })
    expect(usePhoneCloud.getState().keys).toEqual({ groq: "old" })

    const fresh = vi.fn(async () => new Response(JSON.stringify({ ok: true, keys: {} })))
    vi.stubGlobal("fetch", fresh)
    usePhoneCloud.setState({ copiedAt: Date.now() })
    await copyKeysFromMac({ url: "http://mac:8787", headers: {} })
    expect(fresh).not.toHaveBeenCalled()
  })
})

describe("askCloudDirect", () => {
  it("calls the provider from the phone with the phone's key and reads the JSON", async () => {
    usePhoneCloud.setState({ keys: { groq: "gk" } })
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ choices: [{ message: { content: '{"label":"ask"}' } }] })))
    vi.stubGlobal("fetch", fetchMock)
    const out = await askCloudDirect({ model: big, system: "s", user: "u", schema: { type: "object" }, maxTokens: 50, temperature: 0 })
    expect(out).toEqual({ label: "ask" })
    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe("https://api.groq.com/openai/v1/chat/completions")
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer gk")
    expect(JSON.parse(String(init.body)).model).toBe("llama-3.3-70b-versatile")
  })

  it("says so when the phone holds no key for that provider", async () => {
    await expect(cloudChatWithKey({ model: big, system: "s", user: "u" }, { key: "" })).rejects.toThrow(/no GROQ_API_KEY/)
  })
})
