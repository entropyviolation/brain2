/**
 * lib/ask-me/ask-me.test.ts — Clarifying questions from the open chat
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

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
import { getTrace } from "@/lib/agents/trace-store"
import { useBimChatStore } from "@/lib/ingest/bim-chat"
import type { ModelCall } from "@/lib/bim-flow/ollama"
import { ASK_SYSTEM, answeredAlready, clarifyFromChat, conversationForAsk, readQuestions, setClarifyRunner, type AskLine } from "./run"

const line = (who: AskLine["who"], text: string, extra: Partial<AskLine> = {}): AskLine => ({ who, text, ...extra })

describe("conversationForAsk", () => {
  it("keeps the whole chat, skips a waiting line, and cuts a secret span", () => {
    const got = conversationForAsk([
      line("you", "the coat or the books"),
      line("bim", "reading this chat", { waiting: true }),
      line("bim", "Which one, the coat?"),
      line("you", "also \\secret the gate code \\secret stays out"),
    ])
    expect(got.dropped).toBe(0)
    expect(got.text).toBe("YOU: the coat or the books\nBIM: Which one, the coat?\nYOU: also stays out")
  })

  it("drops the oldest lines only when the chat would not fit", () => {
    const lines = Array.from({ length: 40 }, (_, i) => line("you", `line ${i} ${"word ".repeat(40)}`))
    const got = conversationForAsk(lines, 2000)
    expect(got.dropped).toBeGreaterThan(0)
    expect(got.text.startsWith("(earlier lines omitted)\n")).toBe(true)
    expect(got.text).toContain("line 39")
    expect(got.text).not.toContain("line 0 ")
  })
})

describe("readQuestions", () => {
  it("keeps up to three questions and adds a missing mark", () => {
    expect(readQuestions({ questions: ["The coat", "The books?", "A third?", "A fourth?", 4] })).toEqual(["The coat?", "The books?", "A third?"])
  })

  it("refuses a reply that is not questions", () => {
    expect(readQuestions({ note: "hello" })).toBeNull()
    expect(readQuestions({ questions: [] })).toBeNull()
  })
})

describe("clarifyFromChat", () => {
  it("sends the whole conversation and posts the questions", async () => {
    let user = ""
    const call: ModelCall = async (req) => {
      user = req.user
      expect(req.system).toBe(ASK_SYSTEM)
      expect(req.schema).toMatchObject({ required: ["questions"] })
      return { questions: ["The coat, or the books?"] }
    }
    const got = await clarifyFromChat([line("you", "I might move the coat or the books")], call, "qwen2.5:14b-instruct")
    expect(user).toContain("YOU: I might move the coat or the books")
    expect(got).toMatchObject({ ok: true, text: "The coat, or the books?", model: "qwen2.5:14b-instruct", dropped: 0 })
  })

  it("asks at most one question, and drops one the chat already answered (2026-12-21)", async () => {
    const lines = [line("you", "I might move the coat or the books"), line("bim", "Where would the coat go?"), line("you", "the hall closet")]
    expect(answeredAlready("Where will the coat go?", lines)).toBe(true)
    expect(answeredAlready("When are the books moving?", lines)).toBe(false)
    const call: ModelCall = async () => ({ questions: ["Where will the coat go?", "When are the books moving?", "Which books?"] })
    expect(await clarifyFromChat(lines, call, "m")).toMatchObject({ ok: true, questions: ["When are the books moving?"] })
    const only: ModelCall = async () => ({ questions: ["Where does the coat go?"] })
    expect(await clarifyFromChat(lines, only, "m")).toEqual({ ok: false, why: "answered" })
  })

  it("says the models are quiet when there is no call", async () => {
    expect(await clarifyFromChat([line("you", "hello")])).toEqual({ ok: false, why: "offline" })
  })

  it("asks nothing of an empty chat", async () => {
    const call: ModelCall = async () => ({ questions: ["Should not run?"] })
    expect(await clarifyFromChat([line("bim", "…", { waiting: true })], call, "m")).toEqual({ ok: false, why: "empty" })
  })
})

describe("ask me on the open chat", () => {
  beforeEach(() => {
    resetAllStores()
    useBimChatStore.setState({ lines: [], busy: false, queued: 0 })
  })
  afterEach(() => setClarifyRunner(null))

  it("posts the model's questions and keeps a trace", async () => {
    useBimChatStore.setState({
      lines: [{ id: "yours", at: "2026-12-16T20:00:00.000Z", who: "you", text: "I might move the coat or the books" }],
    })
    setClarifyRunner(async (lines) => {
      expect(lines.map((l) => l.text)).toEqual(["I might move the coat or the books"])
      return { ok: true, text: "The coat, or the books?", questions: ["The coat, or the books?"], model: "qwen2.5:14b-instruct", dropped: 0 }
    })
    useBimChatStore.getState().askMe()
    expect(useBimChatStore.getState().busy).toBe(true)
    await vi.waitFor(() => expect(useBimChatStore.getState().busy).toBe(false))
    const last = useBimChatStore.getState().lines.at(-1)
    expect(last?.text).toBe("The coat, or the books?")
    expect(last?.route).toBe("ASK ME · 1 · qwen2.5:14b-instruct")
    expect(last?.status).toBe("needs_clarify")
    expect(last?.waiting).toBeUndefined()
    expect(getTrace(last!.traceId!)?.stop).toBe("needs-person")
  })

  it("does not call a model when the chat is empty", async () => {
    const read = vi.fn(async () => ({ ok: true as const, text: "no", questions: ["no?"], model: "m", dropped: 0 }))
    setClarifyRunner(read)
    useBimChatStore.getState().askMe()
    await vi.waitFor(() => expect(useBimChatStore.getState().busy).toBe(false))
    expect(read).not.toHaveBeenCalled()
    expect(useBimChatStore.getState().lines.at(-1)?.text).toBe("Nothing in this chat yet. What should we go into?")
  })
})
