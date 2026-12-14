import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { getTrace } from "@/lib/agents/trace-store"
import { useTaskStore } from "@/lib/task-store"
import type { List } from "@/lib/types"
import { replyFailed } from "./bim-chat-line"
import { mem } from "./bim-chat-memory"
import { sendToBim, setBimTurnDelayForTests, useBimChatStore } from "./bim-chat"
import { factsFromRoute, inArea, LINE_FACTS_V, lineFacts, stampFacts } from "./bim-line-facts"

describe("Typed facts on a BIM reply: the route label is for display only", () => {
  it("reads a label once: leading word, whole head, the rest, a failed model run, the slowest stage", () => {
    expect(factsFromRoute("KITCHEN · recipe · q3 30b · 4.2s")).toEqual({ v: LINE_FACTS_V, area: "KITCHEN", head: "KITCHEN", detail: "recipe · q3 30b · 4.2s", slowestMs: 4200 })
    // A joined head reads as its first word, as the old `^(CORRECT)` test did; "BUILD+CORRECT" is not a correction.
    expect(factsFromRoute("CORRECT+BUILD · code").area).toBe("CORRECT")
    expect(inArea({ route: "BUILD+CORRECT · code" }, "CORRECT")).toBe(false)
    expect(factsFromRoute("LIST ADD · code")).toMatchObject({ area: "LIST", head: "LIST ADD" })
    expect(factsFromRoute("FAN-OUT · 3 parts").area).toBe("FAN-OUT")
    // "ME" is its own word: "MEMO" is not ME.
    expect(inArea({ route: "MEMO · code" }, "ME")).toBe(false)
    expect(factsFromRoute("ASK · q2.5 14b · 20.3s · ask failed")).toMatchObject({ modelFailed: "ask", slowestMs: 20300 })
    expect(factsFromRoute("CHAT · router 1.1s · chat failed").modelFailed).toBe("chat")
    expect(factsFromRoute(undefined)).toEqual({ v: LINE_FACTS_V, area: "", head: "" })
    expect(factsFromRoute("lower · case").area).toBe("")
  })

  it("an old saved line with only a label still answers every question code asks", () => {
    const old = { route: "ASK · code look · 31.0s · ask failed", text: "Found 2 rows.", status: "ok" as const }
    expect(lineFacts(old).area).toBe("ASK")
    expect(replyFailed(old)).toBe(true)
    // Facts from an older version are read again from the label.
    expect(lineFacts({ route: "DAY · plan", facts: { v: 0, area: "KITCHEN" } }).area).toBe("DAY")
  })

  it("facts a line carries win over its label, and a stamp keeps both", () => {
    const line = { route: "KITCHEN · cooking", facts: { v: LINE_FACTS_V, lane: "kitchen" } }
    expect(lineFacts(line)).toMatchObject({ lane: "kitchen", area: "KITCHEN", detail: "cooking" })
    expect(stampFacts(line).facts).toMatchObject({ v: LINE_FACTS_V, lane: "kitchen", area: "KITCHEN" })
    // A lane that marks its own failure does not need the words "ask failed" in its label.
    expect(replyFailed({ route: "ASK · q3", text: "…", facts: { v: LINE_FACTS_V, modelFailed: "ask" } })).toBe(true)
  })
})

const list = (id: string, name: string): List => ({ id, name, color: "#78716c", createdAt: new Date(2026, 10, 1), scheduleable: false }) as List

describe("A BIM turn stamps its facts, keeps its Trace, asks when unsure, and drops secrets", () => {
  beforeEach(() => {
    resetAllStores()
    localStorage.clear()
    mem.ask = null
    useBimChatStore.setState({ lines: [], busy: false })
    useTaskStore.setState({ lists: [list("wants", "Wants")] })
  })
  afterEach(() => setBimTurnDelayForTests(0))

  it("the reply names the lane that took it, and that lane is the one the Trace says took it", async () => {
    const line = await sendToBim("inbox: buy stamps", new Date(), { llm: false })
    expect(line.facts?.v).toBe(LINE_FACTS_V)
    expect(line.facts?.lane).toBeTruthy()
    const trace = getTrace(line.traceId!)
    expect(trace).toBeTruthy()
    const took = trace!.events.filter((e) => e.kind === "decision" && e.status === "ok").map((e) => e.actor)
    expect(took).toContain(line.facts!.lane)
  })

  it("a bare thing is asked where it goes, never silently logged, and the Trace shows the question", async () => {
    const asked = await sendToBim("2 color tights", new Date(), { llm: false })
    expect(asked.status).toBe("needs_clarify")
    expect(asked.text).toMatch(/^Where should “2 color tights” go\?/)
    expect(asked.text).not.toMatch(/^Logged/)
    expect(asked.facts?.lane).toBeTruthy()
    expect(getTrace(asked.traceId!)?.stop).toBe("needs-person")
  })

  it("a \\secret span reaches neither the facts, the label nor the Trace", async () => {
    const line = await sendToBim(String.raw`inbox: buy stamps \secret for Marilyn Monroe \secret`, new Date(), { llm: false })
    for (const part of [line.facts, line.route, line.evidence, getTrace(line.traceId!)]) {
      expect(JSON.stringify(part ?? null)).not.toContain("Marilyn")
      expect(JSON.stringify(part ?? null)).not.toContain("\\secret")
    }
  })
})
