import { beforeEach, describe, expect, it } from "vitest"
import type { ModelCall } from "./ollama"
import { answerWeb, askingPart, chatContext, HOME_ASK, looksLikeWebQuestion, resetWebAsk, takeHome, useHomeStore } from "./web-ask"
import type { WebFound } from "./web-lane"

const NOW = new Date(2026, 10, 11, 16, 10)
const Q = "can you find out what time the laundromats by my house close?"

const found = (query: string): WebFound => ({
  query,
  results: [
    { title: "Suds City Laundromat", url: "https://suds.example/hours", snippet: "Self-service laundry." },
    { title: "Bubbles Wash", url: "https://bubbles.example", snippet: "Open daily 7am to 9pm." },
  ],
  pages: [{ url: "https://suds.example/hours", text: "Suds City Laundromat\nHours\nMonday to Sunday: 6 am to 8 pm\nLast wash 7 pm" }],
})

let queries: string[] = []
const search = async (q: string) => {
  queries.push(q)
  return found(q)
}

beforeEach(() => {
  useHomeStore.setState({ home: null })
  resetWebAsk()
  queries = []
})

describe("the Web BIMBY", () => {
  it("knows an outside-world question from a line about your own day", () => {
    expect(looksLikeWebQuestion(Q)).toBe(true)
    expect(looksLikeWebQuestion("what time does the pharmacy close?")).toBe(true)
    expect(looksLikeWebQuestion("what did I do at 3pm?")).toBe(false)
    expect(looksLikeWebQuestion("the laundromat closes at 9")).toBe(false)
  })

  it("asks where home is once, holds the question, then searches near home", async () => {
    const first = await answerWeb(Q, NOW, { llm: false, search })
    expect(first).toMatchObject({ text: HOME_ASK, askedHome: true })
    expect(queries).toEqual([])

    expect(await takeHome("pack first", NOW, { llm: false, search, lastBim: "something else" })).toBeNull()
    const answered = await takeHome("North Park, San Diego", NOW, { llm: false, search, lastBim: HOME_ASK })
    expect(useHomeStore.getState().home).toBe("North Park, San Diego")
    expect(queries[0]).toMatch(/laundromats.*near North Park, San Diego/)
    // No model: the passages, source by source, with the hours line.
    expect(answered!.text).toMatch(/Kept: home is North Park, San Diego/)
    expect(answered!.text).toMatch(/\[1\] Suds City Laundromat: .*6 am to 8 pm/)
    expect(answered!.evidence[0]).toMatch(/^searched the web: /)

    // Home is kept: the next question goes straight to the search.
    const again = await answerWeb("what time does the pharmacy near me close?", NOW, { llm: false, search })
    expect(again.askedHome).toBeUndefined()
    expect(queries[1]).toMatch(/near North Park, San Diego/)
  })

  it("keeps \"I live in …\" said any time", async () => {
    const told = await takeHome("I live in Ocean Beach, San Diego", NOW, { llm: false, search })
    expect(useHomeStore.getState().home).toBe("Ocean Beach, San Diego")
    expect(told!.text).toMatch(/Kept: home is Ocean Beach/)
  })

  it("with a model, answers from the numbered sources it was given", async () => {
    useHomeStore.setState({ home: "North Park, San Diego" })
    let seen = ""
    const call: ModelCall = async ({ user }) => {
      seen = user
      return { answer: "Suds City closes at 8 pm, last wash 7 pm [1]." }
    }
    const a = await answerWeb(Q, NOW, { llm: true, search, call, model: "test" })
    expect(seen).toMatch(/\[1\] Suds City Laundromat[\s\S]*page says: .*6 am to 8 pm/)
    expect(a.text).toMatch(/^Suds City closes at 8 pm/)
    expect(a.route).toMatch(/^WEB · model test/)
  })

  it("says so when the hub cannot search", async () => {
    useHomeStore.setState({ home: "North Park, San Diego" })
    const a = await answerWeb(Q, NOW, { llm: false, search: async () => null })
    expect(a.text).toMatch(/could not search the web .*Mac hub did not answer/)
  })
})

describe("in BIM chat", () => {
  it("message 1: the day card, then BIM asks where home is, then answers from the web", async () => {
    const { sendToBim, useBimChatStore } = await import("@/lib/ingest/bim-chat")
    const { useDayPlanStore } = await import("@/lib/plan-bimby/day/store")
    const { useBimLlmMode } = await import("@/lib/ingest/bim-switchboard")
    useBimLlmMode.setState({ on: false } as never)
    useDayPlanStore.setState({ plans: {}, order: [] })
    useBimChatStore.setState({ lines: [], busy: false })
    const realFetch = globalThis.fetch
    const asked: string[] = []
    globalThis.fetch = (async (url: string) => {
      asked.push(String(url))
      const q = new URL(String(url), "http://hub").searchParams.get("q") ?? ""
      return new Response(JSON.stringify({ ok: true, ...found(q) }), { status: 200, headers: { "Content-Type": "application/json" } })
    }) as typeof fetch
    try {
      const M1 =
        "what I have to do for the rest of the day: order paint and anything else from walmart (tape comes to mind) asap, paint shelf, sand the frame, water plants, pack (my stuff and carls) and plan outfits, finish foxtide stuff, and plan ny, and read marilyn text and reply. MUST be done is paint shelf (and thus order paint) sand the frame and pack, and text marilyn. and then foxtide stuff and planning ny is important as well. also i prob will have to do my laundry can you find out what time the laundromats by my house close?"
      await useBimChatStore.getState().send(M1)
      const day = useBimChatStore.getState().lines.find((l) => l.dayId)!
      expect(day.dayId).toBeTruthy()
      expect(day.text).toMatch(/I am looking up "can you find out what time the laundromats by my house close"/)
      // The question lands under the day card, not above it.
      await expect.poll(() => useBimChatStore.getState().lines.at(-1)?.text).toBe(HOME_ASK)
      expect(useBimChatStore.getState().lines.map((l) => l.who)).toEqual(["you", "bim", "bim"])

      const answer = await sendToBim("North Park, San Diego", NOW, { llm: false, lastBim: HOME_ASK })
      expect(answer.route).toMatch(/^WEB · passages/)
      expect(answer.text).toMatch(/6 am to 8 pm/)
      expect(asked.some((u) => u.startsWith("/api/web-search?") && /North\+Park/.test(u))).toBe(true)
    } finally {
      globalThis.fetch = realFetch
    }
    // The whole ladder runs for a long day list: about 4 s, past the 5 s default under load.
  }, 15_000)

  describe("a follow-up that points back at the chat (the soup)", () => {
    const SOUP = [
      { who: "you" as const, text: "what was the recipe to the soup i recently ate?" },
      { who: "bim" as const, text: "The recipe for the soup you recently ate was 1 can of corn, 3 smallish medium Yukon gold potatoes, and a splish or two of heavy whipping cream, as noted on 2026-11-22." },
    ]
    const ASKED = "no water? can you google how much water or broth to put in that?"

    it("knows \"can you google …\" as a lookup, and Google Calendar as an app", () => {
      expect(looksLikeWebQuestion(ASKED)).toBe(true)
      expect(looksLikeWebQuestion("search up how long to boil eggs")).toBe(true)
      expect(looksLikeWebQuestion("did I add it to google calendar?")).toBe(false)
      expect(askingPart(ASKED)).toBe("can you google how much water or broth to put in that?")
    })

    it("without a model, searches the question with the soup's own words in place of \"that\"", async () => {
      await answerWeb(ASKED, NOW, { llm: false, search, turns: SOUP })
      expect(queries[0]).toMatch(/^how much water or broth/)
      expect(queries[0]).toMatch(/soup/)
      expect(queries[0]).toMatch(/corn/)
      expect(queries[0]).toMatch(/potatoes/)
      expect(queries[0]).not.toMatch(/\b(?:that|google|recently|no water)\b/)
    })

    it("with a model, the query is written whole and the answer is fit to the recipe's amounts", async () => {
      const seen: string[] = []
      const call: ModelCall = async ({ system, user }) => {
        seen.push(user)
        if (/web search query/.test(system)) return { query: "how much broth for corn potato chowder" }
        return { answer: "For 1 can of corn and 3 potatoes, use about 2 to 3 cups of broth or water, just enough to cover the potatoes [1]." }
      }
      const a = await answerWeb(ASKED, NOW, { llm: true, search, call, model: "test", turns: SOUP })
      expect(queries[0]).toBe("how much broth for corn potato chowder")
      expect(seen[0]).toMatch(/BIM: The recipe for the soup[\s\S]*LAST: no water\?/)
      expect(seen[1]).toMatch(/EARLIER IN THIS CHAT:[\s\S]*1 can of corn/)
      expect(a.text).toMatch(/^For 1 can of corn and 3 potatoes/)
      expect(a.text).not.toMatch(/Hours change/)
    })

    it("when the search is blocked, a model still answers the soup, marked as general knowledge, with the fix named", async () => {
      const blocked = async (query: string) => ({ query, results: [], pages: [], error: "duckduckgo blocked by its bot check" })
      const call: ModelCall = async ({ system }) => {
        if (/web search query/.test(system)) return { query: "how much broth for corn potato soup" }
        if (/could not run/.test(system)) return { answer: "For 1 can of corn and 3 potatoes, about 3 cups of broth, enough to just cover the potatoes." }
        throw new Error("no sources were given")
      }
      const a = await answerWeb(ASKED, NOW, { llm: true, search: blocked, call, model: "test", turns: SOUP })
      expect(a.text).toMatch(/^For 1 can of corn and 3 potatoes, about 3 cups of broth/)
      expect(a.text).toMatch(/not a web source/)
      expect(a.text).toMatch(/BRAIN2_BRAVE_SEARCH_KEY/)
      expect(a.text).not.toMatch(/hub did not answer/)
      expect(a.route).toMatch(/general/)
    })

    it("asked four times over failed replies, the recipe is still what \"that\" means, and the model is told to work from it", async () => {
      const fail = { who: "bim" as const, text: 'I could not search the web for "how much water for corn potato soup" just now (the Mac hub did not answer).' }
      const guess = { who: "bim" as const, text: "For corn and potato soup, use about 2 to 3 cups per 2 cups of potatoes.\n\n(General cooking and how-to knowledge from the local model, not a web source: …)" }
      const long = [...SOUP, { who: "you" as const, text: ASKED }, fail, { who: "you" as const, text: ASKED }, fail, { who: "you" as const, text: ASKED }, guess, { who: "you" as const, text: ASKED }, fail]
      expect(chatContext(long, ASKED)).toEqual(SOUP)
      let general = { system: "", user: "", schema: {} as Record<string, unknown> }
      const call: ModelCall = async (req) => {
        if (/web search query/.test(req.system)) return { query: "how much broth corn potato soup" }
        general = req
        return { sizes: "1 can corn ~1.5 cups; 3 potatoes ~2.25 cups diced", answer: "For your 1 can of corn and 3 Yukon golds (about 3.75 cups), use about 2.5 to 3 cups of broth." }
      }
      const blocked = async (query: string) => ({ query, results: [], pages: [], error: "duckduckgo blocked by its bot check" })
      const a = await answerWeb(ASKED, NOW, { llm: true, search: blocked, call, model: "test", turns: long })
      expect(general.user).toMatch(/1 can of corn, 3 smallish medium Yukon gold potatoes/)
      expect(general.user).not.toMatch(/could not search/)
      expect(general.system).toMatch(/never with a generic ratio/)
      expect(Object.keys((general.schema as { properties: object }).properties)).toEqual(["sizes", "answer"])
      expect(a.text).toMatch(/^For your 1 can of corn and 3 Yukon golds/)
    })

    it("opening hours are never guessed when the search is blocked", async () => {
      useHomeStore.setState({ home: "North Park, San Diego" })
      let general = false
      const call: ModelCall = async ({ system }) => ((general ||= /could not run/.test(system)), { answer: "9pm" })
      const blocked = async (query: string) => ({ query, results: [], pages: [], error: "duckduckgo blocked by its bot check" })
      const a = await answerWeb(Q, NOW, { llm: true, search: blocked, call, model: "test" })
      expect(general).toBe(false)
      expect(a.text).toMatch(/^I could not search the web .*DuckDuckGo blocked/)
    })

    it("a question that stands alone is searched as said, with no rewrite call", async () => {
      let calls = 0
      const call: ModelCall = async () => (calls++, { answer: "ok [1]" })
      await answerWeb("can you google how long to roast garlic?", NOW, { llm: true, search, call, model: "test", turns: SOUP })
      expect(queries[0]).toBe("how long to roast garlic")
      expect(calls).toBe(1)
    })
  })
})
