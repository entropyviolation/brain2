import { describe, expect, it } from "vitest"
import type { Task } from "@/lib/types"
import {
  backfillInboxSavedLinks,
  linkKind,
  linkKindLabel,
  looksLikeLink,
  mergeSavedLinkNotes,
  parseLinkMessage,
  promoteInboxLinkTask,
} from "./saved-links"

describe("parseLinkMessage", () => {
  it("splits a bare domain from its note", () => {
    expect(parseLinkMessage("wikipedia.com good for research")).toEqual({
      link: { url: "https://wikipedia.com", kind: "wikipedia" },
      note: "good for research",
    })
  })

  it("keeps a full URL and has no note when the link is alone", () => {
    const parsed = parseLinkMessage("https://www.instagram.com/reel/C1abc/?igsh=xyz")
    expect(parsed?.link.url).toBe("https://www.instagram.com/reel/C1abc/?igsh=xyz")
    expect(parsed?.note).toBe("")
    expect(linkKindLabel(parsed!.link)).toBe("Instagram reel")
  })

  it("drops a trailing comma off the link and keeps the note lines", () => {
    const parsed = parseLinkMessage("www.nytimes.com/article, read later\nfor the essay")
    expect(parsed?.link.url).toBe("https://www.nytimes.com/article")
    expect(parsed?.link.kind).toBe("article")
    expect(parsed?.note).toBe("read later\nfor the essay")
  })

  it("is null when the link is not the first word", () => {
    expect(parseLinkMessage("look at https://tiktok.com/@a/video/1")).toBeNull()
    expect(parseLinkMessage("log: left room")).toBeNull()
    expect(parseLinkMessage("st.louis trip")).toBeNull()
    expect(parseLinkMessage("e.g. this")).toBeNull()
    expect(parseLinkMessage("1.5 hours reading")).toBeNull()
  })
})

describe("linkKind", () => {
  it("names the common sources", () => {
    expect(linkKind("https://vm.tiktok.com/ZM123/")).toBe("tiktok")
    expect(linkKind("https://youtu.be/abc")).toBe("youtube")
    expect(linkKind("https://x.com/a/status/1")).toBe("x")
    expect(linkKind("https://old.reddit.com/r/a")).toBe("reddit")
    expect(linkKind("https://example.org/post")).toBe("article")
  })

  it("reads http, www, and known bare endings as links", () => {
    expect(looksLikeLink("http://localhost:3000")).toBe(true)
    expect(looksLikeLink("www.example.com")).toBe(true)
    expect(looksLikeLink("brain2.app/notes")).toBe(true)
    expect(looksLikeLink("notes.txt")).toBe(false)
  })
})

function inboxLinkRow(id: string, title: string, extra?: Partial<Task>): Task {
  return {
    id,
    type: "task",
    title,
    description: title,
    stage: "inbox",
    completed: false,
    createdAt: new Date("2026-01-01"),
    lists: [],
    tags: [],
    links: [],
    ...extra,
  } as Task
}

describe("promoteInboxLinkTask", () => {
  it("sets savedLink when the title starts with a URL and keeps the trailing note", () => {
    const row = inboxLinkRow("a", "https://example.com/x read later", { notes: "from quick add" })
    const out = promoteInboxLinkTask(row)
    expect(out?.savedLink?.url).toBe("https://example.com/x")
    expect(out?.notes).toBe("from quick add\nread later")
    expect(out?.title).toBe("https://example.com/x")
  })

  it("skips rows that are not link-first", () => {
    expect(promoteInboxLinkTask(inboxLinkRow("b", "check https://example.com"))).toBeNull()
  })
})

describe("backfillInboxSavedLinks", () => {
  it("folds a duplicate URL into the existing Links row", () => {
    const keeper = inboxLinkRow("keep", "https://example.com/a", {
      savedLink: { url: "https://example.com/a", kind: "article" },
      notes: "first",
    })
    const dup = inboxLinkRow("dup", "https://example.com/a second note")
    const { tasks, dropIds } = backfillInboxSavedLinks([keeper, dup])
    expect(dropIds).toEqual(["dup"])
    expect(tasks).toHaveLength(1)
    expect(tasks[0]!.notes).toBe("first\nsecond note")
  })

  it("does not duplicate note lines when merging", () => {
    expect(mergeSavedLinkNotes("a\nb", "b")).toBe("a\nb")
  })
})
