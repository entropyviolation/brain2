import { beforeEach, describe, expect, it } from "vitest"
import { CLAIM_ATTR, CLAIM_TYPE_ID } from "@/lib/self-image/claim-type"
import { checkClaim, claimFields, type ClaimItemLike, type ClaimProposal } from "@/lib/self-image/claim"
import type { OpenLoop } from "@/lib/open-loops/loops"
import type { StreamRow } from "@/lib/stream/stream"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { trySelfAsk } from "@/lib/self-ask/run"
import { checkStory, codeStory, dayBeats, leftOutLine, narrateDay, periodStory } from "./narrate"
import { checkSheetSentences, codeSentences, compileSheets, pickSheets, sheetContextText, sheetMatches, SHEET_MAX_CHARS } from "./sheet"
import { forgetSheetCache, nightDue, selfSheetContext } from "./run"
import { useRunningSelfStore } from "./store"
import { isMachineAddress, sheetAddress } from "./types"

// Demo fiction only: Ada Lovelace and Carl Jung, nobody's real life.
const NOW = new Date(2026, 11, 13, 4, 0)

function claim(id: string, p: Partial<ClaimProposal> & Pick<ClaimProposal, "text">, attrs: Record<string, string> = {}, status?: string): ClaimItemLike {
  const full: ClaimProposal = { me: "material", face: "told", kind: "likes", order: "said", by: "told", supportedBy: [`message:bim:${id}`], seenFirst: "2026-11-01", seenLast: "2026-12-10", ...p }
  const f = claimFields(full)
  Object.assign(f.attributes, attrs)
  if (status) f.attributes[CLAIM_ATTR.status] = status
  return { id, title: full.text, type: CLAIM_TYPE_ID, attributes: f.attributes, links: f.links }
}

const items: ClaimItemLike[] = [
  claim("c-linen", { text: "I love linen shirts" }),
  claim("c-wool", { text: "Chose linen over wool 7 of 9 times, Sep–Dec 2026", face: "lived", order: "counted", by: "derived", supportedBy: ["activity:a1", "block:b1"] }),
  claim("c-ada", { text: "Texted Ada Lovelace on 12 of the last 30 days", me: "social:Ada Lovelace", face: "lived", kind: "relation", order: "counted", by: "derived" }),
  claim("c-values", { text: "I value long walks before work", me: "spiritual", kind: "values" }),
  // Left out, each for its own reason:
  claim("c-closed", { text: "I want a wool coat", kind: "wants" }, { [CLAIM_ATTR.until]: "2026-12-01" }),
  claim("c-private", { text: "Drank coffee on 20 of 30 days", face: "lived", kind: "pattern", order: "counted", by: "derived" }, { [CLAIM_ATTR.tier]: "private" }),
  claim("c-unsaid", { text: "Skipped the studio on 9 of 10 planned days", me: "spiritual", face: "unsaid", kind: "pattern", order: "counted", by: "derived" }),
  claim("c-cards", { text: "I love playing cards late at night", me: "spiritual" }),
  claim("c-off", { text: "Stop tracking cards", me: "spiritual", kind: "values" }, { [CLAIM_ATTR.correction]: "off-limits", [CLAIM_ATTR.offTopic]: "cards" }),
  claim("c-gone", { text: "I hate rain" }, {}, "rejected"),
]

describe("self-sheet: code picks and orders", () => {
  it("makes one sheet per Me, strongest live claims, with closed, private, off-limits and unsaid left out", () => {
    const sheets = pickSheets(items, NOW, { offTopics: ["cards"] })
    expect(sheets.map((s) => s.me)).toEqual(["material", "social:Ada Lovelace", "spiritual"])
    const material = sheets[0]!
    expect(material.claims.map((c) => c.id)).toEqual(["c-linen", "c-wool"]) // told before lived
    expect(material.leftOut).toMatchObject({ closed: 1, private: 1 })
    const spiritual = sheets[2]!
    expect(spiritual.claims.map((c) => c.id)).toEqual(["c-values"])
    expect(spiritual.leftOut).toMatchObject({ unsaid: 1, offLimits: 1 })
    expect(sheets.flatMap((s) => s.claims.map((c) => c.id))).not.toContain("c-gone")
  })

  it("caps a Me and counts what it dropped", () => {
    const many = Array.from({ length: 20 }, (_, i) => claim(`m${i}`, { text: `I like demo thing number ${i}` }))
    const [s] = pickSheets(many, NOW, { max: 5 })
    expect(s!.claims).toHaveLength(5)
    expect(s!.leftOut.beyondCap).toBe(15)
  })

  it("the code fallback lists claims as sentences, each citing itself, and stays a few KB", () => {
    const [material] = pickSheets(items, NOW)
    const sents = codeSentences(material!)
    expect(sents.map((s) => s.text)).toEqual(["I love linen shirts.", "Chose linen over wool 7 of 9 times, Sep–Dec 2026."])
    expect(sents.map((s) => s.claimIds)).toEqual([["c-linen"], ["c-wool"]])
    expect(sents[0]!.order).toBe("said")
    const big = pickSheets(Array.from({ length: 12 }, (_, i) => claim(`b${i}`, { text: `${"Liked a long demo sentence about wool and linen and travel ".repeat(4)}${i}` })), NOW)[0]!
    expect(codeSentences(big).reduce((n, s) => n + s.text.length, 0)).toBeLessThanOrEqual(SHEET_MAX_CHARS)
  })
})

describe("self-sheet: the model phrases, code checks", () => {
  const material = pickSheets(items, NOW)[0]!

  it("keeps sentences that cite picked claims and drops the rest", () => {
    const kept = checkSheetSentences(
      {
        sentences: [
          { text: "You said you love linen shirts, and chose linen over wool 7 of 9 times", cites: ["c1", "[c2]"] },
          { text: "You enjoy fine fabrics", cites: [] }, // cites none
          { text: "You bought a hat", cites: ["c9"] }, // cites a claim code did not pick
          { text: "You are a linen person", cites: ["c2"] }, // the is of identity (law 3)
        ],
      },
      material,
    )
    expect(kept).toHaveLength(1)
    expect(kept[0]!.claimIds).toEqual(["c-linen", "c-wool"])
    expect(kept[0]!.order).toBe("counted")
  })

  it("calls once per changed Me, keeps an unchanged one, and falls back to code when the model gives nothing", async () => {
    const picked = pickSheets(items, NOW)
    let calls = 0
    const call = async () => {
      calls++
      return { sentences: [{ text: "You said it, and the record counts it", cites: ["c1"] }] }
    }
    const first = await compileSheets(picked, {}, "2026-12-12", NOW, { call, model: "demo" })
    expect(first.calls).toBe(3)
    expect(Object.values(first.sheets).every((s) => s.by === "model" && s.machine)).toBe(true)
    const again = await compileSheets(picked, first.sheets, "2026-12-13", NOW, { call, model: "demo" })
    expect(again.calls).toBe(0)
    expect(again.sheets.material!.day).toBe("2026-12-13")

    const empty = await compileSheets(picked, {}, "2026-12-12", NOW, { call: async () => ({ sentences: [{ text: "Nothing cited", cites: [] }] }) })
    expect(empty.sheets.material!.by).toBe("code")
    expect(empty.sheets.material!.sentences).toHaveLength(2)

    const off = await compileSheets(picked, {}, "2026-12-12", NOW, null)
    expect(off.calls).toBe(0)
    expect(off.sheets["social:Ada Lovelace"]!.sentences[0]!.text).toContain("Ada Lovelace")
  })
})

describe("machine flag (law 11)", () => {
  it("a claim may not cite a sheet or a narration", () => {
    expect(isMachineAddress(sheetAddress("material", "2026-12-12"))).toBe(true)
    expect(isMachineAddress("narration:2026-12-12")).toBe(true)
    expect(isMachineAddress("message:bim:1")).toBe(false)
    const p: ClaimProposal = { text: "Liked linen", me: "material", face: "lived", kind: "likes", order: "counted", by: "derived", supportedBy: ["sheet:material:2026-12-12", "activity:a1"] }
    expect(checkClaim({ ...p, text: "Liked linen 3 times" })).toContain("cites-machine")
  })
})

describe("selfSheetContext and the readers", () => {
  beforeEach(() => {
    useRunningSelfStore.setState({ sheets: {}, narrations: {}, lastNight: null, enabled: true })
    useTaskStore.setState({ tasks: items as unknown as Task[] })
    forgetSheetCache()
  })

  it("reads a code sheet from live claims before the first night, marked as a summary", () => {
    const text = selfSheetContext(undefined, { now: NOW })
    expect(text).toMatch(/^SELF-SHEET .*not evidence/)
    expect(text).toContain("Material: I love linen shirts.")
    expect(text).not.toContain("wool coat")
    expect(text).not.toContain("studio")
  })

  it("narrows to one Me or one person", () => {
    expect(sheetMatches("social:Ada Lovelace", "ada")).toBe(true)
    expect(sheetMatches("social:Ada Lovelace", "social")).toBe(true)
    expect(sheetMatches("material", "ada")).toBe(false)
    const ada = selfSheetContext("Ada Lovelace", { now: NOW })
    expect(ada).toContain("Social · Ada Lovelace")
    expect(ada).not.toContain("Material")
  })

  it("prefers the night's compiled sheets", async () => {
    const picked = pickSheets(items, NOW)
    const { sheets } = await compileSheets(picked, {}, "2026-12-12", NOW, { call: async () => ({ sentences: [{ text: "Phrased by the night model", cites: ["c1"] }] }) })
    useRunningSelfStore.setState({ sheets })
    expect(selfSheetContext("material", { now: NOW })).toContain("Phrased by the night model.")
    expect(sheetContextText(Object.values(sheets), { maxChars: 120 }).length).toBeLessThanOrEqual(121)
  })

  it("the Self-ask BIMBY reads the sheet first", () => {
    const reply = trySelfAsk("what am I like with Ada?", NOW)
    expect(reply?.route).toBe("SELF-ASK · self-sheet · Ada · code")
    expect(reply?.text).toContain("Texted Ada Lovelace on 12 of the last 30 days. (1 claim, counted)")
    expect(reply?.text).toContain("not evidence")
    expect(trySelfAsk("what does my self-sheet say?", NOW)?.text).toContain("Spiritual")
    useTaskStore.setState({ tasks: [] })
    forgetSheetCache()
    expect(trySelfAsk("describe me", NOW)?.text).toMatch(/^No self-sheet yet/)
  })
})

describe("nightly hook", () => {
  it("is due once a night after 3", () => {
    expect(nightDue(null, new Date(2026, 11, 13, 2, 0))).toBe(false)
    expect(nightDue(null, NOW)).toBe(true)
    expect(nightDue("2026-12-11", NOW)).toBe(true)
    expect(nightDue("2026-12-12", NOW)).toBe(false)
  })
})

// ── Narration ──────────────────────────────────────────────────────────────────────────────────────────────────

const DAY = "2026-12-12"
const at = (h: number, m = 0) => new Date(2026, 11, 12, h, m).toISOString()
const row = (id: string, p: Partial<StreamRow>): StreamRow => ({ id, address: `activity:${id}`, source: "activity", order: "recorded", day: DAY, at: at(9), text: id, ...p })

const rows: StreamRow[] = [
  row("said1", { source: "chat", order: "said", address: "message:bim:s1", at: at(8, 5), text: "I need to call Ada Lovelace about the book" }),
  row("made1", { source: "item", kind: "created", address: "item:t1", at: at(8, 10), text: "Buy linen thread" }),
  row("blk1", { source: "block", address: "block:k1", at: at(9), startMin: 540, endMin: 660, text: "Writing" }),
  row("txt1", { source: "text", order: "said", address: "message:text:x1", at: at(10, 0), text: "see you thursday", with: "Carl Jung" }),
  row("done1", { source: "item", kind: "done", address: "item:t1:done", at: at(14, 30), text: "Buy linen thread" }),
  row("spend1", { source: "spend", address: "spend:p1", at: at(15), text: "Thread shop", cents: 1250 }),
  row("edit1", { address: "activity:e1", at: at(15, 10), text: "edited a list" }),
  row("mach1", { address: "activity:m1", at: at(16), text: "a reader wrote a claim", machine: true }),
]

const loop = (p: Partial<OpenLoop>): OpenLoop =>
  ({ id: "l1", key: "k", kind: "intention", what: "call Ada Lovelace about the book", hedge: "need", soon: false, closeBy: {}, mentions: [{ address: "message:bim:s1", at: at(8, 5), day: DAY, said: "I need to call Ada Lovelace about the book" }], days: 1, status: "open", age: 1, quiet: 1, ...p }) as unknown as OpenLoop

describe("narration: beats from the Stream", () => {
  const beats = dayBeats(DAY, rows, [loop({})])

  it("tells meant, did, turned and open, every beat linked to its rows", () => {
    const parts = beats.map((b) => b.part)
    expect(parts).toEqual(expect.arrayContaining(["meant", "did", "turned", "open"]))
    for (const b of beats) expect(b.rows.length).toBeGreaterThan(0)
    expect(beats.find((b) => b.part === "meant")!.rows).toContain("message:bim:s1")
    expect(beats.find((b) => b.text.startsWith("The time went"))!.text).toContain("Writing 2 h")
    const turned = beats.find((b) => b.part === "turned")!
    expect(turned.text).toContain("10:00 to 14:30")
    expect(turned.rows).toEqual(["message:text:x1", "item:t1:done"])
    expect(beats.find((b) => b.part === "open")!.text).toContain("call Ada Lovelace")
  })

  it("never makes a beat of a machine row, and says what it left out", () => {
    expect(beats.flatMap((b) => b.rows)).not.toContain("activity:m1")
    const line = leftOutLine(DAY, rows, beats, [{ source: "calendar", day: DAY, rows: 0, usual: 3, state: "off" }])
    expect(line).toContain("1 edits")
    expect(line).toContain("1 machine row")
    expect(line).toContain("calendar events off")
  })

  it("the model tells the story; a sentence with no beat is dropped", () => {
    const kept = checkStory({ sentences: [{ text: "You meant to call Ada Lovelace", beats: ["b1"] }, { text: "It felt like a good day", beats: [] }] }, beats)
    expect(kept).toHaveLength(1)
    expect(kept[0]!.rows).toContain("message:bim:s1")
  })

  it("with the model off, the beats are the story", async () => {
    const n = await narrateDay(DAY, rows, NOW, { loops: [loop({})], model: null })
    expect(n.by).toBe("code")
    expect(n.machine).toBe(true)
    expect(n.sentences).toEqual(codeStory(n.beats))
    expect(n.leftOut).toMatch(/^Left out:/)
    const told = await narrateDay(DAY, rows, NOW, { loops: [loop({})], model: { call: async () => ({ sentences: [{ text: "You wrote down linen thread and bought it by 14:30", beats: ["b2", "b5"] }] }), model: "demo" } })
    expect(told.by).toBe("model")
    expect(told.sentences[0]!.rows.length).toBeGreaterThan(1)
  })

  it("a week is told from its days and names the days not told", async () => {
    const n = await narrateDay(DAY, rows, NOW, { loops: [loop({})] })
    const week = periodStory({ from: "2026-12-11", to: "2026-12-12", label: "demo" }, { [DAY]: n })
    expect(week.lines).toHaveLength(1)
    expect(week.lines[0]!.text).toContain("quiet stretch")
    expect(week.missing).toEqual(["2026-12-11"])
  })
})
