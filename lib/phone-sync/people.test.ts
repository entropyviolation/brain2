import { describe, expect, it } from "vitest"
import { matchPerson, type PhonePerson } from "./people"

const PEOPLE: PhonePerson[] = [
  { id: "p-jane", name: "Hedy Lamarr", phones: ["(555) 123-4567"] },
  { id: "p-carl", name: "Carl", nicknames: ["CJ"], emails: ["CJ@Example.com"] },
]

describe("matchPerson", () => {
  it("matches a saved phone in any spelling", () => {
    expect(matchPerson({ handle: "+15551234567" }, PEOPLE)).toEqual({ status: "handle", personId: "p-jane", name: "Hedy Lamarr" })
  })

  it("matches a saved email case-insensitively", () => {
    expect(matchPerson({ handle: "cj@example.com" }, PEOPLE)).toMatchObject({ status: "handle", personId: "p-carl" })
  })

  it("falls back to the Contacts name, nicknames included", () => {
    expect(matchPerson({ handle: "+15550000000", displayName: "CJ" }, PEOPLE)).toMatchObject({ status: "name", personId: "p-carl", name: "Carl" })
  })

  it("names an unknown party by Contacts name, else the number", () => {
    expect(matchPerson({ handle: "+15550000000", displayName: "Dentist" }, PEOPLE)).toEqual({ status: "unknown", name: "Dentist" })
    expect(matchPerson({ handle: "5550000000" }, PEOPLE)).toEqual({ status: "unknown", name: "+1 (555) 000-0000" })
  })
})
