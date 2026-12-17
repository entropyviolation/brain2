// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest"
import { resetLocalStorage } from "@/tests/test-utils"
import { useTaskStore } from "@/lib/task-store"
import { useItemTypeStore } from "@/lib/item-type-store"
import { CLAIM_ATTR, CLAIM_TYPE_ID, withSelfImageTypes } from "@/lib/modas/claim-type"
import { checkClaim, claimFields, claimKey, claimsOfModa, readClaim, type ClaimProposal } from "@/lib/modas/claim"
import { claimModaKey, listModas, MODA_TYPE_ID, readModa, SELF, selfModa, withModaTypes, type Moda } from "@/lib/modas/moda-type"
import { currentModas, ensureSelfModa, startModa } from "@/lib/modas/moda-run"
import { placeClaim, placement } from "@/lib/modas/self-image/place"

const told: ClaimProposal = {
  text: "I value quiet mornings",
  me: "spiritual",
  kind: "values",
  order: "said",
  by: "told",
  supportedBy: ["message:bim:l1"],
}

const self: Moda = { id: "moda-self-1", title: "You", kind: "self", status: "active", by: "seeded", machine: false }
const ada: Moda = { id: "moda-ada", title: "Ada Lovelace", kind: "person", subject: "person-ada", status: "active", by: "named", machine: false }
const guess: Moda = { id: "moda-guess", title: "Guitar", kind: "itemtype", subject: "guitar", status: "active", by: "seeded", machine: true }

describe("moda type", () => {
  it("is seeded beside the Self-claim type, once", () => {
    const once = withSelfImageTypes([])
    expect(once.filter((t) => t.id === MODA_TYPE_ID)).toHaveLength(1)
    expect(withSelfImageTypes(once)).toEqual(once)
    expect(withModaTypes(once)).toEqual(once)
  })

  it("lists self first and reads an unknown kind as custom", () => {
    const items = [
      { id: "b", type: MODA_TYPE_ID, title: "Zebra", attributes: { modaKind: "weird" } },
      { id: "a", type: MODA_TYPE_ID, title: "You", attributes: { modaKind: "self" } },
    ]
    const modas = listModas(items)
    expect(modas.map((m) => m.kind)).toEqual(["self", "custom"])
    expect(readModa({ id: "x", type: "task" })).toBeNull()
  })
})

describe("claims carry a moda", () => {
  it("an old claim with no modaId reads as self", () => {
    const item = { id: "c1", type: CLAIM_TYPE_ID, ...claimFields(told) }
    expect(readClaim(item)!.modaId).toBeUndefined()
    expect(claimModaKey(undefined, [self])).toBe(SELF)
    expect(claimModaKey(self.id, [self])).toBe(SELF)
    expect(claimsOfModa([item], SELF, [self])).toEqual([item])
  })

  it("a claim on a person moda stays apart from the same sentence on self", () => {
    const onAda = { ...told, modaId: ada.id }
    const item = { id: "c2", type: CLAIM_TYPE_ID, ...claimFields(onAda) }
    expect(item.attributes[CLAIM_ATTR.modaId]).toBe(ada.id)
    expect(claimKey({ ...onAda, index: "always" })).not.toBe(claimKey({ ...told, index: "always" }))
    // A self claim keeps the key it had before modas.
    expect(claimKey({ ...told, index: "always" })).toBe("spiritual|values|always|i value quiet mornings")
    expect(claimsOfModa([item], ada.id, [self, ada])).toEqual([item])
    expect(claimsOfModa([item], SELF, [self, ada])).toEqual([])
  })

  it("refuses a moda that does not exist, and a machine moda as evidence", () => {
    expect(checkClaim({ ...told, modaId: "moda-none" }, { modas: [self] })).toContain("no-moda")
    expect(checkClaim({ ...told, modaId: "moda-none" })).not.toContain("no-moda")
    expect(checkClaim({ ...told, supportedBy: [guess.id] }, { modas: [self, guess] })).toContain("cites-machine")
    expect(checkClaim({ ...told, modaId: ada.id }, { modas: [self, ada] })).toEqual([])
  })

  it("remembers the sensors that placed it, and a later line can add one", () => {
    const fields = claimFields({ ...told, viaSensors: [{ sensorId: "sensor-told-values", version: 2 }] })
    expect(fields.attributes[CLAIM_ATTR.viaSensors]).toEqual(["sensor-told-values|2"])
    expect(readClaim({ id: "c", type: CLAIM_TYPE_ID, ...fields })!.viaSensors).toEqual([{ sensorId: "sensor-told-values", version: 2 }])
    const old = { id: "c1", type: CLAIM_TYPE_ID, ...fields }
    const fed = placement([old], { ...told, supportedBy: ["message:bim:l2"], viaSensors: [{ sensorId: "sensor-told-likes", version: 1 }] }, [self])
    expect(fed.kind).toBe("feed")
    if (fed.kind === "feed") expect(fed.patch.attributes[CLAIM_ATTR.viaSensors]).toEqual(["sensor-told-values|2", "sensor-told-likes|1"])
  })

  it("placement drops a modaId that names self, so it feeds the old row", () => {
    const old = { id: "c1", type: CLAIM_TYPE_ID, ...claimFields(told) }
    const again = placement([old], { ...told, modaId: self.id, supportedBy: ["message:bim:l2"] }, [self])
    expect(again.kind).toBe("feed")
  })
})

describe("the self moda is seeded lazily", () => {
  beforeEach(() => {
    resetLocalStorage()
    useTaskStore.setState({ tasks: [] })
  })

  it("an empty vault has no modas until first read, then exactly one self", () => {
    expect(currentModas()).toEqual([])
    const me = ensureSelfModa(new Date(2026, 11, 14))
    expect(me.kind).toBe("self")
    ensureSelfModa(new Date(2026, 11, 15))
    expect(currentModas().filter((m) => m.kind === "self")).toHaveLength(1)
    expect(useItemTypeStore.getState().types.some((t) => t.id === MODA_TYPE_ID)).toBe(true)
  })

  it("placing a claim seeds self; a claim on a person moda lands there", () => {
    placeClaim(told, new Date(2026, 11, 14))
    const me = selfModa(currentModas())!
    expect(me).toBeTruthy()
    const page = startModa({ kind: "person", title: "Ada Lovelace", subject: "person-ada" })
    expect(startModa({ kind: "person", title: "Ada", subject: "person-ada" }).id).toBe(page.id)
    const placed = placeClaim({ ...told, modaId: page.id, supportedBy: ["message:bim:l9"] }, new Date(2026, 11, 14))
    expect(placed.kind).toBe("new")
    const claims = useTaskStore.getState().tasks.filter((t) => t.type === CLAIM_TYPE_ID)
    expect(claimsOfModa(claims, SELF, currentModas())).toHaveLength(1)
    expect(claimsOfModa(claims, page.id, currentModas())).toHaveLength(1)
    expect(placeClaim({ ...told, modaId: "moda-none" }).kind).toBe("refused")
  })
})
