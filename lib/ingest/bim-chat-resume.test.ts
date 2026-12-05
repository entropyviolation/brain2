import { beforeEach, describe, expect, it } from "vitest"
import { BIM_PING } from "./bim"
import { useBimChatStore } from "./bim-chat"
import { CUT_TEXT, LOST_TEXT, unwaited } from "./bim-chat-convos"
import type { BimLine } from "./bim-chat-line"
import { PAGE_ID, claim, quiet } from "./bim-chat-resume"

const you = (id: string, text: string, at = "2026-12-01T10:00:00.000Z"): BimLine => ({ id, at, who: "you", text })
const slot = (id: string, replyTo: string, resume?: BimLine["resume"]): BimLine => ({ id, at: "2026-12-01T10:00:00.000Z", who: "bim", text: "queued · 1 ahead", waiting: true, replyTo, ...(resume ? { resume } : {}) })

beforeEach(() => {
  localStorage.clear()
  quiet()
})

describe("what is saved for a line still waiting when BIM closes", () => {
  it("keeps a plain line that has not started queued, so it runs after load", () => {
    const lines = [you("a", "buy oat milk"), slot("a2", "a", { convo: "c", page: "p" })]
    expect(unwaited(lines)[1]).toEqual(lines[1])
  })

  it("saves a started turn as cut short, with try again", () => {
    const out = unwaited([you("a", "buy oat milk"), slot("a2", "a", { convo: "c", page: "p", started: true })])[1]!
    expect(out).toMatchObject({ status: "error", text: CUT_TEXT, retry: "buy oat milk", choices: [{ label: "try again", text: "buy oat milk" }] })
    expect(out.waiting).toBeUndefined()
    expect(out.resume).toBeUndefined()
  })

  it("saves any other waiting slot as not answered; a photo line gets no try again", () => {
    expect(unwaited([you("a", "call Ada Lovelace"), slot("a2", "a")])[1]).toMatchObject({ text: LOST_TEXT, retry: "call Ada Lovelace" })
    const photo = unwaited([you("b", "Photo · receipt"), slot("b2", "b")])[1]!
    expect(photo.text).toBe(LOST_TEXT)
    expect(photo.retry).toBeUndefined()
  })
})

describe("which page runs a queued line", () => {
  it("leaves a line to a page that is still alive, takes one from a closed page once", () => {
    localStorage.setItem("bimchat-page-alive:other", String(Date.now()))
    expect(claim("s1", "other")).toBe(false)
    expect(claim("s2", "closed-page")).toBe(true)
    expect(localStorage.getItem("bimchat-resume:s2")).toBe(PAGE_ID)
    localStorage.setItem("bimchat-resume:s3", "other")
    expect(claim("s3", "closed-page")).toBe(false)
  })
})

describe("BIM chat runs lines that were queued when it closed", () => {
  it("answers a queued line in its own slot, and leaves a live page's line alone", async () => {
    localStorage.setItem("bimchat-page-alive:live-page", String(Date.now()))
    useBimChatStore.setState({
      lines: [you("a", "ping"), slot("a2", "a", { convo: "c1", page: "closed-page" }), you("b", "info"), slot("b2", "b", { convo: "c1", page: "live-page" })],
      past: [],
      openId: "c1",
      busy: false,
      queued: 0,
    })
    useBimChatStore.getState().resumeQueued()
    for (let i = 0; i < 100 && useBimChatStore.getState().queued; i++) await new Promise((r) => setTimeout(r, 20))
    const lines = useBimChatStore.getState().lines
    expect(lines.find((l) => l.id === "a2")).toMatchObject({ text: BIM_PING, replyTo: "a" })
    expect(lines.find((l) => l.id === "a2")!.waiting).toBeUndefined()
    expect(lines.find((l) => l.id === "b2")!.waiting).toBe(true)
    expect(useBimChatStore.getState().queued).toBe(0)
  })
})
