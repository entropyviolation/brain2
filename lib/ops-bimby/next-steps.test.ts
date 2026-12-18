import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { sendToBim, useBimChatStore } from "@/lib/ingest/bim-chat"
import { resetPhoneUndoForTests } from "@/lib/ingest/phone-undo"
import { undoLastAction } from "@/lib/action-history"
import { useTaskStore } from "@/lib/task-store"
import { useWorkSessionStore } from "@/lib/work-session-store"
import { itemTitle } from "@/lib/item-utils"
import { createOperation } from "@/components/Operations/operation-actions"
import { collectOperationTodoTasks } from "@/lib/operation-parts"
import { findOperationTaskList } from "@/lib/operation-lists"
import { namedIn, readOpsNext, readOpsProgress } from "./ask"
import { resetOpsAskForTests } from "./ask-run"
import { resetOpsForTests } from "./run"

const now = new Date(2026, 11, 18, 11, 51)
const later = (min: number) => new Date(now.getTime() + min * 60_000)

const todos = (opId: string) => {
  const op = useTaskStore.getState().tasks.find((t) => t.id === opId)!
  return collectOperationTodoTasks(opId, useTaskStore.getState().tasks, findOperationTaskList(op, useTaskStore.getState().lists)?.id ?? null)
}

beforeEach(() => {
  resetAllStores()
  resetOpsForTests()
  resetOpsAskForTests()
  resetPhoneUndoForTests()
  useBimChatStore.setState({ lines: [], busy: false })
  useTaskStore.setState({ tasks: [] })
  useWorkSessionStore.getState().setSession(null as never)
})

describe("reading", () => {
  it("reads the next steps after the name, and doing rn", () => {
    const line = "to do next for christmas cards operation (doing rn): domain, supabase, resend, stripe, vercel, worker"
    const hit = namedIn(line, [{ t: "Holiday Cards" }, { t: "Christmas Cards" }], (o) => o.t)!
    expect(readOpsNext(line, hit.at, hit.end)).toEqual({ todo: ["Domain", "Supabase", "Resend", "Stripe", "Vercel", "Worker"], doing: true })
    const plain = "next steps for christmas cards: domain, supabase"
    const h2 = namedIn(plain, [{ t: "Christmas Cards" }], (o) => o.t)!
    expect(readOpsNext(plain, h2.at, h2.end)).toEqual({ todo: ["Domain", "Supabase"], doing: false })
    const notNext = "i love christmas cards: they are fun"
    const h3 = namedIn(notNext, [{ t: "Christmas Cards" }], (o) => o.t)!
    expect(readOpsNext(notNext, h3.at, h3.end)).toBeNull()
  })

  it("reads done and doing against the open steps", () => {
    const titles = ["Domain", "Supabase", "Resend", "Stripe", "Vercel", "Worker"]
    const p = readOpsProgress("finished buying domain ($11) and supabase seems done too, doing resend stripe vercel rn", titles)
    expect(p.done).toEqual([0, 1])
    expect(p.doing).toEqual([2, 3, 4])
    expect(p.said[0]).toBe("finished buying domain ($11)")
    expect(readOpsProgress("finished the domain and supabase", titles).done).toEqual([0, 1])
    expect(readOpsProgress("still need to do the worker", titles).done).toEqual([])
    expect(readOpsProgress("what's left on the domain?", titles).done).toEqual([])
  })
})

describe("in BIM chat", () => {
  it("files the steps on the operation, starts the sitting, then ticks what was said done", async () => {
    const op = createOperation("Christmas Cards")
    const first = await sendToBim("to do next for christmas cards operation (doing rn): domain, supabase, resend, stripe, vercel, worker", now)
    expect(first.route).toMatch(/^OPS · next steps · working/)
    expect(todos(op.id).map(itemTitle)).toEqual(["Domain", "Supabase", "Resend", "Stripe", "Vercel", "Worker"])
    expect(useWorkSessionStore.getState().session?.operationId).toBe(op.id)
    expect(first.text).toContain("Working on it now")

    const second = await sendToBim("finished buying domain ($11) and supabase seems done too, doing resend stripe vercel rn", later(8))
    expect(second.route).toMatch(/^OPS · progress · done · doing/)
    const byTitle = new Map(todos(op.id).map((t) => [itemTitle(t), t]))
    expect(byTitle.get("Domain")?.completed).toBe(true)
    expect(byTitle.get("Domain")?.noteLog?.at(-1)?.text).toContain("$11")
    expect(byTitle.get("Supabase")?.completed).toBe(true)
    expect(byTitle.get("Resend")?.completed).toBe(false)
    const rows = useWorkSessionStore.getState().session?.nowObjectives ?? []
    expect(rows.filter((r) => !r.completedAt).map((r) => r.taskId)).toEqual(["Resend", "Stripe", "Vercel"].map((t) => byTitle.get(t)!.id))
    expect(rows.filter((r) => r.completedAt).map((r) => r.text)).toEqual(["Domain", "Supabase"])
    expect(second.text).toContain("After that: Worker")

    undoLastAction()
    expect(todos(op.id).find((t) => itemTitle(t) === "Domain")?.completed).toBe(false)
  })

  it("leaves a done line alone when no operation is in play and it names one step", async () => {
    const op = createOperation("Christmas Cards")
    await sendToBim("next steps for christmas cards: domain, supabase", now)
    resetOpsAskForTests()
    const r = await sendToBim("finished the domain", later(5))
    expect(r.route ?? "").not.toMatch(/^OPS · progress/)
    expect(todos(op.id).every((t) => !t.completed)).toBe(true)
  })
})

describe("not progress", () => {
  it("a create or status line is not read as progress", () => {
    const titles = ["Make the menu website", "Finish the mockups"]
    expect(readOpsProgress("create operation Lighthouse Merch. Current status is making the menu website and finishing the mockups", titles).doing).toEqual([])
  })
})
