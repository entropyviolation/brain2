import { describe, it, expect, beforeEach } from "vitest"
import { getPersistStatus, recordHubSeedSkipped, recordPersistSuccess, resetPersistStatus } from "@/lib/persist-storage"

describe("recordHubSeedSkipped", () => {
  beforeEach(() => resetPersistStatus())

  it("stays green when nothing was skipped", () => {
    recordHubSeedSkipped([])
    expect(getPersistStatus().ok).toBe(true)
  })

  it("turns the banner on until the skipped store saves again", () => {
    recordHubSeedSkipped(["brain2-task-storage"])
    expect(getPersistStatus()).toMatchObject({ ok: false, quotaExceeded: true })
    expect(getPersistStatus().error).toContain("brain2-task-storage")
    recordPersistSuccess("brain2-lists-ui")
    expect(getPersistStatus().ok).toBe(false)
    recordPersistSuccess("brain2-task-storage")
    expect(getPersistStatus().ok).toBe(true)
  })
})
