import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { answerSelf, readSelfQuestion } from "./bim-self"
import { sendToBim, useBimChatStore } from "./bim-chat"

describe("Self BIMBY: questions about what BIM can do", () => {
  it("answers the web capability question that used to time out in Ask", () => {
    const said = answerSelf("can you answer random questions that require web search?", { llm: true })
    expect(said?.route).toBe("SELF · web · code")
    expect(said?.text).toMatch(/^Yes, through the Web BIMBY/)
    expect(said?.text).not.toMatch(/LLM is off/)
    expect(said?.evidence.length).toBeGreaterThan(10)
  })

  it("says what LLM off changes", () => {
    expect(answerSelf("can you answer random questions?", { llm: false })?.text).toMatch(/LLM is off right now/)
  })

  it.each([
    ["what can you do?", "overview"],
    ["hey bim, what can you help with", "overview"],
    ["are you able to read my texts?", "texts"],
    ["can you search the web?", "web"],
    ["do you have access to the internet?", "web"],
    ["can you track habits?", "habits"],
    ["could you ever do things like plan my day", "plan"],
    ["what can you do with flight info?", "flights"],
    ["what can you do with my texts?", "texts"],
    ["what do you do with money?", "money"],
    ["how do you handle habits?", "habits"],
    ["how do you deal with location?", "location"],
    ["what can I ask you about people?", "people"],
    ["can you tell me about flights?", "flights"],
  ])("%s → %s", (line, topic) => {
    expect(answerSelf(line, { llm: true })?.route).toBe(`SELF · ${topic} · code`)
  })

  it("answers the flights sheet, not the overview, for a topic after “what can you do”", () => {
    const said = answerSelf("what can you do with flight info?", { llm: true })
    expect(said?.text).toMatch(/booking confirmation/i)
    expect(said?.text).toMatch(/when am I flying to New York/i)
    expect(said?.text).not.toMatch(/^Here is what I do:/)
  })

  it.each([
    "can you find out what time the laundromats by my house close?",
    "can you search the web for laundromats near me",
    "can you add milk to groceries",
    "can you tell me when I last saw Marilyn?",
    "can you remind me to call mom at 5",
    'can you pull up the item card for Brain2? the concept of brain2? Brain2 a "computer project" among many other things',
    "can you pull up the item card for Brain2?",
    "what is the boiling point of nitrogen?",
    "when did I last feel restless?",
    "what are you doing",
  ])("leaves a request or a question about the world alone: %s", (line) => {
    expect(readSelfQuestion(line)).toBeNull()
  })

  describe("in chat", () => {
    beforeEach(() => {
      resetAllStores()
      useBimChatStore.setState({ lines: [], busy: false })
    })

    it("is taken by the self lane, files nothing and asks no model", async () => {
      const line = await sendToBim("can you answer random questions that require web search?", new Date(), { llm: false })
      expect(line.route).toBe("SELF · web · code")
      expect(line.status).toBe("ok")
    })
  })
})

describe("Self BIMBY: the Attribute Demo item", () => {
  beforeEach(() => resetAllStores())
  const LINE = "do i have a demo item or something that displays all the different possible attributes?"

  it("is not the do: verb", async () => {
    const { parseMessage, looksLikeVerb } = await import("./parse-message")
    expect(looksLikeVerb(LINE)).toBe(false)
    expect(parseMessage("do call dentist").kind).toBe("do")
    expect(parseMessage("do: is it open?").kind).toBe("do")
    expect(parseMessage("do my taxes").kind).toBe("do")
  })

  it("answers and opens the demo item instead of filing a Next Action", async () => {
    const { ATTRIBUTE_DEMO_ITEM_ID } = await import("@/lib/attribute-demo")
    const last = await sendToBim(LINE, new Date(), { llm: false })
    expect(last.route).toBe("SELF · attribute demo · code")
    expect(last.openItemId).toBe(ATTRIBUTE_DEMO_ITEM_ID)
    expect(last.text).not.toMatch(/Next actions/)
    // 2026-12-02: "pull it up" right after was logged as a line.
    const again = await sendToBim("pull it up", new Date(), { llm: false })
    expect(again.route).toBe("ITEM · open it · code")
    expect(again.openItemId).toBe(ATTRIBUTE_DEMO_ITEM_ID)
  })
})
