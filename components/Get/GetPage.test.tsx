import { render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { GetPage } from "./GetPage"
import { DesktopUpdateHost } from "@/components/Release/DesktopUpdateHost"

afterEach(() => {
  vi.unstubAllGlobals()
  delete (window as unknown as { desktop?: unknown }).desktop
})

describe("/get", () => {
  it("offers the newest Mac build from this hub", async () => {
    const latest = {
      ok: true,
      manifest: { version: "1.20261206.1435", builtAt: "2026-12-06T22:35:00Z", notes: ["Lists: a new filter."] },
      files: {
        "mac-arm64-dmg": { name: "Brain2-1.20261206.1435-mac-arm64.dmg", size: 412_000_000, url: "/api/releases/file/1.20261206.1435/Brain2-1.20261206.1435-mac-arm64.dmg" },
        "iphone-kit": { name: "k.tar.gz", size: 9_000_000, url: "/api/releases/file/1.20261206.1435/k.tar.gz" },
      },
    }
    const fetchMock = vi.fn(async () => ({ json: async () => latest }))
    vi.stubGlobal("fetch", fetchMock)
    render(<GetPage />)
    const link = await screen.findByText("Download for Mac")
    expect(link.getAttribute("href")).toBe(`${window.location.origin}/api/releases/file/1.20261206.1435/Brain2-1.20261206.1435-mac-arm64.dmg`)
    expect(fetchMock).toHaveBeenCalledWith(`${window.location.origin}/api/releases/latest`, expect.anything())
    expect(screen.getByText("412 MB")).toBeTruthy()
    expect(screen.getByText("Lists: a new filter.")).toBeTruthy()
    expect(screen.queryByText(/no iPhone kit/)).toBeNull()
  })

  it("says when nothing is published", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ json: async () => ({ ok: false, error: "No build published yet." }) })))
    render(<GetPage />)
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/No build published/))
    expect(screen.queryByText("Download for Mac")).toBeNull()
  })
})

describe("update key", () => {
  it("draws nothing outside a downloaded desktop app", () => {
    const { container } = render(<DesktopUpdateHost />)
    expect(container.innerHTML).toBe("")
  })

  it("shows one Update key when the hub has a newer build", async () => {
    const updateNow = vi.fn(async () => ({ phase: "downloading" }))
    ;(window as unknown as { desktop: unknown }).desktop = {
      updates: {
        get: async () => ({ phase: "available", latest: { version: "v2", builtAt: "2026-12-06T22:35:00Z", notes: [] } }),
        useHub: async () => true,
        onState: () => () => {},
        updateNow,
      },
    }
    render(<DesktopUpdateHost />)
    const key = await screen.findByText("Update")
    key.click()
    expect(updateNow).toHaveBeenCalledTimes(1)
  })
})
