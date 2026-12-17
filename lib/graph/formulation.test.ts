import { describe, expect, it } from "vitest"
import { explainBeliefStrength } from "@/lib/belief-strength"
import { makeLink, setLinkStance } from "@/lib/links"
import { RELATIONS } from "@/lib/links"
import {
  edgeAddress,
  endSentence,
  findEdge,
  FORMULATION_TYPE_ID,
  getFormulationTypeDefinition,
  isEdgeAddress,
  linkHolds,
  mergeFormulations,
  parseEdgeAddress,
  readFormulation,
  sentenceHolds,
  withFormulationType,
} from "@/lib/graph/formulation"
import { sameSource, sourceAddress, whatReadsSource } from "@/lib/graph/source-node"
import { sourceRecord, strengthSheetLines } from "@/lib/graph/strength-sheet"
import { friendOrder, replyOrder, replyOrderLabel } from "@/lib/graph/reply-order"
import {
  askOnce,
  blastRadius,
  finishParentOffer,
  nearDuplicate,
  opensIfFinished,
  parkTomorrowOffer,
  pensInBoth,
  plannedMinutesOn,
} from "@/lib/graph/offers"
import { extractFromLine } from "@/lib/graph/extract/vault-extract"
import type { ItemRecord } from "@/lib/types"

const today = "2026-12-16"

describe("formulation", () => {
  it("is a dated sentence with a role, and seeding it twice keeps the same list", () => {
    const def = getFormulationTypeDefinition()
    expect(def.id).toBe(FORMULATION_TYPE_ID)
    expect(def.attributes?.map((a) => a.id)).toContain("statement")
    const once = withFormulationType([])
    expect(withFormulationType(once)).toBe(once)
    const read = readFormulation({
      id: "f1",
      type: FORMULATION_TYPE_ID,
      attributes: { statement: "Painted after 9 on 6 of 8 Tuesdays.", formulationRole: "inference", stated: "2026-12-01" },
    })
    expect(read).toMatchObject({ role: "inference", author: "", stated: "2026-12-01" })
  })

  it("addresses one edge, and does not treat a file resource as an edge", () => {
    const link = makeLink("supported-by", "s1")
    expect(edgeAddress(link.id)).toBe(`link:${link.id}`)
    expect(parseEdgeAddress(`link:${link.id}`)).toBe(link.id)
    expect(isEdgeAddress("link:link_12_ab")).toBe(false)
    const found = findEdge([{ id: "f", links: [link] }], edgeAddress(link.id))
    expect(found).toEqual({ itemId: "f", link })
  })

  it("ends a sentence and keeps the dates", () => {
    const item = {
      id: "f",
      type: FORMULATION_TYPE_ID,
      attributes: { statement: "Linen over wool, 7 of 9.", stated: "2026-09-01" },
      links: [makeLink("supported-by", "block:a")],
    }
    const ended = endSentence(item, today)
    expect(ended.attributes?.statement).toBe("Linen over wool, 7 of 9.")
    expect(ended.attributes?.stated).toBe("2026-09-01")
    expect(ended.links).toHaveLength(1)
    expect(sentenceHolds(ended, today)).toBe(false)
    expect(sentenceHolds(ended, "2026-12-15")).toBe(true)
    expect(linkHolds({ until: today }, today)).toBe(false)
    expect(linkHolds({}, today)).toBe(true)
  })

  it("merges evidence onto the survivor and leaves the retired wording", () => {
    const survivor = { id: "a", type: FORMULATION_TYPE_ID, attributes: { statement: "The shorter one." }, links: [] }
    const retired = {
      id: "b",
      type: FORMULATION_TYPE_ID,
      title: "The longer wording",
      attributes: { statement: "The longer wording from March." },
      links: [setLinkStance(makeLink("supported-by", "source:s1"), "strong-support")],
    }
    const merged = mergeFormulations(survivor, retired, today)
    expect("error" in merged).toBe(false)
    if ("error" in merged) return
    expect(merged.survivor.links?.map((l) => l.targetId).sort()).toEqual(["b", "source:s1"])
    expect(merged.retired.attributes?.statement).toBe("The longer wording from March.")
    expect(merged.retired.attributes?.until).toBe(today)
    expect(mergeFormulations(survivor, survivor, today)).toEqual({ error: "A formulation cannot merge with itself." })
  })

  it("gives a link, a PDF, a message, and a block one address, and lists who still reads it", () => {
    expect(sourceAddress({ url: "HTTPS://Example.com/a/" })).toBe("url:https://example.com/a")
    expect(sourceAddress({ messageId: "m1" })).toBe("message:m1")
    expect(sourceAddress({ blockId: "block:b1" })).toBe("block:b1")
    expect(sameSource("source:pdf1", "pdf1")).toBe(true)
    const readers = whatReadsSource(
      [
        { id: "f", type: FORMULATION_TYPE_ID, title: "Holds", attributes: { stated: "2026-11-02" }, links: [makeLink("supported-by", "source:pdf1")] },
        { id: "g", title: "Other", links: [makeLink("related", "nope")] },
      ],
      "pdf1",
    )
    expect(readers).toEqual([{ id: "f", title: "Holds", how: "supported-by", last: "2026-11-02" }])
  })

  it("opens strength as addresses and keep/undo dates, with no trust score", () => {
    const link = setLinkStance({ ...makeLink("supported-by", "s1"), until: "2026-12-01" }, "strong-support")
    const live = setLinkStance(makeLink("supported-by", "block:day"), "weak-support")
    const explained = explainBeliefStrength({ links: [link, live] }, [], [link, live], { asOf: today })
    expect(explained.terms.find((t) => t.targetId === "s1")?.skipReason).toBe("ended")
    expect(explained.contributingLinks).toBe(1)
    const record = sourceRecord(
      [
        { id: "kept", title: "Kept", attributes: { stated: "2026-10-01" }, links: [makeLink("supported-by", "s1")] },
        { id: "old", title: "Old", attributes: { until: "2026-12-01", stated: "2026-09-01" }, links: [makeLink("supported-by", "s1")] },
      ],
      "s1",
      today,
    )
    expect(record.kept).toHaveLength(1)
    expect(record.undone.map((row) => row.date)).toEqual(["2026-12-01"])
    const lines = strengthSheetLines(explained, [record])
    expect(lines.join("\n")).toContain("No trust score")
    expect(lines.join("\n")).not.toMatch(/trust 0\./)
    expect(lines.some((line) => line.startsWith("Kept 1"))).toBe(true)
  })
})

describe("counted, your line, or guessed", () => {
  it("marks a reply and the friend", () => {
    expect(replyOrder({ who: "bim", evidence: ["row 1"] })).toBe("counted")
    expect(replyOrderLabel("counted")).toBe("counted")
    expect(replyOrder({ who: "bim", general: true, evidence: ["x"] })).toBe("guessed")
    expect(replyOrder({ who: "bim", facts: { lane: "capture" } })).toBe("said")
    expect(replyOrderLabel("said")).toBe("your line")
    expect(replyOrder({ who: "bim", route: "ASK · q3" })).toBe("guessed")
    expect(friendOrder({ taskId: "t1", line: "Finish the glaze." })).toBe("said")
    expect(friendOrder({ taskId: null, kind: "reunion", line: "Hello again" })).toBe("guessed")
    expect(friendOrder({ taskId: null, line: "Writing landed on 6 of 8 Tuesdays." })).toBe("counted")
  })
})

describe("offers", () => {
  const item = (id: string, title: string, extra: Record<string, unknown> = {}) => ({ id, title, ...extra })

  it("offers a near title and asks one hole once", () => {
    expect(nearDuplicate("Ada notes", [item("a", "Ada's notes")])?.id).toBe("a")
    expect(nearDuplicate("Kiln", [item("a", "Kiln log")])).toBeNull()
    const first = askOnce({ id: "n", type: "task" }, [], new Set())
    expect(first?.question).toBe("Who is this for?")
    const again = askOnce({ id: "n2", type: "task" }, [{ id: "n", type: "task", attributes: { askedGaps: ["task:person"] } }], new Set())
    expect(again?.hole).not.toBe("person")
  })

  it("parks a full day, counts pens in both, and says what finishing opens", () => {
    expect(parkTomorrowOffer(200, [40, 50, 60, 70])).toMatch(/Park the next line/)
    expect(parkTomorrowOffer(30, [40, 50, 60, 70])).toBeNull()
    const day = new Date(2026, 11, 16)
    expect(plannedMinutesOn([{ id: "t", scheduledDate: day, estimatedDuration: 25, stage: "inbox" }], day)).toBe(0)
    expect(pensInBoth([{ id: "t", scheduledDate: day, penLinks: [{ penId: "p" }] }], [{ date: "2026-12-16", penId: "p" }], day, "2026-12-16")).toBe(1)
    const parent = { id: "p", title: "Glaze", isSummary: true, definitionOfDone: "One tile photographed." }
    expect(finishParentOffer(parent, [{ id: "c", parentTaskId: "p", completed: true }])).toMatch(/Done means/)
    expect(opensIfFinished("a", [
      { id: "a", title: "A" },
      { id: "b", title: "B", dependencies: ["a"] },
      { id: "c", title: "C", dependencies: ["a", "b"] },
    ]).map((row) => row.id)).toEqual(["b"])
  })

  it("lists the blast radius before a write", () => {
    const hits = blastRadius(
      [
        { id: "a", title: "A" },
        { id: "b", title: "B" },
        { id: "f", title: "Claim", links: [{ relation: "supported-by", targetId: "a" }] },
      ],
      { sourceId: "a", relation: "blocks", targetId: "b" },
    )
    expect(hits.map((hit) => hit.id)).toEqual(["a", "b", "f"])
  })
})

describe("extract a line", () => {
  it("proposes a relation written in a line, and drops a line that is not an item", () => {
    const ada = { id: "ada", title: "Ada Lovelace", links: [] } as ItemRecord
    const book = { id: "book", title: "Emma", links: [] } as ItemRecord
    const rows = extractFromLine("Ada Lovelace blocks Emma", [ada, book], RELATIONS, new Date("2026-12-16"))
    expect(rows.some((row) => row.relation === "blocks" && row.sourceId === "ada" && row.targetId === "book")).toBe(true)
    expect(rows.every((row) => row.sourceId !== "__line__")).toBe(true)
  })
})
