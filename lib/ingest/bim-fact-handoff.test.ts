/** A run-on line with food and a timed event: the fact keeps its clause and the food goes to the Food BIMBY. */
import { beforeEach, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { sendToBim, useBimChatStore } from "./bim-chat"
import { useBimFactsStore } from "./bim-chat-asks"

beforeEach(() => {
  resetAllStores()
  useBimChatStore.setState({ lines: [], busy: false })
})

it("keeps only the event's clause as the fact and hands the food on, in one reply", async () => {
  const line = "Just had two truffles And three chicken wings from yesterday Not getting much done should be painting Ada supposed to be home in about an hour"
  const r = await sendToBim(line, new Date(2026, 11, 9, 21, 0), { llm: false })
  expect(r.route).toMatch(/^FACT · code \+ FOOD/)
  expect(r.text).toMatch(/Okay\. Ada supposed to be home 10:00 pm/)
  expect(r.text).not.toMatch(/Okay\. Just had/)
  expect(useBimFactsStore.getState().facts.map((f) => f.label)).toEqual(["Ada supposed to be home"])
})
