import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { freePhoneWebStorage } from "./phone-storage"

vi.mock("@/lib/phone-device", () => ({ isPhoneWebStorage: () => true }))

const store = new Map<string, string>()

beforeEach(() => {
  store.clear()
  vi.stubGlobal("localStorage", {
    get length() {
      return store.size
    },
    key: (i: number) => [...store.keys()][i] ?? null,
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("freePhoneWebStorage", () => {
  it("drops a fat side vault and keeps the BIM chat copy", () => {
    store.set("bimchat-transcript", "x".repeat(120_000))
    store.set("bimchat-sync", "y".repeat(120_000))
    store.set("brain2-telegram", "z".repeat(120_000))
    expect(freePhoneWebStorage("brain2-task-storage")).toBe(1)
    expect(store.has("bimchat-transcript")).toBe(true)
    expect(store.has("bimchat-sync")).toBe(true)
    expect(store.has("brain2-telegram")).toBe(false)
  })
})
