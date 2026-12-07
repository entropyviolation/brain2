/**
 * lib/ingest/apply-bulk.test.ts — Bulk Add buckets, duplicates, and the duplicate follow-up
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

// Node project: the store reset clears localStorage, so give it an in-memory one.
const mem = new Map<string, string>()
vi.stubGlobal("localStorage", {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() {
    return mem.size
  },
})

import { resetAllStores } from "@/tests/test-utils"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { applyBulk, isDuplicateFollowup, resolveDuplicateClarify, stampMustBeDoneBefore } from "./apply-bulk"
import type { ApplyResult, PendingClarify } from "./types"

const NOW = new Date(2026, 9, 14, 10, 0, 0)
const tasks = () => useTaskStore.getState().tasks
const lists = () => useTaskStore.getState().lists
const titled = (t: string) => tasks().filter((x) => x.title === t)
const listNamed = (n: string) => lists().find((l) => l.name === n)

function pendingOf(r: ApplyResult): PendingClarify {
  if (r.status !== "needs_clarify" || !r.pending) throw new Error(`expected clarify: ${JSON.stringify(r)}`)
  return r.pending
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {})
  resetAllStores()
})

describe("stampMustBeDoneBefore", () => {
  const base = { id: "t", title: "x", schedulingConstraints: { minimumGap: 5 } } as unknown as Task

  it("no due date returns the same task", () => {
    expect(stampMustBeDoneBefore(base, undefined)).toBe(base)
  })

  it("stamps deadline and mustBeDoneBefore, keeping other constraints", () => {
    const due = new Date(2026, 9, 20)
    const out = stampMustBeDoneBefore(base, due)
    expect(out).not.toBe(base)
    expect(out.deadline).toBe(due)
    expect(out.schedulingConstraints).toMatchObject({ minimumGap: 5, mustBeDoneBefore: due })
  })
})

describe("isDuplicateFollowup", () => {
  it.each(["see", "peek", "LOOK", " show ", "dismiss", "leave", "skip", "no", "nah", "nope", "again", "yes", "y", "add them", "dupe"])(
    "%s is a follow-up",
    (word) => expect(isDuplicateFollowup(word)).toBe(true),
  )
  it.each(["", "maybe", "see it", "add milk"])("%s is not", (word) => expect(isDuplicateFollowup(word)).toBe(false))
})

describe("applyBulk", () => {
  it("empty, whitespace, and a header with no items are errors", () => {
    for (const raw of ["", "  \n ", "Chores:"]) {
      expect(applyBulk(raw, { now: NOW })).toMatchObject({ status: "error", kind: "bulk" })
    }
  })

  it("lines with no header land on General", () => {
    const r = applyBulk("buy stamps\nreturn library book", { now: NOW })
    expect(r).toMatchObject({
      status: "ok",
      reply: "General: buy stamps and return library book.",
      summary: "Added 2 items on General",
    })
    if (r.status === "ok") expect(r.itemIds).toHaveLength(2)
    expect(titled("buy stamps")[0]?.lists).toEqual([listNamed("General")!.id])
  })

  it("one item reads singular in the summary", () => {
    const r = applyBulk("Chores:\nsweep", { now: NOW })
    if (r.status === "ok") expect(r.summary).toBe("Added 1 item on Chores")
  })

  it("three items join with an Oxford comma", () => {
    const r = applyBulk("a1\nb2\nc3", { now: NOW })
    if (r.status === "ok") expect(r.reply).toBe("General: a1, b2, and c3.")
  })

  it("strips bullets from item lines", () => {
    applyBulk("Chores:\n- sweep\n* dust\n• mop", { now: NOW })
    expect(tasks().map((t) => t.title).sort()).toEqual(["dust", "mop", "sweep"])
  })

  it("splits into one group per header", () => {
    const r = applyBulk("Chores:\nsweep\nErrands:\npost office", { now: NOW })
    if (r.status !== "ok") throw new Error("expected ok")
    expect(r.reply).toBe("Chores: sweep.\nErrands: post office.")
    expect(r.summary).toBe("Added 2 items on Chores, Errands")
  })

  it("a `before` header stamps a due date on every later item", () => {
    const r = applyBulk("Chores:\nsweep\nbefore 10/20:\nmop\ndust", { now: NOW })
    if (r.status !== "ok") throw new Error("expected ok")
    expect(r.reply).toBe("Chores: sweep.\nChores (due 10/20): mop and dust.")
    expect(titled("sweep")[0]?.deadline).toBeUndefined()
    const mop = titled("mop")[0]!
    expect(new Date(mop.deadline!).getTime()).toBe(new Date(2026, 9, 20).getTime())
    expect(new Date(mop.schedulingConstraints!.mustBeDoneBefore!).getTime()).toBe(new Date(2026, 9, 20).getTime())
  })

  it("a due date in another year shows the year", () => {
    const r = applyBulk("before 1/5/2027:\nfile paperwork", { now: NOW })
    if (r.status === "ok") expect(r.reply).toBe("General (due 1/5/2027): file paperwork.")
  })

  it("Inbox is off by default and on when asked", () => {
    applyBulk("alpha", { now: NOW })
    applyBulk("beta", { now: NOW, sendToInbox: true })
    expect(titled("alpha")[0]?.stage).not.toBe("inbox")
    expect(titled("beta")[0]?.stage).toBe("inbox")
  })

  it("a grocery header files onto the live grocery list and pins it", () => {
    const r = applyBulk("Grocery list: grocery list:\nmilk", { now: NOW })
    if (r.status !== "ok") throw new Error("expected ok")
    expect(r.reply).toBe("Grocery list: milk.")
    expect(r.pinText).toBe("Grocery list (1 open, 0 done)\n1. milk")
  })

  it("a non-grocery header has no pin", () => {
    const r = applyBulk("Chores:\nsweep", { now: NOW })
    expect("pinText" in r).toBe(false)
  })

  it("keeps unicode titles", () => {
    applyBulk("Chores:\nrepasser la chemise à Zoë", { now: NOW })
    expect(titled("repasser la chemise à Zoë")).toHaveLength(1)
  })

  describe("duplicates", () => {
    beforeEach(() => {
      applyBulk("Chores:\nsweep\nmop", { now: NOW })
    })

    it("an open item with the same name (case, spaces) is not added again", () => {
      const r = applyBulk("Chores:\n  SWEEP \ndust", { now: NOW })
      expect(r.status).toBe("needs_clarify")
      expect(titled("sweep")).toHaveLength(1)
      expect(titled("dust")).toHaveLength(1)
      const p = pendingOf(r)
      expect(p.kind).toBe("duplicate")
      expect(p.candidates).toEqual([{ id: titled("sweep")[0]!.id, name: "sweep", score: 1 }])
      expect(p.duplicateAdd?.addedReply).toBe("Chores: dust.")
      if (r.status === "needs_clarify") {
        expect(r.reply.startsWith("Chores: dust.\n\nDid you want to add the following duplicate item to Chores?")).toBe(true)
        expect(r.reply).toContain("• SWEEP")
        expect(r.reply.endsWith("dismiss — leave it")).toBe(true)
      }
    })

    it("two duplicates say items and leave them", () => {
      const r = applyBulk("Chores:\nsweep\nmop", { now: NOW })
      if (r.status !== "needs_clarify") throw new Error("expected clarify")
      expect(r.reply.startsWith("Did you want to add the following duplicate items to Chores?")).toBe(true)
      expect(r.reply.endsWith("dismiss — leave them")).toBe(true)
    })

    it("a completed item is not a duplicate", () => {
      const id = titled("sweep")[0]!.id
      useTaskStore.setState({ tasks: tasks().map((t) => (t.id === id ? { ...t, completed: true } : t)) })
      expect(applyBulk("Chores:\nsweep", { now: NOW }).status).toBe("ok")
    })

    it("the same name on another list is not a duplicate", () => {
      expect(applyBulk("Errands:\nsweep", { now: NOW }).status).toBe("ok")
    })

    it("see peeks and keeps the question open", () => {
      const p = pendingOf(applyBulk("Chores:\nsweep\nmop", { now: NOW }))
      const r = resolveDuplicateClarify(p, "see", NOW)
      expect(r.status).toBe("needs_clarify")
      if (r.status !== "needs_clarify") return
      expect(r.reply).toBe(
        "Already there:\nChores:\n• sweep\n• mop\n\nagain — add another anyway\ndismiss — leave them",
      )
      expect(r.pending).toBe(p)
    })

    it("see lists a repeated existing item once", () => {
      const p = pendingOf(applyBulk("Chores:\nsweep\nSweep", { now: NOW }))
      const r = resolveDuplicateClarify(p, "peek", NOW)
      if (r.status === "needs_clarify") expect(r.reply).toBe("Already there:\nChores:\n• sweep\n\nagain — add another anyway\ndismiss — leave it")
    })

    it("dismiss leaves them and keeps the added reply", () => {
      const p = pendingOf(applyBulk("Chores:\nsweep\ndust", { now: NOW }))
      expect(resolveDuplicateClarify(p, "dismiss", NOW)).toMatchObject({
        status: "ok",
        reply: "Chores: dust.\n\nLeft the duplicates.",
        summary: "Left duplicate items",
      })
      expect(titled("sweep")).toHaveLength(1)
    })

    it("dismiss with nothing added says Left them", () => {
      const p = pendingOf(applyBulk("Chores:\nsweep", { now: NOW }))
      expect(resolveDuplicateClarify(p, "nope", NOW)).toMatchObject({ status: "ok", reply: "Left them." })
    })

    it("again adds another copy on the same list", () => {
      const p = pendingOf(applyBulk("Chores:\nsweep\nmop", { now: NOW }))
      const r = resolveDuplicateClarify(p, "yes", NOW)
      expect(r).toMatchObject({ status: "ok", reply: "Added again: sweep and mop.", summary: "Added duplicate 2" })
      expect(titled("sweep")).toHaveLength(2)
      expect(titled("sweep")[1]?.lists).toEqual([listNamed("Chores")!.id])
    })

    it("again keeps a due date", () => {
      const p = pendingOf(applyBulk("Chores:\nbefore 10/20:\nsweep", { now: NOW }))
      resolveDuplicateClarify(p, "again", NOW)
      const copy = titled("sweep")[1]!
      expect(new Date(copy.deadline!).getTime()).toBe(new Date(2026, 9, 20).getTime())
    })

    it("again after the list was deleted is an error", () => {
      const p = pendingOf(applyBulk("Chores:\nsweep", { now: NOW }))
      useTaskStore.setState({ lists: lists().filter((l) => l.name !== "Chores") })
      expect(resolveDuplicateClarify(p, "again", NOW)).toMatchObject({ status: "error", kind: "bulk" })
    })

    it("another word re-asks with the hint", () => {
      const p = pendingOf(applyBulk("Chores:\nsweep", { now: NOW }))
      const r = resolveDuplicateClarify(p, "what?", NOW)
      expect(r.status).toBe("needs_clarify")
      if (r.status === "needs_clarify") expect(r.reply.endsWith("Reply see, again, or dismiss.")).toBe(true)
    })

    it("a pending with no duplicate pack has expired", () => {
      const p: PendingClarify = { kind: "duplicate", query: "x", candidates: [], createdAt: NOW.toISOString() }
      expect(resolveDuplicateClarify(p, "again", NOW)).toMatchObject({ status: "error" })
    })
  })

  it("grocery duplicates pin the card on the follow-up", () => {
    applyBulk("Grocery list:\nmilk", { now: NOW })
    const r = applyBulk("Grocery list:\nmilk", { now: NOW })
    expect(r.status).toBe("needs_clarify")
    if (r.status === "needs_clarify") expect(r.pinText).toContain("1. milk")
    const dismissed = resolveDuplicateClarify(pendingOf(r), "skip", NOW)
    if (dismissed.status === "ok") expect(dismissed.pinText).toContain("1. milk")
  })
})
