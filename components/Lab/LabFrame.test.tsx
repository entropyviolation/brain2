import { act, fireEvent, render, screen } from "@testing-library/react"
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime"
import type { ReactElement } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { AgentBench } from "./Agents/AgentBench"
import { AgentsDesk } from "./Agents/AgentsDesk"
import { BigModelsLab } from "./BigModels/BigModelsLab"
import { CriticBimbyLab } from "./CriticBimby/CriticBimbyLab"
import { FinanceBimbyLab } from "./FinanceBimby/FinanceBimbyLab"
import { InboxBimbyLab } from "./InboxBimby/InboxBimbyLab"
import { LabFrame } from "./LabFrame"
import { LinkBimbyLab } from "./LinkBimby/LinkBimbyLab"
import { SkillsEvolveLab } from "./SkillsEvolve/SkillsEvolveLab"

vi.mock("@/lib/bim-flow/ollama", async (orig) => ({
  ...(await orig<typeof import("@/lib/bim-flow/ollama")>()),
  listOllamaModels: () => Promise.resolve([]),
}))
vi.mock("@/lib/bim-flow/chat-models", () => ({ chatCrew: () => Promise.resolve(null) }))

function withRouter(ui: ReactElement) {
  const push = vi.fn()
  const router = { push, replace: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }
  render(<AppRouterContext.Provider value={router}>{ui}</AppRouterContext.Provider>)
  return push
}

async function esc() {
  await act(async () => {
    fireEvent.keyDown(window, { key: "Escape" })
    await new Promise((r) => setTimeout(r, 5))
  })
}

describe("LabFrame", () => {
  beforeEach(() => {
    resetAllStores()
    Element.prototype.scrollTo = () => {}
  })

  it.each([
    ["Big models", <BigModelsLab key="b" />],
    ["Critic BIMBY", <CriticBimbyLab key="c" />],
    ["Skills evolver", <SkillsEvolveLab key="s" />],
    ["Inbox BIMBY", <InboxBimbyLab key="i" />],
    ["Link BIMBY", <LinkBimbyLab key="l" />],
    ["Financial BIMBY", <FinanceBimbyLab key="f" />],
  ])("%s draws on the board with a back key to the Agent lab", async (title, ui) => {
    const push = withRouter(ui)
    expect(screen.getByRole("heading", { level: 1, name: title })).toBeTruthy()
    const back = screen.getByRole("link", { name: /Agent lab/ })
    expect(back.getAttribute("href")).toBe("/lab/agents")
    expect(document.querySelector(".lf-side h2")?.textContent).toMatch(/^01/)
    await esc()
    expect(push).toHaveBeenCalledWith("/lab/agents")
  })

  it("the Agent bench goes back to the app, where the Agents desk lives", async () => {
    const push = withRouter(<AgentBench />)
    expect(screen.getByRole("link", { name: /Agents desk/ }).getAttribute("href")).toBe("/")
    await esc()
    expect(push).toHaveBeenCalledWith("/")
  })

  it("Esc lets go of a focused field first, then leaves", async () => {
    const push = withRouter(
      <LabFrame title="T">
        <input aria-label="field" />
      </LabFrame>,
    )
    const field = screen.getByLabelText("field")
    field.focus()
    await esc()
    expect(push).not.toHaveBeenCalled()
    expect(document.activeElement).not.toBe(field)
    await esc()
    expect(push).toHaveBeenCalledWith("/lab/agents")
  })

  it("a page that handles Esc itself keeps it", async () => {
    const push = withRouter(<LabFrame title="T">x</LabFrame>)
    const own = (e: KeyboardEvent) => e.preventDefault()
    window.addEventListener("keydown", own)
    await esc()
    window.removeEventListener("keydown", own)
    expect(push).not.toHaveBeenCalled()
  })

  it("the Agents desk lists the same rooms on every lab, including Self-image", () => {
    withRouter(<AgentsDesk />)
    expect(screen.getByRole("heading", { level: 1, name: "Agent lab" })).toBeTruthy()
    const rooms = screen.getByRole("navigation", { name: "Lab rooms" })
    expect(rooms.querySelector("[data-testid=agents-open-bench]")?.getAttribute("href")).toBe("/lab/agents")
    expect(screen.getByRole("link", { name: "Swarm vote" }).getAttribute("href")).toBe("/lab/swarm-vote")
    expect(screen.getByRole("link", { name: "Self-image" }).getAttribute("href")).toBe("/lab/self-image")
    expect(screen.getByRole("link", { name: "Thought see" }).getAttribute("href")).toBe("/lab/thought-see")
    expect(screen.getByRole("link", { name: "Geniuses" }).getAttribute("href")).toBe("/lab/geniuses")
  })
})
