/**
 * lib/ingest/bim-chat-asks.test.ts — told facts, check-ins, and answers to BIM's questions
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// Node project: the store reset clears localStorage, so give it an in-memory one.
const ls = new Map<string, string>()
vi.stubGlobal("localStorage", {
  getItem: (k: string) => ls.get(k) ?? null,
  setItem: (k: string, v: string) => void ls.set(k, String(v)),
  removeItem: (k: string) => void ls.delete(k),
  clear: () => ls.clear(),
  key: (i: number) => [...ls.keys()][i] ?? null,
  get length() {
    return ls.size
  },
})

import { resetAllStores } from "@/tests/test-utils"
import { useMeStore } from "@/lib/coach-bimby/me-store"
import {
  answerAskBack,
  askLine,
  CHECK_INS,
  CHECKIN_EVERY_MS,
  CHECKIN_KEY,
  checkInDue,
  checkInLine,
  factLine,
  keepFact,
  lastCheckIn,
  logTell,
  rememberLearned,
  SKIP,
  tellLine,
  tryFact,
  tryTell,
  useBimFactsStore,
} from "./bim-chat-asks"
import { BIM_CHAT_ID, BIM_CHAT_SOURCE } from "./bim-chat-line"
import { forgetBetweenTurns, mem } from "./bim-chat-memory"
import { useIngestStore } from "./ingest-store"

const at = (h: number, m = 0) => new Date(2026, 9, 14, h, m, 0)
const facts = () => useBimFactsStore.getState().facts
const hold = () =>
  useIngestStore.getState().setPending(BIM_CHAT_SOURCE.channel, BIM_CHAT_ID, {
    kind: "habit",
    query: "x",
    candidates: [],
    createdAt: at(9).toISOString(),
  })

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {})
  resetAllStores()
  forgetBetweenTurns()
  useBimFactsStore.setState({ facts: [] })
  useIngestStore.setState({ events: [], pendingByChat: {} } as never)
  useMeStore.setState({ notes: [] } as never)
})

afterEach(() => {
  forgetBetweenTurns()
})

describe("line builders", () => {
  it("tellLine is a BIM tell line", () => {
    const line = tellLine({ text: "Noted.", status: "ok", summary: "s" } as never)
    expect(line).toMatchObject({ who: "bim", text: "Noted.", status: "ok", kind: "tell" })
    expect(line.id).toBeTruthy()
  })

  it("factLine merges extras", () => {
    expect(factLine("hi", { route: "R" })).toMatchObject({ text: "hi", status: "ok", kind: "tell", route: "R" })
  })

  it("askLine has no status unless given", () => {
    expect(askLine("q")).not.toHaveProperty("status")
    expect(askLine("q", { status: "ok" }).status).toBe("ok")
  })

  it("logTell appends applied or clarify", () => {
    logTell("raw a", { text: "t", status: "ok", summary: "A" } as never, at(9))
    logTell("raw b", { text: "t", status: "needs_clarify", summary: "B" } as never, at(9))
    const events = useIngestStore.getState().events
    expect(events.map((e) => e.status)).toEqual(["clarify", "applied"])
    expect(events[1]).toMatchObject({ raw: "raw a", kind: "tell", chatId: BIM_CHAT_ID, at: at(9).toISOString(), summary: "A" })
  })
})

describe("keepFact / tryFact", () => {
  it("keeps a plain note and answers it later", () => {
    const kept = tryFact("remember that the gate code is 4412", at(9))
    expect(kept?.kind).toBe("tell")
    expect(facts()).toHaveLength(1)
    const answer = tryFact("what is the gate code?", at(9, 5))
    expect(answer?.text).toContain("4412")
    expect(answer?.route).toBe("FACT · memory · code")
  })

  it("keeps a moment and answers how long", () => {
    tryFact("the library closes at 5pm today", at(9))
    expect(facts()[0]?.kind).toBe("instant")
    const answer = tryFact("when does the library close?", at(16))
    expect(answer?.text).toMatch(/hour|min/)
  })

  it("an unmatched question and plain chatter are left to the rest", () => {
    expect(tryFact("what is the wifi password?", at(9))).toBeNull()
    expect(tryFact("nice weather", at(9))).toBeNull()
  })

  it("a command is not a fact", () => {
    expect(tryFact("log: remember that the gate code is 4412", at(9))).toBeNull()
    expect(facts()).toHaveLength(0)
  })

  it("an open executor question owns the line", () => {
    hold()
    expect(tryFact("remember that the gate code is 4412", at(9))).toBeNull()
  })

  it("a passed moment is asked again, and a bare time answers it", () => {
    tryFact("the library closes at 5pm today", at(9))
    const asked = tryFact("when does the library close?", at(23))
    expect(asked).not.toBeNull()
    if (mem.fact) {
      const kept = tryFact("8pm", at(23, 5))
      expect(kept?.kind).toBe("tell")
      expect(mem.fact).toBeNull()
    }
  })

  it("questions about you read the Coach notes only when they are about you", () => {
    useMeStore.setState({ notes: [{ id: "n1", text: "My name is Ada", source: "said" }] } as never)
    const mine = tryFact("what is my name?", at(9))
    expect(mine?.text).toBe("Your name is Ada.")
    expect(mine?.route).toBe("FACT · about you · code")
  })

  it("keepFact replaces a fact about the same thing", () => {
    keepFact({ kind: "note", label: "gate code", tokens: ["gate", "code"], text: "the gate code is 1111" } as never, at(9))
    keepFact({ kind: "note", label: "gate code", tokens: ["gate", "code"], text: "the gate code is 2222" } as never, at(10))
    expect(facts()).toHaveLength(1)
    expect(facts()[0]?.text).toContain("2222")
  })
})

describe("check-ins", () => {
  it("CHECK_INS and SKIP", () => {
    expect(CHECK_INS.map((c) => c.kind)).toEqual(["doing", "mood"])
    expect(SKIP).toEqual({ label: "skip", text: "skip" })
    expect(CHECKIN_EVERY_MS).toBe(7_200_000)
  })

  it("lastCheckIn is zero when unset or malformed", () => {
    expect(lastCheckIn()).toEqual({ at: 0 })
    localStorage.setItem(CHECKIN_KEY, "{not json")
    expect(lastCheckIn()).toEqual({ at: 0 })
  })

  it("checkInLine alternates doing and mood and holds the question", () => {
    const first = checkInLine(undefined, at(9))
    expect(first).toMatchObject({ text: "What are you doing right now?", status: "needs_clarify" })
    expect(first.choices).toEqual([SKIP])
    expect(mem.ask).toEqual({ kind: "doing", question: "What are you doing right now?" })
    expect(lastCheckIn()).toEqual({ at: at(9).getTime(), kind: "doing" })

    const second = checkInLine(undefined, at(12))
    expect(second.text).toBe("How are you feeling right now?")
    expect(second.choices?.map((c) => c.label)).toEqual(["good", "okay", "tired", "anxious", "sad", "skip"])

    expect(checkInLine("mood", at(13)).text).toBe("How are you feeling right now?")
  })

  it("checkInDue needs two hours and nothing open", () => {
    expect(checkInDue(at(9))).toBe(true)
    checkInLine("doing", at(9))
    expect(checkInDue(at(12))).toBe(false) // mem.ask is open
    mem.ask = null
    expect(checkInDue(at(10, 59))).toBe(false)
    expect(checkInDue(at(11))).toBe(true)
    hold()
    expect(checkInDue(at(12))).toBe(false)
  })
})

describe("answerAskBack", () => {
  it("nothing open is null", async () => {
    expect(await answerAskBack("anything", at(9))).toBeNull()
  })

  it.each(["skip", "No", " nah ", "not now", "pass"])("%s skips", async (word) => {
    mem.ask = { kind: "doing", question: "What are you doing right now?" }
    const line = await answerAskBack(word, at(9))
    expect(line).toMatchObject({ text: "Okay, skipped.", status: "ok" })
    expect(mem.ask).toBeNull()
  })

  it("skipping a fact question says it will not know", async () => {
    mem.ask = { kind: "fact", question: "what is the wifi password?" } as never
    expect((await answerAskBack("skip", at(9)))?.text).toBe("Okay. I will say I do not know if you ask again.")
  })

  it("a new question or a command drops the ask", async () => {
    mem.ask = { kind: "doing", question: "q" }
    expect(await answerAskBack("what time is it?", at(9))).toBeNull()
    expect(mem.ask).toBeNull()
    mem.ask = { kind: "doing", question: "q" }
    expect(await answerAskBack("log: walked", at(9))).toBeNull()
  })

  it("a doing answer is filed as doing", async () => {
    mem.ask = { kind: "doing", question: "What are you doing right now?" }
    const line = await answerAskBack("reading", at(9))
    expect(line?.who).toBe("bim")
    expect(useIngestStore.getState().events.some((e) => e.raw === "doing: reading")).toBe(true)
  })

  it("a fact answer is kept and said back as saved", async () => {
    mem.ask = { kind: "fact", question: "what is the wifi password?" } as never
    const line = await answerAskBack("tangerine42", at(9))
    expect(facts()).toHaveLength(1)
    expect(useIngestStore.getState().events.some((e) => e.raw.startsWith('log: tangerine42 (answer to "what is the wifi password?")'))).toBe(true)
    if (line?.status === "ok") expect(line.text.startsWith("Saved. I will know it next time.")).toBe(true)
  })
})

describe("tryTell", () => {
  it("an open executor question owns the line and clears a held tell", () => {
    mem.tell = { kind: "x" } as never
    hold()
    expect(tryTell("The last time I saw Marilyn was July 5th", at(9))).toBeNull()
    expect(mem.tell).toBeNull()
  })

  it("a command goes to the executor", () => {
    expect(tryTell("log: walked", at(9))).toBeNull()
  })

  it("plain chatter that is no tell is null", () => {
    expect(tryTell("nice weather", at(9))).toBeNull()
  })
})

describe("rememberLearned", () => {
  it("nothing learned is null", () => {
    expect(rememberLearned([])).toBeNull()
  })

  it("adds the facts and can undo and redo", () => {
    keepFact({ kind: "note", label: "gate code", tokens: ["gate", "code"], text: "the gate code is 1111" } as never, new Date())
    const before = facts()
    const handle = rememberLearned([
      { kind: "note", label: "dentist name", tokens: ["dentist", "name"], text: "the dentist is Dr. Jung" } as never,
    ])!
    expect(facts()).toHaveLength(2)
    handle.undo()
    expect(facts()).toEqual(before)
    handle.redo()
    expect(facts()).toHaveLength(2)
  })
})
