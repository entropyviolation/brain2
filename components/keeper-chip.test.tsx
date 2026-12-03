import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it } from "vitest"
import { resetLocalStorage } from "@/tests/test-utils"
import { useBabyAnimalsStore } from "@/lib/baby-animals-store"
import { useGeniusesStore } from "@/lib/geniuses/store"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { ItemKeeperChip, KeeperChip } from "./keeper-chip"

const card = (id: string, animalId: string, displayName: string) => ({
  id,
  animalId,
  displayName,
  query: displayName,
  sourceUrl: "https://cdn.example/a.jpg",
  via: "upload" as const,
  uri: "https://cdn.example/a.jpg",
  foundAt: "2026-12-01T12:00:00.000Z",
})

describe("KeeperChip", () => {
  beforeEach(() => {
    resetLocalStorage()
    useGeniusesStore.setState({ geniuses: [], talks: [], meetings: [] })
    useBabyAnimalsStore.setState({ photos: [card("p1", "pack-pip", "Pip"), card("p2", "pack-ola", "Ola")] })
  })

  it("makes a friend card the keeper, hands it over, and lets go", () => {
    render(<KeeperChip target={{ kind: "operation", id: "kitchen" }} title="Kitchen remodel" />)
    fireEvent.click(screen.getByRole("button", { name: "Give this a keeper" }))
    fireEvent.click(screen.getByRole("button", { name: /^Pip/ }))
    expect(screen.getByRole("status").textContent).toBe("Pip keeps Kitchen remodel now.")
    expect(screen.getByRole("button", { name: /Kept by Pip/ })).toBeTruthy()
    const pip = useGeniusesStore.getState().geniuses.find((g) => g.animalId === "pack-pip")!
    expect(pip).toMatchObject({ name: "Pip", area: "Kitchen remodel", origin: "operation" })
    expect(pip.bindings.rootItemIds).toEqual(["kitchen"])

    fireEvent.click(screen.getByRole("button", { name: /^Ola/ }))
    expect(screen.getByRole("button", { name: /Kept by Ola/ })).toBeTruthy()
    expect(useGeniusesStore.getState().geniuses.find((g) => g.id === pip.id)!.bindings.rootItemIds).toEqual([])

    fireEvent.click(screen.getByRole("button", { name: "Ola lets go" }))
    expect(screen.getByRole("button", { name: "Give this a keeper" })).toBeTruthy()
  })

  it("shows on a project item (top level, with steps) and an Operation, never on a plain step", () => {
    const t = (id: string, extra: Partial<Task> = {}) => ({ id, title: id, lists: [], completed: false, stage: "list", ...extra }) as unknown as Task
    const album = t("album", { title: "Album" })
    const mix = t("mix", { parentTaskId: "album" } as Partial<Task>)
    const socks = t("socks")
    const kiln = t("kiln", { title: "Kiln", type: "operation" } as Partial<Task>)
    useTaskStore.setState({ tasks: [album, mix, socks, kiln] })
    const { rerender } = render(<ItemKeeperChip task={album} />)
    fireEvent.click(screen.getByRole("button", { name: "Give this a keeper" }))
    fireEvent.click(screen.getByRole("button", { name: /^Pip/ }))
    const pip = useGeniusesStore.getState().geniuses.find((g) => g.animalId === "pack-pip")!
    expect(pip).toMatchObject({ area: "Album", origin: "project" })
    expect(pip.bindings.rootItemIds).toEqual(["album"])
    rerender(<ItemKeeperChip task={mix} />)
    expect(screen.queryByRole("button", { name: /keeper|Kept by/ })).toBeNull()
    rerender(<ItemKeeperChip task={socks} />)
    expect(screen.queryByRole("button", { name: /keeper|Kept by/ })).toBeNull()
    rerender(<ItemKeeperChip task={kiln} />)
    expect(screen.getByRole("button", { name: "Give this a keeper" })).toBeTruthy()
  })
})
