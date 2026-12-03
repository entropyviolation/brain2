import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))

import { headOf } from "@/lib/test-runs/ops"
import type { TestRun } from "@/lib/test-runs/types"
import { TestRunsLab } from "./TestRunsLab"

const run = (id: string, at: string, okMilk: boolean): TestRun => ({
  v: 1,
  id,
  source: "swarm-bench",
  set: "swarm-bench:lists",
  title: "Swarm bench · Lists",
  variant: "3 voters",
  at,
  models: ["qwen2.5:3b"],
  tags: [],
  origin: "lab",
  cases: [
    {
      id: "buy-milk",
      input: "add milk to the grocery list",
      expected: "add",
      got: okMilk ? "add" : "move",
      status: okMilk ? "pass" : "fail",
      ms: 40,
      neurons: [
        { id: "b1", kind: "ballot", actor: "qwen2.5:3b#1", t0: 0, t1: 40, status: "ok", model: "qwen2.5:3b", data: '{"ranking":["add","move"]}' },
        { id: "t", kind: "merge", actor: "tally", t0: 40, t1: 40, status: "ok", note: "clear" },
      ],
    },
    { id: "rename", input: "call it errands", expected: "rename", got: "rename", status: "pass", neurons: [] },
  ],
})

const a = run("a", "2026-11-30T10:00:00.000Z", true)
const b = run("b", "2026-12-01T10:00:00.000Z", false)

afterEach(() => vi.unstubAllGlobals())

describe("TestRunsLab", () => {
  it("lists runs, opens one, names the flipped case and shows a case's neurons and history", async () => {
    vi.stubGlobal("fetch", async (url: string) => {
      const u = new URL(url, "http://x")
      const id = u.searchParams.get("id")
      const q = u.searchParams.get("q")
      const body = id ? { ok: true, run: id === "a" ? a : b } : q ? { ok: true, hits: [{ runId: "a", source: "swarm-bench", title: a.title, at: a.at, models: a.models, case: { ...a.cases[0], neurons: 2 } }] } : { ok: true, heads: [headOf(b), headOf(a)] }
      return new Response(JSON.stringify(body), { status: 200 })
    })
    const { container } = render(<TestRunsLab />)
    await waitFor(() => expect(container.querySelector(".tr-run-name")).toBeTruthy())
    // The newest run is first; its row opens it.
    fireEvent.click(container.querySelector(".tr-run-name")!.closest("button")!)
    await waitFor(() => expect(container.querySelector(".lf-verdict")?.textContent).toBe("50%"))
    // The run before is picked to compare: the milk line was lost.
    await waitFor(() => expect(screen.getAllByText("lost").length).toBeGreaterThan(0))
    fireEvent.click(screen.getAllByText("add milk to the grocery list").at(-1)!)
    expect(await screen.findByText("Exact wording")).toBeTruthy()
    fireEvent.click(screen.getByText("qwen2.5:3b#1"))
    expect(screen.getByText(/"ranking"/)).toBeTruthy()
    await waitFor(() => expect(screen.getByText(/In/).textContent).toContain("1"))
  })
})
