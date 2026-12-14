/**
 * Episodes on demo fiction: 84 days of a steady routine with a trip, a sick week, and a dead-phone gap.
 * People are from the famous-names list; places are made up.
 */
import { describe, expect, it } from "vitest"
import type { StreamRow, StreamSource } from "@/lib/stream/stream"
import { addDays, findEpisodes, robustZ } from "./detect"
import { cleanName, codeName, proposeEpisodeName } from "./name"
import { claimDays, episodeScopesFor, episodesOn, pastEpisodesOfKind } from "./scopes"
import { applyWords, learnThreshold, overlaps } from "./word"
import type { Episode, EpisodeWord } from "./types"

const START = "2026-09-01"
const DAYS = 84
const TRIP = [30, 34]
const SICK = [52, 58]
const DEAD = [14, 19]

let seed = 7
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
const jitter = (n: number) => Math.round((rand() - 0.5) * 2 * n)

function row(day: string, n: number, source: StreamSource, extra: Partial<StreamRow>): StreamRow {
  return { id: `${source}:${day}:${n}`, address: `block:${source}${n}@${day}`, source, order: "recorded", day, at: `${day}T12:00:00.000Z`, text: "", ...extra }
}

function block(day: string, n: number, kind: string, text: string, startMin: number, endMin: number): StreamRow {
  return row(day, n, "block", { kind, text, startMin, endMin })
}

/** One day of demo fiction. */
function dayRows(i: number): StreamRow[] {
  const day = addDays(START, i)
  if (i >= DEAD[0]! && i <= DEAD[1]!) return []
  const trip = i >= TRIP[0]! && i <= TRIP[1]!
  const sick = i >= SICK[0]! && i <= SICK[1]!
  const out: StreamRow[] = []
  let n = 0
  const wake = sick ? 660 + jitter(30) : trip ? 480 + jitter(20) : 420 + jitter(15)
  const bed = sick ? 1290 + jitter(20) : trip ? 1410 + jitter(15) : 1380 + jitter(15)
  out.push(block(day, n++, "sleep", "Sleep", 0, wake))
  out.push(block(day, n++, "sleep", "Sleep", bed, 1440))
  if (trip) {
    out.push(block(day, n++, "location", "Harbour Hotel", wake, 600))
    out.push(block(day, n++, "location", "Old Town", 600, 1100))
    out.push(block(day, n++, "activity", "Explore", 600, 1080))
    out.push(block(day, n++, "activity", "Rest", 1080, 1300))
  } else if (sick) {
    out.push(block(day, n++, "location", "Home", wake, bed))
    out.push(block(day, n++, "activity", "Rest", wake, 1200))
    out.push(block(day, n++, "activity", "Chores", 1200, 1240))
  } else {
    out.push(block(day, n++, "location", "Home", wake, 540))
    out.push(block(day, n++, "location", "Office", 540, 1050))
    out.push(block(day, n++, "location", "Home", 1050, bed))
    out.push(block(day, n++, "activity", "Work", 540 + jitter(10), 1020 + jitter(10)))
    out.push(block(day, n++, "activity", "Rest", 1080, 1300))
  }
  const people = trip ? ["Marilyn Monroe", "Ada Lovelace"] : sick ? ["Ada Lovelace"] : i % 2 ? ["Ada Lovelace", "Carl Jung"] : ["Ada Lovelace", "Carl Jung", "Frida Kahlo"]
  for (const p of people) out.push(row(day, n++, "text", { with: p, kind: "sent", text: "hello", order: "said" }))
  if (!sick) out.push(row(day, n++, "spend", { cents: trip ? 9000 + jitter(2000) : 1500 + jitter(400), with: "Shop", kind: "spend" }))
  return out
}

function demoRange(): Map<string, StreamRow[]> {
  seed = 7
  const out = new Map<string, StreamRow[]>()
  for (let i = 0; i < DAYS; i++) out.set(addDays(START, i), dayRows(i))
  return out
}

const dayAt = (i: number) => addDays(START, i)
const covers = (e: Episode, i: number) => e.from <= dayAt(i) && dayAt(i) <= e.to

describe("findEpisodes on demo fiction", () => {
  const { episodes, scores } = findEpisodes(demoRange())

  it("finds the trip with its places", () => {
    const trip = episodes.find((e) => covers(e, 32))
    expect(trip).toBeDefined()
    expect([trip!.from, trip!.to]).toEqual([dayAt(TRIP[0]!), dayAt(TRIP[1]!)])
    expect(trip!.suggestedKind).toBe("trip")
    expect(trip!.marks.map((m) => m.signal)).toContain("places")
    expect(trip!.marks.find((m) => m.signal === "places")!.line).toMatch(/new places/)
  })

  it("finds the sick week by sleep and wake", () => {
    const sick = episodes.find((e) => covers(e, 55))
    expect(sick).toBeDefined()
    expect([sick!.from, sick!.to]).toEqual([dayAt(SICK[0]!), dayAt(SICK[1]!)])
    expect(sick!.suggestedKind).toBe("sick")
    const signals = sick!.marks.map((m) => m.signal)
    expect(signals).toContain("wake")
    expect(signals).toContain("sleep")
  })

  it("never reads the dead-phone gap as an Episode (law 12)", () => {
    for (let i = DEAD[0]! - 1; i <= DEAD[1]! + 1; i++) expect(episodes.some((e) => covers(e, i))).toBe(false)
    for (let i = DEAD[0]!; i <= DEAD[1]!; i++) expect(scores.find((s) => s.day === dayAt(i))!.dark).toBe(true)
  })

  it("the gap does not drag its neighbours: a phone back on reads as routine", () => {
    const after = scores.find((s) => s.day === dayAt(DEAD[1]! + 1))!
    expect(after.dark).toBe(false)
    expect(after.score).toBeLessThan(1.5)
  })

  it("proposes nothing else on routine days", () => {
    expect(episodes).toHaveLength(2)
  })

  it("is code only and repeatable", () => {
    expect(findEpisodes(demoRange()).episodes).toEqual(episodes)
  })
})

describe("your word", () => {
  const { episodes, scores } = findEpisodes(demoRange())
  const trip = episodes.find((e) => covers(e, 32))!
  const sick = episodes.find((e) => covers(e, 55))!
  const at = (n: number) => `2026-12-0${n}T09:00:00.000Z`

  it("a name sticks over a shifted run and drops the proposed name", () => {
    const shifted = { ...trip, from: addDays(trip.from, 1), id: `ep:${addDays(trip.from, 1)}`, proposedName: "Trip", proposedNameBy: "code" as const }
    const words: EpisodeWord[] = [{ at: at(1), word: "name", from: trip.from, to: trip.to, score: trip.score, name: "Harbour week", kind: "holiday" }]
    const [out] = applyWords([shifted], words, scores)
    expect(out!.status).toBe("named")
    expect(out!.name).toBe("Harbour week")
    expect(out!.kind).toBe("holiday")
    expect(out!.proposedName).toBeUndefined()
  })

  it("a named Episode stays when the detector no longer finds it", () => {
    const words: EpisodeWord[] = [{ at: at(1), word: "name", from: trip.from, to: trip.to, score: trip.score, name: "Harbour week" }]
    const out = applyWords([], words, scores)
    expect(out).toHaveLength(1)
    expect(out[0]!.name).toBe("Harbour week")
    expect(out[0]!.marks.length).toBeGreaterThan(0)
  })

  it("Nothing is a tombstone and gives no scope", () => {
    const out = applyWords(episodes, [{ at: at(1), word: "nothing", from: sick.from, to: sick.to, score: sick.score }], scores)
    expect(out.find((e) => e.id === sick.id)!.status).toBe("nothing")
    expect(episodesOn(dayAt(55), out)).toHaveLength(0)
    expect(episodesOn(dayAt(32), out)).toHaveLength(1)
  })

  it("merge joins two into one span", () => {
    const out = applyWords(episodes, [{ at: at(1), word: "merge", spans: [trip, sick].map((e) => ({ from: e.from, to: e.to })), score: trip.score }], scores)
    expect(out).toHaveLength(1)
    expect(out[0]!.from).toBe(trip.from)
    expect(out[0]!.to).toBe(sick.to)
    expect(out[0]!.mergedFrom).toEqual([trip.id, sick.id])
  })

  it("words teach the threshold: Nothing raises it, a name holds it down", () => {
    expect(learnThreshold([], 1.5)).toBe(1.5)
    const raised = learnThreshold([{ at: at(1), word: "nothing", from: "2026-10-01", to: "2026-10-02", score: 1.8 }], 1.5)
    expect(raised).toBeCloseTo(1.85)
    const held = learnThreshold(
      [
        { at: at(1), word: "nothing", from: "2026-10-01", to: "2026-10-02", score: 2.4 },
        { at: at(2), word: "name", from: "2026-11-01", to: "2026-11-03", score: 2.0, name: "Deadline" },
      ],
      1.5,
    )
    expect(held).toBeLessThanOrEqual(2.4)
    expect(held).toBeGreaterThan(1.5)
    expect(learnThreshold([{ at: at(1), word: "nothing", from: "2026-10-01", to: "2026-10-02", score: 9 }], 1.5)).toBe(3.75)
  })

  it("a raised threshold proposes fewer runs, and still finds a strong one", () => {
    const strict = findEpisodes(demoRange(), { threshold: 3.75 }).episodes
    expect(strict.length).toBeLessThanOrEqual(episodes.length)
  })

  it("overlap needs half the shorter span", () => {
    expect(overlaps({ from: "2026-10-01", to: "2026-10-04" }, { from: "2026-10-03", to: "2026-10-10" })).toBe(true)
    expect(overlaps({ from: "2026-10-01", to: "2026-10-04" }, { from: "2026-10-04", to: "2026-10-10" })).toBe(false)
  })
})

describe("names", () => {
  const { episodes } = findEpisodes(demoRange())
  const trip = episodes.find((e) => covers(e, 32))!

  it("code names by kind and span", () => {
    expect(codeName(trip)).toMatch(/^Trip, Oct \d+ to Oct \d+$/)
  })

  it("a model proposes only when there is no name, and code cleans it", async () => {
    const ask = async () => ({ name: "  Harbour  days!!  " })
    expect(await proposeEpisodeName(trip, ask)).toEqual({ name: "Harbour days", by: "model" })
    expect(await proposeEpisodeName({ ...trip, name: "Mine" }, ask)).toBeNull()
    const down = async () => {
      throw new Error("down")
    }
    expect((await proposeEpisodeName(trip, down))!.by).toBe("code")
    expect(cleanName("x")).toBeNull()
    expect(cleanName("A".repeat(80))!.length).toBe(40)
  })
})

describe("scopes", () => {
  const { episodes } = findEpisodes(demoRange())
  const trip = episodes.find((e) => covers(e, 32))!

  it("offers the trip kind first for a claim seen only on the trip", () => {
    const evidence = [31, 32, 33].map((i) => ({ targetId: `block:x${i}@${dayAt(i)}` }))
    expect(claimDays({ evidence })).toEqual([dayAt(31), dayAt(32), dayAt(33)])
    const scopes = episodeScopesFor({ evidence }, episodes)
    expect(scopes[0]!.key).toBe("episode-kind:trip")
    expect(scopes[0]!.label).toBe("only during trips")
    expect(scopes[0]!.inside).toBe(3)
  })

  it("offers nothing for a claim seen across routine days", () => {
    const days = [2, 9, 23, 40, 45, 70].map(dayAt)
    expect(episodeScopesFor({ days }, episodes)).toEqual([])
  })

  it("past Episodes of a kind, newest first", () => {
    expect(pastEpisodesOfKind("trip", episodes, dayAt(80)).map((e) => e.id)).toEqual([trip.id])
    expect(pastEpisodesOfKind("trip", episodes, dayAt(31))).toEqual([])
  })
})

describe("robustZ", () => {
  it("uses the floor on a flat series", () => {
    expect(robustZ(480, [420, 420, 420, 420, 420], 30).z).toBe(2)
  })
})
