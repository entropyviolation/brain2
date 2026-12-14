// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest"
import { resetLocalStorage } from "@/tests/test-utils"
import { useTaskStore } from "@/lib/task-store"
import { useItemTypeStore } from "@/lib/item-type-store"
import { CLAIM_ATTR, CLAIM_TYPE_ID } from "@/lib/modas/claim-type"
import { readClaim } from "@/lib/modas/claim"
import { placeToldFromLines, readToldOnSend, useSelfImageReadersStore } from "@/lib/modas/self-image/told-run"

const at = new Date(2026, 11, 13, 9).toISOString()
const later = new Date(2026, 11, 14, 9).toISOString()

describe("told run", () => {
  beforeEach(() => {
    resetLocalStorage()
    useTaskStore.setState({ tasks: [] })
    useSelfImageReadersStore.setState({ told: true })
  })

  const claims = () => useTaskStore.getState().tasks.filter((t) => t.type === CLAIM_TYPE_ID)

  it("writes a held told claim with the line as its reason, and seeds the type", () => {
    const count = placeToldFromLines([{ id: "l1", at, who: "you", text: "I value quiet mornings. add milk to groceries" }])
    expect(count).toMatchObject({ read: 1, placed: 1 })
    expect(useItemTypeStore.getState().types.some((t) => t.id === CLAIM_TYPE_ID)).toBe(true)
    const claim = readClaim(claims()[0]!)!
    expect(claim).toMatchObject({ sources: ["told"], face: "told", order: "said", status: "held", kind: "values", me: "spiritual", text: "I value quiet mornings" })
    expect(claim.evidence.map((l) => l.targetId)).toEqual(["message:bim:l1"])
  })

  it("feeds the same sentence said again instead of writing twice", () => {
    placeToldFromLines([{ id: "l1", at, who: "you", text: "I value quiet mornings" }])
    const again = placeToldFromLines([
      { id: "l1", at, who: "you", text: "I value quiet mornings" },
      { id: "l2", at: later, who: "you", text: "i value quiet mornings!" },
    ])
    expect(again).toMatchObject({ same: 1, fed: 1, placed: 0 })
    expect(claims()).toHaveLength(1)
    expect(claims()[0]!.attributes?.[CLAIM_ATTR.seenLast]).toBe("2026-12-14")
  })

  it("keeps secrets out", () => {
    placeToldFromLines([{ id: "l1", at, who: "you", text: "\\secret I love oat milk \\secret" }])
    expect(claims()).toHaveLength(0)
  })

  it("writes nothing with the reader off", () => {
    useSelfImageReadersStore.setState({ told: false })
    readToldOnSend({ id: "l1", at, who: "you", text: "I want a film camera" })
    expect(claims()).toHaveLength(0)
    useSelfImageReadersStore.setState({ told: true })
    readToldOnSend({ id: "l1", at, who: "you", text: "I want a film camera" })
    expect(claims()).toHaveLength(1)
  })
})
