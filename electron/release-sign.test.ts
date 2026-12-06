import { describe, expect, it } from "vitest"
import { canonicalJson, isNewerRelease, isSafeReleaseName, makeKeyPair, signManifest, verifyManifest } from "./release-sign.js"

describe("release manifest signing", () => {
  const keys = makeKeyPair()
  const manifest = { version: "1.20261206.1435", builtAt: "2026-12-06T22:35:00.000Z", files: { "mac-arm64-zip": { name: "a.zip", size: 3, sha512: "x" } } }

  it("canonical JSON ignores key order", () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: [3, { f: 1, e: 2 }] } })).toBe('{"a":{"c":[3,{"e":2,"f":1}],"d":2},"b":1}')
  })

  it("a signed manifest verifies with its key", () => {
    const signed = signManifest(manifest, keys.privateKey)
    expect(verifyManifest(signed, keys.publicKey)).toBe(true)
    expect(verifyManifest(JSON.parse(JSON.stringify(signed)), keys.publicKey)).toBe(true)
  })

  it("refuses a changed manifest, another key, or no signature", () => {
    const signed = signManifest(manifest, keys.privateKey)
    expect(verifyManifest({ ...signed, version: "1.20991231.2359" }, keys.publicKey)).toBe(false)
    expect(verifyManifest({ ...signed, files: { "mac-arm64-zip": { name: "a.zip", size: 3, sha512: "y" } } }, keys.publicKey)).toBe(false)
    expect(verifyManifest(signed, makeKeyPair().publicKey)).toBe(false)
    expect(verifyManifest(manifest, keys.publicKey)).toBe(false)
    expect(verifyManifest(signed, "")).toBe(false)
  })

  it("newer is by build time", () => {
    expect(isNewerRelease({ builtAt: "2026-12-06T22:35:00Z" }, { builtAt: "2026-12-05T10:00:00Z" })).toBe(true)
    expect(isNewerRelease({ builtAt: "2026-12-05T10:00:00Z" }, { builtAt: "2026-12-05T10:00:00Z" })).toBe(false)
    expect(isNewerRelease({ builtAt: "nope" }, { builtAt: "2026-12-05T10:00:00Z" })).toBe(false)
  })

  it("serves only plain file names", () => {
    expect(isSafeReleaseName("Brain2-1.20261206.1435-mac-arm64.zip")).toBe(true)
    for (const bad of ["../latest.json", ".hidden", "a/b.zip", "", "a..zip"]) expect(isSafeReleaseName(bad), bad).toBe(false)
  })
})
