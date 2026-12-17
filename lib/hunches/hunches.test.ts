// @vitest-environment jsdom
/**
 * lib/hunches/hunches.test.ts — G9: a hunch is counted, kept as a weak claim, offered once, and a No is remembered.
 * Demo fiction (the famous-names list).
 */
import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { dismissTidyUps, runGardenerNow, useGardenerStore } from "@/lib/gardener/store"
import { resetItemActivity } from "@/lib/item-activity"
import { CLAIM_TYPE_ID } from "@/lib/modas/claim-type"
import { readClaim } from "@/lib/modas/claim"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { useGraphIntegrityStore } from "@/lib/graph-integrity/settings"
import { DEFAULT_HUNCH_OPTIONS, findHunches, hunchLinkings, hunchStanding, hunchTidyUpId } from "./find"
import { hunchShelf, placeHunches } from "./run"

const NOW = new Date("2026-12-16T12:00:00")
const person = (id: string, name: string): Task => ({ id, description: name, type: "person", stage: "list", createdAt: new Date("2026-01-01"), completed: false, lists: [] }) as unknown as Task
const event = (id: string, day: string, who: string[]): Task =>
  ({ id, description: `Dinner ${id}`, stage: "list", createdAt: new Date(`${day}T19:00:00`), completed: false, lists: [], links: who.map((w, i) => ({ id: `${id}-l${i}`, relation: "mentioned", targetId: w })) }) as unknown as Task

const people = [person("ada", "Ada Lovelace"), person("jung", "Carl Jung"), person("mm", "Marilyn Monroe")]
const seen = (n: number) => Array.from({ length: n }, (_, i) => event(`e${i}`, `2026-12-${String(i + 1).padStart(2, "0")}`, ["ada", "jung"]))

beforeEach(() => {
  resetAllStores()
  resetItemActivity()
  localStorage.clear()
})

describe("G9 hunches (pure)", () => {
  it("counts people who show up on the same items, with dates; people already linked are no hunch", () => {
    const [h] = findHunches([...people, ...seen(3), event("x", "2026-12-10", ["ada", "mm"])], NOW)
    expect(h).toEqual(expect.objectContaining({ key: "together:ada|jung", count: 3, firstSeen: "2026-12-01", lastSeen: "2026-12-03" }))
    const linked = [{ ...people[0]!, links: [{ id: "k", relation: "related", targetId: "jung" }] }, people[1]!, people[2]!] as Task[]
    expect(findHunches([...linked, ...seen(3)], NOW).map((x) => x.key)).toEqual([])
  })

  it("rises to a card after enough evidence, retires when unseen", () => {
    expect(hunchLinkings([...people, ...seen(3)], new Set(), NOW)).toEqual([])
    const [card] = hunchLinkings([...people, ...seen(4)], new Set(), NOW)
    expect(card).toEqual(expect.objectContaining({ kind: "link", sourceId: "ada", targetId: "jung", relation: "related" }))
    expect(card!.reason).toContain("4 items")
    const [old] = findHunches([...people, ...seen(4)], new Date("2027-03-01T12:00:00"), { ...DEFAULT_HUNCH_OPTIONS, lookbackDays: 400 })
    expect(hunchStanding(old!, new Date("2027-03-01T12:00:00"), new Set())).toBe("retired")
  })

  it("counts a person who keeps showing up at a place", () => {
    const vienna = person("vienna", "Vienna")
    vienna.type = "location"
    const visit = (id: string, day: string) => event(id, day, ["ada", "vienna"])
    const found = findHunches([person("ada", "Ada Lovelace"), vienna, visit("v1", "2026-12-01"), visit("v2", "2026-12-02")], NOW)
    expect(found).toEqual([expect.objectContaining({ key: "place:ada|vienna", kind: "place", count: 2, names: ["Ada Lovelace", "Vienna"] })])
    const linked = { ...person("ada", "Ada Lovelace"), links: [{ id: "k", relation: "lives-in", targetId: "vienna" }] }
    expect(findHunches([linked, vienna, visit("v1", "2026-12-01"), visit("v2", "2026-12-02")], NOW)).toEqual([])
  })

  it("a lower offer threshold puts the card up sooner", () => {
    useGraphIntegrityStore.getState().setHunches({ promoteAt: 2 })
    const opts = useGraphIntegrityStore.getState().hunches!
    expect(hunchLinkings([...people, ...seen(2)], new Set(), NOW)).toEqual([])
    expect(hunchLinkings([...people, ...seen(2)], new Set(), NOW, opts)).toHaveLength(1)
  })
})

describe("G9 through the stores", () => {
  it("keeps a weak claim that a repeat feeds; the card's No is remembered", () => {
    useTaskStore.setState({ tasks: [...people, ...seen(4)] })
    expect(placeHunches(NOW)).toEqual(expect.objectContaining({ seen: 1, placed: 1 }))
    const claims = useTaskStore.getState().tasks.filter((t) => t.type === CLAIM_TYPE_ID).map(readClaim)
    expect(claims).toEqual([expect.objectContaining({ status: "proposed", kind: "relation", order: "counted", seenLast: "2026-12-04" })])
    // No structure written: the two people are still unlinked.
    expect(useTaskStore.getState().tasks.find((t) => t.id === "ada")?.links ?? []).toEqual([])

    useTaskStore.setState({ tasks: [...useTaskStore.getState().tasks, event("e9", "2026-12-12", ["ada", "jung"])] })
    expect(placeHunches(NOW)).toEqual(expect.objectContaining({ fed: 1, placed: 0 }))

    useGardenerStore.setState({ enabled: true })
    const card = runGardenerNow(NOW)
    const id = hunchTidyUpId(findHunches(useTaskStore.getState().tasks, NOW)[0]!)
    expect(card.tidyUps.map((t) => t.id)).toContain(id)
    dismissTidyUps([id], NOW)
    expect(runGardenerNow(NOW).tidyUps.map((t) => t.id)).not.toContain(id)
    expect(hunchShelf(NOW)[0]?.standing).toBe("said no")
  })
})
