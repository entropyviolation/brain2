import { describe, expect, it } from "vitest"
import { getBlueprint } from "@/lib/agents/registry"
import { recorder, takenBy, validateTrace } from "@/lib/agents/trace"
import { CHAT_LANES, runLanes, type LaneDef, type LaneGuard } from "./bim-lanes"

const LANES = [
  { id: "a", cost: "code", does: "first", skipWhen: ["tell-open"] },
  { id: "b", cost: "code", does: "second", agent: "plan-bimby" },
  { id: "c", cost: "code", does: "last" },
] as const satisfies readonly LaneDef[]

const none = () => false

describe("runLanes", () => {
  it("returns the first lane that answers and never runs the ones after it", async () => {
    const ran: string[] = []
    const hit = await runLanes(
      LANES,
      {
        a: () => (ran.push("a"), null),
        b: async () => (ran.push("b"), "from b"),
        c: () => (ran.push("c"), "from c"),
      },
      {},
      { is: none },
    )
    expect(hit).toEqual({ lane: "b", line: "from b" })
    expect(ran).toEqual(["a", "b"])
  })

  it("skips a lane whose guard holds, and reads the guard when the lane comes up", async () => {
    let tellOpen = true
    const asked: LaneGuard[] = []
    const rec = recorder({ blueprint: { id: "bim-chat", rev: "1" }, input: "hi", origin: "test" })
    const hit = await runLanes(
      [LANES[1], LANES[0], LANES[2]],
      { a: () => "from a", b: () => ((tellOpen = false), null), c: () => "from c" },
      {},
      { is: (g) => (asked.push(g), g === "tell-open" && tellOpen), rec },
    )
    // `b` closed the question before `a` came up, so `a` was not skipped.
    expect(hit?.lane).toBe("a")
    expect(asked).toEqual(["tell-open"])
    expect(rec.finish("done").events.map((e) => `${e.actor}:${e.status}`)).toEqual(["b:pass", "a:ok"])
  })

  it("leaves one event per lane tried, with the guard, the agent and the note", async () => {
    const rec = recorder({ blueprint: { id: "bim-chat", rev: "1" }, input: "hi", origin: "test" })
    await runLanes(LANES, { a: () => "x", b: () => "from b", c: () => null }, {}, { is: (g) => g === "tell-open", rec, note: (l) => `said ${l}` })
    const trace = rec.finish("done", { text: "from b" })
    expect(trace.events).toMatchObject([
      { actor: "a", kind: "decision", status: "skip", note: "tell-open" },
      { actor: "b", kind: "decision", status: "ok", note: "said from b", agent: "plan-bimby" },
    ])
    expect(takenBy(trace)).toBe("b")
    expect(validateTrace(trace)).toEqual([])
  })

  it("records a throw and offers the line to the next lane", async () => {
    const rec = recorder({ blueprint: { id: "bim-chat", rev: "1" }, input: "hi", origin: "test" })
    const hit = await runLanes(LANES, { a: () => null, b: () => Promise.reject(new Error("model down")), c: () => "c" }, {}, { is: none, rec })
    expect(hit).toEqual({ lane: "c", line: "c" })
    expect(rec.finish("done").events.slice(-2)).toMatchObject([
      { actor: "b", kind: "error", status: "error", note: "model down" },
      { actor: "c", kind: "decision", status: "ok" },
    ])
  })

  it("stops before the next lane once the turn is cancelled", async () => {
    const stop = new AbortController()
    const ran: string[] = []
    const run = runLanes(
      LANES,
      {
        a: () => {
          ran.push("a")
          stop.abort(new Error("cut"))
          return null
        },
        b: () => (ran.push("b"), "b"),
        c: () => (ran.push("c"), "c"),
      },
      {},
      { is: none, signal: stop.signal },
    )
    await expect(run).rejects.toThrow("cut")
    expect(ran).toEqual(["a"])
  })

  it("skips a lane the gate keeps out, with the note gate, and offers the rest in order", async () => {
    const rec = recorder({ blueprint: { id: "bim-chat", rev: "1" }, input: "x", origin: "test" })
    const ran: string[] = []
    const hit = await runLanes(LANES, { a: () => (ran.push("a"), "a"), b: () => (ran.push("b"), "b"), c: () => "c" }, {}, { is: none, rec, allow: (lane) => lane !== "a" })
    expect(hit).toEqual({ lane: "b", line: "b" })
    expect(ran).toEqual(["b"])
    expect(rec.finish("done").events[0]).toMatchObject({ actor: "a", kind: "decision", status: "skip", note: "gate" })
  })

  it("stops when the catch-all throws, and names that throw so the body is not run again", async () => {
    const ran: string[] = []
    const catchAll: { error?: unknown } = {}
    const lanes = [
      { id: "a", cost: "code", does: "first" },
      { id: "ladder", cost: "code", does: "catch-all" },
      { id: "after", cost: "code", does: "must not run" },
    ] as const satisfies readonly LaneDef[]
    const hit = await runLanes(
      lanes,
      {
        a: () => (ran.push("a"), null),
        ladder: () => {
          ran.push("ladder")
          throw new Error("router down")
        },
        after: () => (ran.push("after"), "after"),
      },
      {},
      { is: none, catchAll },
    )
    expect(hit).toBeNull()
    expect(ran).toEqual(["a", "ladder"])
    expect(catchAll.error).toMatchObject({ message: "router down" })
  })

  it("returns null when no lane answers", async () => {
    expect(await runLanes(LANES, { a: () => null, b: () => null, c: () => null }, {}, { is: none })).toBeNull()
  })
})

describe("CHAT_LANES", () => {
  it("has unique ids and ends with the ladder, which no guard can skip", () => {
    const ids = CHAT_LANES.map((l) => l.id)
    expect(new Set(ids).size).toBe(ids.length)
    const last: LaneDef = CHAT_LANES[CHAT_LANES.length - 1]!
    expect(last.id).toBe("ladder")
    expect(last.skipWhen).toBeUndefined()
  })

  it("names only registered Blueprints", () => {
    for (const lane of CHAT_LANES as readonly LaneDef[]) {
      if (lane.agent) expect(getBlueprint(lane.agent), `${lane.id} → ${lane.agent}`).toBeDefined()
    }
  })

  // The order is behavior: a booking must be filed before its clocks read as facts, and a kept fact must
  // answer before the tell shapes do. A change here should be a decision, so the whole order is pinned.
  it("keeps the order a line meets them in", () => {
    expect(CHAT_LANES.map((l) => l.id)).toEqual([
      "hello",
      "rename",
      "quick-keys",
      "handoff",
      "habit-purge",
      "reframe",
      "graph-tell",
      "commands",
      "head-list",
      "ops-ask",
      "ops-setup",
      "ops-snapshot",
      "which-of",
      "notes",
      "ops",
      "list-actions",
      "song",
      "link-back",
      "social-follow",
      "web-home",
      "ask-back",
      "review",
      "told",
      "medication",
      "record-summary",
      "thread-ask",
      "self-ask",
      "self-correct",
      "today",
      "day-ask",
      "recap-reply",
      "fill-day",
      "recap",
      "work-span",
      "screen-time",
      "place-visit",
      "heard",
      "stats",
      "nutrients",
      "habits",
      "follow-through",
      "timer",
      "list-find",
      "recall",
      "list-about",
      "wants",
      "list-show",
      "list-add-shown",
      "item-show",
      "item-attrs",
      "kitchen",
      "list-build",
      "long-read",
      "filing",
      "fanout",
      "keys",
      "brain2-idea",
      "list-add",
      "flight-file",
      "room",
      "before",
      "clock",
      "duration",
      "notes-ask",
      "dump",
      "owed",
      "flight-ask",
      "food",
      "day-log",
      "self",
      "remind",
      "coach",
      "keep",
      "mark",
      "money",
      "day",
      "stream",
      "person-tell",
      "social",
      "texts",
      "web",
      "fact",
      "tell",
      "wire",
      "habit-auto",
      "cycle",
      "report",
      "resistance-outcome",
      "resistance",
      "yield",
      "short",
      "grammar",
      "ladder",
    ])
  })
})
