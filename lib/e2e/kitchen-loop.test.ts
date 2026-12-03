/**
 * lib/e2e/kitchen-loop.test.ts — The Kitchen loop, from a typed line to the last store
 *
 * docs/AGENT_LAB_TEST_PROPOSAL.md §4 flow 1. Real stores, `kitchen-sync` started, no model. Every hop checks a
 * store, never reply text, and is kept as a neuron so the chain can be stored as a `vitest` TestRun.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { itemTitle } from "@/lib/item-utils"
import { resolveKitchenFood, useKitchenStore } from "@/lib/kitchen-store"
import { KITCHEN_LOT_ATTR, MADE_ON_PLATE_ATTR, startKitchenSync } from "@/lib/kitchen-sync"
import { completeTask } from "@/lib/services/completion-service"
import { useTaskStore } from "@/lib/task-store"
import { flowCase, flowRun, hop, lastLane, list, openChat, say, settle, startFlow, type FlowCase } from "./harness"

const LISTS = () => [list("groc", "grocery list"), list("cooking", "cooking")]

const on = (listId: string) => useTaskStore.getState().tasks.filter((t) => t.lists?.includes(listId))
const open = (listId: string) => on(listId).filter((t) => !t.completed).map((t) => itemTitle(t))
const lotsOf = (name: string) => {
  const k = useKitchenStore.getState()
  return k.stock.filter((l) => resolveKitchenFood(l.foodId, k.foods)?.name === name)
}

const cases: FlowCase[] = []

beforeAll(() => {
  startKitchenSync()
})

afterAll(() => {
  const run = flowRun("e2e-kitchen-loop", "Kitchen loop end to end", cases)
  // The run is whole: one case per chain, one neuron per hop.
  expect(run.cases.map((c) => c.id)).toEqual(["kitchen-loop:grocery-round-trip", "kitchen-loop:recipe-ticks-idea"])
  expect(run.summary?.fail).toBe(0)
})

describe("Kitchen loop", () => {
  it("grocery line → tick → Kitchen stock → plate draws it to zero → back on the grocery list", async () => {
    openChat({ lists: LISTS() })
    const line = "add to grocery list: miso"
    const flow = startFlow("kitchen-loop:grocery-round-trip", line)
    try {
      await hop(flow, "line", "bim-chat", "typed into BIM chat", () => say(line))

      await hop(flow, "lane", "kitchen", "the Kitchen BIMBY took the line", () => {
        expect(lastLane()).toBe("KITCHEN")
        return { lane: lastLane() }
      })

      const misoId = await hop(flow, "store", "store · lists", "one open Miso on the grocery list", () => {
        expect(open("groc")).toEqual(["Miso"])
        return on("groc").find((t) => itemTitle(t) === "Miso")!.id
      })

      await hop(flow, "act", "lists · tick", "Miso ticked in Lists", () => {
        completeTask(misoId)
        const t = useTaskStore.getState().tasks.find((row) => row.id === misoId)!
        expect(t.completed).toBe(true)
        return { id: misoId, completed: t.completed }
      })

      const lotId = await hop(flow, "sync", "kitchen-sync · bought", "the tick put Miso away, noted on the item", async () => {
        await settle()
        const lots = lotsOf("Miso")
        expect(lots.map((l) => ({ amount: l.amount, unit: l.unit, finished: !!l.finished }))).toEqual([{ amount: 1, unit: "count", finished: false }])
        const t = useTaskStore.getState().tasks.find((row) => row.id === misoId)!
        expect(t.attributes?.[KITCHEN_LOT_ATTR]).toBe(`${lots[0]!.id}|1`)
        return lots[0]!.id
      })

      await hop(flow, "store", "store · kitchen", "a plate that uses miso draws the lot to zero", () => {
        const lot = useKitchenStore.getState().stock.find((l) => l.id === lotId)!
        const food = resolveKitchenFood(lot.foodId, useKitchenStore.getState().foods)!
        const plate = useKitchenStore.getState().savePlate({
          entryId: "food-e1",
          accepted: true,
          slot: "meal",
          mode: "lines",
          lines: [{ foodId: lot.foodId, grams: food.gramsPerUnit ?? 100 }],
          fromKitchen: true,
        } as never)!
        const after = useKitchenStore.getState().stock.find((l) => l.id === lotId)!
        expect(plate.drawn).toEqual([{ stockId: lotId, amount: 1 }])
        expect(after.amount).toBe(0)
        expect(after.finished).toBe(true)
        return { drawn: plate.drawn, lot: { amount: after.amount, finished: after.finished } }
      })

      await hop(flow, "sync", "kitchen-sync · used-up", "Miso used up goes back on the grocery list", async () => {
        await settle()
        expect(open("groc")).toEqual(["Miso"])
        const back = on("groc").find((t) => !t.completed && itemTitle(t) === "Miso")!
        expect(back.id).not.toBe(misoId)
        expect(back.noteLog?.[0]?.text).toMatch(/^Ran out in the Kitchen/)
        return { id: back.id, note: back.noteLog?.[0]?.text }
      })

      await hop(flow, "store", "store · lists", "one open Miso, the ticked one kept", () => {
        const rows = on("groc").map((t) => ({ title: itemTitle(t), completed: !!t.completed }))
        expect(rows).toEqual([
          { title: "Miso", completed: true },
          { title: "Miso", completed: false },
        ])
        return rows
      })
    } finally {
      cases.push(flowCase(flow, "Miso open on grocery → ticked → 1 lot → plate draws 0 → Miso open again", ["kitchen", "kitchen-sync"]))
    }
    expect(flow.hops.map((h) => h.kind)).toEqual(["line", "lane", "store", "act", "sync", "store", "sync", "store"])
  })

  it("a cooking line, then a plate from that saved recipe, ticks the cooking idea", async () => {
    openChat({ lists: LISTS() })
    const line = "cooking: brown butter scallops"
    const flow = startFlow("kitchen-loop:recipe-ticks-idea", line)
    try {
      await hop(flow, "line", "bim-chat", "typed into BIM chat", () => say(line))

      await hop(flow, "lane", "kitchen", "the Kitchen BIMBY took the line", () => {
        expect(lastLane()).toBe("KITCHEN")
        return { lane: lastLane() }
      })

      const ideaId = await hop(flow, "store", "store · lists", "one open idea on the cooking list", () => {
        expect(open("cooking")).toEqual(["Brown butter scallops"])
        return on("cooking")[0]!.id
      })

      const recipeId = await hop(flow, "act", "food · recipe", "the recipe is saved in the Food book", () => {
        const recipe = useKitchenStore.getState().saveRecipe({ name: "Brown butter scallops", servings: 2, lines: [] })!
        expect(useKitchenStore.getState().recipes.map((r) => r.name)).toEqual(["Brown butter scallops"])
        return recipe.id
      })

      await hop(flow, "store", "store · kitchen", "a plate of that recipe is logged", () => {
        useKitchenStore.getState().savePlate({ entryId: "food-e2", accepted: true, slot: "meal", mode: "recipe", lines: [], recipeId, servings: 1, fromKitchen: false })
        const plates = useKitchenStore.getState().plates.map((p) => ({ entryId: p.entryId, recipeId: p.recipeId, accepted: p.accepted }))
        expect(plates).toEqual([{ entryId: "food-e2", recipeId, accepted: true }])
        return plates
      })

      await hop(flow, "sync", "kitchen-sync · made", "the plate ticks the idea, noted with its plate", async () => {
        await settle()
        const idea = useTaskStore.getState().tasks.find((t) => t.id === ideaId)!
        const plate = useKitchenStore.getState().plates[0]!
        expect(idea.completed).toBe(true)
        expect(idea.attributes?.[MADE_ON_PLATE_ATTR]).toBe(plate.id)
        return { completed: idea.completed, madeOnPlate: idea.attributes?.[MADE_ON_PLATE_ATTR] }
      })

      await hop(flow, "store", "store · lists", "no open idea left", () => {
        expect(open("cooking")).toEqual([])
        return { open: open("cooking") }
      })
    } finally {
      cases.push(flowCase(flow, "idea open on cooking → recipe plate → idea ticked (madeOnPlate)", ["kitchen", "kitchen-sync", "food"]))
    }
  })
})
