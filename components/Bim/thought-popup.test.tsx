/**
 * components/Bim/thought-popup.test.tsx — The Models row names where the time went
 *
 * C0 of `docs/AGENT_COST_PLAN.md`. A fat prompt renders `prefix`. No network.
 */
import { describe, expect, it } from "vitest"
import { render, screen } from "@testing-library/react"
import type { BimLine } from "@/lib/ingest/bim-chat"
import { recorder } from "@/lib/agents/trace"
import { ThoughtPopup } from "./thought-popup"

const line: BimLine = { id: "l1", at: "2026-12-16T00:00:00.000Z", who: "bim", text: "Kept." }

describe("ThoughtPopup cost", () => {
  it("renders prefix when the prompt is the largest part of the call", () => {
    const rec = recorder({ blueprint: { id: "bim-chat", rev: "1" }, input: "keep the note", origin: "test" })
    rec.add({ kind: "decision", actor: "keep", status: "ok" })
    rec.add({
      kind: "model-reply",
      actor: "keep",
      status: "ok",
      model: "qwen2.5:3b-instruct",
      data: { loadMs: 12, promptMs: 1800, evalMs: 40, tokensIn: 900, tokensOut: 12 },
    })
    render(<ThoughtPopup line={line} trace={rec.finish("done")} onClose={() => {}} />)
    expect(screen.getByText(/reload 12ms · prompt 1800ms · generated 40ms · prefix/)).toBeTruthy()
  })
})
