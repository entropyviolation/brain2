import { describe, expect, it } from "vitest"
import { relayConfig } from "./location-relay"

describe("relayConfig", () => {
  const headers = { Authorization: "Bearer hub-token" }
  const body = { ok: true, publicKey: "abc" }

  it("builds the hub upload from the relay answer", () => {
    expect(relayConfig("http://mac:8787/", headers, body)).toEqual({
      uploadUrl: "http://mac:8787/api/location-upload",
      token: "hub-token",
      publicKey: "abc",
    })
  })

  it("stays unset without a token, a key, or an ok answer", () => {
    expect(relayConfig("http://mac:8787", {}, body)).toBeNull()
    expect(relayConfig("http://mac:8787", headers, { ok: false })).toBeNull()
    expect(relayConfig("", headers, body)).toBeNull()
  })
})
