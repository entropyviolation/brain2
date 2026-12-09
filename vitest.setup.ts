import "@testing-library/jest-dom/vitest"
import { configure } from "@testing-library/dom"
import { afterEach, vi } from "vitest"

// findBy / waitFor wait up to 4s (default 1s): lazy views load slower when the whole suite runs at once.
// Still under the 5s test timeout.
configure({ asyncUtilTimeout: 4000 })

// Radix and Zustand persist expect a browser-like localStorage in tests.
const localStorageMock = (() => {
  let store: Record<string, string> = {}
  return {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => {
      store[key] = String(value)
    },
    removeItem: (key: string) => {
      delete store[key]
    },
    clear: () => {
      store = {}
    },
    key: (index: number) => Object.keys(store)[index] ?? null,
    get length() {
      return Object.keys(store).length
    },
  }
})()

if (typeof window !== "undefined") Object.defineProperty(window, "localStorage", { value: localStorageMock })

// matchMedia is used by some UI primitives
if (typeof window !== "undefined") Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }),
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

// Radix Select (components/ui/select.tsx) needs these in jsdom.
if (typeof Element !== "undefined") {
  const proto = Element.prototype as unknown as Record<string, unknown>
  proto.hasPointerCapture ??= () => false
  proto.setPointerCapture ??= () => {}
  proto.releasePointerCapture ??= () => {}
  proto.scrollIntoView ??= () => {}
}
