import { describe, expect, it, beforeEach } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { useTaskStore } from "@/lib/task-store"
import { applyTodoToday } from "./apply-todos"
import { readPrice, readTodoAmend, applyTodoAmend } from "./todo-amend"

const NOW = new Date(2026, 11, 2, 19, 12)

beforeEach(() => {
  resetAllStores()
  useTaskStore.setState({ lists: [{ id: "exp", name: "Expenses" } as never] })
})

describe("readPrice", () => {
  it("reads $99/year and 99$ per year", () => {
    expect(readPrice("enroll ($99/year damn)")).toEqual({ cents: 9900, period: "year" })
    expect(readPrice("attach price of 99$ per year")).toEqual({ cents: 9900, period: "year" })
    expect(readPrice("need to book tickets")).toBeNull()
  })
})

describe("readTodoAmend", () => {
  it("reads not-today, a yearly price, and a named list", () => {
    const a = readTodoAmend(
      'while it is a to do item, it doesnt necessarily need to be done today. also attach price of 99$ per year and add that to "expenses" list.',
    )
    expect(a).toEqual({
      later: true,
      price: { cents: 9900, period: "year" },
      listSaid: "expenses",
    })
  })

  it("leaves a new need-to line for yield or grammar", () => {
    expect(
      readTodoAmend("need to enroll in apple developer program to get apps on the app store ($99/year damn)"),
    ).toBeNull()
  })
})

describe("applyTodoAmend", () => {
  it("unschedules today, sets $99/year, and puts the item on Expenses", () => {
    applyTodoToday("enroll in apple developer program", NOW)
    const task = useTaskStore.getState().tasks[0]!
    const amend = readTodoAmend(
      'it doesnt necessarily need to be done today. also attach price of 99$ per year and add that to "expenses" list.',
    )!
    applyTodoAmend(task, amend, "fix it", NOW)
    const next = useTaskStore.getState().tasks[0]!
    expect(next.scheduledDate).toBeUndefined()
    expect(next.hiddenFromTodo).toBe(false)
    expect(next.completed).toBeFalsy()
    expect(next.attributes).toMatchObject({ price: 99, pricePeriod: "year" })
    expect(next.lists).toContain("exp")
  })
})

describe("an add with its own items is not an amend (2026-12-18)", () => {
  it("leaves \"add to <list>: a, b\" to the list-add lane", () => {
    expect(readTodoAmend("add to christmas list: hummingbird feeder, external harddrive")).toBeNull()
    expect(readTodoAmend("put on the grocery list: eggs, milk")).toBeNull()
    expect(readTodoAmend("add that to expenses list")).toEqual({ listSaid: "expenses" })
  })
})
