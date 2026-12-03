/**
 * lib/kitchen-sync.test.ts — A tick in Lists, a lot in the Kitchen, a plate in Tracking: one story
 */
import { beforeEach, describe, expect, it } from "vitest"
import { undoLastAction } from "@/lib/action-history"
import { applyReceiptText } from "@/lib/ingest/apply-receipt"
import { itemTitle } from "@/lib/item-utils"
import { resolveKitchenFood, useKitchenStore } from "@/lib/kitchen-store"
import { KITCHEN_LOT_ATTR, MADE_ON_PLATE_ATTR, moveGroceryRows, startKitchenSync } from "@/lib/kitchen-sync"
import { tryKitchen } from "@/lib/kitchen-bimby/run"
import { completeTask, uncompleteTask } from "@/lib/services/completion-service"
import { useTaskStore } from "@/lib/task-store"
import type { List, Task } from "@/lib/types"
import { resetAllStores } from "@/tests/test-utils"

const list = (id: string, name: string) => ({ id, name, color: "#999", createdAt: new Date(2026, 0, 1) }) as List
const item = (id: string, title: string, lists: string[]) =>
  ({ id, title, description: title, type: "item", completed: false, lists, createdAt: new Date(2026, 10, 1) }) as unknown as Task
const tick = () => new Promise((r) => setTimeout(r, 0))
const task = (id: string) => useTaskStore.getState().tasks.find((t) => t.id === id)!
const lots = () => {
  const k = useKitchenStore.getState()
  return k.stock.filter((l) => !l.finished && l.amount > 0).map((l) => `${resolveKitchenFood(l.foodId, k.foods)?.name}:${l.amount}`)
}
const grocery = () => useTaskStore.getState().tasks.filter((t) => t.lists?.includes("groc") && !t.completed).map((t) => itemTitle(t))

startKitchenSync()

beforeEach(() => {
  resetAllStores()
  useKitchenStore.setState({ foods: [], recipes: [], stock: [], plates: [], plan: [], grocery: [] })
  useTaskStore.setState({
    tasks: [item("milk", "Milk", ["groc"]), item("miso", "Miso", ["jp"]), item("cocoa", "Super dark cocoa", ["oo"]), item("idea", "Brown butter scallops", ["cooking"])],
    lists: [list("groc", "grocery list"), list("jp", "stuff to get at japanese grocery store"), list("oo", "order online"), list("cooking", "cooking")],
    folders: [],
  } as never)
})

describe("Lists to the Kitchen", () => {
  it("a ticked grocery thing is put away, and unticking takes it back", async () => {
    completeTask("milk")
    expect(lots()).toEqual(["Milk, whole:1"])
    await tick()
    expect(task("milk").attributes?.[KITCHEN_LOT_ATTR]).toMatch(/\|1$/)
    uncompleteTask("milk")
    expect(lots()).toEqual([])
  })

  it("undo of the tick takes the lot back too", async () => {
    completeTask("milk")
    await tick()
    undoLastAction()
    expect(task("milk").completed).toBe(false)
    expect(lots()).toEqual([])
  })

  it("a store list counts; an order-online list does not (ordered is not here yet)", () => {
    completeTask("miso")
    completeTask("cocoa")
    expect(lots()).toEqual(["Miso:1"])
  })

  it("a receipt puts away its own counts once", () => {
    applyReceiptText("MILK 2")
    expect(task("milk").completed).toBe(true)
    const k = useKitchenStore.getState()
    expect(k.stock.reduce((n, l) => n + l.amount, 0)).toBeGreaterThan(0)
    expect(k.stock).toHaveLength(1)
  })
})

describe("the Kitchen to Lists", () => {
  it("a thing used up goes on the grocery list once", async () => {
    const lot = useKitchenStore.getState().putAway({ name: "Olive oil", room: "pantry", amount: 1, unit: "count", boughtOn: "2026-11-30" })!
    useKitchenStore.getState().markFinished(lot.id)
    await tick()
    expect(grocery()).toEqual(["Milk", "Olive oil"])
    expect(task(useTaskStore.getState().tasks.at(-1)!.id).noteLog?.[0]?.text).toMatch(/^Ran out in the Kitchen/)
  })

  it("not while another lot of it is left", async () => {
    const a = useKitchenStore.getState().putAway({ name: "Rice", room: "pantry", amount: 1, unit: "count", boughtOn: "2026-11-01" })!
    useKitchenStore.getState().putAway({ name: "Rice", room: "pantry", amount: 1, unit: "count", boughtOn: "2026-11-20" })
    useKitchenStore.getState().markFinished(a.id)
    await tick()
    expect(grocery()).toEqual(["Milk"])
  })

  it("the panel's old grocery rows move onto the grocery list", () => {
    useKitchenStore.setState({ grocery: [{ id: "g1", name: "Milk", room: "fridge", amount: 1, unit: "count" }, { id: "g2", name: "Ghee", room: "pantry", amount: 1, unit: "count" }] })
    expect(moveGroceryRows()).toBe(2)
    expect(grocery()).toEqual(["Milk", "Ghee"])
    expect(useKitchenStore.getState().grocery).toEqual([])
  })
})

describe("BIM chat", () => {
  it("“we're out of olive oil” uses up the Kitchen's olive oil and puts it on the list, one undo", async () => {
    useKitchenStore.getState().putAway({ name: "Olive oil", room: "pantry", amount: 2, unit: "count", boughtOn: "2026-11-30" })
    const r = tryKitchen("we're out of olive oil", new Date(2026, 11, 1, 9))!
    expect(r.text).toContain("Marked used up in the Kitchen: Olive oil.")
    expect(lots()).toEqual([])
    await tick()
    expect(grocery()).toEqual(["Milk", "Olive oil"])
    undoLastAction()
    expect(lots()).toEqual(["Olive oil:2"])
    expect(grocery()).toEqual(["Milk"])
  })

  it("“out of time” is left alone", () => {
    expect(tryKitchen("out of time", new Date())).toBeNull()
  })
})

describe("Tracking to Lists", () => {
  it("a plate of a recipe ticks off that cooking idea; removing the plate opens it again", async () => {
    const recipe = useKitchenStore.getState().saveRecipe({ name: "Brown butter scallops", servings: 2, lines: [] })!
    useKitchenStore.getState().savePlate({ entryId: "e1", accepted: true, slot: "meal", mode: "recipe", lines: [], recipeId: recipe.id, servings: 1, fromKitchen: false })
    await tick()
    expect(task("idea").completed).toBe(true)
    expect(task("idea").attributes?.[MADE_ON_PLATE_ATTR]).toBeTruthy()
    useKitchenStore.getState().removePlate("e1")
    await tick()
    expect(task("idea").completed).toBe(false)
  })
})
