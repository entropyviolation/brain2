import { describe, expect, it } from "vitest"
import { asksAboutSelf, stripStrayTail } from "./question-shape"
import { looksLikeQuestion } from "./parse-message"

describe("question shape", () => {
  it("cuts a stray key after the last question mark, and keeps a real follow-on", () => {
    expect(stripStrayTail("what does my sleep data say? a")).toBe("what does my sleep data say?")
    expect(stripStrayTail("is it raining?.")).toBe("is it raining?")
    expect(stripStrayTail("how did I make the soup? check my searches")).toBe("how did I make the soup? check my searches")
    expect(stripStrayTail("walked to the park")).toBe("walked to the park")
  })

  it("reads a question about you with no question mark", () => {
    expect(asksAboutSelf("what does my step count say")).toBe(true)
    expect(asksAboutSelf("how was my week")).toBe(true)
    expect(asksAboutSelf("what do you think of jazz")).toBe(false)
    expect(asksAboutSelf("did laundry")).toBe(false)
  })

  it("keeps the ladder from logging these as events", () => {
    expect(looksLikeQuestion("what does my sleep data say? a")).toBe(true)
    expect(looksLikeQuestion("what does my step count say")).toBe(true)
    expect(looksLikeQuestion("did laundry")).toBe(false)
    expect(looksLikeQuestion("walked with Carl Jung, what a day")).toBe(false)
  })
})
