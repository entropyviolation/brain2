import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { FriendDetailsPanel } from "@/components/friend-details"
import { useBabyAnimalsStore } from "@/lib/baby-animals-store"
import { useGeniusesStore } from "@/lib/geniuses/store"
import { useTaskStore } from "@/lib/task-store"
import { resetLocalStorage } from "@/tests/test-utils"
import type { BabyAnimalPhoto } from "@/lib/baby-animal-photos"

const photo: BabyAnimalPhoto = {
  id: "p-hedge",
  animalId: "hedgehog",
  displayName: "Little Baby Hedgehog",
  query: "hedgehog",
  sourceUrl: "https://cdn.example/h.jpg",
  via: "pack",
  uri: "https://cdn.example/h.jpg",
  foundAt: "2026-09-20T12:00:00.000Z",
}

describe("FriendDetailsPanel", () => {
  beforeEach(() => {
    resetLocalStorage()
    // Starter geniuses wear species ids as placeholder faces; this suite is about a plain friend card.
    useGeniusesStore.setState({ geniuses: [], talks: [], meetings: [] })
    useBabyAnimalsStore.getState().resetGallery()
    useTaskStore.getState().clearAllData()
    useTaskStore.getState().setLists([
      { id: "garden", name: "Garden", color: "#6a8", createdAt: new Date("2026-09-01") },
    ])
  })

  it("keeps Save off until a title love changes, then saves without closing", async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<FriendDetailsPanel photo={photo} onClose={onClose} />)

    expect(screen.queryByRole("button", { name: "Save personality" })).not.toBeInTheDocument()

    await user.click(screen.getByRole("tab", { name: "Personality" }))
    await user.type(screen.getByLabelText("Add a title love"), "reading")
    await user.keyboard("{Enter}")
    expect(screen.getByRole("button", { name: "Remove reading" })).toBeInTheDocument()
    const save = screen.getByRole("button", { name: "Save personality" })
    expect(save).toBeEnabled()

    await user.click(screen.getByRole("checkbox", { name: "Add to Garden" }))
    await user.click(save)

    const stored = useBabyAnimalsStore.getState().personalities.hedgehog
    expect(stored?.titleLoves).toContain("reading")
    expect(stored?.listBias.garden).toBe(50)
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.queryByRole("button", { name: "Save personality" })).not.toBeInTheDocument()
    expect(screen.getByText("Saved")).toBeInTheDocument()
  })

  it("labels the preview Chat, folds personality, and opens a mission card", async () => {
    const user = userEvent.setup()
    useBabyAnimalsStore.getState().offerMission({
      animalId: "hedgehog",
      displayName: "Little Baby Hedgehog",
      title: "Brush fur",
      line: "Tick Brush fur today.",
      blurb: "Habit",
      source: "habit",
      taskId: "habit:h1",
      kind: "mission",
      points: 5,
      effect: "whisper",
    })
    render(<FriendDetailsPanel photo={photo} onClose={vi.fn()} />)

    expect(screen.getByRole("button", { name: "Chat" })).toHaveAttribute(
      "title",
      "Preview a line with these settings. Nothing is logged.",
    )

    expect(screen.queryByRole("slider", { name: "Habits" })).not.toBeInTheDocument()
    await user.click(screen.getByRole("tab", { name: "Personality" }))
    expect(screen.getByRole("slider", { name: "Habits" })).toBeInTheDocument()
    await user.click(screen.getByRole("tab", { name: "Today" }))

    await user.click(screen.getByRole("button", { name: "Open mission Brush fur" }))
    expect(screen.getByRole("dialog", { name: "Mission from Little Baby Hedgehog" })).toBeInTheDocument()
    expect(screen.getByText("Tick Brush fur today.")).toBeInTheDocument()
    expect(screen.getAllByRole("button", { name: "Accept mission" }).length).toBeGreaterThan(0)
    expect(screen.getByRole("button", { name: "Something smaller" })).toBeInTheDocument()
  })

  it("asks before closing a dirty draft", async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false)
    render(<FriendDetailsPanel photo={photo} onClose={onClose} />)

    await user.click(screen.getByRole("tab", { name: "Personality" }))
    await user.type(screen.getByLabelText("Add a title love"), "reading")
    await user.keyboard("{Enter}")
    await user.click(screen.getByRole("button", { name: "Close" }))
    expect(confirm).toHaveBeenCalledWith("Discard unsaved personality changes?")
    expect(onClose).not.toHaveBeenCalled()

    confirm.mockReturnValue(true)
    await user.click(screen.getByRole("button", { name: "Close" }))
    expect(onClose).toHaveBeenCalledOnce()
    confirm.mockRestore()
  })
  it("puts a genius's area, status and visit on the Today page", () => {
    useGeniusesStore.setState({
      geniuses: [
        {
          id: "g-pip",
          name: "Pip",
          animalId: "hedgehog",
          area: "Garden and rest",
          charter: "A garden that feeds us.",
          bindings: { objectiveIds: [], goalIds: [], listIds: [], habitIds: [], rootItemIds: [] },
          notes: [],
          origin: "goal",
          status: "active",
          createdAt: "2026-12-04T12:00:00.000Z",
        },
      ],
      talks: [],
      meetings: [],
    })
    render(<FriendDetailsPanel photo={photo} onClose={vi.fn()} />)

    expect(screen.getByRole("heading", { name: "Pip" })).toBeInTheDocument()
    expect(screen.getAllByText("Genius of Garden and rest").length).toBeGreaterThan(0)
    expect(screen.getByText("A garden that feeds us.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Visit Pip" })).toBeInTheDocument()
  })

})
