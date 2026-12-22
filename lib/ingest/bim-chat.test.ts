import { afterEach, describe, it, expect, beforeEach, vi } from "vitest"

afterEach(() => {
  setBimTurnDelayForTests(0)
  vi.useRealTimers()
})
import { HOME_ASK, resetWebAsk, useHomeStore } from "@/lib/bim-flow/web-ask"
import { resetAllStores } from "@/tests/test-utils"
import { useIngestStore } from "./ingest-store"
import { mem, switchMemoryTo } from "./bim-chat-memory"
import { TURN_LIMIT_MS } from "./bim-chat-line"
import { getTrace } from "@/lib/agents/trace-store"
import {
  BIM_CHAT_ID,
  bimChoices,
  convoEntries,
  convoLabel,
  convoTitlesSettled,
  openAskBack,
  searchConvos,
  sendToBim,
  setBimTurnDelayForTests,
  setConvoTitler,
  useBimChatStore,
  useBimFactsStore,
} from "./bim-chat"
import { useLineReply } from "./line-reply"
import { useBimChatSyncStore } from "@/lib/bim-chat-sync/store"
import { loadRouteVerdicts } from "@/lib/bim-flow/route-verdicts"
import { BIM_PING } from "./bim"
import type { ApplyResult } from "./types"
import { useEventStore } from "@/lib/event-store"
import { PASTED } from "@/lib/flight-bimby/fixture"
import { useTaskStore } from "@/lib/task-store"
import { useHabitsStore } from "@/lib/habits-store"
import { usePointsStore } from "@/lib/points-store"
import { useTimeTrackingStore } from "@/lib/time-tracking-store"
import { formatLocalDateKey } from "@/lib/date-utils"
import { TaskType } from "@/lib/types"
import { askFlow } from "@/lib/bim-flow/task-flows"
import { runFlow } from "@/lib/bim-flow/run-flow"
import { SCENARIO_VAULT, message, plan, say, scriptedModel } from "@/lib/bim-flow/scenarios"
import { answerHouseQuestion } from "@/lib/graph/pattern-questions"
import { projectVault } from "@/lib/graph/vault-graph"

describe("BIM Chat: a to-do said beside a web question", () => {
  const SAID = "also i prob will have to do my laundry can you find out what time the laundromats by my house close? "
  let queries: string[] = []

  beforeEach(() => {
    resetAllStores()
    useBimChatStore.setState({ lines: [], busy: false })
    useHomeStore.setState({ home: null })
    resetWebAsk()
    queries = []
    vi.stubGlobal("fetch", async (url: string) => {
      if (!String(url).includes("/api/web-search")) throw new Error("no network in tests")
      const query = new URL(String(url), "http://hub").searchParams.get("q") ?? ""
      queries.push(query)
      return new Response(JSON.stringify({ ok: true, query, results: [{ title: "Spin Laundry", url: "https://spin.example.com", snippet: "Open daily 7am to 10pm" }], pages: [] }))
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it("asks for home, then answers the question alone and offers the to-do; nothing is filed until the key is tapped", async () => {
    const asked = await sendToBim(SAID, new Date(), { llm: false })
    expect(asked.text).toBe(HOME_ASK)
    expect(asked.choices).toBeUndefined()
    const answer = await sendToBim("North Park, San Diego", new Date(), { llm: false, lastBim: asked.text })
    expect(useHomeStore.getState().home).toBe("North Park, San Diego")
    // The search is the question, without the laundry aside.
    expect(queries).toHaveLength(1)
    expect(queries[0]).toContain("laundromats")
    expect(queries[0]).toContain("North Park, San Diego")
    expect(queries[0]).not.toMatch(/prob|have to/)
    expect(answer.text).toContain("Spin Laundry")
    expect(answer.text).toContain('Put "do laundry" on today\'s To Do?')
    expect(answer.choices).toEqual([{ label: "add to do: do laundry", text: "todo today: do laundry" }])
    expect(useTaskStore.getState().tasks.some((t) => /laundry/i.test(t.title ?? ""))).toBe(false)
    const added = await sendToBim(answer.choices![0]!.text, new Date(), { llm: false })
    expect(added.status).toBe("ok")
    expect(useTaskStore.getState().tasks.some((t) => t.title === "do laundry")).toBe(true)
  })

  it("with home known, one turn answers and offers the to-do; a question alone offers nothing", async () => {
    useHomeStore.setState({ home: "North Park, San Diego" })
    const both = await sendToBim(SAID, new Date(), { llm: false })
    expect(both.choices).toEqual([{ label: "add to do: do laundry", text: "todo today: do laundry" }])
    const alone = await sendToBim("what time do the laundromats by my house close?", new Date(), { llm: false })
    expect(alone.text).toContain("Spin Laundry")
    expect(alone.choices).toBeUndefined()
  })
})

describe("BIM Chat: \"can you google how much broth to put in that?\" under a recipe", () => {
  let queries: string[] = []
  beforeEach(() => {
    resetAllStores()
    useHomeStore.setState({ home: null })
    resetWebAsk()
    queries = []
    vi.stubGlobal("fetch", async (url: string) => {
      if (!String(url).includes("/api/web-search")) throw new Error("no network in tests")
      const query = new URL(String(url), "http://hub").searchParams.get("q") ?? ""
      queries.push(query)
      return new Response(JSON.stringify({ ok: true, query, results: [{ title: "Easy Corn Chowder", url: "https://soup.example.com", snippet: "Add 3 cups of chicken broth and simmer until the potatoes are tender." }], pages: [] }))
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it("searches the web for the soup, not for \"that\", and never says secrets are off", async () => {
    const t0 = new Date(Date.now() - 120_000).toISOString()
    useBimChatStore.setState({
      busy: false,
      lines: [
        { id: "a", at: t0, who: "you", text: "what was the recipe to the soup i recently ate?", status: "ok" },
        { id: "b", at: t0, who: "bim", text: "The recipe for the soup you recently ate was 1 can of corn, 3 smallish medium Yukon gold potatoes, and a splish or two of heavy whipping cream, as noted on 2026-11-22.", status: "ok", route: "ASK · code" },
      ],
    })
    const line = await sendToBim("no water? can you google how much water or broth to put in that?", new Date(), { llm: false })
    expect(line.route).toMatch(/^WEB/)
    expect(queries).toHaveLength(1)
    expect(queries[0]).toMatch(/water or broth/)
    expect(queries[0]).toMatch(/corn/)
    expect(line.text).toContain("3 cups of chicken broth")
    expect(line.text).not.toMatch(/Secrets are off/)
  })
})

describe("BIM Chat", () => {
  beforeEach(() => {
    resetAllStores()
    useBimChatStore.setState({ lines: [], busy: false })
    // No model on the network, as in CI: a Mac running Ollama made these turns slow and model-dependent.
    vi.stubGlobal("fetch", async () => {
      throw new Error("no network in tests")
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it("groc shows the grocery list as a card, not a numbered dump", async () => {
    useTaskStore.setState({
      lists: [{ id: "groc", name: "grocery list" }] as never,
      tasks: [{ id: "milk", title: "Milk", description: "Milk", lists: ["groc"], completed: false, createdAt: new Date() }] as never,
    })
    const line = await sendToBim("groc")
    expect(line.listShow).toEqual({ title: "grocery list", listIds: ["groc"] })
    expect(line.text).toBe("grocery list: 1 item.")
    expect(line.text).not.toMatch(/1\.\s*Milk/)
  })

  it("a list shown, then “add a mark owned button to this list” keeps a button there and shows the card again", async () => {
    useTaskStore.setState({
      lists: [{ id: "want", name: "books i want to own" }, { id: "own", name: "Books I Own" }, { id: "xmas", name: "Christmas list" }] as never,
      tasks: [{ id: "sid", title: "Siddhartha", description: "Siddhartha", lists: ["want"], completed: false, createdAt: new Date() }] as never,
    })
    useBimChatStore.setState({ lines: [], past: [], openId: `convo-${Math.random()}`, openStartedAt: "", openMeta: { title: "" }, busy: false, queued: 0 } as never)
    const say = async (text: string) => {
      await useBimChatStore.getState().send(text)
      return useBimChatStore.getState().lines.filter((l) => l.who === "bim").at(-1)!
    }
    expect((await say("what books do i want to own?")).listShow).toEqual({ title: "books i want to own", listIds: ["want"] })
    const made = await say("add a mark as owned button to this list")
    expect(made.route).toBe("LIST · buttons · code")
    expect(made.listShow).toEqual({ title: "books i want to own", listIds: ["want"] })
    const want = () => useTaskStore.getState().lists.find((l) => l.id === "want")!
    expect(want().selectionActions?.[0]).toMatchObject({ label: "Mark owned", effects: [{ kind: "add-to-list", listId: "own" }, { kind: "leave-list" }] })
    // "add … to christmas list" says add and names lists, but it is a button, not an item filed.
    await say("add an add to christmas list button to books i want to own")
    expect(want().selectionActions?.map((a) => a.label)).toEqual(["Mark owned", "Add to Christmas list"])
    expect(useTaskStore.getState().tasks).toHaveLength(1)
    await say("rename the owned button to Got it")
    await say("remove the christmas button")
    expect(want().selectionActions?.map((a) => a.label)).toEqual(["Got it"])
  })

  it("a push button on that to do list lives on every day's To Do", async () => {
    useTaskStore.setState({
      lists: [{ id: "na-smart-daily", name: "To Do - Dec 2, 2026" }] as never,
      tasks: [{ id: "cds", title: "FINISH CDS", description: "FINISH CDS", scheduledDate: new Date(2026, 11, 2), completed: false, createdAt: new Date() }] as never,
    })
    useBimChatStore.setState({ lines: [], past: [], openId: `convo-${Math.random()}`, openStartedAt: "", openMeta: { title: "" }, busy: false, queued: 0 } as never)
    await useBimChatStore.getState().send("to do list for today")
    await useBimChatStore.getState().send("Add a button to that to do list 'push' that pushes that to do item to tomorrow. This button should be on the to do list for every day going forward too.")
    const line = useBimChatStore.getState().lines.filter((l) => l.who === "bim").at(-1)!
    expect(line.route).toBe("LIST · buttons · code")
    expect(line.text).not.toMatch(/could not find a list/i)
    expect(useTaskStore.getState().lists.find((l) => l.id === "na-smart-daily")?.selectionActions?.[0]).toMatchObject({
      label: "Push",
      effects: [{ kind: "push-period", period: "day" }],
    })
    expect(line.listShow?.period?.kind).toBe("day")
  })

  it("answers through the bot executor without Telegram pairing", async () => {
    useIngestStore.setState({ enabled: false, allowedChats: [] } as never)
    const line = await sendToBim("ping")
    expect(line.who).toBe("bim")
    expect(line.text).toBe(BIM_PING)
  })

  it("keeps the Telegram allowlist untouched", async () => {
    const before = useIngestStore.getState().allowedChats
    await sendToBim("info")
    expect(useIngestStore.getState().allowedChats).toEqual(before)
  })

  it("logs writes under its own chat id", async () => {
    await sendToBim("inbox: buy stamps")
    const event = useIngestStore.getState().events[0]
    expect(event.channel).toBe("simulate")
    expect(event.chatId).toBe(BIM_CHAT_ID)
  })

  it("a \\secret span is filed as written but read, traced and replied to only without it", async () => {
    const said = String.raw`inbox: buy stamps \secret for Marilyn Monroe \secret`
    const line = await sendToBim(said)
    // Filed with your exact words, so an unlocked read can find it later.
    expect(JSON.stringify(useIngestStore.getState().events[0])).toContain("Marilyn")
    // The Trace (what the Thought sheet draws) never holds it.
    expect(JSON.stringify(getTrace(line.traceId!))).not.toContain("Marilyn")
    expect(JSON.stringify(getTrace(line.traceId!))).not.toContain("\\secret")
  })

  it("a line that is all secret is kept and nothing else is said", async () => {
    const line = await sendToBim(String.raw`\secret thinking about Marilyn Monroe \secret`)
    expect(line.text).toBe("Kept.")
    expect(line.route).toBe("SECRET · code")
    expect(JSON.stringify(getTrace(line.traceId ?? "") ?? {})).not.toContain("Marilyn")
  })

  it("maps clarify buttons onto the same typed answers", () => {
    const result = {
      status: "needs_clarify",
      reply: "Which?",
      kind: "habit",
      pending: { kind: "duplicate", query: "x", candidates: [], createdAt: "" },
    } as unknown as ApplyResult
    expect(bimChoices(result).map((c) => c.text)).toEqual(["see", "again", "dismiss"])
  })

  it("store appends both sides of the turn", async () => {
    await useBimChatStore.getState().send("ping")
    const lines = useBimChatStore.getState().lines
    expect(lines.map((l) => l.who)).toEqual(["you", "bim"])
    expect(useBimChatStore.getState().busy).toBe(false)
  })

  it("fast command replies while a slow turn is delayed, without waiting out the delay", async () => {
    vi.useFakeTimers()
    setBimTurnDelayForTests(5_000)
    const slow = sendToBim("when did I last shower?", new Date(), { llm: false })
    const fast = sendToBim("status", new Date(), { llm: false })
    await vi.advanceTimersByTimeAsync(50)
    await expect(fast).resolves.toMatchObject({ text: expect.stringMatching(/.{8}/) })
    await vi.advanceTimersByTimeAsync(10_000)
    await slow
  })

  it("never blocks the input: lines sent during a turn queue, each gets its own reply in send order", async () => {
    useBimChatStore.setState({ lines: [], busy: false, queued: 0 })
    const store = useBimChatStore.getState()
    const first = store.send("ping")
    const second = store.send("info")
    // Both lines and both reply slots show at once; the second says it is queued.
    const shown = useBimChatStore.getState().lines
    expect(shown.map((l) => [l.who, !!l.waiting])).toEqual([
      ["you", false],
      ["bim", true],
      ["you", false],
      ["bim", true],
    ])
    await Promise.all([first, second])
    const lines = useBimChatStore.getState().lines
    expect(lines.some((l) => l.waiting)).toBe(false)
    expect(lines[1]!.text).toBe(BIM_PING)
    expect(lines[1]!.replyTo).toBe(lines[0]!.id)
    expect(lines[3]!.text).toContain("Shortcuts skip the model")
    expect(lines[3]!.replyTo).toBe(lines[2]!.id)
    expect(useBimChatStore.getState()).toMatchObject({ busy: false, queued: 0 })
  })
})

describe("BIM Chat: several conversations", () => {
  beforeEach(async () => {
    await convoTitlesSettled()
    resetAllStores()
    useBimChatStore.setState({ lines: [], past: [], openId: `convo-test-${Math.random()}`, openStartedAt: "", openMeta: { title: "" }, busy: false, queued: 0 })
    // No model in tests: the Title BIMBY falls back to your first line.
    setConvoTitler(async () => null)
  })
  afterEach(() => setConvoTitler(null))

  it("＋ new keeps the open conversation under past, titled by its first line, and opens an empty one", async () => {
    await useBimChatStore.getState().send("ping")
    await convoTitlesSettled()
    const firstId = useBimChatStore.getState().openId
    useBimChatStore.getState().newConvo()
    const s = useBimChatStore.getState()
    expect(s.lines).toEqual([])
    expect(s.openId).not.toBe(firstId)
    expect(s.past.map((c) => [c.id, c.title, c.lines.length])).toEqual([[firstId, "ping", 2]])
    // An empty conversation is not kept.
    useBimChatStore.getState().newConvo()
    expect(useBimChatStore.getState().past).toHaveLength(1)
  })

  it("opening a past one swaps it in and keeps the open one", async () => {
    await useBimChatStore.getState().send("ping")
    const firstId = useBimChatStore.getState().openId
    useBimChatStore.getState().newConvo()
    await useBimChatStore.getState().send("info")
    await convoTitlesSettled()
    useBimChatStore.getState().openConvo(firstId)
    const s = useBimChatStore.getState()
    expect(s.openId).toBe(firstId)
    expect(s.lines[0]!.text).toBe("ping")
    expect(s.past.map((c) => c.title)).toEqual(["info"])
  })

  it("a reply that lands after you switched goes to the conversation it was sent from", async () => {
    const sent = useBimChatStore.getState().send("ping")
    useBimChatStore.getState().newConvo()
    await sent
    const s = useBimChatStore.getState()
    expect(s.lines).toEqual([])
    expect(s.past[0]!.lines.map((l) => [l.who, !!l.waiting])).toEqual([
      ["you", false],
      ["bim", false],
    ])
    expect(s.past[0]!.lines[1]!.text).toBe(BIM_PING)
  })

  it("a new chat sends while the first is still thinking, and each reply stays in its own chat", async () => {
    const first = useBimChatStore.getState().send("ping")
    const firstId = useBimChatStore.getState().openId
    useBimChatStore.getState().newConvo()
    const second = useBimChatStore.getState().send("ping")
    await Promise.all([first, second])
    const s = useBimChatStore.getState()
    expect(s.lines.map((l) => [l.who, l.text, !!l.waiting])).toEqual([
      ["you", "ping", false],
      ["bim", BIM_PING, false],
    ])
    expect(s.past.find((c) => c.id === firstId)!.lines.map((l) => [l.who, l.text])).toEqual([
      ["you", "ping"],
      ["bim", BIM_PING],
    ])
    expect(s.busy).toBe(false)
    expect(s.queued).toBe(0)
  })

  it("each chat keeps its own open question; switching does not wipe it", async () => {
    await useBimChatStore.getState().send("ping")
    const firstId = useBimChatStore.getState().openId
    useBimChatStore.getState().checkIn("mood")
    expect(openAskBack()?.kind).toBe("mood")
    useBimChatStore.getState().newConvo()
    expect(openAskBack()).toBeNull()
    useBimChatStore.getState().openConvo(firstId)
    expect(openAskBack()?.kind).toBe("mood")
  })

  it("a chat is \"New chat\" until its first reply, then the Title BIMBY names it; your own name is final", async () => {
    const asked: string[][] = []
    setConvoTitler(async (lines) => {
      asked.push(lines.map((l) => l.text))
      return asked.length === 1 ? "Checking in with BIM" : "Pings and info"
    })
    expect(convoEntries(useBimChatStore.getState()).map(convoLabel)).toEqual(["New chat"])
    const sent = useBimChatStore.getState().send("ping")
    // Listed at once, before any reply, as "New chat".
    expect(convoLabel(useBimChatStore.getState().openMeta)).toBe("New chat")
    await sent
    await convoTitlesSettled()
    expect(useBimChatStore.getState().openMeta).toMatchObject({ title: "Checking in with BIM", titleBy: "ai", titledAt: 1 })
    // Asked once more when you have said three things.
    await useBimChatStore.getState().send("info")
    await convoTitlesSettled()
    expect(asked).toHaveLength(1)
    await useBimChatStore.getState().send("ping")
    await convoTitlesSettled()
    expect(asked).toHaveLength(2)
    expect(useBimChatStore.getState().openMeta.title).toBe("Pings and info")
    // Renamed by you: kept, and never asked again.
    const id = useBimChatStore.getState().openId
    useBimChatStore.getState().renameConvo(id, '  "My ping log."  ')
    expect(useBimChatStore.getState().openMeta).toMatchObject({ title: "My ping log", titleBy: "you" })
    for (const t of ["ping", "info", "ping"]) await useBimChatStore.getState().send(t)
    await convoTitlesSettled()
    expect(asked).toHaveLength(2)
    // The name goes with the chat into past and back.
    useBimChatStore.getState().newConvo()
    expect(useBimChatStore.getState().past[0]).toMatchObject({ id, title: "My ping log", titleBy: "you" })
    useBimChatStore.getState().openConvo(id)
    expect(useBimChatStore.getState().openMeta).toMatchObject({ title: "My ping log", titleBy: "you" })
    // A blank name hands it back to the BIMBY.
    useBimChatStore.getState().renameConvo(id, "  ")
    await convoTitlesSettled()
    expect(useBimChatStore.getState().openMeta.titleBy).toBe("ai")
  })

  it("the list holds the open chat too, sorted by last message, newest first", async () => {
    const at = (iso: string) => [{ id: `l-${iso}`, at: iso, who: "you" as const, text: iso }]
    useBimChatStore.setState({
      lines: at("2026-11-20T10:00:00.000Z"),
      openStartedAt: "2026-11-20T10:00:00.000Z",
      past: [
        { id: "a", title: "A", titleBy: "ai", startedAt: "2026-11-01T00:00:00.000Z", lines: at("2026-11-24T08:00:00.000Z") },
        { id: "b", title: "B", titleBy: "ai", startedAt: "2026-11-23T00:00:00.000Z", lines: at("2026-11-23T09:00:00.000Z") },
      ],
    })
    const open = useBimChatStore.getState().openId
    expect(convoEntries(useBimChatStore.getState()).map((c) => c.id)).toEqual(["a", "b", open])
    // A fresh empty chat sits on top.
    useBimChatStore.getState().newConvo()
    const fresh = useBimChatStore.getState().openId
    expect(convoEntries(useBimChatStore.getState()).map((c) => c.id)).toEqual([fresh, "a", "b", open])
  })

  it("chats from before the BIMBY are named when the list asks, one at a time", async () => {
    setConvoTitler(async (lines) => `About ${lines[0]!.text}`)
    const line = (t: string) => [
      { id: `y-${t}`, at: "2026-11-20T10:00:00.000Z", who: "you" as const, text: t },
      { id: `b-${t}`, at: "2026-11-20T10:00:01.000Z", who: "bim" as const, text: "ok" },
    ]
    useBimChatStore.setState({ past: [{ id: "old", title: "store tomorrow", startedAt: "2026-11-20T10:00:00.000Z", lines: line("store") }] })
    expect(convoLabel(useBimChatStore.getState().past[0]!)).toBe("New chat")
    await useBimChatStore.getState().nameUntitled()
    expect(useBimChatStore.getState().past[0]).toMatchObject({ title: "About store", titleBy: "ai" })
  })

  it("deleting the open chat leaves a fresh New chat", async () => {
    await useBimChatStore.getState().send("ping")
    const id = useBimChatStore.getState().openId
    useBimChatStore.getState().dropConvo(id)
    const s = useBimChatStore.getState()
    expect(s.openId).not.toBe(id)
    expect(s.lines).toEqual([])
    expect(convoLabel(s.openMeta)).toBe("New chat")
  })

  it("dropLine removes that one line, and a line still thinking stays", () => {
    const lines = [
      { id: "a", at: "2026-12-02T10:00:00.000Z", who: "you" as const, text: "status" },
      { id: "b", at: "2026-12-02T10:00:01.000Z", who: "bim" as const, text: "ok" },
      { id: "w", at: "2026-12-02T10:00:02.000Z", who: "bim" as const, text: "…", waiting: true },
    ]
    useBimChatStore.setState({ lines })
    const id = useBimChatStore.getState().openId
    useLineReply.getState().set({ id: "a", who: "you", text: "status" })
    useBimChatStore.getState().dropLine("a")
    expect(useBimChatStore.getState().lines.map((l) => l.id)).toEqual(["b", "w"])
    expect(useBimChatSyncStore.getState().gone.lines[id]).toEqual(["a"])
    expect(useLineReply.getState().target).toBeNull()
    useBimChatStore.getState().dropLine("w")
    expect(useBimChatStore.getState().lines.map((l) => l.id)).toEqual(["b", "w"])
    // The last line of a past chat: the chat goes with it.
    useBimChatStore.setState({
      past: [{ id: "old", title: "status", titleBy: "line", startedAt: "2026-12-02T09:00:00.000Z", lines: [{ id: "c", at: "2026-12-02T09:00:00.000Z", who: "you", text: "status" }] }],
    })
    useBimChatStore.getState().dropLine("c")
    expect(useBimChatStore.getState().past).toEqual([])
    expect(useBimChatSyncStore.getState().gone.lines.old).toEqual(["c"])
  })

  it("a reply for a deleted chat is dropped, not put in another chat", async () => {
    const sent = useBimChatStore.getState().send("ping")
    const firstId = useBimChatStore.getState().openId
    useBimChatStore.getState().newConvo()
    useBimChatStore.getState().dropConvo(firstId)
    await sent
    const s = useBimChatStore.getState()
    expect(s.lines).toEqual([])
    expect(s.past).toEqual([])
  })

  it("archive hides a chat from the list; search finds it, and opening it brings it back", async () => {
    await useBimChatStore.getState().send("ping")
    const id = useBimChatStore.getState().openId
    useBimChatStore.getState().archiveConvo(id)
    const hidden = useBimChatStore.getState()
    expect(hidden.openId).not.toBe(id)
    expect(hidden.past.find((c) => c.id === id)?.archived).toBe(true)
    expect(convoEntries(hidden).some((c) => c.id === id)).toBe(false)
    expect(searchConvos(hidden, "ping").map((c) => c.id)).toContain(id)
    // A secret span is not a search hit.
    useBimChatStore.setState((s) => ({ past: s.past.map((c) => (c.id === id ? { ...c, lines: [...c.lines, { id: "sec", at: c.lines[0]!.at, who: "you" as const, text: "the \\secret gate code\\secret is filed" }] } : c)) }))
    expect(searchConvos(useBimChatStore.getState(), "gate").some((c) => c.id === id)).toBe(false)
    useBimChatStore.getState().openConvo(id)
    expect(useBimChatStore.getState().openId).toBe(id)
    expect(useBimChatStore.getState().past.find((c) => c.id === id)).toBeUndefined()
    expect(convoEntries(useBimChatStore.getState()).some((c) => c.id === id)).toBe(true)
  })

  it("delete drops the chat from search and keeps a copy for the hub", async () => {
    await useBimChatStore.getState().send("ping")
    const id = useBimChatStore.getState().openId
    useBimChatStore.getState().dropConvo(id)
    expect(searchConvos(useBimChatStore.getState(), "ping").some((c) => c.id === id)).toBe(false)
    const kept = useBimChatSyncStore.getState().gone.kept.find((c) => c.id === id)
    expect(kept?.lines.some((l) => l.text === "ping")).toBe(true)
  })
})

describe("day-stream grammar lane", () => {
  beforeEach(() => {
    resetAllStores()
    useBimChatStore.setState({ lines: [], busy: false, queued: 0 })
  })

  it("files a to do, an intake and a want in code, through the executor's own commands", async () => {
    const todo = await sendToBim("need to call the bank", new Date(), { llm: false })
    expect(todo.route).toMatch(/^GRAMMAR · todo/)
    expect(useTaskStore.getState().tasks.some((t) => t.title === "call the bank")).toBe(true)
    const intake = await sendToBim("took another pill btw", new Date(), { llm: false })
    expect(intake.route).toMatch(/^GRAMMAR · intake/)
    expect(useIngestStore.getState().events[0]!.kind).toBe("intake")
    const want = await sendToBim("iso camera charger", new Date(), { llm: false })
    expect(want.route).toMatch(/^GRAMMAR · want/)
    expect(useIngestStore.getState().events[0]!.kind).toBe("needed")
  })

  it("starts an activity, stops it, and makes a stop with nothing open a Tracking event", async () => {
    const start = await sendToBim("starting dishes", new Date(), { llm: false })
    expect(start.text).toContain("Currently: dishes")
    const stop = await sendToBim("done with dishes", new Date(), { llm: false })
    expect(stop.text).toContain("Stopped: dishes")
    const nothing = await sendToBim("home from walk", new Date(), { llm: false })
    expect(nothing.route).toBe("GRAMMAR · did · code")
    expect(nothing.text).toContain("Just did: done with walk")
    const up = await sendToBim("Up", new Date(), { llm: false })
    expect(up.text).toContain("Just did: woke up")
  })
  it("“doing a facemask rn so counts as skincare” checks Skincare for today, the rest as the cell's note", async () => {
    useHabitsStore.setState({
      tasks: [{ id: "skin", name: "Skincare", type: TaskType.BOOLEAN, rewardValue: 1, frequency: "daily" }],
      weeklyData: {},
    })
    const now = new Date()
    const line = await sendToBim("doing a facemask rn so counts as skincare", now, { llm: false })
    expect(line.route).toMatch(/^GRAMMAR · habit/)
    expect(line.text).toContain("Skincare: done for today")
    const cell = useHabitsStore.getState().weeklyData[formatLocalDateKey(now)]?.skin
    expect(cell?.completed).toBe(true)
    expect(cell?.changes?.at(-1)?.note).toBe("doing a facemask")
  })

  it("logs an outfit change and pays a point for the message and the log", async () => {
    const now = new Date(2026, 10, 30, 13, 12)
    const line = await sendToBim("Finally changed my outfit", now, { llm: false })
    expect(line.text.toLowerCase()).toContain("logged: changed my outfit")
    expect(useTimeTrackingStore.getState().entries.some((entry) => /changed my outfit/i.test(entry.title ?? ""))).toBe(true)
    const points = usePointsStore.getState().pointsHistory
    expect(points.filter((row) => row.taskId.startsWith("bim-msg:")).length).toBe(1)
    expect(points.some((row) => row.taskId.startsWith("log:") && row.points === 1)).toBe(true)
  })
})

describe("ladder guards", () => {
  beforeEach(() => {
    resetAllStores()
  })

  it("does not log a question", async () => {
    const line = await sendToBim("what was yesterday like for me?")
    // Asked back with a key for each reading, never logged unasked (rule ladder R5).
    expect(line.status).toBe("needs_clarify")
    expect(line.route).toMatch(/^LADDER · question/)
    expect(line.text).toContain("Nothing filed yet.")
    expect(useIngestStore.getState().events).toHaveLength(0)
  })

  it("logs a lone x instead of asking what was got", async () => {
    const line = await sendToBim("x")
    expect(line.text).not.toMatch(/Got what/)
  })

  it("answers info differently in BIM chat than on Telegram", async () => {
    const chat = await sendToBim("info")
    expect(chat.text).toContain("Each chat has its own memory")
    expect(chat.text).toContain("Shortcuts skip the model")
  })
})

describe("photos in BIM chat", () => {
  const photo = { kind: "photo" as const, mime: "image/jpeg", name: "p.jpg", dataUrl: "idb:hold_chat" }

  beforeEach(() => {
    resetAllStores()
    useBimChatStore.setState({ lines: [], busy: false })
  })

  it("files a photo under the words sent with it, without asking for a caption", async () => {
    const line = await sendToBim("album cover inspo", new Date(), { photos: [photo] })
    expect(line.status).toBe("ok")
    expect(line.text).not.toMatch(/What is this photo/)
    const task = useTaskStore.getState().tasks.find((t) => /album cover inspo/i.test(t.description ?? ""))
    expect(task?.resources?.[0]?.name).toBe("album cover inspo.jpg")
  })

  it("files straight away when the caption names the place", async () => {
    const line = await sendToBim("inbox: album cover inspo", new Date(), { photos: [photo] })
    expect(line.status).toBe("ok")
  })

  it("shows the photo in the transcript and sends a photo with no words", async () => {
    await useBimChatStore.getState().send("", [photo])
    const lines = useBimChatStore.getState().lines
    expect(lines[0]?.text).toBe("Photo")
    expect(lines).toHaveLength(2)
  })
})

describe("told facts", () => {
  beforeEach(() => {
    resetAllStores()
    useBimFactsStore.setState({ facts: [] })
  })

  it("keeps a moment, counts down to it, and does not assume it repeats", async () => {
    const midnight = new Date(2026, 10, 2, 0, 0)
    const told = await sendToBim("Claude limit resets at 2:00am", midnight)
    expect(told.text).toContain("2:00 am")
    const soon = await sendToBim("how long until claude limit resets?", new Date(2026, 10, 2, 1, 5))
    expect(soon.text).toBe("In 55 minutes (at 2:00 am).")
    const later = await sendToBim("how long until claude limit resets?", new Date(2026, 10, 3, 1, 5))
    expect(later.text).toContain("I don't know")
    expect(later.text).toContain("I'll remember")
    const again = await sendToBim("it resets at 3am", new Date(2026, 10, 3, 1, 6))
    expect(again.text).toContain("3:00 am")
  })

  it("resolves 'in 2 hours' when told", async () => {
    await sendToBim("Claude limit resets in 2 hours", new Date(2026, 10, 2, 0, 0))
    const r = await sendToBim("when does claude limit reset?", new Date(2026, 10, 2, 1, 5))
    expect(r.text).toBe("In 55 minutes (at 2:00 am).")
  })

  it("files pasted flight confirmations as Flight items with calendar events, once", async () => {
    useEventStore.setState({ events: [] })
    const line = await sendToBim(PASTED, new Date("2026-11-07T12:00:00"))
    expect(line.text).toMatch(/Filed JetBlue SAN → JFK \(QZXKLM\)/)
    expect(line.text).toMatch(/Filed Alaska Airlines AS25 JFK → SAN \(PKDMBT\)/)
    expect(useTaskStore.getState().tasks.filter((t) => t.type === "flight")).toHaveLength(2)
    expect(useEventStore.getState().events.filter((e) => e.id.startsWith("flight-event-"))).toHaveLength(2)
    const again = await sendToBim(PASTED, new Date("2026-11-07T12:05:00"))
    expect(again.text).toMatch(/Already had/)
    expect(useTaskStore.getState().tasks.filter((t) => t.type === "flight")).toHaveLength(2)
  })

  it("leaves a plan to book flights alone", async () => {
    const line = await sendToBim("need to book flights but im stuck")
    expect(line.text).not.toMatch(/Filed/)
    expect(useTaskStore.getState().tasks.filter((t) => t.type === "flight")).toHaveLength(0)
  })

  it("answers 'when am I flying to new york?' from the Flight items, not the model", async () => {
    useEventStore.setState({ events: [] })
    await sendToBim(PASTED, new Date("2026-11-07T12:00:00"))
    const line = await sendToBim("when am I flying to new york?", new Date("2026-11-07T12:03:00"), { llm: true })
    expect(line.text).toContain("Thursday, November 12 at 11:48 AM (in 5 days)")
    expect(line.route).toBeUndefined()
  })
})

describe("BIM Chat: many lines at once", () => {
  beforeEach(() => {
    resetAllStores()
    useBimChatStore.setState({ lines: [], busy: false, queued: 0 })
  })

  it("10 lines sent back to back get 10 replies, in order, with no write lost", async () => {
    const said = Array.from({ length: 10 }, (_, i) => `inbox: burst item ${i + 1}`)
    // Not awaited one by one: every line is sent before the first reply is in.
    const sent = said.map((t) => useBimChatStore.getState().send(t))
    // At once, every line and its reply slot are on screen.
    const early = useBimChatStore.getState().lines
    expect(early.filter((l) => l.who === "you")).toHaveLength(10)
    expect(early.filter((l) => l.waiting)).toHaveLength(10)
    expect(early.at(-1)!.text).toBe("queued · 9 ahead")
    await Promise.all(sent)
    const lines = useBimChatStore.getState().lines
    expect(lines.filter((l) => l.waiting)).toHaveLength(0)
    expect(lines.map((l) => l.who)).toEqual(Array.from({ length: 10 }, () => ["you", "bim"]).flat())
    // Each reply sits under its own line and answers it.
    for (let i = 0; i < 10; i++) {
      expect(lines[2 * i]!.text).toBe(said[i])
      expect(lines[2 * i + 1]!.replyTo).toBe(lines[2 * i]!.id)
      expect(lines[2 * i + 1]!.text).toContain(`burst item ${i + 1}`)
    }
    const filed = useIngestStore.getState().events.filter((e) => e.chatId === BIM_CHAT_ID && e.status === "applied").map((e) => e.raw).reverse()
    expect(filed).toEqual(said)
    expect(useBimChatStore.getState()).toMatchObject({ busy: false, queued: 0 })
  })
})

describe("Coach BIMBY lanes in BIM chat", () => {
  beforeEach(() => {
    resetAllStores()
  })
  it("files a timed reminder, keeps a goal, says what it knows, and coaches", async () => {
    const { useMeStore } = await import("@/lib/coach-bimby/me-store")
    useMeStore.setState({ notes: [] })
    const now = new Date(2026, 10, 22, 14, 10)
    const reminded = await sendToBim("remind me at 5pm to call mom", now, { llm: false })
    expect(reminded.route).toBe("REMIND · reminder · code")
    expect(reminded.text).toMatch(/5:00 PM: Call mom/)
    const kept = await sendToBim("my goals are to swim more and launch my shop", now, { llm: false })
    expect(kept.route).toBe("ME · remember · code")
    const known = await sendToBim("what do you know about me?", now, { llm: false })
    expect(known.text).toMatch(/launch my shop/)
    const coached = await sendToBim("what should I do now?", now, { llm: false })
    expect(coached.route).toBe("COACH · now · code")
    // A plain To Do is still the keep lane's.
    const todo = await sendToBim("remind me to water the plants", now, { llm: false })
    expect(todo.route).toBe("KEEP · to do · code")
  })
})

describe("BIM Chat: a resend is not a verdict", () => {
  beforeEach(() => {
    resetAllStores()
    localStorage.setItem("bimroute-verdicts-v1", "[]")
  })

  it("keeps both turns and records no route verdict: a line sent again is usually the Wi-Fi, not BIM", async () => {
    const t0 = new Date("2026-12-02T10:00:00Z")
    const said = "inbox: ada lovelace punch-card note"
    const first = await sendToBim(said, t0, { llm: false })
    const second = await sendToBim(said, new Date(t0.getTime() + 60_000), { llm: false })
    expect(first.text).toBeTruthy()
    expect(second.text).toBeTruthy()
    expect(loadRouteVerdicts()).toEqual([])
  })
})

describe("BIM Chat: a bare hello", () => {
  beforeEach(() => {
    resetAllStores()
    useBimChatStore.setState({ lines: [], busy: false })
  })

  it("says hi back, without the habit board, and files nothing", async () => {
    const before = useIngestStore.getState().events.length
    for (const s of ["hi", "hey!", "hello bim"]) {
      const line = await sendToBim(s, new Date(), { llm: false })
      expect(line.route).toBe("HELLO · code")
      expect(line.text).toBe("Hi.")
    }
    expect(useIngestStore.getState().events.length).toBe(before)
    // The board is still one word away.
    expect((await sendToBim("habits", new Date(), { llm: false })).route).not.toBe("HELLO · code")
  })
})

describe("BIM Chat: add this to two lists (List Add BIMBY)", () => {
  const SAID =
    'I need to help Carl with some paperwork for his lease ASAP. Need to help with 3 documents. so far almost done with 1 :/ add this to to do today list as well as "Carl asked that i do it" list or whatever it\'s called.'

  beforeEach(() => {
    resetAllStores()
    useBimChatStore.setState({ lines: [], busy: false })
    useTaskStore.setState({
      lists: [
        { id: "eatdi", name: "Carl Asked That I Do It" },
        { id: "twin", name: "Carl asked I do it" },
        { id: "tdt", name: "to do today" },
      ] as never,
    })
  })

  it("files one task on To Do today and the Carl list, and undo takes it back", async () => {
    const now = new Date()
    const reply = await sendToBim(SAID, now, { llm: false })
    expect(reply.route).toBe("LIST ADD · 2 places · code")
    expect(reply.text).toContain("• To Do today (ASAP, required)")
    expect(reply.text).toContain("• Carl Asked That I Do It")
    expect(reply.text).toContain("Steps: Document 1 (almost done), Document 2, Document 3.")
    const made = useTaskStore.getState().tasks.filter((t) => /lease/i.test(t.title ?? ""))
    expect(made).toHaveLength(1)
    expect(made[0]!.lists).toEqual(["eatdi"])
    expect(made[0]!.todoMarks?.[0]).toMatchObject({ period: "day", periodKey: formatLocalDateKey(now), required: true })
    // Nothing else was filed from the same words, and no list was made.
    expect(useTaskStore.getState().tasks).toHaveLength(1)
    expect(useTaskStore.getState().lists).toHaveLength(3)
    await sendToBim("undo", new Date(), { llm: false })
    expect(useTaskStore.getState().tasks.filter((t) => /lease/i.test(t.title ?? ""))).toHaveLength(0)
  })
})

describe("S3 ask or not: no question on a filing or a clear line (F3, F17, 2026-12-01)", () => {
  const today = formatLocalDateKey(new Date())
  const gapStep = {
    id: "s-away",
    intentionId: "i-away",
    order: 0,
    what: "help Marilyn with paperwork",
    hedge: "will",
    verdict: "displaced",
    standing: "proposed",
    repeats: [],
    asked: [],
  }
  beforeEach(async () => {
    resetAllStores()
    useBimChatStore.setState({ lines: [], busy: false })
    const { useFollowStore } = await import("@/lib/follow-through/store")
    // An open "what pulled you away?" gap, so a question would be ready to ride on any reply.
    useFollowStore.setState({
      intentions: [{ id: "i-away", at: new Date().toISOString(), day: today, said: "will help Marilyn with paperwork", steps: [gapStep], source: "chat" }],
      actions: [],
      feelings: [],
    } as never)
  })

  const asks = (text: string) => /\?\s*$/m.test(text) || /pulled you away|value most/i.test(text)

  it.each([
    "add to grocery list: sweet potato",
    "help Marilyn with paperwork ASAP, add to to do today",
    "starting dishes",
    "working on brain2",
    "at the show, hungry",
  ])("%s → no question", async (said) => {
    const reply = await sendToBim(said, new Date(), { llm: false })
    expect(asks(reply.text), reply.text).toBe(false)
  })

  it("asks at most once in a row of grocery adds", async () => {
    const replies = []
    for (const item of ["miso", "cinnamon", "sponges", "maple syrup"]) replies.push(await sendToBim(`add ${item} to grocery list`, new Date(), { llm: false }))
    expect(replies.filter((r) => /pulled you away/i.test(r.text))).toEqual([])
  })
})

describe("BIM Ask reads a house question", () => {
  const graph = projectVault({
    scopes: [
      { id: "company", pens: [{ id: "ada", name: "Ada", color: "#111" }] },
      { id: "location", pens: [{ id: "coast", name: "Coast", color: "#0a0" }] },
    ],
    entries: [
      { id: "c1", date: "2026-10-27", scopeId: "company", penId: "ada", startMin: 600, endMin: 660 },
      { id: "l1", date: "2026-10-27", scopeId: "location", penId: "coast", startMin: 600, endMin: 660 },
    ],
    items: [
      { id: "p-ada", title: "Ada", type: "person", personPipelines: [{ kind: "company-pen", penId: "ada" }] },
      { id: "trip", title: "Coast", scheduledDate: "2026-10-27", deadline: "2026-10-27" },
    ],
  })

  function vault() {
    const history = SCENARIO_VAULT.history!
    return {
      ...SCENARIO_VAULT,
      history: { ...history, logs: [...history.logs, { at: "2026-10-27T12:00:00.000Z", text: "Ada soup on the coast, a random note" }] },
      house: { graph, asOf: "2026-10-27" },
    }
  }

  it("answers who-with with the Cmd-K sentence and cites the triples", async () => {
    const sentence = answerHouseQuestion("who with Ada during Coast", { graph })?.sentence
    expect(sentence).toMatch(/co-occurs on 1 block/)
    const model = scriptedModel([plan({ subject: "ada", person: "Ada" }), say("high", "echo")])
    const run = await runFlow(askFlow(), [message("who with Ada during Coast")], model.call, vault(), { model: "test" })
    const answers = run.messages[0]!.answers
    const last = answers[answers.length - 1]!
    expect(last.text).toBe(sentence)
    expect(last.evidence[0]?.source).toBe("graph")
    expect(last.used).toEqual([1])
    expect(last.evidence.some((row) => /soup/.test(row.text))).toBe(false)
    const prompt = run.messages[0]!.steps.find((step) => step.nodeId === "a-fb")?.prompt ?? ""
    const factsAt = prompt.indexOf("FACTS COUNTED BY CODE")
    const evidenceAt = prompt.indexOf("EVIDENCE")
    expect(factsAt).toBeGreaterThan(-1)
    expect(factsAt).toBeLessThan(evidenceAt)
    expect(prompt.slice(factsAt, evidenceAt)).toContain(sentence)
    expect(prompt.slice(evidenceAt)).toMatch(/graph:/)
    expect(prompt.slice(evidenceAt)).not.toMatch(/soup/)
  })

  it("says no triple supports an answer when the house question misses", async () => {
    const model = scriptedModel([plan({ subject: "nobody" }), say("none", "echo")])
    const run = await runFlow(askFlow(), [message("who with Nobody during Coast")], model.call, vault(), { model: "test" })
    const last = run.messages[0]!.answers.at(-1)!
    expect(last.text).toBe("no triple supports an answer")
    expect(last.evidence).toEqual([])
    const prompt = run.messages[0]!.steps.find((step) => step.nodeId === "a-fb")?.prompt ?? ""
    expect(prompt).toMatch(/no triple supports an answer/)
    expect(prompt).not.toMatch(/soup/)
  })
})

describe("BIM Chat: before/owed questions are not the today lane", () => {
  beforeEach(() => {
    resetAllStores()
    useBimChatStore.setState({ lines: [], busy: false })
  })

  it.each([
    "what do i have to do before marilyn gets home",
    "how long do I have until marilyn gets home?",
    "who do i need to text back?",
  ])("leaves %s to before/owed", async (text) => {
    const line = await sendToBim(text, new Date("2026-11-24T18:22:00.000Z"), { llm: false })
    const today = getTrace(line.traceId!)?.events.find((e) => e.kind === "decision" && e.actor === "today")
    expect(today?.status).toBe("pass")
  })
})

describe("BIM Chat: a turn past its time limit", () => {
  beforeEach(() => {
    resetAllStores()
    setBimTurnDelayForTests(0)
    useBimChatStore.setState({ lines: [], past: [], busy: false, queued: 0 })
  })
  afterEach(() => {
    setBimTurnDelayForTests(0)
    vi.useRealTimers()
  })

  const filed = () => useIngestStore.getState().events.filter((e) => e.chatId === BIM_CHAT_ID && e.status === "applied").map((e) => e.raw)

  it("a cancelled turn writes nothing and still keeps its Trace", async () => {
    vi.useFakeTimers()
    setBimTurnDelayForTests(5_000)
    const stop = new AbortController()
    const turn = sendToBim("inbox: written too late", new Date(), { llm: false, signal: stop.signal })
    await vi.advanceTimersByTimeAsync(100)
    stop.abort(new Error("cut"))
    await vi.advanceTimersByTimeAsync(10_000)
    const line = await turn
    expect(line).toMatchObject({ status: "error", text: expect.stringContaining("so I stopped") })
    expect(filed()).toEqual([])
    const trace = getTrace(line.traceId!)
    expect(trace?.events.some((e) => e.kind === "error" && /cancelled/.test(e.note ?? ""))).toBe(true)
  })

  it("the store moves on at the limit, and the late turn never files", async () => {
    vi.useFakeTimers()
    setBimTurnDelayForTests(TURN_LIMIT_MS + 60_000)
    const sent = useBimChatStore.getState().send("inbox: slow line")
    await vi.advanceTimersByTimeAsync(TURN_LIMIT_MS + 10)
    await sent
    expect(useBimChatStore.getState().lines.at(-1)).toMatchObject({ status: "error", text: expect.stringContaining("moved on") })
    await vi.advanceTimersByTimeAsync(120_000)
    expect(filed()).toEqual([])
    setBimTurnDelayForTests(0)
    await useBimChatStore.getState().send("inbox: next line")
    expect(filed()).toEqual(["inbox: next line"])
  })

  it("a fast command in another chat waits for the running turn instead of swapping its memory", async () => {
    vi.useFakeTimers()
    setBimTurnDelayForTests(5_000)
    const slow = useBimChatStore.getState().send("inbox: in chat A")
    await vi.advanceTimersByTimeAsync(10)
    useBimChatStore.getState().newConvo()
    const fast = useBimChatStore.getState().send("status")
    await vi.advanceTimersByTimeAsync(50)
    // Same chat it would run beside the turn; here it is queued behind it.
    expect(useBimChatStore.getState().lines.at(-1)!.waiting).toBe(true)
    await vi.advanceTimersByTimeAsync(10_000)
    await Promise.all([slow, fast])
    expect(useBimChatStore.getState().lines.at(-1)!.waiting).toBeFalsy()
  })
})

describe("BIM Chat: deleting the open chat while idle", () => {
  beforeEach(() => {
    resetAllStores()
    useBimChatStore.setState({ lines: [], past: [], openId: `convo-drop-${Math.random()}`, busy: false, queued: 0 })
  })

  it("drops its open question, so the fresh chat does not show it", async () => {
    await useBimChatStore.getState().send("ping")
    const id = useBimChatStore.getState().openId
    switchMemoryTo(id)
    mem.ask = { kind: "doing", question: "What are you doing right now?" }
    useBimChatStore.getState().dropConvo(id)
    expect(useBimChatStore.getState().openId).not.toBe(id)
    expect(openAskBack()).toBeNull()
  })
})
