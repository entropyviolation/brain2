import { describe, expect, it } from "vitest"
import { asksOpenIt, tryItemShow } from "./run"
import type { Task } from "@/lib/types"

const demo = { id: "demo-1", title: "Cybernetics (attribute demo)" } as unknown as Task

describe("pull it up", () => {
  it("reads the follow-ups", () => {
    for (const t of ["pull it up", "Pull it up.", "open it", "show it again", "bring that back up", "ok pull it up please", "show me that one"]) expect(asksOpenIt(t), t).toBe(true)
    for (const t of ["pull up the item card for Brain2", "open the garage", "it is up"]) expect(asksOpenIt(t), t).toBe(false)
  })
  it("opens the item BIM last named", () => {
    const r = tryItemShow("pull it up", { tasks: () => [demo], types: () => [], last: () => "demo-1" })
    expect(r?.openItemId).toBe("demo-1")
  })
  it("leaves the line alone with nothing named", () => {
    expect(tryItemShow("pull it up", { tasks: () => [demo], types: () => [], last: () => null })).toBeNull()
  })
})
