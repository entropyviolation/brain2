import { beforeEach, describe, expect, it, vi } from "vitest"
import { chatCrew, forgetChatCrew } from "./chat-models"
import { useCloudModels } from "./cloud"
import { directCloud, usePhoneCloud } from "./phone-cloud"

const hub = vi.hoisted(() => ({ url: "http://mac:8787", headers: { Authorization: "Bearer t" } }))
const { listOllamaModels, copyKeys } = vi.hoisted(() => ({
  listOllamaModels: vi.fn<() => Promise<string[] | null>>(),
  copyKeys: vi.fn(async () => undefined),
}))

vi.mock("@/lib/phone-device", () => ({ isPhoneWebStorage: () => true }))
vi.mock("@/lib/phone-window", () => ({ phoneHubRoute: async () => hub }))
vi.mock("./ollama", () => ({ listOllamaModels: () => listOllamaModels(), setModelEndpoint: vi.fn() }))
vi.mock("./phone-cloud", async (load) => ({ ...(await load<typeof import("./phone-cloud")>()), copyKeysFromMac: copyKeys }))


beforeEach(() => {
  forgetChatCrew()
  copyKeys.mockClear()
  useCloudModels.setState({ mode: "off", model: "groq/openai/gpt-oss-120b" })
  usePhoneCloud.setState({ on: true, keys: { groq: "gk" }, copiedAt: null })
})

describe("chatCrew on the iPhone", () => {
  it("uses the Mac's models while it answers, and copies its keys", async () => {
    listOllamaModels.mockResolvedValue(["qwen3.5:4b", "qwen3:30b-a3b"])
    const crew = await chatCrew()
    expect(crew?.main).toBe("qwen3.5:4b")
    expect(crew?.route).toEqual(["qwen3.5:4b"])
    expect(crew?.extract).toEqual(["qwen3.5:4b"])
    expect(directCloud()).toBe(false)
    expect(copyKeys).toHaveBeenCalledWith(hub)
  })

  it("runs every step on the cloud model from the phone when the Mac is off", async () => {
    listOllamaModels.mockResolvedValue(null)
    const crew = await chatCrew()
    expect(crew?.main).toBe("groq/openai/gpt-oss-120b")
    expect(crew?.route).toEqual(["groq/openai/gpt-oss-120b"])
    expect(directCloud()).toBe(true)
  })

  it("stays on the router with the Mac off and no key, or MAC OFF set to router", async () => {
    listOllamaModels.mockResolvedValue(null)
    usePhoneCloud.setState({ keys: {} })
    expect(await chatCrew()).toBeNull()
    forgetChatCrew()
    usePhoneCloud.setState({ on: false, keys: { groq: "gk" } })
    expect(await chatCrew()).toBeNull()
    expect(directCloud()).toBe(false)
  })
})
