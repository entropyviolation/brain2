import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))

import { BimTestsLab } from "./BimTestsLab"

const stages = { turnMs: 900, lanesMs: 1, crewMs: 0, routerMs: 0, askMs: 0, chatMs: 0, executorMs: 0, followMs: 0, cuesMs: 0, modelCalls: 1, modelMs: 800, loadMs: 0, callsBy: {}, takenBy: "ladder" }
const st = { p50: 900, p95: 900, max: 900 }
const card = {
  version: 1,
  variant: "llm",
  at: "2026-12-01T16:00:00.000Z",
  source: "demo.jsonl · vault",
  llm: true,
  n: 2,
  skipped: 0,
  totals: { lane: 1, action: 1, clean: 2 },
  byLane: { todo: { n: 2, lane: 1, action: 1, clean: 2, wentTo: { log: 1 } } },
  stages: Object.fromEntries(["turnMs", "lanesMs", "crewMs", "routerMs", "askMs", "chatMs", "executorMs", "followMs", "cuesMs", "modelMs", "loadMs"].map((k) => [k, st])),
  modelCalls: { total: 1, perTurn: 0.5, byStage: { "switchboard:router": 1 } },
  cards: {},
  rows: [
    { id: "a", text: "to do: call the bank", expected: "todo", observed: "todo", laneRight: true, actionRight: true, invented: [], reply: "Added 1 to your To Do", ms: 900, stages, writes: [{ kind: "todo", raw: "call the bank" }], neurons: [{ id: "1", kind: "decision", actor: "ladder", t0: 0, t1: 900, status: "ok" }, { id: "2", parent: "1", kind: "model-reply", actor: "switchboard:router", t0: 10, t1: 810, status: "ok", model: "qwen2.5:3b", data: "{\"route\":\"KEEP\"}" }] },
    { id: "b", text: "plan holiday card with marilyn", expected: "todo", observed: "log", laneRight: false, actionRight: false, invented: [], reply: "Logged", ms: 50, stages, neurons: [{ id: "1", kind: "decision", actor: "ladder", t0: 0, t1: 50, status: "ok" }] },
  ],
}

afterEach(() => vi.unstubAllGlobals())

describe("BimTestsLab", () => {
  it("lists runs, shows the neuron map and a line's neuron timeline", async () => {
    vi.stubGlobal("fetch", async (url: string) => {
      const body = url.includes("run=") ? { ok: true, card } : { ok: true, runs: [{ file: "x-llm.json", variant: "llm", at: card.at, n: 2, llm: true, totals: card.totals, set: "demo.jsonl", neurons: true }], sets: [{ file: "demo.jsonl", n: 2 }] }
      return new Response(JSON.stringify(body), { status: 200 })
    })
    render(<BimTestsLab />)
    await waitFor(() => expect(screen.getByText("50% lane")).toBeTruthy())
    expect(screen.getAllByText("switchboard:router").length).toBeGreaterThan(0)
    fireEvent.click(screen.getByText("plan holiday card with marilyn"))
    fireEvent.click(screen.getByText("to do: call the bank"))
    const dialog = await screen.findByRole("dialog")
    expect(dialog.textContent).toContain("qwen2.5:3b")
    fireEvent.click(screen.getAllByText("switchboard:router").at(-1)!)
    expect(dialog.textContent).toContain('"route":"KEEP"')
  })
  it("switches to the resend finder and the coverage board, each from its own route", async () => {
    const t = "how many minutes until marilyn gets back?"
    const replay = {
      ok: true,
      transcripts: [{ file: "2026-11-24-bim-chat-transcript.txt", text: `=== Waiting 2026-11-24T16:00:00.000Z\n11-24T16:38 YOU: ${t}\n11-24T16:38 bim: timed out\n11-24T16:52 YOU: ${t}\n11-24T16:54 bim: timed out\n` }],
      chatRows: [],
      suggestionVerdicts: [],
      routeVerdicts: [],
      kept: [],
    }
    const coverage = { ok: true, labelled: [{ text: "spent $4 on coffee", expectedLane: "money" }], unitTitles: { "lib/kitchen-bimby/parse.test.ts": ["files miso"] }, card: null }
    const posts: string[] = []
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") posts.push(String(init.body))
      const body = url.startsWith("/api/bim-test-replay")
        ? init?.method === "POST"
          ? { ok: true, kept: ["x"] }
          : replay
        : url.startsWith("/api/bim-lane-coverage")
          ? coverage
          : { ok: true, runs: [], sets: [] }
      return new Response(JSON.stringify(body), { status: 200 })
    })
    render(<BimTestsLab />)
    fireEvent.click(screen.getByRole("tab", { name: "Resends" }))
    await waitFor(() => expect(screen.getByText("1 corrected")).toBeTruthy())
    expect(screen.getByText(t)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Keep" }))
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(JSON.parse(posts[0]!).keep.case.input).toBe(t)
    fireEvent.click(screen.getByRole("tab", { name: "Coverage" }))
    await waitFor(() => expect(screen.getByText(/lanes with no real line/)).toBeTruthy())
    expect(screen.getByText("money")).toBeTruthy()
  })
  it("lists every test line with its expectation and last reply on Test contents", async () => {
    const contents = {
      ok: true,
      files: [{ file: "bim-test-sets/2026-12-01-s1.jsonl", group: "set", rows: [{ text: "add miso to the grocery list", expectedLane: "kitchen", expectedChatLane: "kitchen", expectedAction: "grocery: miso", expectWrites: ["lists +1 grocery 'miso'"] }, { text: "g oat milk", expectedLane: "shopping" }] }],
      last: { "add miso to the grocery list": { run: "x-code.json", observed: "log", laneRight: false, reply: "Logged it.", runs: 2, right: 0 } },
    }
    const old = { id: "c-1", line: "add miso to the grocery list", file: "bim-test-sets/2026-12-01-s1.jsonl", on: "expected", body: "the lane should be kitchen", at: "2026-12-02T10:00:00.000Z" }
    const posts: string[] = []
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/bim-test-comments")) {
        if (init?.method === "POST") posts.push(String(init.body))
        const added = posts.map((p) => JSON.parse(p).comment).filter(Boolean)
        return new Response(JSON.stringify({ ok: true, comments: [old, ...added] }), { status: 200 })
      }
      return new Response(JSON.stringify(url.includes("contents=1") ? contents : { ok: true, runs: [], sets: [] }), { status: 200 })
    })
    render(<BimTestsLab />)
    fireEvent.click(screen.getByRole("tab", { name: "Test contents" }))
    await waitFor(() => expect(screen.getByText("add miso to the grocery list")).toBeTruthy())
    expect(screen.getByText(/test lines$/)).toBeTruthy()
    fireEvent.click(screen.getByText("add miso to the grocery list"))
    const dialog = await screen.findByRole("dialog")
    expect(dialog.textContent).toContain("lists +1 grocery 'miso'")
    expect(dialog.textContent).toContain("Logged it.")
    expect(dialog.textContent).toContain("the lane should be kitchen")
    fireEvent.click(screen.getByRole("button", { name: "reply" }))
    fireEvent.change(screen.getByLabelText("comment"), { target: { value: "reply should name the list" } })
    fireEvent.click(screen.getByRole("button", { name: "Add comment" }))
    await waitFor(() => expect(dialog.textContent).toContain("reply should name the list"))
    expect(JSON.parse(posts[0]!).comment).toMatchObject({ line: "add miso to the grocery list", on: "reply", body: "reply should name the list" })
    expect(screen.getByRole("button", { name: "previous line" }).hasAttribute("disabled")).toBe(true)
    fireEvent.click(screen.getByRole("button", { name: "next line" }))
    await waitFor(() => expect(screen.getByRole("dialog").textContent).toContain("g oat milk"))
    expect(screen.getByRole("dialog").textContent).not.toContain("reply should name the list")
    fireEvent.keyDown(window, { key: "ArrowLeft" })
    await waitFor(() => expect(screen.getByRole("dialog").textContent).toContain("reply should name the list"))
  })
})
