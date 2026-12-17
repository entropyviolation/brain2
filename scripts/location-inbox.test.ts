import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { generateKeyPair, seal } from "./sealed-box.mjs"
import { acceptLocationUpload, claimInbox, finishInbox, inboxFile, relayStatus } from "./location-inbox.mjs"

describe("location inbox", () => {
  it("hands out the public key and keeps a sealed batch for the hub", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "brain2-loc-"))
    const keys = generateKeyPair()
    const keyFile = path.join(dir, "capture-private.key")
    fs.writeFileSync(keyFile, keys.privateKey)
    expect(relayStatus(keyFile)).toEqual({ ok: true, publicKey: keys.publicKey })
    expect(relayStatus(path.join(dir, "missing"))).toEqual({ ok: false })

    const batch = { v: 1, kind: "location", events: [{ type: "point", at: 1, lat: 2, lon: 3 }] }
    const sealed = seal(keys.publicKey, JSON.stringify(batch))
    const file = inboxFile(dir)
    expect(acceptLocationUpload(keyFile, file, JSON.stringify({ kind: "location", sealed }))).toMatchObject({ kind: "location" })
    expect(() => acceptLocationUpload(keyFile, file, JSON.stringify({ kind: "location", sealed: "nope" }))).toThrow()

    expect(claimInbox(file)).toHaveLength(1)
    expect(claimInbox(file)).toHaveLength(1)
    finishInbox(file)
    expect(claimInbox(file)).toEqual([])
  })
})
