import { createRequire } from "node:module"
import { describe, expect, it } from "vitest"
import { generateKeyPair, open } from "../scripts/sealed-box.mjs"

const { relayOf, uploadToRelay } = createRequire(import.meta.url)("./relay-upload.js")

const keys = generateKeyPair()
const relay = { url: "https://relay.test/", uploadToken: "up-token", publicKey: keys.publicKey }

describe("relay upload from a downloaded build", () => {
  it("needs an http address, the upload token and the capture public key", () => {
    expect(relayOf({ relay })?.url).toBe("https://relay.test")
    expect(relayOf({ relay: { url: "relay.test", uploadToken: "t", publicKey: "k" } })).toBeNull()
    expect(relayOf({ relay: { url: "https://relay.test", uploadToken: "", publicKey: "k" } })).toBeNull()
    expect(relayOf(null)).toBeNull()
  })

  it("seals the chat lines to the capture key and posts them with the upload token", async () => {
    let sent: { url?: string; auth?: string; body?: { kind: string; sealed: string } } = {}
    const res = await uploadToRelay(relayOf({ relay }), "bim-chats", { v: 1, session: "session-ada", push: { convos: [] } }, {
      fetch: async (url: string, init: RequestInit) => {
        sent = { url, auth: String(init.headers && (init.headers as Record<string, string>).Authorization), body: JSON.parse(String(init.body)) }
        return { status: 200, ok: true, json: async () => ({ ok: true, seq: 7 }) }
      },
    })
    expect(res).toEqual({ ok: true, seq: 7 })
    expect(sent.url).toBe("https://relay.test/upload")
    expect(sent.auth).toBe("Bearer up-token")
    expect(sent.body?.kind).toBe("bim-chats")
    expect(JSON.parse(open(keys.privateKey, sent.body!.sealed).toString()).session).toBe("session-ada")
  })

  it("is off without a relay, and refuses a kind the relay does not carry", async () => {
    expect(await uploadToRelay(null, "bim-chats", { v: 1 })).toEqual({ ok: false, off: true })
    expect(await uploadToRelay(relayOf({ relay }), "location", { v: 1 })).toEqual({ ok: false, error: "kind" })
  })
})
