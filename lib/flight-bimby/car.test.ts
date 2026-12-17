import { describe, expect, it } from "vitest"
import { buildCarEvent, maskPaste, readCarRental, splitCarRental } from "./car"
import { extractFlights } from "./extract"

const NOW = new Date("2026-12-13T12:00:00")

/** A made-up confirmation in the shape of an airline booking with a car under it. */
const PASTE = `Thanks for booking, Ada Lovelace!
Confirmation # QWERTY
Wed, Dec 23
SAN 4:40 PM
TUL 11:00 PM
Rapid Rewards 12345678901
Visa ending in 4242
Receipt sent to ada.lovelace@example.com
Car Rental
Hertz
Pick-up: Tulsa International Airport (TUL)
Wed, Dec 23 11:30 PM
Drop-off: Tulsa International Airport (TUL)
Mon, Dec 28 10:00 AM
Confirmation number: H7788123`

describe("the car rental in a booking paste", () => {
  it("takes the car block out before the flights are read", () => {
    const { rest, car } = splitCarRental(PASTE)
    expect(car?.[0]).toBe("Car Rental")
    expect(rest).not.toMatch(/Hertz|Drop-off/)
    const { flights } = extractFlights(rest, NOW)
    expect(flights).toHaveLength(1)
    expect(flights[0]).toMatchObject({ from: "SAN", to: "TUL", departDate: "2026-12-23" })
  })

  it("reads pick-up and drop-off", () => {
    const car = readCarRental(splitCarRental(PASTE).car!, NOW)
    expect(car).toMatchObject({ company: "Hertz", pickPlace: "TUL", pickDate: "2026-12-23", pickTime: "23:30", dropPlace: "TUL", dropDate: "2026-12-28", dropTime: "10:00", confirmation: "H7788123" })
  })

  it("is one calendar block from pick-up to drop-off", () => {
    const ev = buildCarEvent(readCarRental(splitCarRental(PASTE).car!, NOW)!)!
    expect(ev.title).toBe("Car rental · Hertz · TUL")
    expect(ev.startTime).toBe("23:30")
    expect(ev.endDate).toBeDefined()
    expect(ev.isAllDay).toBe(false)
  })

  it("is all-day when the paste gives no clock", () => {
    const car = readCarRental(["Rental car", "Pick up Dec 23", "Return Dec 28"], NOW)!
    expect(car).toMatchObject({ pickDate: "2026-12-23", dropDate: "2026-12-28" })
    expect(buildCarEvent(car)!.isAllDay).toBe(true)
  })

  it("leaves a paste with no car alone", () => expect(splitCarRental("SAN 4:40 PM\nTUL 11:00 PM").car).toBeNull())
})

describe("maskPaste", () => {
  const kept = maskPaste(PASTE)
  it("keeps no account number of 8 or more digits", () => expect(kept).not.toMatch(/\d{8,}/))
  it("masks the card digits and the email", () => {
    expect(kept).toContain("Visa ending in ••42")
    expect(kept).not.toContain("4242")
    expect(kept).toContain("[email]")
    expect(kept).toContain("Rapid Rewards ••01")
  })
  it("keeps booking codes, clocks and dates", () => {
    expect(kept).toContain("QWERTY")
    expect(kept).toContain("SAN 4:40 PM")
    expect(kept).toContain("Wed, Dec 23")
  })
})
