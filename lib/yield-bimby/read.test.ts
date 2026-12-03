import { describe, expect, it } from "vitest"
import { readYield } from "./read"

const NOW = new Date(2026, 11, 2, 18, 30)

const TAKE =
  "NEED TO TAKE KELP, have been taking it consistently other days recently, at least 2 or 3, and it freaking workssss counteracts the worst side effect of the pill."
const RESET =
  "now about an hour out from that particular cursor reset I'm using as an excuse to indulge my overwhelming desire to just keep working on Brain2 even though Ada has believed I've been working on her permit stuff for foreverrrrrrr"
const COFFEE = "all ive eaten or drank today is 2 cups of holiday coffee (mostly black) provided by ada (so cute i love her)"

describe("readYield", () => {
  it("reads a dose to take, the claim, and the recent days", () => {
    const y = readYield(TAKE, NOW)
    expect(y?.todo).toBe("take kelp")
    expect(y?.imminent).toBe("take kelp")
    expect(y?.subject).toEqual({ name: "kelp", quote: "it freaking workssss counteracts the worst side effect of the pill" })
    expect(y?.habit).toEqual({ query: "kelp", days: 2, atLeast: true })
  })

  it("leaves a plain to-do for the grammar", () => {
    expect(readYield("need to call the bank", NOW)).toBeNull()
    expect(readYield("need to book flights but im stuck", NOW)).toBeNull()
  })

  it("reads booking a train or flights as a later expense, not today", () => {
    const train = readYield("need to book the train tickets", NOW)
    expect(train?.todo).toBe("book the train tickets")
    expect(train?.todoWhen).toBe("later")
    expect(train?.listName).toBe("expenses")
    expect(train?.price).toBeUndefined()
    const flights = readYield("need to book flights", NOW)
    expect(flights?.todo).toBe("book flights")
    expect(flights?.todoWhen).toBe("later")
    expect(flights?.listName).toBe("expenses")
  })

  it("reads a to-do with a yearly cost as later, not today", () => {
    const y = readYield(
      "need to enroll in apple developer program to get apps on the app store ($99/year damn. Need to make some other apps to compensate for this one)",
      NOW,
    )
    expect(y?.todo).toBe("enroll in apple developer program to get apps on the app store")
    expect(y?.todoWhen).toBe("later")
    expect(y?.price).toEqual({ cents: 9900, period: "year" })
    expect(y?.listName).toBe("expenses")
    expect(y?.imminent).toBeUndefined()
  })

  it("reads the countdown, the pull, the work now, and who expects the other work", () => {
    const y = readYield(RESET, NOW)
    expect(y?.instant?.draft.label).toBe("Cursor reset")
    expect(y?.instant?.approx).toBe(true)
    expect(y?.instant?.draft.at).toBe(NOW.getTime() + 60 * 60 * 1000)
    expect(y?.nowDoing).toBe("working on Brain2")
    expect(y?.motivation).toMatchObject({ about: "working on Brain2", level: 4 })
    expect(y?.waiting).toEqual({ gate: "Cursor reset", thenWhat: "work on permit stuff" })
    expect(y?.expectedBy).toEqual({ person: "Ada", what: "permit stuff" })
  })

  it("reads an exclusive drink, who made it, and the warmth", () => {
    const y = readYield(COFFEE, NOW)
    expect(y?.intake).toMatchObject({
      cls: "drink",
      title: "2 cups of holiday coffee",
      detail: "mostly black",
      madeBy: "Ada",
      exclusive: true,
    })
    expect(y?.sentiment).toEqual({ person: "Ada", words: "so cute i love her" })
  })
})
