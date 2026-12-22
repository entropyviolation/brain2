import { beforeEach, describe, expect, it } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { createPerson, ensurePeopleIKnowList } from "@/lib/people-i-know"
import { useReportStore } from "@/lib/report-bimby/store"
import { useTaskStore } from "@/lib/task-store"
import { ReportCard } from "./report-card"

beforeEach(() => {
  useTaskStore.setState({ tasks: [], lists: [] })
  useReportStore.setState({ plans: {}, order: [] })
  const nico = { ...createPerson("Nico Reyes", ensurePeopleIKnowList()), personProfile: { instagram: "nico.nyc" } }
  useTaskStore.getState().addTask(nico)
  useReportStore.getState().put({
    id: "p1",
    text: "",
    at: new Date().toISOString(),
    trace: [],
    effects: [{ id: "e1", kind: "person", title: "New person: Nico", reasoning: [], evidence: [], status: "pending", fields: [
      { key: "name", label: "Name", type: "text", value: "Nico" },
      { key: "instagram", label: "Instagram", type: "text", value: "" },
    ] }],
  })
})

const box = () => screen.getByRole("combobox") as HTMLInputElement
const type = (v: string) => fireEvent.change(box(), { target: { value: v } })

describe("Instagram field on a person block", () => {
  it("suggests known handles as you type and fills the one picked", () => {
    render(<ReportCard reportId="p1" />)
    fireEvent.focus(box())
    type("nic")
    const option = screen.getByRole("option", { name: /@nico\.nyc/ })
    expect(option.textContent).toContain("Nico Reyes")
    fireEvent.mouseDown(option)
    expect(box().value).toBe("nico.nyc")
    expect(useReportStore.getState().plans.p1!.effects[0]!.fields[1]!.value).toBe("nico.nyc")
  })

  it("keeps a new handle as typed", () => {
    render(<ReportCard reportId="p1" />)
    fireEvent.focus(box())
    type("brandnewperson")
    expect(screen.queryByRole("option")).toBeNull()
    fireEvent.keyDown(box(), { key: "Enter" })
    expect(box().value).toBe("brandnewperson")
  })
})

describe("a card with many changes", () => {
  const change = (id: string, over = {}) => ({ id, kind: "line" as const, title: `Change ${id}`, reasoning: ["You said it."], evidence: [], status: "pending" as const, group: "Plans", fields: [{ key: "line", label: "Saved as", type: "text" as const, value: `note: ${id}` }], ...over })
  const put = (effects: ReturnType<typeof change>[]) => useReportStore.getState().put({ id: "p2", text: "", at: new Date().toISOString(), trace: ["Read it."], effects })

  it("starts as rows, puts questions first, and leaves them out of Accept all", () => {
    put([change("a"), change("b"), change("c", { ask: "Are you at home?" })])
    render(<ReportCard reportId="p2" />)
    expect(screen.queryByLabelText("Saved as")).toBeNull()
    expect(screen.getAllByRole("heading").map((h) => h.textContent)).toEqual(["To check", "Plans"])
    expect(screen.getByRole("button", { name: "Yes" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Accept all 2" })).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: /Change a/ }))
    expect(screen.getByLabelText("Saved as")).toBeTruthy()
  })

  it("is one line once everything is decided", () => {
    put(["a", "b", "c", "d"].map((id) => change(id, { status: id === "d" ? "rejected" : "applied", result: "Noted." }) as never))
    const { container } = render(<ReportCard reportId="p2" />)
    expect(container.querySelector("summary")!.textContent).toBe("✓ Saved 3 · left out 1")
    expect(container.querySelector("details")!.open).toBe(false)
    expect(screen.queryByText("Noted.")).toBeNull()
  })
})
