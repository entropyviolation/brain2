/**
 * AppHeader — pinned mill title bar (Nav + friend jewel + pale silver keycaps).
 * Clusters share one flex line. Free width widens Rituals, System, and
 * Capture up to a cap; the clusters stay packed. Narrower than the caps,
 * clusters wrap. A cluster wider than the shell scrolls inside its bay.
 * Keys do not flex-shrink. System icon keys are the gear, question mark,
 * search glass, and reminder bell. Capture is Now, Inbox, and Quick Add. The live now well is a peer
 * of those keys, inside Capture, and absent when idle. Metrics is on Current moment.
 */
import { act, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { resetLocalStorage } from "@/tests/test-utils"
import { useBabyAnimalsStore } from "@/lib/baby-animals-store"
import { useTaskStore } from "@/lib/task-store"
import { rollBabyAnimalFriend } from "@/lib/baby-animal-friend"
import { useGeniusesStore } from "@/lib/geniuses/store"
import { useUiNamesStore } from "@/lib/ui-names-store"
import { AppHeader } from "./AppHeader"
import { resetScreenHistoryForTests } from "@/lib/screen-history-controller"
import { OPERATION_ATTR, OPERATION_TYPE_ID } from "@/lib/operation-types"
import {
  startWorkingOnOperation,
  stopWorkingOnOperation,
} from "@/lib/operation-work-session"
import type { Task } from "@/lib/types"

vi.mock("@/lib/baby-animal-friend", () => ({
  rollBabyAnimalFriend: vi.fn(async () => null),
  requestBabyAnimalFriend: vi.fn(async () => null),
  uploadFriendPicture: vi.fn(),
  ensureWeeklyFriend: vi.fn(async () => null),
}))

vi.mock("@/components/Home/Tracking/time-grid", () => ({
  TimeGrid: () => <div data-testid="time-grid" />,
}))

const friend = {
  id: "p-hedge",
  animalId: "hedgehog",
  displayName: "Little Baby Hedgehog",
  query: "cute baby hedgehog",
  sourceUrl: "https://cdn.example/h.jpg",
  via: "openverse" as const,
  uri: "https://cdn.example/h.jpg",
  foundAt: "2026-09-20T12:00:00.000Z",
}

function inboxTask(): Task {
  return {
    id: "inbox-1",
    description: "Untitled idea",
    stage: "inbox",
    createdAt: new Date(),
    estimatedDuration: 1,
    cognitiveLoad: 1,
    urgency: 3,
    importance: 3,
    dependencies: [],
    context: "@inbox",
    entropy: 0.5,
    rewardValue: 5,
    completed: false,
    lists: [],
    allowPartialCompletion: false,
    minimumChunkSize: 15,
  }
}

describe("AppHeader", () => {
  beforeEach(() => {
    resetLocalStorage()
    resetScreenHistoryForTests()
    useBabyAnimalsStore.getState().resetGallery()
    useBabyAnimalsStore.getState().addAndWear(friend)
    // A plain friend: no genius wears the hedgehog face here (the default pool has one).
    useGeniusesStore.setState({ geniuses: [] })
    useTaskStore.getState().clearAllData()
    useTaskStore.getState().addTask(inboxTask())
    useUiNamesStore.setState({ mode: "off" })
    vi.mocked(rollBabyAnimalFriend).mockClear()
  })

  it("houses BRAIN2, today's friend, and grouped action keys in one cabinet", async () => {
    render(<AppHeader onTaskSelect={() => {}} />)

    const header = screen.getByTestId("app-header")
    expect(header).toHaveClass("b2-shell")
    expect(header).toHaveAttribute("data-pin", "viewport")
    expect(header.querySelector(".b2-shell-power")).toBeTruthy()
    expect(header.querySelector(".b2-shell-caption-mill")).toBeTruthy()
    expect(header.querySelector(".b2-shell-shelf")).toBeTruthy()
    expect(screen.getByRole("heading", { name: "BRAIN2" })).toBeInTheDocument()
    expect(await screen.findByText("Little Baby Hedgehog")).toBeInTheDocument()
    expect(screen.getByRole("toolbar", { name: "Global actions" })).toBeInTheDocument()
    expect(screen.getByRole("group", { name: "Nav" })).toBeInTheDocument()
    expect(screen.getByTestId("header-nav-back")).toBeDisabled()
    expect(screen.getByTestId("header-nav-forward")).toBeDisabled()
    expect(screen.getByRole("group", { name: /^Friend/ })).toBeInTheDocument()
    expect(screen.getByRole("group", { name: "Rituals" })).toBeInTheDocument()
    expect(screen.getByRole("group", { name: "System" })).toBeInTheDocument()
    expect(screen.getByRole("group", { name: "Capture" })).toBeInTheDocument()

    for (const name of [/rituals/i, "Settings", "Names help mode", "Search", "Reminders", "Now", /^Inbox/, /^Quick Add/]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument()
    }

    for (const name of [/^Metrics/, /^Ingest/, /^Bulk Add/, /^From Notes/, /^Phone Notes/]) {
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument()
    }

    expect(screen.getByRole("button", { name: "Settings" })).toHaveClass("b2-shell-icon")
    expect(screen.getByRole("button", { name: "Settings" })).toHaveAttribute("title", "Settings")
    expect(screen.getByRole("button", { name: "Search" })).toHaveClass("b2-shell-icon")
    expect(screen.getByRole("button", { name: "Search" })).toHaveAttribute("title", "Search")

    expect(screen.getByRole("button", { name: /rituals/i })).toHaveAttribute(
      "title",
      expect.stringMatching(/ritual/i),
    )
    expect(screen.getByRole("button", { name: /^Inbox/ })).toHaveAttribute("title", "1 to revisit")
    expect(screen.getByRole("button", { name: /Quick Add/i })).toHaveClass("b2-shell-go")
    expect(screen.getByTestId("app-header")).toHaveAttribute("data-ui-name", "App header")
    expect(screen.getByTestId("app-header")).toHaveAttribute("data-ui-docs", "components/README.md")
    expect(screen.getByRole("group", { name: "Capture" })).toHaveAttribute("data-ui-name", "Capture")
    expect(screen.getByRole("group", { name: "Capture" })).toHaveAttribute("data-ui-docs", "components/README.md")
    expect(screen.queryByTestId("header-now-box")).not.toBeInTheDocument()
    expect(screen.getByRole("group", { name: "System" }).querySelector(".b2-shell-now")).toBeNull()
    const nowKey = screen.getByRole("button", { name: "Now" })
    expect(screen.getByRole("group", { name: "Capture" })).toContainElement(nowKey)
    expect(screen.getByRole("group", { name: "System" })).not.toContainElement(nowKey)
  })

  it("places a live now well inside Capture, not System", async () => {
    useTaskStore.getState().addTask({
      id: "op_1",
      description: "Foxtide rebuild",
      type: OPERATION_TYPE_ID,
      stage: "clarified",
      createdAt: new Date("2026-01-01"),
      completed: false,
      lists: [],
      attributes: { [OPERATION_ATTR.stage]: "active" },
      links: [],
    })
    startWorkingOnOperation("op_1")

    const { unmount } = render(<AppHeader onTaskSelect={() => {}} />)
    try {
      const system = screen.getByRole("group", { name: "System" })
      const capture = screen.getByRole("group", { name: "Capture" })
      const now = await screen.findByTestId("header-now-box")
      const keys = capture.querySelector(".b2-shell-keys")

      expect(capture).toContainElement(now)
      expect(now.parentElement).toBe(capture)
      expect(system).not.toContainElement(now)
      expect(system.nextElementSibling).not.toBe(now)
      expect(keys).toBeTruthy()
      expect(now.compareDocumentPosition(keys as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(screen.getByText("Foxtide rebuild")).toBeInTheDocument()
      expect(screen.getByRole("button", { name: /Stop Foxtide rebuild/i })).toBeInTheDocument()
      expect(screen.getByRole("button", { name: /Pause Foxtide rebuild/i })).toBeInTheDocument()
    } finally {
      unmount()
      stopWorkingOnOperation()
    }
  })

  it("wraps clusters at label width instead of shrinking their keys", () => {
    render(<AppHeader onTaskSelect={() => {}} />)
    const header = screen.getByTestId("app-header")
    const body = header.querySelector(".b2-shell-body") as HTMLElement
    const rail = screen.getByRole("toolbar", { name: "Global actions" })
    const capture = screen.getByRole("group", { name: "Capture" })
    const keys = capture.querySelector(".b2-shell-keys") as HTMLElement
    const inbox = screen.getByRole("button", { name: /^Inbox/ })
    const quickAdd = screen.getByRole("button", { name: /Quick Add/i })

    const stage = header.querySelector(".b2-shell-stage") as HTMLElement

    expect(getComputedStyle(body).flexWrap).toBe("wrap")
    expect(getComputedStyle(body).justifyContent).toBe("center")
    expect(getComputedStyle(stage).display).toBe("contents")
    expect(getComputedStyle(stage).maxWidth).toContain("100%")
    expect(getComputedStyle(rail).display).toBe("contents")
    expect(getComputedStyle(capture).flexShrink).toBe("0")
    expect(getComputedStyle(capture).maxWidth).toContain("100%")
    expect(getComputedStyle(inbox).maxWidth).toContain("max-content")
    expect(getComputedStyle(keys).flexWrap).toBe("nowrap")
    expect(getComputedStyle(keys).overflowX).toBe("auto")
    expect(getComputedStyle(keys).justifyContent).toBe("flex-start")
    expect(getComputedStyle(inbox).flexShrink).toBe("0")
    expect(getComputedStyle(inbox).minWidth).toContain("max-content")
    expect(getComputedStyle(inbox).whiteSpace).toBe("nowrap")
    expect(getComputedStyle(quickAdd).marginLeft).toBe("0px")
  })

  it("presses the question mark to set names mode and strikes the mark while on", async () => {
    const user = userEvent.setup()
    render(<AppHeader onTaskSelect={() => {}} />)
    const names = screen.getByRole("button", { name: "Names help mode" })
    expect(names).toHaveAttribute("aria-pressed", "false")
    expect(names).toHaveAttribute("title", "Names help mode")
    expect(names.querySelector(".b2-shell-glyph-strike")).toBeNull()

    await user.click(names)
    expect(names).toHaveAttribute("aria-pressed", "true")
    expect(names).toHaveAttribute("title", "Names help mode")
    expect(names.querySelector(".b2-shell-glyph-strike")).toBeTruthy()
    expect(useUiNamesStore.getState().mode).toBe("names")

    await user.click(names)
    expect(names).toHaveAttribute("aria-pressed", "false")
    expect(names.querySelector(".b2-shell-glyph-strike")).toBeNull()
    expect(useUiNamesStore.getState().mode).toBe("off")
  })

  it("shows CODE DOCUMENTATION only while names mode is on and opens the docs reader", async () => {
    const user = userEvent.setup()
    const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
      const href = String(url)
      if (href === "/api/code-docs") {
        return new Response(
          JSON.stringify({
            ok: true,
            missing: false,
            files: [{ path: "README.md", name: "README.md", dir: "", kind: "markdown", bytes: 24 }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        )
      }
      if (href.includes("README.md")) return new Response("# Docs home\n\nHello from the vault.", { status: 200 })
      return new Response("missing", { status: 404 })
    })
    vi.stubGlobal("fetch", fetchMock)
    render(<AppHeader onTaskSelect={() => {}} />)
    expect(screen.queryByRole("button", { name: "CODE DOCUMENTATION" })).toBeNull()
    await user.click(screen.getByRole("button", { name: "Names help mode" }))
    await user.click(screen.getByRole("button", { name: "CODE DOCUMENTATION" }))
    expect(await screen.findByText("Hello from the vault.")).toBeTruthy()
    expect(screen.getByTestId("code-docs-viewer")).toBeTruthy()
    expect(useUiNamesStore.getState().mode).toBe("off")
    const names = screen.getByRole("button", { name: "Names help mode", hidden: true })
    expect(names).toHaveAttribute("aria-pressed", "false")
    expect(screen.queryByRole("button", { name: "CODE DOCUMENTATION" })).toBeNull()
    await act(async () => {
      names.click()
    })
    expect(useUiNamesStore.getState().mode).toBe("off")
    vi.unstubAllGlobals()
  })

  it("puts history beside the brand and Quick Add to the left of Menu", () => {
    const onCaptureOpenChange = vi.fn()
    render(<AppHeader onTaskSelect={() => {}} onCaptureOpenChange={onCaptureOpenChange} />)
    const header = screen.getByTestId("app-header")
    const nav = screen.getByTestId("header-nav")
    const tools = header.querySelector(".b2-shell-phone-tools")
    const plus = header.querySelector<HTMLElement>(".b2-shell-plus")
    const menu = header.querySelector<HTMLElement>(".b2-shell-menu")

    expect(tools).toBeTruthy()
    expect(nav.closest(".b2-shell-phone-tools")).toBeNull()
    expect(plus).toHaveAttribute("aria-label", "Quick Add")
    expect(tools).toContainElement(plus)
    expect(tools).toContainElement(menu)
    expect((plus as Node).compareDocumentPosition(menu as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    act(() => {
      ;(plus as HTMLButtonElement).click()
    })
    expect(onCaptureOpenChange).toHaveBeenCalledWith(true)
    expect(header).toHaveAttribute("data-tools", "closed")
  })

  it("opens a menu for the destinations that are not the section switcher", () => {
    render(<AppHeader onTaskSelect={() => {}} />)
    // The phone toolbar is display:none at desktop width, so it has no accessible name to query by.
    const menu = screen.getByTestId("app-header").querySelector<HTMLButtonElement>(".b2-shell-menu")!
    expect(menu).toHaveAttribute("aria-label", "Menu")
    expect(menu).toHaveAttribute("aria-expanded", "false")
    expect(menu).toHaveAttribute("aria-controls", "b2-shell-tools")
    expect(screen.getByTestId("app-header")).toHaveAttribute("data-tools", "closed")
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()

    act(() => {
      menu.click()
    })
    expect(menu).toHaveAttribute("aria-expanded", "true")
    expect(screen.getByTestId("app-header")).toHaveAttribute("data-tools", "open")
    expect(screen.getByRole("dialog", { name: "Menu" })).toBe(document.getElementById("b2-shell-tools"))

    act(() => {
      menu.click()
    })
    expect(screen.getByTestId("app-header")).toHaveAttribute("data-tools", "closed")
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("reloads the page from Refresh, opposite Close in the menu", () => {
    const reload = vi.fn()
    vi.stubGlobal("location", { reload })
    render(<AppHeader onTaskSelect={() => {}} />)
    const refresh = screen.getByText("Refresh").closest("button")
    const close = screen.getByText("Close").closest("button")
    expect(refresh).toBeTruthy()
    expect(close).toBeTruthy()
    expect(refresh?.parentElement).toBe(close?.parentElement)
    expect(refresh?.parentElement?.className).toContain("b2-shell-sheet-bar")
    expect(refresh?.parentElement?.firstElementChild).toBe(refresh)
    expect(refresh?.parentElement?.lastElementChild).toBe(close)
    act(() => {
      refresh?.click()
    })
    expect(reload).toHaveBeenCalledOnce()
    vi.unstubAllGlobals()
  })

  it("opens search from the magnifying-glass key", async () => {
    const user = userEvent.setup()
    const onOpenSearch = vi.fn()
    render(<AppHeader onTaskSelect={() => {}} onOpenSearch={onOpenSearch} />)
    await user.click(screen.getByRole("button", { name: "Search" }))
    expect(onOpenSearch).toHaveBeenCalledOnce()
  })
})
