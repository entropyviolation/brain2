/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { analyzeTextNetwork, buildTextNetwork } from "@/lib/text-network"
import { useTaskStore } from "@/lib/task-store"
import { TOPIC_ATTR, TOPIC_TYPE_ID, topicKeyOf } from "@/lib/topic-types"
import { getBuiltinItemTypes } from "@/lib/item-types"
import { allFocus, checkReply, gapFocus, graphText, scriptAnswer, starterQuestions, topicAskPrompt, topicFacts, topicFocus, wordsFocus } from "./ask"
import { askTopic, loadTopicThread, saveTopicThread } from "./run"
import { findTopicItem, saveTopic, saveTopicNote, topicItemFor, topicNoteMarkdown } from "./save"

const sources = [
  {
    sourceId: "a",
    sourceTitle: "Engine notes",
    paragraphs: [
      "Ada Lovelace wrote the engine program with careful loops.",
      "The engine program needs loops and cards to run.",
      "Cards feed the engine program one loop at a time.",
    ],
  },
  {
    sourceId: "b",
    sourceTitle: "Garden",
    paragraphs: ["Tomato seedlings need water and warm soil.", "Water the tomato seedlings before the soil dries.", "Warm soil helps seedlings grow."],
  },
]

const net = buildTextNetwork(sources)
const analysis = analyzeTextNetwork(net)
const engineTopic = analysis.topics.find((t) => t.nodeIds.includes("engine"))!

describe("focus and facts", () => {
  it("finds the paragraphs that carry a topic, strongest first, numbered", () => {
    const focus = topicFocus(analysis, engineTopic.id)!
    const facts = topicFacts(net, analysis, focus)
    expect(facts.length).toBeGreaterThan(0)
    expect(facts[0]!.id).toBe("S1")
    expect(facts.every((f) => f.sourceId === "a")).toBe(true)
  })

  it("gives every topic a turn for the whole network", () => {
    const facts = topicFacts(net, analysis, allFocus(analysis, "All docs"))
    expect(new Set(facts.slice(0, 2).map((f) => f.sourceId))).toEqual(new Set(["a", "b"]))
  })

  it("marks paragraphs from secret pages", () => {
    const facts = topicFacts(net, analysis, allFocus(analysis, "All docs"), { secretIds: new Set(["b"]) })
    expect(facts.filter((f) => f.sourceId === "b").every((f) => f.secret)).toBe(true)
  })

  it("keys the same pick the same way", () => {
    expect(wordsFocus(analysis, ["engine", "loop"])!.key).toBe(wordsFocus(analysis, ["loop", "engine"])!.key)
    const other = analysis.topics.find((t) => t.id !== engineTopic.id)!
    expect(gapFocus(analysis, engineTopic.id, other.id)!.key).toBe(gapFocus(analysis, other.id, engineTopic.id)!.key)
  })

  it("writes the graph as InfraNodus-shaped topic lines", () => {
    expect(graphText(net, analysis, topicFocus(analysis, engineTopic.id)!)).toMatch(/^\[topic \d+\]: .*engine/)
  })

  it("offers summarize first for a topic", () => {
    expect(starterQuestions(topicFocus(analysis, engineTopic.id)!)[0]).toMatch(/^Summarize what is known about/)
  })
})

describe("prompt and reply", () => {
  const focus = topicFocus(analysis, engineTopic.id)!
  const facts = topicFacts(net, analysis, focus)

  it("puts the graph, the numbered paragraphs and the question in the prompt", () => {
    const p = topicAskPrompt({ scope: "All docs", graph: graphText(net, analysis, focus), facts, thread: [], said: "Sum up", kind: "topic" })
    expect(p.system).toContain("Topic BIMBY")
    expect(p.user).toContain("[S1] (Engine notes)")
    expect(p.user).toContain("Person: Sum up")
  })

  it("drops unknown cites and keeps five ideas", () => {
    const c = checkReply({ answer: "Loops.", cites: ["s1", "S99"], ideas: ["a", "b", "c", "d", "e", "f"], name: "Engine loops", thought: "" }, facts)
    expect(c.ok && c.value.cites).toEqual(["S1"])
    expect(c.ok && c.value.ideas.length).toBe(5)
    expect(checkReply({ answer: " " }, facts).ok).toBe(false)
  })

  it("reads back paragraphs with no model", () => {
    expect(scriptAnswer(facts, focus).cites[0]).toBe("S1")
  })
})

describe("askTopic", () => {
  const focus = topicFocus(analysis, engineTopic.id)!
  const facts = topicFacts(net, analysis, focus)
  const graph = graphText(net, analysis, focus)

  it("answers from the model with cites, ideas and a name", async () => {
    const call = vi.fn().mockResolvedValue({ answer: "The engine runs on loops.", cites: ["S1"], ideas: ["Draw the loop"], name: "Engine loops", thought: "Read S1." })
    const line = await askTopic({ scope: "All docs", focus, graph, facts, thread: [], said: "Sum up", model: { call, ladder: ["m"] } })
    expect(line).toMatchObject({ by: "model", text: "The engine runs on loops.", ideas: ["Draw the loop"], name: "Engine loops" })
    expect(line.citeFacts?.[0]?.sourceTitle).toBe("Engine notes")
  })

  it("falls back to code when the model is down", async () => {
    const line = await askTopic({ scope: "All docs", focus, graph, facts, thread: [], said: "Sum up", model: { call: null, ladder: [] } })
    expect(line.by).toBe("code")
  })

  it("never sends secret paragraphs to the model", async () => {
    const call = vi.fn()
    const secret = facts.map((f) => ({ ...f, secret: true }))
    const line = await askTopic({ scope: "All docs", focus, graph, facts: secret, thread: [], said: "Sum up", model: { call, ladder: ["m"] } })
    expect(call).not.toHaveBeenCalled()
    expect(line.by).toBe("code")
  })

  it("keeps threads per focus", () => {
    saveTopicThread("k", [{ who: "you", text: "hi", at: "" }])
    expect(loadTopicThread("k")).toHaveLength(1)
    saveTopicThread("k", [])
    expect(loadTopicThread("k")).toHaveLength(0)
  })
})

describe("saving topics", () => {
  beforeEach(() => useTaskStore.setState({ tasks: [] }))

  it("is a built-in item type", () => {
    expect(getBuiltinItemTypes().some((t) => t.id === TOPIC_TYPE_ID)).toBe(true)
  })

  it("makes a topic item linked about its pages, and updates it on a second save", () => {
    const first = saveTopic({ words: ["engine", "loop", "card"], scope: "All docs", sourceIds: ["a"], influence: 0.42 })
    expect(first).toMatchObject({ type: TOPIC_TYPE_ID, description: "engine · loop · card" })
    expect(first.attributes?.[TOPIC_ATTR.influence]).toBe(42)
    expect(first.links).toEqual([expect.objectContaining({ relation: "about", targetId: "a" })])
    const again = saveTopic({ words: ["card", "engine", "loop"], name: "Engine loops", scope: "All docs", sourceIds: ["a", "b"] })
    expect(again.id).toBe(first.id)
    expect(again.description).toBe("Engine loops")
    expect(again.links?.map((l) => l.targetId)).toEqual(["a", "b"])
    expect(useTaskStore.getState().tasks).toHaveLength(1)
  })

  it("appends notes and ideas to the body", () => {
    const line = { who: "bimby" as const, text: "Loops run the engine.", ideas: ["Draw it"], citeFacts: [{ id: "S1", sourceId: "a", sourceTitle: "Engine notes", index: 0, text: "x" }], at: "" }
    saveTopicNote({ words: ["engine", "loop"], scope: "All docs", sourceIds: [] }, "Sum up", line)
    saveTopicNote({ words: ["engine", "loop"], scope: "All docs", sourceIds: [] }, "Again", line)
    const item = findTopicItem(useTaskStore.getState().tasks, ["loop", "engine"])!
    expect(item.body).toContain("· Sum up")
    expect(item.body).toContain("· Again")
    expect(item.body).toContain("- Draw it")
    expect(item.body).toContain("_From: Engine notes_")
  })

  it("is pure where it can be", () => {
    expect(topicItemFor({ words: ["x", "y"], scope: "s", sourceIds: [] }, undefined).attributes?.[TOPIC_ATTR.key]).toBe(topicKeyOf(["y", "x"]))
    expect(topicNoteMarkdown("Q", { who: "bimby", text: "A", at: "" }, new Date("2026-12-03T10:00:00Z"))).toBe("### 2026-12-03 · Q\n\nA")
  })
})
