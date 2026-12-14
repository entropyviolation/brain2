import { describe, expect, it } from "vitest"
import { relayChatsSettings, relaySetting } from "./relay-chats-hub.mjs"

describe("relay chat hub settings", () => {
  it("reads the env before a file, and stays off when neither names a relay", () => {
    const files: Record<string, string> = { "/hub/.env.local": "BRAIN2_CAPTURE_BOX_URL=https://from-file\nBRAIN2_CAPTURE_TOKEN=file-token\n" }
    const readFile = (p: string) => {
      const text = files[p]
      if (text === undefined) throw new Error("missing")
      return text
    }
    expect(relaySetting("CAPTURE_BOX_URL", { env: { BRAIN2_CAPTURE_BOX_URL: "https://from-env" }, root: "/hub", readFile })).toBe("https://from-env")
    expect(relaySetting("CAPTURE_TOKEN", { env: {}, root: "/hub", readFile })).toBe("file-token")
    expect(relayChatsSettings({ env: {}, root: "/empty", readFile, homedir: "/home/ada" })).toBeNull()
  })

  it("is not ready until both the address and the pull token are set", () => {
    const readFile = () => {
      throw new Error("missing")
    }
    expect(relayChatsSettings({ env: { BRAIN2_CAPTURE_BOX_URL: "https://relay.test/" }, root: "/hub", readFile, homedir: "/home/ada" })).toMatchObject({
      boxUrl: "https://relay.test",
      ready: false,
      why: "BRAIN2_CAPTURE_TOKEN",
      keyFile: "/home/ada/.brain2/capture-private.key",
    })
  })
})
