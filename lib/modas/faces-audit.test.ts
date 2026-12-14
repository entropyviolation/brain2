import { describe, expect, it } from "vitest"
import { CLAIM_ATTR, CLAIM_TYPE_ID } from "@/lib/modas/claim-type"
import { claimFields, type ClaimItemLike, type ClaimProposal } from "@/lib/modas/claim"
import { auditFaces, auditLines, claimFamilies, computedFaces, evidenceFamily } from "@/lib/modas/faces-audit"
import { deriveSources } from "@/lib/modas/sources"

const base: ClaimProposal = {
  text: "Chose linen over wool",
  me: "material",
  kind: "likes",
  order: "counted",
  by: "derived",
  supportedBy: ["message:bim:a1"],
  seenLast: "2026-12-10",
}

/** An old row (before M1b): a stored face and no stored sources. */
function item(id: string, p: Partial<ClaimProposal>, face = "told"): ClaimItemLike {
  const f = claimFields({ ...base, ...p })
  delete f.attributes[CLAIM_ATTR.sources]
  return { id, title: id, type: CLAIM_TYPE_ID, attributes: { ...f.attributes, [CLAIM_ATTR.face]: face }, links: f.links }
}

/** A row written after M1b: stored sources, no face. */
function newItem(id: string, p: Partial<ClaimProposal>): ClaimItemLike {
  const f = claimFields({ ...base, ...p })
  return { id, title: id, type: CLAIM_TYPE_ID, attributes: f.attributes, links: f.links }
}

describe("faces audit (M1)", () => {
  it("names the family of each evidence address", () => {
    expect(evidenceFamily("message:bim:a1")).toBe("told")
    expect(evidenceFamily("message:2026-12-01:3")).toBe("text")
    expect(evidenceFamily("block:ps-calls-x")).toBe("text")
    expect(evidenceFamily("block:2026-12-02:x")).toBe("counted")
    expect(evidenceFamily("statement:s1")).toBe("spend")
    expect(evidenceFamily("place:p1")).toBe("place")
    expect(evidenceFamily("some-item-id")).toBe("item")
  })

  it("computes faces as filters: a claim can be told and lived", () => {
    const c = { evidence: claimFields({ ...base, supportedBy: ["message:bim:a1", "activity:a1"] }).links, sources: deriveSources({ addresses: ["message:bim:a1", "activity:a1"] }) }
    expect([...computedFaces(c, 0.6)].sort()).toEqual(["lived", "told"])
    const unsaid = { sources: deriveSources({ addresses: ["activity:a1"] }) }
    expect(computedFaces(unsaid, 0.8).has("unsaid")).toBe(true)
    expect(computedFaces(unsaid, 0.6).has("unsaid")).toBe(false)
    expect(claimFamilies(c).size).toBe(2)
  })

  it("counts claims per face, kind, by, family, and what would move", () => {
    const items = [
      item("c1", {}),
      item("c2", { supportedBy: ["message:2026-12-01:3"] }),
      item("c3", { supportedBy: ["activity:a1", "message:bim:a1"], by: "told" }, "whole"),
      newItem("c4", {}),
      { id: "other", title: "x", type: "task", attributes: {}, links: [] } as ClaimItemLike,
    ]
    const a = auditFaces(items, new Date(2026, 11, 14))
    expect(a.claims).toBe(4)
    expect(a.byFace.none).toBe(1) // a row written after M1b stores no face
    expect(a.byFace).toMatchObject({ told: 2, whole: 1 })
    expect(a.multiFamily).toBe(1)
    expect(a.wouldMove).toBe(2) // c2 told → lived, c3 whole → told+lived
    expect(a.whole).toHaveLength(1)
    expect(a.whole[0]!.text).toBeUndefined()
    expect(auditFaces(items, new Date(2026, 11, 14), { withText: true }).whole[0]!.text).toBe(base.text)
    const lines = auditLines(a)
    expect(lines[0]).toBe("claims 4")
    expect(lines.join("\n")).not.toContain(base.text)
  })

  it("an empty vault audits to zeros", () => {
    const a = auditFaces([], new Date())
    expect(a.claims).toBe(0)
    expect(auditLines(a)[0]).toBe("claims 0")
  })
})
