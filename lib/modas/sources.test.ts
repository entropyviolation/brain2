import { describe, expect, it } from "vitest"
import { CLAIM_ATTR, CLAIM_TYPE_ID } from "@/lib/modas/claim-type"
import { claimFields, readClaim, type ClaimProposal } from "@/lib/modas/claim"
import { deriveSources, faceTag, facesOf, isCharged, isLived, isShown, isTold, isUnsaid, readSources, sourceOfAddress } from "@/lib/modas/sources"

// Demo fiction only.
const said: ClaimProposal = { text: "I value long walks", me: "spiritual", kind: "values", order: "said", by: "told", supportedBy: ["message:bim:w1"] }
const counted: ClaimProposal = { text: "Walked before 9 on 12 of 30 days", me: "spiritual", kind: "pattern", order: "counted", by: "derived", supportedBy: ["block:b1@2026-12-01", "activity:a1"] }

const asItem = (id: string, attributes: Record<string, unknown>, links: ReturnType<typeof claimFields>["links"] = []) =>
  ({ id, title: id, type: CLAIM_TYPE_ID, attributes, links }) as Parameters<typeof readClaim>[0]

describe("sources (M1b)", () => {
  it("names each address's source", () => {
    expect(sourceOfAddress("message:bim:x")).toBe("told")
    expect(sourceOfAddress("message:tg-1")).toBe("text")
    expect(sourceOfAddress("statement:s1")).toBe("spend")
    expect(sourceOfAddress("calendar:e1")).toBe("calendar")
    expect(sourceOfAddress("some-item")).toBe("item")
  })

  it("derives sources from addresses and `by`, so no reader sets them", () => {
    expect(deriveSources({ addresses: ["block:b1", "message:bim:x", "block:b2"] })).toEqual(["told", "counted"])
    expect(deriveSources({ addresses: ["mirror:x"], by: "told" })).toEqual(["told", "item"])
    expect(deriveSources({ addresses: ["message:tg-1"], by: "derived", extra: ["charge"] })).toEqual(["text", "charge"])
  })

  it("stores sources and no face", () => {
    const f = claimFields(said)
    expect(f.attributes[CLAIM_ATTR.sources]).toEqual(["told"])
    expect(f.attributes).not.toHaveProperty(CLAIM_ATTR.face)
  })

  it("isTold: told is in sources", () => {
    expect(isTold({ sources: ["told"] })).toBe(true)
    expect(isTold({ sources: ["text"] })).toBe(false)
  })

  it("isLived: a counted family is in sources", () => {
    for (const s of ["counted", "text", "spend", "place", "calendar"] as const) expect(isLived({ sources: [s] })).toBe(true)
    expect(isLived({ sources: ["told", "item"] })).toBe(false)
  })

  it("isShown: outward is in sources", () => {
    expect(isShown({ sources: ["outward"] })).toBe(true)
    expect(isShown({ sources: ["told"] })).toBe(false)
  })

  it("isCharged: the claim is about a charged Thread", () => {
    expect(isCharged({ sources: ["counted", "charge"] })).toBe(true)
    expect(isCharged({ sources: ["counted"] })).toBe(false)
  })

  it("isUnsaid: lived, strong, and never told or at odds with a told claim", () => {
    expect(isUnsaid({ sources: ["counted"] }, 0.8)).toBe(true)
    expect(isUnsaid({ sources: ["counted"] }, 0.6)).toBe(false)
    expect(isUnsaid({ sources: ["counted"] }, 0.6, { min: 0.5 })).toBe(true)
    expect(isUnsaid({ sources: ["told", "counted"] }, 0.9)).toBe(false)
    expect(isUnsaid({ sources: ["told", "counted"] }, 0.9, { conflictsWithTold: true })).toBe(true)
    expect(isUnsaid({ sources: ["told"] }, 0.9)).toBe(false)
  })

  it("faces are not exclusive, and whole is gone", () => {
    expect(facesOf({ sources: ["told", "counted"] }, 0.6)).toEqual(["told", "lived"])
    expect(facesOf({ sources: ["counted"] }, 0.8)).toEqual(["lived", "unsaid"])
    expect(facesOf({ sources: ["counted"] })).toEqual(["lived"])
    expect(faceTag({ sources: ["told", "counted"] })).toBe("told")
    expect(faceTag({ sources: ["counted", "charge"] })).toBe("charged")
  })

  it("old rows: evidence first, then the old face; a charged face keeps charge", () => {
    const f = claimFields(counted)
    // An old row: a stored face that the evidence disagrees with, and no sources.
    const old = readClaim(asItem("o1", { ...f.attributes, [CLAIM_ATTR.sources]: undefined, [CLAIM_ATTR.face]: "told" }, f.links))!
    expect(old.sources).toEqual(["counted"])
    expect(old.face).toBe("lived")
    expect(readSources({ stored: undefined, evidence: [], by: "derived", oldFace: "lived" })).toEqual(["counted"])
    expect(readSources({ stored: undefined, evidence: [], by: "derived", oldFace: "shown" })).toEqual(["outward"])
    expect(readSources({ stored: undefined, evidence: [], by: "derived", oldFace: "whole" })).toEqual([])
    expect(readSources({ stored: undefined, evidence: f.links, by: "derived", oldFace: "charged" })).toEqual(["counted", "charge"])
    // Stored sources win.
    expect(readSources({ stored: ["outward"], evidence: f.links, by: "derived", oldFace: "told" })).toEqual(["outward"])
  })
})
