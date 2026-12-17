/**
 * LanguageTutorView — the twenty stays blind, and a new script stays gated.
 * The task store is mocked. The other stores are the real ones, empty.
 */
import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Task } from "@/lib/types"
import type { ModuleView } from "@/lib/modules-store"
import { buildModuleTemplate } from "@/lib/module-templates"
import { createListItem } from "@/lib/item-utils"
import { formatLocalDateKey } from "@/lib/date-utils"
import { LanguageTutorView } from "./LanguageTutorView"

const state = vi.hoisted(() => ({
  tasks: [] as Task[],
  lists: [] as unknown[],
  addTask: vi.fn(),
  updateTask: vi.fn(),
}))

vi.mock("@/lib/task-store", () => ({
  useTaskStore: Object.assign((pick: (s: typeof state) => unknown) => pick(state), {
    getState: () => state,
  }),
}))

describe("Language tutor", () => {
  let view: ModuleView

  beforeEach(() => {
    const built = buildModuleTemplate("language-tutor", 4)
    const sentences = built.lists[0]!
    const planted = {
      ...createListItem("one", [sentences.id]),
      attributes: {
        language: "fr",
        day: formatLocalDateKey(new Date()),
        n: 1,
        draft: "bonjour",
        correction: "SECRET-CORRECTION",
        note: "SECRET-NOTE",
        retry: "",
        hiding: false,
        review: "",
      },
    } as Task
    state.tasks = [planted]
    state.lists = built.lists
    state.addTask.mockReset()
    state.updateTask.mockReset()
    view = built.module.views![0]!
  })

  it("keeps a saved correction off the page while the twenty are still being written", () => {
    render(<LanguageTutorView view={view} />)
    fireEvent.click(screen.getAllByRole("button", { name: "20 phrases" })[0]!)
    expect(screen.getByText(/Pas de dictionnaire/)).toBeTruthy()
    expect(screen.getByDisplayValue("bonjour")).toBeTruthy()
    expect(screen.queryByText("SECRET-CORRECTION")).toBeNull()
    expect(screen.queryByText("SECRET-NOTE")).toBeNull()
    expect(screen.getByRole("button", { name: "Terminer" }).hasAttribute("disabled")).toBe(true)
  })

  it("holds Japanese at the alphabet before conversation", () => {
    render(<LanguageTutorView view={view} />)
    fireEvent.click(screen.getByRole("button", { name: "日本語" }))
    expect(screen.getByText("Hajime ni, hiragana to katakana.")).toBeTruthy()
    expect(screen.getByRole("button", { name: /Kaiwa/ }).hasAttribute("disabled")).toBe(true)
    expect(screen.getByRole("button", { name: /Nijuu bun/ }).hasAttribute("disabled")).toBe(true)
    fireEvent.click(screen.getAllByRole("button", { name: /Moji/ })[0]!)
    expect(screen.getAllByText("あ").length).toBeGreaterThan(0)
  })

  it("lists the French sounds, including the r", () => {
    render(<LanguageTutorView view={view} />)
    fireEvent.click(screen.getByRole("button", { name: "Sons" }))
    expect(screen.getByText(/back of the throat/)).toBeTruthy()
    expect(screen.getByText("rouge")).toBeTruthy()
  })
})
