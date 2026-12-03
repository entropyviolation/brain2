import { beforeEach, describe, expect, it } from "vitest"
import { USER_SCOPE_BOOT_SCRIPT, USER_KEY, SESSION_KEY, HUB_URL_KEY } from "@/lib/user-scope"

/**
 * The test setup replaces `window.localStorage` with a plain object, so the
 * boot script runs against its own fake window with a real Storage-shaped
 * prototype. `window` inside the script is the parameter.
 */
class FakeStorage {
  m = new Map<string, string>()
}
type FakeWin = {
  Storage: typeof FakeStorage
  localStorage: FakeStorage & Storage
  fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
  Headers: typeof Headers
  Request: typeof Request
  StorageEvent: typeof StorageEvent
  location: { href: string; origin: string }
  navigator: Record<string, unknown>
  addEventListener: (type: string, fn: unknown) => void
  removeEventListener: (type: string, fn: unknown) => void
  __brain2UserScope?: { id: string }
}

let raw: Map<string, string>
let win: FakeWin
let fetchCalls: Array<{ url: string; user: string | null; session: string | null }>

function makeWin(): FakeWin {
  class S extends FakeStorage {}
  const P = S.prototype as unknown as Storage
  Object.assign(P, {
    getItem(this: FakeStorage, k: string) {
      return this.m.has(k) ? this.m.get(k)! : null
    },
    setItem(this: FakeStorage, k: string, v: string) {
      this.m.set(k, String(v))
    },
    removeItem(this: FakeStorage, k: string) {
      this.m.delete(k)
    },
    key(this: FakeStorage, i: number) {
      return [...this.m.keys()][i] ?? null
    },
    clear(this: FakeStorage) {
      this.m.clear()
    },
  })
  Object.defineProperty(P, "length", {
    configurable: true,
    get(this: FakeStorage) {
      return this.m.size
    },
  })
  const ls = new S() as FakeStorage & Storage
  raw = ls.m
  fetchCalls = []
  return {
    Storage: S,
    localStorage: ls,
    fetch: async (input, init) => {
      fetchCalls.push({ url: String(input), user: new Headers(init?.headers).get("X-Brain2-User"), session: new Headers(init?.headers).get("X-Brain2-Session") })
      return new Response("{}")
    },
    Headers,
    Request,
    StorageEvent,
    location: { href: "http://localhost:3000/", origin: "http://localhost:3000" },
    navigator: {},
    addEventListener: () => {},
    removeEventListener: () => {},
  }
}

function boot(user: string | null) {
  if (user) raw.set(USER_KEY, user)
  new Function("window", USER_SCOPE_BOOT_SCRIPT)(win)
  return win.localStorage
}

function keysOf(ls: Storage): string[] {
  const out: string[] = []
  for (let i = 0; i < ls.length; i++) out.push(ls.key(i)!)
  return out.sort()
}

describe("user scope boot script", () => {
  beforeEach(() => {
    win = makeWin()
  })

  it("leaves user 1's keys exactly where they were", () => {
    const ls = boot(null)
    ls.setItem("brain2-task-storage", "owner")
    expect([...raw.keys()]).toEqual(["brain2-task-storage"])
    expect(ls.getItem("brain2-task-storage")).toBe("owner")
    expect(win.__brain2UserScope?.id).toBe("1")
  })

  it("gives user 2 a separate vault and hides user 1's keys", () => {
    raw.set("brain2-task-storage", "owner")
    raw.set("brain2-goals-store", "owner goals")
    const ls = boot("2")
    expect(ls.getItem("brain2-task-storage")).toBeNull()
    ls.setItem("brain2-task-storage", "two")
    expect(ls.getItem("brain2-task-storage")).toBe("two")
    expect(raw.get("brain2-task-storage")).toBe("owner")
    expect(raw.get("b2user:2:brain2-task-storage")).toBe("two")
    expect(keysOf(ls)).toEqual(["brain2-task-storage", USER_KEY].sort())
    ls.removeItem("brain2-task-storage")
    expect(raw.get("brain2-task-storage")).toBe("owner")
  })

  it("never shows or clears user 2's keys while user 1 is active", () => {
    raw.set("b2user:2:brain2-task-storage", "two")
    const ls = boot(null)
    ls.setItem("brain2-lists", "owner")
    expect(keysOf(ls)).toEqual(["brain2-lists"])
    ls.clear()
    expect(raw.get("b2user:2:brain2-task-storage")).toBe("two")
    expect(raw.has("brain2-lists")).toBe(false)
  })

  it("keeps the selector unscoped so switching back works", () => {
    const ls = boot("2")
    ls.setItem(USER_KEY, "1")
    expect(raw.get(USER_KEY)).toBe("1")
  })

  it("sends the session and user to this origin and the signed-in hub only", async () => {
    raw.set(SESSION_KEY, "tok-123")
    raw.set(HUB_URL_KEY, "http://192.168.1.5:3000")
    boot("2")
    await win.fetch("/api/persist", { headers: { Accept: "application/json" } })
    await win.fetch("http://192.168.1.5:3000/api/persist")
    await win.fetch("http://10.0.0.9:3000/api/persist")
    await win.fetch("http://127.0.0.1:11434/api/chat")
    await win.fetch("https://example.com/api/x")
    expect(fetchCalls.map((c) => [c.user, c.session])).toEqual([
      ["2", "tok-123"],
      ["2", "tok-123"],
      ["2", null],
      [null, null],
      [null, null],
    ])
  })

  it("sends user 1's session without a user claim", async () => {
    raw.set(SESSION_KEY, "tok-1")
    boot(null)
    await win.fetch("/api/persist")
    expect(fetchCalls[0]).toMatchObject({ user: null, session: "tok-1" })
  })

  it("keeps the session, account and hub address unscoped", () => {
    const ls = boot("2")
    ls.setItem(SESSION_KEY, "t")
    expect(raw.get(SESSION_KEY)).toBe("t")
  })
})
