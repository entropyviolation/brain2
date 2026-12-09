import crypto from "node:crypto"
import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { appBundlePath, downloadVerified, fetchLatest, hubCandidates, swapBlocker, SWAP_SCRIPT } from "./updater.js"
import { makeKeyPair, signManifest } from "./release-sign.js"

const keys = makeKeyPair()
const release = { version: "1.20261205.900", builtAt: "2026-12-05T17:00:00Z", hubUrl: "http://hub.test:3000", publicKey: keys.publicKey }

function jsonResponse(status: number, body: unknown) {
  return { ok: status < 400, status, json: async () => body } as unknown as Response
}

describe("desktop updater", () => {
  let dir = ""
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "brain2-updater-"))
  })
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

  it("finds its .app and knows when it cannot swap itself", () => {
    expect(appBundlePath("/Applications/BRAIN2.app/Contents/MacOS/BRAIN2")).toBe("/Applications/BRAIN2.app")
    expect(appBundlePath("/usr/local/bin/electron")).toBe("")
    expect(swapBlocker("/private/var/folders/x/AppTranslocation/y/d/BRAIN2.app")).toMatch(/Applications/)
    expect(swapBlocker("/Volumes/BRAIN2/BRAIN2.app")).toMatch(/Applications/)
    expect(swapBlocker("/Applications/BRAIN2.app", { access: () => undefined })).toBe("")
    expect(swapBlocker("/Applications/BRAIN2.app", { access: () => { throw new Error("EACCES") } })).toMatch(/cannot write/)
  })

  it("asks the signed-in hub first, then the build's own", () => {
    expect(hubCandidates(release, "http://10.0.0.5:3000/x")).toEqual(["http://10.0.0.5:3000", "http://hub.test:3000"])
    expect(hubCandidates(release, "")).toEqual(["http://hub.test:3000"])
  })

  it("takes only a manifest signed by its own hub key", async () => {
    const good = signManifest({ version: "1.20261206.1435", builtAt: "2026-12-06T22:35:00Z", files: {}, publicKey: keys.publicKey }, keys.privateKey)
    const other = makeKeyPair()
    const forged = signManifest({ ...good, signature: undefined, publicKey: other.publicKey }, other.privateKey)
    const ok = await fetchLatest(release, "", async () => jsonResponse(200, { ok: true, manifest: good }))
    expect(ok.manifest.version).toBe("1.20261206.1435")
    await expect(fetchLatest(release, "", async () => jsonResponse(200, { ok: true, manifest: forged }))).rejects.toThrow(/not signed/)
    await expect(fetchLatest(release, "", async () => { throw new Error("down") })).rejects.toThrow(/Can't reach/)
  })

  it("downloads, checks the hash, and deletes a bad file", async () => {
    const bytes = Buffer.from("brain2 build bytes")
    const sha512 = crypto.createHash("sha512").update(bytes).digest("base64")
    const body = () => new Response(bytes)
    const dest = path.join(dir, "a.zip")
    const seen: number[] = []
    await downloadVerified("http://hub.test/a.zip", dest, { size: bytes.length, sha512 }, (r: number) => seen.push(r), async () => body())
    expect(fs.readFileSync(dest, "utf8")).toBe("brain2 build bytes")
    expect(seen.at(-1)).toBe(bytes.length)
    const bad = path.join(dir, "b.zip")
    await expect(downloadVerified("http://hub.test/b.zip", bad, { size: bytes.length, sha512: "nope" }, () => {}, async () => body())).rejects.toThrow(/does not match/)
    expect(fs.existsSync(bad) || fs.existsSync(`${bad}.part`)).toBe(false)
  })

  it("the swap script replaces the app and opens it", () => {
    const old = path.join(dir, "BRAIN2.app")
    const fresh = path.join(dir, "new", "BRAIN2.app")
    fs.mkdirSync(path.join(old, "Contents"), { recursive: true })
    fs.writeFileSync(path.join(old, "Contents", "v"), "old")
    fs.mkdirSync(path.join(fresh, "Contents"), { recursive: true })
    fs.writeFileSync(path.join(fresh, "Contents", "v"), "new")
    const bin = path.join(dir, "bin")
    fs.mkdirSync(bin)
    fs.writeFileSync(path.join(bin, "open"), `#!/bin/sh\necho "$1" > "${path.join(dir, "opened")}"\n`, { mode: 0o755 })
    const script = path.join(dir, "swap.sh")
    fs.writeFileSync(script, SWAP_SCRIPT, { mode: 0o755 })
    const gone = spawnSync("/bin/sh", ["-c", "echo $$"], { encoding: "utf8" }).stdout.trim()
    const r = spawnSync("/bin/sh", [script, gone, old, fresh], { env: { PATH: `${bin}:/usr/bin:/bin`, NODE_ENV: "test" }, encoding: "utf8" })
    expect(r.status).toBe(0)
    expect(fs.readFileSync(path.join(old, "Contents", "v"), "utf8")).toBe("new")
    expect(fs.existsSync(`${old}.brain2-old`)).toBe(false)
    expect(fs.readFileSync(path.join(dir, "opened"), "utf8").trim()).toBe(old)
  })
})
