// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest"
import { liveText, readStream, STREAM_KEY, streamWanted } from "./ollama"
import { LIVE_CHARS, liveLine } from "@/lib/ingest/bim-chat-line"

const ndjson = (chunks: string[]) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      const enc = new TextEncoder()
      for (const chunk of chunks) c.enqueue(enc.encode(chunk))
      c.close()
    },
  })

describe("liveText", () => {
  it("shows string fields as key: value, the last one still open", () => {
    expect(liveText('{"lane":"lists","why":"you named a sho')).toBe("lane: lists · why: you named a sho")
  })
  it("keeps escaped quotes and drops structure", () => {
    expect(liveText('{"answer":"she said \\"hi\\"","n":3,"items":[')).toBe('answer: she said "hi"')
  })
  it("is empty for no words yet", () => {
    expect(liveText('{"')).toBe("")
  })
})

describe("readStream", () => {
  it("joins the content of every line, keeps the last line's times, and tells the words", async () => {
    const told: string[] = []
    const lines = [
      JSON.stringify({ message: { content: '{"lane":"li' } }) + "\n",
      JSON.stringify({ message: { content: 'sts"}' } }) + "\n" + JSON.stringify({ message: { content: "" }, done: true, eval_count: 7 }),
      "\n",
    ]
    // A line split across two network chunks still parses.
    const split = [lines[0]!.slice(0, 10), lines[0]!.slice(10), lines[1]!, lines[2]!]
    const reply = await readStream(ndjson(split), (t) => told.push(t))
    expect(reply.message?.content).toBe('{"lane":"lists"}')
    expect(reply.eval_count).toBe(7)
    expect(told.at(-1)).toBe("lane: lists")
  })
  it("throws on an error line", async () => {
    await expect(readStream(ndjson([JSON.stringify({ error: "model not found" }) + "\n"]), () => {})).rejects.toThrow("model not found")
  })
})

describe("streamWanted", () => {
  afterEach(() => localStorage.removeItem(STREAM_KEY))
  it("streams from another machine, not from this one or the hub proxy", () => {
    expect(streamWanted("http://127.0.0.1:11434")).toBe(false)
    expect(streamWanted("http://localhost:11434")).toBe(false)
    expect(streamWanted("http://100.64.0.9:11434")).toBe(true)
    expect(streamWanted("http://100.64.0.9:3021/api/ollama")).toBe(false)
  })
  it("follows the on / off setting", () => {
    localStorage.setItem(STREAM_KEY, "on")
    expect(streamWanted("http://127.0.0.1:11434")).toBe(true)
    localStorage.setItem(STREAM_KEY, "off")
    expect(streamWanted("http://100.64.0.9:11434")).toBe(false)
  })
})

describe("liveLine", () => {
  it("names the stage and model, then the newest words", () => {
    expect(liveLine({ stage: "route", model: "qwen2.5:3b-instruct", text: "" })).toBe("route · qwen2.5:3b-instruct")
    const long = "w".repeat(LIVE_CHARS + 20) + "END"
    const line = liveLine({ stage: "answer", model: "m", text: long })
    expect(line.endsWith("END")).toBe(true)
    expect(line).toContain("answer · m · …")
  })
})
