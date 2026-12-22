import { useReportStore } from "@/lib/report-bimby/store"
import { useSecretsStore } from "@/lib/secrets-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import type { Crew } from "@/lib/bim-flow/crew"
import type { FlowRun } from "@/lib/bim-flow/types"

const crew: Crew = { route: ["small"], gate: ["small"], pick: ["big"], extract: ["big"], prose: ["big"], check: ["big"], critic: ["big"], main: "big" }
const state = vi.hoisted(() => ({
  crew: null as unknown,
  route: null as unknown,
  run: null as unknown,
  chat: null as unknown,
  chatInputs: [] as unknown[],
  web: null as unknown,
  webAsked: [] as string[],
  askRuns: 0,
}))

// The lane's own steps are tested in `lib/bim-flow/chat-lane.test.ts`; here only its reply (or its failure) is scripted.
vi.mock("@/lib/bim-flow/chat-lane", async (original) => ({
  ...(await original<typeof import("@/lib/bim-flow/chat-lane")>()),
  runChatLane: async (input: unknown) => {
    state.chatInputs.push(input)
    if (!state.chat) throw new Error("no model")
    return state.chat
  },
}))

// No real search in tests: `state.web` is the answer, or the search fails.
vi.mock("@/lib/bim-flow/web-ask", async (original) => ({
  ...(await original<typeof import("@/lib/bim-flow/web-ask")>()),
  answerWeb: async (q: string) => {
    state.webAsked.push(q)
    return state.web ?? { text: `I could not search the web for "${q}" just now (the Mac hub did not answer).`, route: "WEB · none", evidence: [] }
  },
}))

vi.mock("@/lib/bim-flow/chat-models", () => ({ chatCrew: async () => state.crew }))
vi.mock("@/lib/bim-flow/chat-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/bim-flow/chat-router")>()),
  routeChat: async () => state.route,
}))
// `state.run` may be a function, so one test can fail the first run and answer the second.
vi.mock("@/lib/bim-flow/run-flow", () => ({
  runFlow: async () => {
    state.askRuns++
    return typeof state.run === "function" ? (state.run as () => unknown)() : state.run
  },
}))

import { foundAnswer, retryable, routable } from "./bim-switchboard"
import { checkInLine, openAskBack, sendToBim } from "./bim-chat"
import { MODELS_QUIET, modelsBack } from "./bim-chat-ladder"
import { useIngestStore } from "./ingest-store"

const answered = (text: string): FlowRun => ({
  model: "big",
  startedAt: "",
  ms: 1,
  blocks: [],
  messages: [{
    message: { id: "m", text: "", at: "", prior: [] },
    steps: [],
    proposals: [],
    signals: [],
    answers: [{ nodeId: "chk", mode: "check", text, confidence: "high", evidence: [{ when: "Oct 30", source: "entry", text: "Shower" }], used: [1], facts: ["last: Oct 30"] }],
  }],
})

describe("BIM chat LLM mode", () => {
  beforeEach(() => {
    resetAllStores()
    state.crew = crew
    state.route = { intent: "ask", sure: true, answeredBy: "code", why: "", hops: [] }
    state.run = answered("Oct 30, 2 days ago.")
    state.chat = null
    state.chatInputs = []
    state.web = null
    state.webAsked = []
    state.askRuns = 0
  })

  it("on: a chat line gets a reply, is not filed, and offers no key", async () => {
    state.route = { intent: "chat", sure: true, answeredBy: "model", why: "", hops: [{ model: "small", ms: 5 }] }
    state.chat = { text: "That sounds exhausting.", general: true, hops: [], evidence: [], models: ["big"], calls: 1, catches: [] }
    const line = await sendToBim("I'm so tired of this", new Date(), { llm: true })
    // The Passing BIMBY may add its "Noted on today's Tracking: tired." line under the reply.
    expect(line.text).toMatch(/^That sounds exhausting\./)
    expect(line.general).toBe(true)
    expect(line.route).toMatch(/^CHAT · small · general · big · .* · 1 call$/)
    expect(line.choices).toBeUndefined()
    expect(useIngestStore.getState().events).toHaveLength(0)
    const logged = await sendToBim("log: I'm so tired of this", new Date(), { llm: true })
    expect(logged.status).toBe("ok")
    expect(useIngestStore.getState().events.at(-1)?.raw).toBe("log: I'm so tired of this")
  })

  it("on: what the line said worth keeping is proposed on a card under the reply, and nothing is filed", async () => {
    state.route = { intent: "chat", sure: true, answeredBy: "model", why: "", hops: [{ model: "small", ms: 5 }] }
    const catches = [
      { kind: "note", text: "Carl getting ready for bed", source: "carl is getting ready for bed" },
      { kind: "idea", text: "Now BIMBY", source: "creating a now bimby" },
    ]
    state.chat = { text: "There isn't a Now BIMBY yet.", general: true, hops: [], evidence: [], models: ["big"], calls: 1, catches }
    const line = await sendToBim("carl is getting ready for bed. thinking about creating a now bimby", new Date(), { llm: true })
    expect(line.reportId).toMatch(/^catch_/)
    const plan = useReportStore.getState().plans[line.reportId!]!
    expect(plan.effects.map((e) => e.fields[0]!.value)).toEqual([expect.stringMatching(/^note: Carl getting ready for bed at \d\d:\d\d$/), "inbox: idea - Now BIMBY"])
    expect(useIngestStore.getState().events).toHaveLength(0)
  })

  it("on: a chat reply with rows behind it shows them and is not marked general", async () => {
    state.route = { intent: "chat", sure: true, answeredBy: "model", why: "", hops: [{ model: "small", ms: 5 }] }
    state.chat = { text: "You logged 6h of computer work this week.", general: false, hops: [{ tool: "count", subject: "computer", found: 4 }], evidence: ["MINUTES: 360"], models: ["big", "big"], calls: 2, catches: [] }
    const line = await sendToBim("feels like I've been on the computer a lot", new Date(), { llm: true })
    expect(line.general).toBeUndefined()
    expect(line.evidence).toEqual(["MINUTES: 360"])
    expect(line.route).toMatch(/^CHAT · small · count · big · .* · 2 calls$/)
  })

  it("on: a question about nothing in the vault skips the Ask flow and is answered as general", async () => {
    state.chat = { text: "Around 250°F, low and slow.", general: true, hops: [], evidence: [], models: ["big"], calls: 1, catches: [] }
    const line = await sendToBim("what temp for garlic confit?", new Date(), { llm: true })
    expect(line.text).toBe("Around 250°F, low and slow.\n\nNothing saved.")
    expect(line.general).toBe(true)
    expect(line.choices).toBeUndefined()
    expect(useIngestStore.getState().events).toHaveLength(0)
    // A question about you ("I", a time word) still goes to the Ask flow.
    const mine = await sendToBim("when did I last shower?", new Date(), { llm: true })
    expect(mine.text).toBe("Oct 30, 2 days ago.")
    expect(state.chatInputs).toHaveLength(1)
  })

  it("on: words you corrected before go straight to the lane you named, whatever the router says", async () => {
    const { recordRouteVerdict } = await import("@/lib/bim-flow/route-verdicts")
    recordRouteVerdict({ text: "is the laundry done?", was: "ask", shouldBe: "log", at: "" })
    state.route = { intent: "ask", sure: true, answeredBy: "code", why: "", hops: [] }
    const line = await sendToBim("is the laundry done?", new Date(), { llm: true })
    expect(line.route).toMatch(/^LOG · code/)
  })

  it("on, but the chat lane fails: the line is filed as before", async () => {
    state.route = { intent: "chat", sure: true, answeredBy: "model", why: "", hops: [{ model: "small", ms: 5 }] }
    const line = await sendToBim("I'm so tired of this", new Date(), { llm: true })
    expect(line.route).toMatch(/chat failed$/)
    expect(useIngestStore.getState().events).toHaveLength(1)
  })

  it("on: an empty or broken JSON reply is tried once more, and the chip says so", async () => {
    let calls = 0
    state.run = () => {
      calls++
      if (calls === 1) throw new Error("Unexpected end of JSON input")
      return answered("Oct 30, 2 days ago.")
    }
    const line = await sendToBim("when did I last shower?", new Date(), { llm: true })
    expect(calls).toBe(2)
    expect(line.text).toBe("Oct 30, 2 days ago.")
    expect(line.route).toMatch(/retried$/)
  })

  it("on: a timeout is not retried", async () => {
    let calls = 0
    state.run = () => {
      calls++
      throw Object.assign(new Error("This operation was aborted"), { name: "AbortError" })
    }
    const line = await sendToBim("when did I last shower?", new Date(), { llm: true })
    expect(calls).toBe(1)
    expect(line.status).not.toBe("ok")
  })

  it("routes only lines the ladder would capture", () => {
    expect(routable("when did I last shower?", false)).toBe(true)
    expect(routable("log: shower", false)).toBe(false)
    expect(routable("groc", false)).toBe(false)
    expect(routable("two\nlines", false)).toBe(false)
    expect(routable("when did I last shower?", true)).toBe(false)
    // A link is saved by the executor, never sent to the router (the chat lane once replied and saved nothing).
    expect(routable("https://www.instagram.com/reel/AbC123/", false)).toBe(false)
    expect(routable("https://example.com/a lamp made of dials", false)).toBe(false)
  })

  it("off: a question is asked back with a key to log it, and nothing is filed", async () => {
    const line = await sendToBim("when did I last shower?", new Date(), { llm: false })
    expect(line.route).toMatch(/^LADDER · question/)
    expect(line.choices?.map((c) => c.label)).toEqual(["log it", "never mind"])
    expect(useIngestStore.getState().events).toHaveLength(0)
  })

  it("on: a question is answered with evidence and nothing is filed", async () => {
    const line = await sendToBim("when did I last shower?", new Date(), { llm: true })
    expect(line.text).toBe("Oct 30, 2 days ago.")
    expect(line.route).toMatch(/^ASK · code/)
    expect(line.evidence).toEqual(["last: Oct 30", "Oct 30 · entry · Shower"])
    expect(useIngestStore.getState().events).toHaveLength(0)
  })

  it("on: a log line still goes to the executor, with its route shown", async () => {
    state.route = { intent: "log", sure: true, answeredBy: "model", why: "", hops: [{ model: "small", ms: 5 }] }
    // "making garlic confit now" is an activity start, read by the day-stream grammar before the router.
    const line = await sendToBim("the garlic confit smells amazing", new Date(), { llm: true })
    expect(line.route).toMatch(/^LOG · small/)
    expect(useIngestStore.getState().events).toHaveLength(1)
  })

  it("on: log + ask files the line and answers the question", async () => {
    state.route = { intent: "log", second: "ask", sure: true, answeredBy: "model", why: "", hops: [{ model: "small", ms: 5 }] }
    const line = await sendToBim("back from Alan's, did I shower today", new Date(), { llm: true })
    expect(line.text).toContain("Oct 30, 2 days ago.")
    expect(useIngestStore.getState().events).toHaveLength(1)
  })

  it("on, but no model reachable: a statement goes to the old chat", async () => {
    state.crew = null
    const line = await sendToBim("showered after the walk", new Date(), { llm: true })
    expect(line.route).toBeUndefined()
    expect(useIngestStore.getState().events).toHaveLength(1)
  })

  it("on, but no model reachable: a question is not logged but offers to be, and the models-quiet note is said once (2026-12-21)", async () => {
    state.crew = null
    modelsBack()
    const line = await sendToBim("what does my sleep data say? a", new Date(), { llm: true })
    expect(line.route).toMatch(/^ASK · code · no model reachable/)
    expect(line.text).toContain(MODELS_QUIET)
    expect(line.text).toContain("Nothing filed yet.")
    expect(line.choices?.map((c) => c.label)).toEqual(["log it", "never mind"])
    expect(useIngestStore.getState().events).toHaveLength(0)
    const again = await sendToBim("what does my step data say?", new Date(), { llm: true })
    expect(again.text).not.toContain(MODELS_QUIET)
    expect(useIngestStore.getState().events).toHaveLength(0)
  })

  it("on, but the Ask flow fails: BIM says the lookup failed and why, and files nothing", async () => {
    state.run = { ...answered(""), messages: [{ ...answered("").messages[0]!, answers: [], steps: [{ nodeId: "x", ms: 1, port: "out", output: null, error: "Ollama 500" }] }] }
    const line = await sendToBim("when did I last shower?", new Date(), { llm: true })
    expect(line.route).toMatch(/ask failed$/)
    expect(line.text).toContain("model run failed (Ollama 500)")
    expect(line.status).toBe("error")
    expect(useIngestStore.getState().events).toHaveLength(0)
  })

  it("on, but no model reachable: BIM says the models are quiet, not that LLM is off", async () => {
    state.crew = null
    modelsBack()
    const line = await sendToBim("when did I last shower?", new Date(), { llm: true })
    expect(line.text).toMatch(/models are quiet/)
    expect(line.text).not.toMatch(/LLM is off/)
  })

  it("on, no evidence, a question not about you: BIM looks it up on the web instead of asking you", async () => {
    const run = answered("The notes do not record how to convert Celsius to Fahrenheit.")
    run.messages[0]!.answers[0]!.confidence = "none"
    state.run = run
    state.web = { text: "Multiply by 9/5 and add 32 [1].", route: "WEB · model big · 1.0s", evidence: ["[1] example"] }
    const line = await sendToBim("how do i convert celcius to fahrenheit?", new Date(), { llm: true })
    expect(state.webAsked).toEqual(["how do i convert celcius to fahrenheit?"])
    expect(line.text).toBe("Multiply by 9/5 and add 32 [1].")
    expect(line.route).toMatch(/notes unsure → WEB/)
    expect(openAskBack()).toBeNull()
  })

  it("on, no evidence, about you: no web search, BIM asks you", async () => {
    const run = answered("The notes do not record it.")
    run.messages[0]!.answers[0]!.confidence = "none"
    state.run = run
    const line = await sendToBim("when did I last wash my car?", new Date(), { llm: true })
    expect(state.webAsked).toEqual([])
    expect(line.text).toMatch(/Tell me and I'll keep it/)
  })

  it("on, no evidence: BIM says it does not know, asks you, and files your answer as a log naming the question", async () => {
    const run = answered("The notes do not record when Carl left for tour.")
    run.messages[0]!.answers[0]!.confidence = "none"
    state.run = run
    const line = await sendToBim("when did carl leave for tour?", new Date(), { llm: true })
    expect(line.text).toMatch(/^I don't know\./)
    expect(line.text).toMatch(/Tell me and I'll keep it/)
    expect(openAskBack()).toEqual({ kind: "fact", question: "when did carl leave for tour?" })
    const saved = await sendToBim("oct 19", new Date(), { llm: true })
    expect(saved.text).toMatch(/^Saved\./)
    expect(useIngestStore.getState().events.at(-1)?.raw).toBe('log: oct 19 (answer to "when did carl leave for tour?")')
    expect(openAskBack()).toBeNull()
    // 2026-11-29: the answer is also kept, so the same question is answered from it in code, not asked again.
    state.run = null
    const again = await sendToBim("when did Carl leave for tour?", new Date(), { llm: true })
    expect(again.route).toBe("FACT · memory · code")
    expect(again.text).toBe("You told me just now:\noct 19")
  })

  it("check-in: BIM asks what you are doing, and the answer is filed as doing:", async () => {
    const asked = checkInLine("doing")
    expect(asked.text).toBe("What are you doing right now?")
    expect(asked.choices?.map((c) => c.text)).toEqual(["skip"])
    await sendToBim("editing the zine", new Date(), { llm: false })
    expect(useIngestStore.getState().events.at(-1)?.raw).toBe("doing: editing the zine")
    checkInLine("mood")
    const skipped = await sendToBim("skip", new Date(), { llm: false })
    expect(skipped.text).toBe("Okay, skipped.")
    expect(openAskBack()).toBeNull()
  })

  it("check-in: a new question drops the check-in instead of being filed as the answer", async () => {
    checkInLine("doing")
    const line = await sendToBim("when did I last shower?", new Date(), { llm: true })
    expect(line.text).toBe("Oct 30, 2 days ago.")
    expect(openAskBack()).toBeNull()
  })

  it("on: empty vault, a general question with no secret topic skips Ask and says I don't know", async () => {
    state.run = () => {
      throw new Error("Ask must not run")
    }
    const line = await sendToBim("what was that chowder?", new Date(), { llm: true })
    expect(state.askRuns).toBe(0)
    expect(line.text).toBe("I don't know.")
    expect(line.text).not.toMatch(/Secrets are off/)
    expect(line.route).toMatch(/code look/)
    expect(line.choices).toBeUndefined()
    expect(useIngestStore.getState().events).toHaveLength(0)
  })

  it("on: empty vault, a question a hidden note may answer still says secrets are off and skips Ask", async () => {
    state.run = () => {
      throw new Error("Ask must not run")
    }
    useSecretsStore.setState({
      record: { salt: "a", hash: "b", iterations: 1 },
      unlocked: false,
      include: { search: false, chat: false },
    })
    useTimeTrackingStore.setState({
      scopes: [{ id: "home", name: "Home", pens: [{ id: "desk", name: "Desk" }] }] as never,
      entries: [
        {
          id: "e1",
          date: "2026-12-02",
          scopeId: "home",
          penId: "desk",
          startMin: 12 * 60,
          endMin: 13 * 60,
          notes: String.raw`\secret talked about the move in therapy \secret`,
        },
      ] as never,
    })
    const line = await sendToBim("what did I talk about in therapy?", new Date(), { llm: true })
    expect(state.askRuns).toBe(0)
    expect(line.text).toMatch(/Secrets are off/)
    expect(line.route).toMatch(/code look/)
    expect(line.choices).toBeUndefined()
  })
})

describe("Ask when the model does not finish", () => {
  it("retries only an empty or non-JSON reply", () => {
    expect(retryable(new Error("Unexpected end of JSON input"))).toBe(true)
    expect(retryable(new Error("the Ask flow gave no answer"))).toBe(true)
    expect(retryable(Object.assign(new Error("aborted"), { name: "AbortError" }))).toBe(false)
    expect(retryable(new Error("fetch failed"))).toBe(false)
  })
  it("says what code found, three lines inline and the rest in the fold", () => {
    const rows = Array.from({ length: 5 }, (_, i) => ({ when: `Nov ${i + 1}`, source: "log", text: `flight ${i}` }))
    const a = foundAnswer("timed out after 30s", { kind: "text", terms: ["flight"], rows, total: 5, facts: [] })!
    expect(a.text).toMatch(/^The model did not finish \(timed out after 30s\)/)
    expect(a.text.split("\n").filter((l) => l.startsWith("• "))).toHaveLength(3)
    expect(a.evidence).toHaveLength(5)
    expect(a.confidence).toBe("medium")
  })
  it("is null when code found nothing either", () => {
    expect(foundAnswer("x", { kind: "text", terms: [], rows: [], total: 0, facts: [] })).toBeNull()
    expect(foundAnswer("x", null)).toBeNull()
  })
})
