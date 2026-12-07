import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { useUserSettingsStore } from "@/lib/user-settings-store"
import { HomeLocationField } from "./HomeLocationField"

vi.mock("@/lib/city-search", () => ({
  searchCities: vi.fn(async () => []),
  resolveCityLabel: vi.fn(async (q: string) => q),
}))

describe("HomeLocationField", () => {
  beforeEach(() => {
    localStorage.clear()
    useUserSettingsStore.getState().resetHomeLocation()
  })

  it("starts empty, with no default city", () => {
    render(<HomeLocationField />)
    expect(screen.getByLabelText("City")).toHaveValue("")
    expect(screen.getByText(/stay off/i)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /current location/i })).toBeInTheDocument()
  })
})
