import { describe, it, expect, vi, beforeEach } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"

const auth = vi.hoisted(() => ({ hub: "", up: true }))

vi.mock("@/components/Auth/ocean-lobby", () => ({ OceanLobby: () => null }))
vi.mock("@/lib/auth", () => ({
  defaultHubUrl: () => auth.hub,
  cleanHubUrl: (u: string) => u,
  authStatus: async () =>
    auth.up ? { ok: true, accounts: 1, ownerClaimed: true, canClaimOwner: false } : { ok: false, accounts: 0, ownerClaimed: false, canClaimOwner: false },
  logIn: async () => ({ ok: true }),
  signUp: async () => ({ ok: true }),
}))

import { LoginScreen } from "./LoginScreen"

describe("LoginScreen hub address", () => {
  beforeEach(() => {
    auth.up = true
    auth.hub = window.location.origin
  })

  it("never asks when the page is served by the hub", async () => {
    render(<LoginScreen />)
    await waitFor(() => expect(screen.getByLabelText("Email or username")).toBeTruthy())
    expect(screen.queryByText("Hub address")).toBeNull()
    expect(screen.queryByText("Use another hub")).toBeNull()
  })

  it("uses the app's known hub without asking when it answers", async () => {
    auth.hub = "http://100.64.0.1:3000"
    render(<LoginScreen />)
    await screen.findByText("Use another hub")
    expect(screen.queryByText("Hub address")).toBeNull()
    fireEvent.click(screen.getByText("Use another hub"))
    expect(screen.getByText("Hub address")).toBeTruthy()
  })

  it("asks for the address only when the known hub does not answer", async () => {
    auth.hub = "http://100.64.0.1:3000"
    auth.up = false
    render(<LoginScreen />)
    await screen.findByText("Hub address")
    expect(screen.getByText(/No Brain2 Mac answers there/)).toBeTruthy()
  })
})
