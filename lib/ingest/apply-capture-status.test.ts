/**
 * lib/ingest/apply-capture-status.test.ts — A status or bug line gets no "park on tomorrow" offer (2026-12-21)
 */
import { describe, expect, it } from "vitest"
import { isStatusOrBug } from "./apply-capture"

describe("isStatusOrBug", () => {
  it("reads status and bug notes", () => {
    for (const t of ["bug: the timer face freezes", "status: merch is at the printer", "the app crashed when I tapped save", "habits page is not working on the phone", "the baby game is still in progress"])
      expect(isStatusOrBug(t)).toBe(true)
  })
  it("leaves plans", () => {
    for (const t of ["call the printer about the merch", "buy oat milk", "draft the zine cover"]) expect(isStatusOrBug(t)).toBe(false)
  })
})
