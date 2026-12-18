import { describe, expect, it, vi } from "vitest"
import { clusterAt, kmeans, meanSilhouette, pickK, project2 } from "./cluster"
import { memoryVecCache } from "./embed-cache"
import { nameProposer, tagProposer } from "./ask"
import { clusterTitle, proposeNames, twoWords } from "./names"
import { regroup, seeThoughts } from "./run"
import { bucketDays, dayBuckets, linesInWindow, saneLookback, spanFrom } from "./lines"
import { heldText, holdLines } from "./line-text"
import { countTags, keepTags, toggleLabel } from "./tags"
import { topicWords } from "./topics"
import type { ThoughtLine } from "./types"

const blob = (cx: number, cy: number, n: number): number[][] =>
  Array.from({ length: n }, (_, i) => [cx + (i - n / 2) * 0.02, cy + ((i % 3) - 1) * 0.02])

describe("thought see", () => {
  it("splits two blobs and lets silhouette keep that k", () => {
    const vs = [...blob(0, 0, 8), ...blob(10, 10, 8)]
    const assign = kmeans(vs, 2)
    expect(new Set(assign.slice(0, 8)).size).toBe(1)
    expect(new Set(assign.slice(8)).size).toBe(1)
    expect(assign[0]).not.toBe(assign[8])
    const picked = pickK(vs)
    expect(picked?.k).toBe(2)
    expect(picked!.silhouette).toBeGreaterThan(0.9)
    expect(picked!.silhouette).toBeGreaterThan(meanSilhouette(vs, kmeans(vs, 4)))
    expect(clusterAt(vs, 1)?.k).toBe(1)
    expect(clusterAt(vs, 6)?.k).toBe(6)
  })

  it("keeps a line of points on one PCA axis and a plane on both", () => {
    const line = project2([[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]])
    const spread = (xy: Array<[number, number]>, axis: 0 | 1) => {
      const v = xy.map((p) => p[axis])
      return Math.max(...v) - Math.min(...v)
    }
    expect(Math.min(spread(line, 0), spread(line, 1))).toBeLessThan(1e-6)
    expect(Math.max(spread(line, 0), spread(line, 1))).toBeGreaterThan(0.5)
    const plane = project2([[0, 0], [1, 0], [0, 1], [1, 1], [0.2, 0.8]])
    expect(spread(plane, 0)).toBeGreaterThan(0.2)
    expect(spread(plane, 1)).toBeGreaterThan(0.2)
  })

  it("counts only the eight tags", () => {
    expect(keepTags(["planning", "nope", "planning", "gratitude"])).toEqual(["planning", "gratitude"])
    expect(
      countTags([
        { tags: ["planning", "gratitude"] },
        { tags: ["planning", "not-a-tag"] },
        { tags: ["mind-reading"] },
      ]),
    ).toMatchObject({ planning: 2, gratitude: 1, "mind-reading": 1, curiosity: 0, "all-or-nothing": 0 })
  })

  it("caches by line id and does not call the network", async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal("fetch", fetchSpy)
    const calls: string[][] = []
    const cache = memoryVecCache()
    const lines = (text: string): ThoughtLine[] => [
      { id: "a", at: "2026-12-01T10:00:00", day: "2026-12-01", text },
      { id: "b", at: "2026-12-01T11:00:00", day: "2026-12-01", text: "far point" },
    ]
    const embedder = async (texts: string[]) => {
      calls.push(texts)
      return texts.map((t) => (t === "far point" ? [10, 10] : [0, 0]))
    }
    await seeThoughts({ night: "2026-12-16", lines: lines("near point"), embedder, cache })
    await seeThoughts({
      night: "2026-12-16",
      lines: lines("rewritten, same id"),
      embedder: async () => {
        throw new Error("should not embed a cached id")
      },
      cache,
      names: async () => {
        throw new Error("name model down")
      },
    })
    expect(calls).toEqual([["near point", "far point"]])
    expect(fetchSpy).not.toHaveBeenCalled()
    const missed = await seeThoughts({
      night: "2026-12-16",
      lines: [{ id: "c", at: "2026-12-02T10:00:00", day: "2026-12-02", text: "new" }],
      embedder: async () => {
        throw new Error("ollama absent")
      },
      cache,
    })
    expect(await cache.get("c")).toBeUndefined()
    expect(missed.snapshot.skipped).toBe("ollama absent")
    expect(missed.snapshot.points.every((p) => p.id !== "c")).toBe(true)
    vi.unstubAllGlobals()
  })

  it("lets a rename win and still clusters when the namer throws", async () => {
    expect(twoWords("quiet planning extra")).toBe("quiet planning")
    expect(twoWords("only")).toBeUndefined()
    expect(clusterTitle("worry spiral", "quiet planning", 0)).toBe("quiet planning")
    expect(await proposeNames([{ key: "m", samples: ["x"] }], async () => { throw new Error("down") })).toEqual({})
    const vs = [...blob(0, 0, 6), ...blob(8, 8, 6)]
    const lines: ThoughtLine[] = vs.map((_, i) => ({
      id: `l${i}`,
      at: `2026-12-01T${String(i).padStart(2, "0")}:00:00`,
      day: "2026-12-01",
      text: i < 6 ? `near ${i}` : `far ${i}`,
    }))
    const seen = await seeThoughts({
      night: "2026-12-16",
      lines,
      cache: memoryVecCache(),
      embedder: async (texts) => texts.map((t) => (t.startsWith("near") ? [0, 0.01] : [8, 8])),
      names: async () => { throw new Error("down") },
    })
    expect(seen.snapshot.k).toBe(2)
    expect(seen.snapshot.clusters.every((c) => !c.proposed)).toBe(true)
    expect(seen.snapshot.points).toHaveLength(12)
    const cache = memoryVecCache()
    const linesAt = (n: number): ThoughtLine[] =>
      Array.from({ length: n }, (_, i) => ({ id: `n${i}`, at: "2026-12-01T10:00:00", day: "2026-12-01", text: `line ${i}` }))
    const dozen = linesAt(12)
    const counted = await seeThoughts({
      night: "2026-12-16",
      lines: dozen,
      cache,
      embedder: async (texts) => texts.map((_, i) => [i, 0]),
      k: 5,
    })
    expect(counted.snapshot.k).toBe(5)
    const one = await seeThoughts({
      night: "2026-12-16",
      lines: dozen,
      cache,
      embedder: async () => {
        throw new Error("cached")
      },
      k: 1,
    })
    expect(one.snapshot.k).toBe(1)
    expect(one.snapshot.points.every((p) => p.cluster === 0)).toBe(true)
    const redrawn = regroup(one.snapshot, new Map(dozen.map((l, i) => [l.id, [i, 0]])), 4)
    expect(redrawn?.k).toBe(4)
    expect(redrawn?.clusters).toHaveLength(4)
  })

  it("reads a week, a month, or all time, and lays the weather in days, weeks, or months", async () => {
    const lines: ThoughtLine[] = [
      { id: "old", at: "2025-01-05T09:00:00", day: "2025-01-05", text: "an old line" },
      { id: "mid", at: "2026-11-20T09:00:00", day: "2026-11-20", text: "a month line" },
      { id: "new", at: "2026-12-14T09:00:00", day: "2026-12-14", text: "a week line" },
    ]
    expect(linesInWindow(lines, "2026-12-16", 7).map((l) => l.id)).toEqual(["new"])
    expect(linesInWindow(lines, "2026-12-16", 30).map((l) => l.id)).toEqual(["mid", "new"])
    expect(linesInWindow(lines, "2026-12-16", "all").map((l) => l.id)).toEqual(["old", "mid", "new"])
    expect(spanFrom("2026-12-16", "all", lines)).toBe("2025-01-05")
    expect(saneLookback("all")).toBe("all")
    expect(saneLookback(0)).toBe(90)
    expect(dayBuckets("2026-12-10", "2026-12-16")).toHaveLength(7)
    const weeks = dayBuckets("2026-09-18", "2026-12-16")
    expect(weeks.at(-1)).toEqual({ from: "2026-12-10", to: "2026-12-16" })
    expect(weeks).toHaveLength(13)
    expect(bucketDays("2025-01-05", "2026-12-16")).toBe(30)
    const seen = await seeThoughts({
      night: "2026-12-16",
      lines,
      cache: memoryVecCache({ old: [0, 0], mid: [5, 5], new: [5, 6] }),
      embedder: async () => [],
      lookback: "all",
      k: 2,
    })
    expect(seen.snapshot.from).toBe("2025-01-05")
    expect(seen.snapshot.lookback).toBe("all")
    expect(seen.snapshot.points).toHaveLength(3)
    const mixed = await seeThoughts({
      night: "2026-12-16",
      lines,
      cache: memoryVecCache({ old: [0, 0, 0], mid: [5, 5], new: [5, 6] }),
      embedder: async () => [],
      lookback: "all",
      k: 2,
    })
    expect(mixed.snapshot.points.map((p) => p.id)).toEqual(["mid", "new"])
    expect(mixed.snapshot.points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true)
  })

  it("scores a long window's silhouette on a sample and keeps the empty-cluster guard", () => {
    const vs: number[][] = Array.from({ length: 1200 }, (_, i) => (i % 2 ? [10 + (i % 7) * 0.01, 10] : [0, (i % 5) * 0.01]))
    const assign = vs.map((_, i) => i % 2)
    expect(meanSilhouette(vs, assign)).toBeGreaterThan(0.9)
    expect(meanSilhouette(vs, vs.map((_, i) => (i % 2) * 2))).toBe(-1)
  })

  it("a passed model names a cluster and tags a line, and a thin answer stays empty", async () => {
    const ask = async (req: { user: string }) => (req.user.includes("\t") ? { rows: [{ id: "l0", tags: ["planning", "made-up"] }, { id: "l1", tags: ["nope"] }] } : { names: ["planning out loud", "nope"] })
    const names = await nameProposer(ask)([
      { key: "a", samples: ["open the file"] },
      { key: "b", samples: ["should have"] },
    ])
    expect(names).toEqual(["planning out", null])
    const tags = await tagProposer(ask)([
      { id: "l0", text: "I will open the file" },
      { id: "l1", text: "maybe" },
    ])
    expect(tags).toEqual([
      { id: "l0", tags: ["planning", "made-up"] },
      { id: "l1", tags: ["nope"] },
    ])
    const lines: ThoughtLine[] = [
      { id: "l0", at: "2026-12-01T08:00:00", day: "2026-12-01", text: "near" },
      { id: "l1", at: "2026-12-01T09:00:00", day: "2026-12-01", text: "far" },
    ]
    const seen = await seeThoughts({
      night: "2026-12-16",
      lines: [...lines, ...lines.map((l, i) => ({ ...l, id: `x${i}`, text: l.text === "near" ? "near again" : "far again" }))],
      cache: memoryVecCache(),
      embedder: async (texts) => texts.map((t) => (t.startsWith("near") ? [0, 0] : [9, 9])),
      names: async () => names,
      tags: async () => tags,
    })
    expect(seen.snapshot.clusters.some((c) => c.proposed === "planning out")).toBe(true)
    expect(seen.tags.l0).toEqual(["planning"])
    expect(seen.tags.l1).toBeUndefined()
  })

  it("finds a line by id, and by the time it was sent when the id changed", () => {
    const book = holdLines([
      { id: "bim-1", at: "2026-12-14T12:56:00.000Z", who: "you", text: "pack the coat" },
      { id: "x", at: "2026-12-14T12:56:00.000Z", who: "bim", text: "ignored" },
      { id: "y-2026-12-01T00:00:00.000Z", at: "2026-12-01T00:00:00.000Z", who: "you", text: "the budget notes \\secret hidden \\secret today" },
    ])
    expect(heldText([book], "bim-1", "")).toBe("pack the coat")
    expect(heldText([book], "renamed", "2026-12-14T12:56:00.000Z")).toBe("pack the coat")
    expect(heldText([book], "y-2026-12-01T00:00:00.000Z", "")).toBe("the budget notes today")
    expect(heldText([book], "missing", "")).toBe("")
  })

  it("keeps a person's label beside the proposal", () => {
    const once = toggleLabel({}, "a", "curiosity")
    expect(once.a).toEqual(["curiosity"])
    expect(toggleLabel(once, "a", "curiosity").a).toBeUndefined()
    expect(toggleLabel(once, "a", "planning").a).toEqual(["curiosity", "planning"])
  })

  it("names the words that set one set of lines apart", () => {
    const focus = [
      "pack the coat for the trip",
      "the coat and the packing list before the trip",
      "trip packing is the coat again",
    ]
    const rest = ["the budget meeting is on monday", "send the budget notes after the meeting", "monday budget and the notes"]
    const words = topicWords(focus, rest, 4).map((t) => t.word)
    expect(words).toContain("coat")
    expect(words).not.toContain("budget")
    expect(topicWords(["the lighthouse at dusk"], [], 3).map((t) => t.word)).toContain("lighthouse")
    expect(topicWords(["", "  "], ["budget"], 4)).toEqual([])
  })
})
