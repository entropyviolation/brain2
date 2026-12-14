/**
 * Charge (S7): indicators, baseline, ranking, wording, claims, and your word. Demo fiction only.
 */
import { describe, expect, it } from "vitest"
import { CLAIM_ATTR, CLAIM_TYPE_ID } from "@/lib/modas/claim-type"
import { checkClaim, claimFields, proposalSources, type ClaimItemLike } from "@/lib/modas/claim"
import type { OpenLoop } from "@/lib/open-loops/loops"
import type { StreamChatLine, StreamRow } from "@/lib/stream/stream"
import { CHARGE_ATTR, chargePlan, chargeProposal, whyProposal, whysByThread } from "./claims"
import { countIndicators, INDICATORS, sleepByDay, strongAffect, threadsOf, touchesThread, type ChargeInput, type Counts } from "./indicators"
import { baselineOf, chargeBoard, chargeIn, explainCharge, MIN_BASELINE } from "./score"
import { chargeSentence, INTERPRETIVE_WORDS, interpretiveWords, shortDay } from "./wording"

let n = 0
const said = (day: string, text: string, hour = 10): StreamRow => ({ id: `c${++n}`, address: `message:bim:c${n}`, source: "chat", order: "said", day, at: `${day}T${String(hour).padStart(2, "0")}:00:00`, text })
const edit = (day: string, itemId: string, text = "Due date — Dec 1 → Dec 8", machine = false): StreamRow => ({
  id: `activity:a${++n}`,
  address: `activity:a${n}`,
  source: "activity",
  order: "recorded",
  day,
  at: `${day}T12:00:00`,
  text,
  kind: "edited",
  itemIds: [itemId],
  ...(machine ? { machine: true as const } : {}),
})
const sleepRow = (day: string, startMin: number, endMin: number): StreamRow => ({ id: `s${++n}`, address: `block:s${n}@${day}`, source: "block", order: "observed", day, at: `${day}T00:00:00`, startMin, endMin, text: "Sleep", kind: "sleep" })
const bim = (at: string, text: string): StreamChatLine => ({ id: `b${++n}`, at, who: "bim", text })
const you = (at: string, text: string): StreamChatLine => ({ id: `y${++n}`, at, who: "you", text })

const ITEMS = [
  { id: "t-passport", title: "Renew the passport" },
  { id: "t-dentist", title: "Book dentist visit" },
  { id: "t-bike", title: "Fix bike chain" },
  { id: "t-ferns", title: "Water the ferns" },
  { id: "t-library", title: "Return library books" },
  { id: "t-done", title: "Mail the parcel", completed: true },
]

/** One demo life: the passport keeps coming back; the rest come and go. */
function demo(): ChargeInput {
  const rows: StreamRow[] = [
    said("2026-11-02", "need to renew the passport this week"),
    edit("2026-11-02", "t-passport"),
    said("2026-11-09", "I really need to renew the passport"),
    edit("2026-11-09", "t-passport"),
    said("2026-11-16", "gotta renew the PASSPORT before the trip!!"),
    edit("2026-11-16", "t-passport"),
    edit("2026-11-23", "t-passport"),
    edit("2026-11-30", "t-passport"),
    edit("2026-12-07", "t-passport", "Worked on 20 min"),
    edit("2026-12-01", "t-passport", "Reasoned title", true),
    edit("2026-11-05", "t-dentist"),
    edit("2026-11-20", "t-bike"),
    edit("2026-11-21", "t-bike"),
    edit("2026-11-25", "t-ferns"),
    edit("2026-12-02", "t-library"),
    edit("2026-12-03", "t-done"),
  ]
  const chat: StreamChatLine[] = [
    bim("2026-11-10T09:00:00", "Did you renew the passport yet?"),
    you("2026-11-10T09:05:00", "what's for dinner tonight"),
    bim("2026-11-24T09:00:00", "Want a reminder to renew the passport?"),
    bim("2026-11-25T09:00:00", "How is the bike chain?"),
    you("2026-11-25T09:02:00", "yes fixed"),
  ]
  return { rows, chat, items: ITEMS, people: [{ id: "p-ada", name: "Ada Lovelace" }] }
}

describe("threads and matching", () => {
  it("makes Threads of loops, people, and open to-dos that came up", () => {
    const loop = { key: "intend|call ada", what: "call Ada", with: "Ada Lovelace", status: "open", days: 3, mentions: [{ address: "message:bim:x1", at: "2026-11-01T10:00:00", day: "2026-11-01", said: "call Ada" }] } as unknown as OpenLoop
    const threads = threadsOf({ ...demo(), loops: [loop] })
    const keys = threads.map((t) => t.key)
    expect(keys).toContain("loop:intend|call ada")
    expect(keys).toContain("person:p-ada")
    expect(keys).toContain("item:t-passport")
    // Done and untouched items are not Threads.
    expect(keys).not.toContain("item:t-done")
    expect(threads.find((t) => t.kind === "loop")!.renewals).toBe(2)
  })

  it("matches a person by full or first name, and words by overlap", () => {
    const ada = touchesThread({ kind: "person", title: "Ada Lovelace" })
    expect(ada("lunch with Ada")).toBe(true)
    expect(ada("canada trip")).toBe(false)
    const passport = touchesThread({ kind: "item", title: "Renew the passport" })
    expect(passport("renewing my passport tomorrow")).toBe(true)
    expect(passport("passport photo")).toBe(false)
  })

  it("reads strong affect from caps and !!", () => {
    expect(strongAffect("do it RIGHT now")).toBe(true)
    expect(strongAffect("finally!!")).toBe(true)
    expect(strongAffect("an OK day")).toBe(false)
  })
})

describe("indicators", () => {
  it("counts each indicator from the Stream, skipping machine rows and sittings", () => {
    const counted = countIndicators(demo())
    const passport = counted.find((t) => t.thread.key === "item:t-passport")!
    expect(passport.counts).toEqual({ left: 6, skipped: 2, repeats: 2, slips: 5, carry: 0, affect: 1 })
    expect(passport.seenFirst).toBe("2026-11-02")
    expect(passport.evidence).not.toContain(expect.stringContaining("Reasoned"))
    const bike = counted.find((t) => t.thread.key === "item:t-bike")!
    // Answered on topic: not a skip.
    expect(bike.counts.skipped).toBe(0)
  })

  it("counts carry-over from low ratings and short nights after the topic, only on nights with sleep rows", () => {
    const rows = [
      said("2026-11-02", "need to renew the passport"),
      sleepRow("2026-11-01", 0, 480),
      sleepRow("2026-11-03", 0, 300),
      sleepRow("2026-11-04", 0, 480),
      sleepRow("2026-11-05", 0, 480),
      said("2026-11-10", "renew the passport soon"),
    ]
    const feelings = [{ at: "2026-11-10T15:00:00", resistance: 4 }]
    // Nov 2: the next night ran 300 min against a usual 480. Nov 10: a resistance 4 rating that afternoon.
    const asLoop = { key: "intend|renew passport", what: "renew the passport", status: "open", days: 2, mentions: [] } as unknown as OpenLoop
    const loopRow = countIndicators({ rows, loops: [asLoop], feelings })[0]!
    expect(loopRow.counts.carry).toBe(2)
    expect(sleepByDay(rows).get("2026-11-03")).toBe(300)
  })
})

describe("baseline", () => {
  it("charges the Thread that stands out from this person's own Threads", () => {
    const board = chargeBoard(demo())
    expect(board.baseline.threads).toBeGreaterThanOrEqual(MIN_BASELINE)
    const passport = board.rows.find((r) => r.thread.key === "item:t-passport")!
    expect(passport.charged).toBe(true)
    expect(passport.above).toEqual(expect.arrayContaining(["left", "skipped", "slips"]))
    expect(board.rows.filter((r) => r.charged).map((r) => r.thread.key)).toEqual(["item:t-passport"])
  })

  it("does not charge the same counts when this person's baseline is that high", () => {
    const input = demo()
    // Another person: every to-do comes and goes the way the passport does.
    const busy: StreamRow[] = [...input.rows]
    const busyChat: StreamChatLine[] = [...input.chat!]
    for (const item of ITEMS.slice(1, 5)) {
      const words = item.title.toLowerCase()
      for (const [i, day] of ["2026-11-03", "2026-11-10", "2026-11-17"].entries()) busy.push(said(day, i === 2 ? `need to ${words}!!` : `need to ${words}`))
      for (const day of ["2026-11-24", "2026-12-01", "2026-12-04", "2026-12-08", "2026-12-09"]) busy.push(edit(day, item.id))
      busyChat.push(bim("2026-12-10T09:00:00", `Did you ${words} yet?`), bim("2026-12-11T09:00:00", `Did you ${words} yet?`))
    }
    const board = chargeBoard({ ...input, rows: busy, chat: busyChat })
    const passport = board.rows.find((r) => r.thread.key === "item:t-passport")!
    expect(passport.charged).toBe(false)
    expect(chargeIn(board, "item:t-passport")).toBeLessThan(chargeIn(chargeBoard(input), "item:t-passport"))
  })

  it("charges nothing with fewer than the baseline's Threads in play", () => {
    const input = demo()
    const board = chargeBoard({ ...input, rows: input.rows.filter((r) => r.itemIds?.[0] === "t-passport" || r.source === "chat"), items: [ITEMS[0]!], people: [] })
    expect(board.baseline.threads).toBeLessThan(MIN_BASELINE)
    expect(board.rows.some((r) => r.charged)).toBe(false)
  })

  it("uses the median and the upper spread, at least 1", () => {
    const base = baselineOf(countIndicators(demo()))
    for (const k of INDICATORS) expect(base.spread[k]).toBeGreaterThanOrEqual(1)
    expect(base.median.skipped).toBe(0)
  })
})

describe("explainCharge (M0, the math sheet)", () => {
  it("shows every indicator's count, median, spread and term, and agrees with the board", () => {
    const board = chargeBoard(demo())
    for (const row of board.rows) {
      const e = explainCharge(row, board.baseline)
      expect(e.charge).toBe(row.charge)
      expect(e.charged).toBe(row.charged)
      expect(e.above).toEqual(row.above)
      expect(e.terms.map((t) => t.indicator)).toEqual([...INDICATORS])
      expect(e.rawCharge).toBeCloseTo(e.terms.reduce((s, t) => s + t.term, 0))
      for (const t of e.terms) if (t.above) expect(t.term).toBeCloseTo((t.count - t.median) / t.spread)
    }
    const passport = explainCharge(board.rows.find((r) => r.thread.key === "item:t-passport")!, board.baseline)
    expect(passport.gates).toEqual({ baseline: true, charge: true, indicators: true })
  })
})

describe("ranking", () => {
  it("ranks most charged first, stable on ties, and answers 0 for unknown Threads", () => {
    const board = chargeBoard(demo())
    expect(board.rows[0]!.thread.key).toBe("item:t-passport")
    expect(board.rows.map((r) => r.rank)).toEqual(board.rows.map((_, i) => i + 1))
    for (let i = 1; i < board.rows.length; i++) expect(board.rows[i - 1]!.charge).toBeGreaterThanOrEqual(board.rows[i]!.charge)
    expect(chargeIn(board, "item:nothing")).toBe(0)
    expect(chargeIn(board, "item:t-passport")).toBeGreaterThan(chargeIn(board, "item:t-bike"))
  })
})

describe("wording", () => {
  it("says only what was counted", () => {
    const counts: Counts = { left: 14, skipped: 3, repeats: 0, slips: 0, carry: 0, affect: 0 }
    expect(chargeSentence(counts, "2026-11-02")).toBe("Came up on 14 days since Nov 2, done 0; skipped 3 questions about it.")
    expect(chargeSentence({ left: 0, skipped: 1, repeats: 2, slips: 1, carry: 1, affect: 2 })).toBe(
      "Skipped 1 question about it; said the same plan on 3 days; edited 1 time; followed within a day by a low rating or a short night 1 time; said in caps, with !!, or logged in Overcome 2 times.",
    )
    expect(chargeSentence({ left: 0, skipped: 0, repeats: 0, slips: 0, carry: 0, affect: 0 })).toBe("")
    expect(shortDay("2026-12-13")).toBe("Dec 13")
  })

  it("never uses an interpretive word, for any mix of counts", () => {
    for (let mask = 0; mask < 64; mask++) {
      for (const size of [1, 2, 14]) {
        const counts = Object.fromEntries(INDICATORS.map((k, i) => [k, mask & (1 << i) ? size : 0])) as Counts
        const text = chargeSentence(counts, "2026-11-02")
        expect(interpretiveWords(text), text).toEqual([])
      }
    }
    for (const row of chargeBoard(demo()).rows) {
      const p = chargeProposal(row)
      if (p) expect(interpretiveWords(p.text), p.text).toEqual([])
    }
  })

  it("catches interpretive words", () => {
    expect(interpretiveWords("Avoids it because of fear")).toEqual(["avoid", "because", "fear"])
    expect(interpretiveWords("Came up on 3 days; it clearly MATTERS to you")).toEqual(["matter"])
    expect(interpretiveWords("Probably anxiety about the trip")).toEqual(["anxi"])
    expect(INTERPRETIVE_WORDS).toContain("why")
  })
})

describe("claims", () => {
  const item = (id: string, attrs: Record<string, unknown>, status?: string): ClaimItemLike => {
    const row = chargeBoard(demo()).rows[0]!
    const f = claimFields(chargeProposal(row)!)
    if (status) f.attributes[CLAIM_ATTR.status] = status
    return { id, title: "x", type: CLAIM_TYPE_ID, attributes: { ...f.attributes, ...attrs } as ClaimItemLike["attributes"], links: f.links }
  }

  it("proposes a counted claim on the charged face that passes the claim check", () => {
    const row = chargeBoard(demo()).rows[0]!
    const p = chargeProposal(row)!
    expect(p.sources).toEqual(["charge"])
    expect(p.order).toBe("counted")
    expect(p.by).toBe("derived")
    expect(p.title).toBe("Charged: Renew the passport")
    expect(p.text).toMatch(/^Came up on 6 days since Nov 2, done 0; skipped 2 questions about it/)
    expect(checkClaim(p)).toEqual([])
  })

  it("plans new, same, update, and tombstone by Thread key", () => {
    const board = chargeBoard(demo())
    expect(chargePlan([], board.rows).map((s) => s.kind)).toEqual(["new"])
    const key = "item:t-passport"
    expect(chargePlan([item("c1", { [CHARGE_ATTR.thread]: key })], board.rows)[0]!.kind).toBe("same")
    expect(chargePlan([item("c1", { [CHARGE_ATTR.thread]: key }, "rejected")], board.rows)[0]!.kind).toBe("tombstone")
    const stale = item("c1", { [CHARGE_ATTR.thread]: key, [CLAIM_ATTR.text]: "Came up on 2 days since Nov 2, done 0." })
    const step = chargePlan([stale], board.rows)[0]!
    expect(step.kind).toBe("update")
    if (step.kind === "update") expect(step.patch.attributes[CLAIM_ATTR.text]).toMatch(/^Came up on 6 days/)
  })

  it("keeps your why as a told claim in your words", () => {
    const row = chargeBoard(demo()).rows[0]!
    const p = whyProposal(row, "  the old photo is from before the move ", "claim-1", "2026-12-13")!
    expect(proposalSources(p)).toContain("told")
    expect(p.order).toBe("said")
    expect(p.by).toBe("told")
    expect(p.text).toBe("the old photo is from before the move")
    expect(p.supportedBy[0]).toBe("claim-1")
    expect(checkClaim(p)).toEqual([])
    expect(whyProposal(row, "   ")).toBeNull()
    const f = claimFields(p)
    const whys = whysByThread([{ id: "w1", type: CLAIM_TYPE_ID, attributes: { ...f.attributes, [CHARGE_ATTR.thread]: row.thread.key, [CHARGE_ATTR.why]: true }, links: f.links }])
    expect(whys.get(row.thread.key)).toEqual(["the old photo is from before the move"])
  })
})
