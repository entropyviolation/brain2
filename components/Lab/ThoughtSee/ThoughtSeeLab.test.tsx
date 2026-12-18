/**
 * Thought see opens the lines under a cluster, a point, a day, and a tag,
 * and keeps a label the person sets beside the night's proposal.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { ThoughtMeta } from "@/lib/thought-see/types"
import { ThoughtSeeLab } from "./ThoughtSeeLab"

const hubWait = vi.hoisted(() => {
  const waits: Array<(lines: { id: string; at: string; who: "you"; text: string }[]) => void> = []
  return {
    hubChatLines: () => new Promise<{ id: string; at: string; who: "you"; text: string }[]>((resolve) => waits.push(resolve)),
    finish: (lines: { id: string; at: string; who: "you"; text: string }[]) => waits.shift()?.(lines),
  }
})

const bag = vi.hoisted(() => {
  const lines = [
    { id: "a", at: "2026-12-01T15:00:00", who: "you" as const, text: "pack the coat for the trip" },
    { id: "b", at: "2026-12-02T15:00:00", who: "you" as const, text: "the budget meeting notes" },
    { id: "c", at: "2026-12-03T15:00:00", who: "you" as const, text: "a line with no vector yet" },
  ]
  const meta: ThoughtMeta = {
    snapshot: {
      night: "2026-12-16",
      from: "2026-11-17",
      to: "2026-12-16",
      k: 2,
      silhouette: 0.42,
      clusters: [
        { index: 0, key: "a", count: 1, proposed: "trip packing", x: 0, y: 0 },
        { index: 1, key: "b", count: 1, x: 1, y: 1 },
      ],
      points: [
        { id: "a", day: "2026-12-01", at: "2026-12-01T15:00:00", x: 0, y: 0, cluster: 0 },
        { id: "b", day: "2026-12-02", at: "2026-12-02T15:00:00", x: 1, y: 1, cluster: 1 },
      ],
      lineIds: ["a", "b", "c"],
      embedded: 2,
      modelCalls: 0,
    },
    tags: { a: ["planning"] },
    labels: {},
    renames: {},
  }
  return { lines, meta }
})

vi.mock("@/lib/thought-see/store", () => ({
  browserVecCache: () => {
    const rows = new Map<string, number[]>([
      ["a", [0, 0]],
      ["b", [9, 9]],
      ["c", [9, 8]],
    ])
    return { get: async (id: string) => rows.get(id), put: async () => {} }
  },
  loadThoughtVecs: async () => new Map(),
  loadThoughtMeta: async () => bag.meta,
  saveThoughtMeta: async (next: ThoughtMeta) => {
    bag.meta = next
  },
}))

vi.mock("@/lib/ingest/bim-chat", () => ({
  allBimLines: () => bag.lines,
  useBimChatStore: (sel: (s: { lines: typeof bag.lines; past: never[] }) => unknown) => sel({ lines: bag.lines, past: [] }),
}))

vi.mock("@/lib/idea-swarm/embed", () => ({
  ollamaEmbedder: () => async () => {
    throw new Error("no daemon in tests")
  },
}))

vi.mock("@/lib/bim-chat-sync/sync", () => ({
  hubChatLines: () => hubWait.hubChatLines(),
}))

const deviceLines = [
  { id: "a", at: "2026-12-01T15:00:00", who: "you" as const, text: "pack the coat for the trip" },
  { id: "b", at: "2026-12-02T15:00:00", who: "you" as const, text: "the budget meeting notes" },
  { id: "c", at: "2026-12-03T15:00:00", who: "you" as const, text: "a line with no vector yet" },
]

describe("Thought see lab", () => {
  beforeEach(() => {
    bag.lines.splice(0, bag.lines.length, ...deviceLines.map((l) => ({ ...l })))
    bag.meta.labels = {}
    bag.meta.renames = {}
    bag.meta.tags = { a: ["planning"] }
  })

  it("opens the text under a cluster, a point, a day, and a tag, and keeps a label", async () => {
    render(<ThoughtSeeLab />)
    await screen.findByRole("button", { name: "Open trip packing" })

    fireEvent.click(screen.getByRole("button", { name: "Open trip packing" }))
    expect(await screen.findByText("pack the coat for the trip")).toBeTruthy()
    expect(screen.getByText("coat")).toBeTruthy()
    expect(screen.queryByText("the budget meeting notes")).toBeNull()

    fireEvent.click(screen.getByRole("button", { name: /pack the coat/ }))
    fireEvent.click(screen.getByRole("button", { name: "gratitude" }))
    await waitFor(() => expect(bag.meta.labels.a).toEqual(["gratitude"]))
    expect(screen.getByRole("button", { name: "gratitude" }).getAttribute("aria-pressed")).toBe("true")

    fireEvent.click(screen.getByRole("button", { name: "Close" }))
    expect(screen.queryByText("pack the coat for the trip")).toBeNull()

    fireEvent.click(screen.getByRole("button", { name: "Line a 2026-12-01" }))
    expect(await screen.findByText("pack the coat for the trip")).toBeTruthy()
    expect(screen.getByRole("button", { name: "gratitude" }).getAttribute("aria-pressed")).toBe("true")

    fireEvent.click(screen.getByRole("button", { name: "2026-12-02" }))
    expect(await screen.findByText("the budget meeting notes")).toBeTruthy()
    expect(screen.queryByText("pack the coat for the trip")).toBeNull()

    fireEvent.click(screen.getByRole("button", { name: "planning, 0 labeled, 1 proposed" }))
    expect(await screen.findByText("pack the coat for the trip")).toBeTruthy()

    fireEvent.click(screen.getByRole("button", { name: "1 line has no vector" }))
    expect(await screen.findByText("a line with no vector yet")).toBeTruthy()
  })

  it("keeps the hub read when the sheet switches to reading", async () => {
    bag.lines.splice(0, bag.lines.length)
    render(<ThoughtSeeLab />)
    await screen.findByRole("button", { name: "Open trip packing" })
    fireEvent.click(screen.getByRole("button", { name: "Open trip packing" }))
    expect(await screen.findByText("Reading the chats.")).toBeTruthy()
    hubWait.finish([{ id: "a", at: "2026-12-01T15:00:00", who: "you", text: "the coat from the hub" }])
    expect(await screen.findByText("the coat from the hub")).toBeTruthy()
  })

  it("clusters all time on this device and keeps the window on the book", async () => {
    const before = bag.meta
    render(<ThoughtSeeLab />)
    await screen.findByRole("button", { name: "Open trip packing" })
    expect(screen.getByRole("button", { name: "3 months" }).getAttribute("aria-pressed")).toBe("true")
    fireEvent.click(screen.getByRole("button", { name: "All time" }))
    await waitFor(() => expect(bag.meta.lookback).toBe("all"))
    expect(bag.meta.snapshot?.points).toHaveLength(3)
    expect(bag.meta.snapshot?.from).toBe("2026-12-01")
    expect(screen.getByRole("button", { name: "All time" }).getAttribute("aria-pressed")).toBe("true")
    expect(await screen.findByRole("button", { name: "Open trip packing" })).toBeTruthy()
    bag.meta = before
  })
})
