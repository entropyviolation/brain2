// @vitest-environment jsdom
/**
 * lib/correct/correct.test.ts — The Correct BIMBY (S4, `docs/BRAIN_MODEL_PLAN.md` §11), demo fiction only
 */
import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { resetActionHistory, undoLastAction } from "@/lib/action-history"
import { sendToBim, useBimChatStore } from "@/lib/ingest/bim-chat"
import { forgetBetweenTurns } from "@/lib/ingest/bim-chat-memory"
import { useReportStore } from "@/lib/report-bimby/store"
import { applyEffect } from "@/lib/report-bimby/apply"
import { useTaskStore } from "@/lib/task-store"
import { CLAIM_ATTR, CLAIM_TYPE_ID } from "@/lib/modas/claim-type"
import { readClaim, selfImageBoard, type ClaimProposal, type SelfClaim } from "@/lib/modas/claim"
import { placeClaim } from "@/lib/modas/self-image/place"
import { applyCorrection, liftOffLimits, liveClaims, markClaim } from "./apply"
import { correctionChanges, dependents, derivedRecords, matchClaims } from "./plan"
import { backAim } from "@/lib/selves/act"
import type { MirrorLine } from "@/lib/selves/mirror"
import { listItemActivity } from "@/lib/item-activity"
import { readCorrection } from "./read"
import { contentWords, touches } from "./words"

const NOW = new Date(2026, 11, 13, 14)
const TODAY = "2026-12-13"

beforeEach(() => {
  resetAllStores()
  resetActionHistory()
  forgetBetweenTurns()
  useBimChatStore.setState({ lines: [], busy: false, queued: 0 })
})

const told = (text: string, more: Partial<ClaimProposal> = {}): string =>
  placeClaim({ text, me: "material", kind: "pattern", order: "said", by: "told", supportedBy: [`message:bim:${text.length}`], seenFirst: "2026-10-01", seenLast: "2026-12-01", ...more }, NOW).itemId!

const claim = (id: string) => readClaim(useTaskStore.getState().tasks.find((t) => t.id === id)!)!

describe("readCorrection", () => {
  it("sorts the four kinds by wording", () => {
    expect(readCorrection("I don't drink coffee anymore")).toMatchObject({ kind: "changed", topic: "drink coffee" })
    expect(readCorrection("actually, I no longer run on Sundays.")).toMatchObject({ kind: "changed", topic: "run on Sundays" })
    expect(readCorrection("I stopped eating meat")).toMatchObject({ kind: "changed", topic: "eating meat" })
    expect(readCorrection("I used to love hoodies, but not anymore")).toMatchObject({ kind: "changed", topic: "love hoodies" })
    expect(readCorrection("stop assuming I like hoodies")).toMatchObject({ kind: "wrong", topic: "like hoodies" })
    expect(readCorrection("it's not true that I hate jazz")).toMatchObject({ kind: "wrong", topic: "hate jazz" })
    expect(readCorrection("I've never liked linen")).toMatchObject({ kind: "wrong", topic: "liked linen" })
    expect(readCorrection("I only drink coffee on weekends")).toMatchObject({ kind: "scoped", topic: "drink coffee", scope: "on weekends" })
    expect(readCorrection("I swim only when on tour")).toMatchObject({ kind: "scoped", topic: "swim", scope: "when on tour" })
    expect(readCorrection("I run except on Sundays")).toMatchObject({ kind: "scoped", scope: "not on Sundays" })
    expect(readCorrection("stop tracking my drinking")).toMatchObject({ kind: "off-limits", topic: "my drinking" })
    expect(readCorrection("don't track my weight anymore")).toMatchObject({ kind: "off-limits", topic: "my weight" })
    expect(readCorrection("my cycle is off limits")).toMatchObject({ kind: "off-limits", topic: "my cycle" })
  })

  it("leaves questions, pronouns, and plain lines alone", () => {
    expect(readCorrection("do I drink coffee anymore?")).toBeNull()
    expect(readCorrection("don't log that")).toBeNull()
    expect(readCorrection("stop tracking it")).toBeNull()
    expect(readCorrection("I stopped by the store")).toBeNull()
    expect(readCorrection("drank coffee at 9")).toBeNull()
    expect(readCorrection("I love coffee")).toBeNull()
  })
})

describe("words", () => {
  it("meets plural, -ing, and attitude words", () => {
    expect(contentWords("I love hoodies")).toEqual(contentWords("like hoodie"))
    expect(touches(contentWords("my drinking"), "I always drink tea")).toBe(true)
    expect(touches(contentWords("drink coffee"), "I always drink tea")).toBe(false)
  })
})

describe("plan", () => {
  const c = (id: string, text: string, more: Partial<SelfClaim> = {}): SelfClaim => ({ id, title: text, text, me: "material", sources: ["told"], face: "told", kind: "pattern", order: "said", index: "always", by: "told", status: "held", standsOn: [], evidence: [], corrects: [], ...more })

  it("matches what holds today and follows what stands on it, at any depth", () => {
    const claims = [c("a", "I always drink coffee before noon"), c("b", "I drink tea"), c("x", "Mornings run on coffee", { order: "inferred", standsOn: ["a"] }), c("y", "Busy mornings", { standsOn: ["x"] }), c("old", "I drink coffee", { until: "2026-11-01" })]
    expect(matchClaims(contentWords("drink coffee"), claims, TODAY, "changed").map((m) => m.id)).toEqual(["a"])
    // A shorter claim whose words the topic holds in full: "I love coffee" against "drink coffee".
    expect(matchClaims(contentWords("drink coffee"), [c("s", "I love coffee"), c("t", "I love tea")], TODAY, "changed").map((m) => m.id)).toEqual(["s"])
    expect(dependents(["a"], claims, TODAY).map((d) => d.id)).toEqual(["x", "y"])
    const changes = correctionChanges({ kind: "changed", topic: "drink coffee", words: contentWords("drink coffee") }, claims, TODAY)
    expect(changes.map((ch) => [ch.id, ch.why])).toEqual([
      ["a", "matched"],
      ["x", "stands-on"],
      ["y", "stands-on"],
    ])
    expect(changes[0]!.set).toEqual({ [CLAIM_ATTR.until]: TODAY })
    expect(changes[1]!.set[CLAIM_ATTR.status]).toBe("proposed")
  })
})

describe("apply", () => {
  it("changed: closes the claim, keeps history, rechecks dependents, keeps your words; one undo reverts all", () => {
    const a = told("I always drink coffee before noon")
    const x = placeClaim({ text: "Mornings lean on caffeine, 40 of 60 days", me: "material", kind: "pattern", order: "inferred", by: "derived", supportedBy: [a], standsOn: [a] }, NOW).itemId!
    markClaim(x, "right", NOW)
    expect(claim(x).status).toBe("held")
    const before = useTaskStore.getState().tasks.length
    const done = applyCorrection({ kind: "changed", topic: "drink coffee", said: "I don't drink coffee anymore", address: "message:bim:l9" }, NOW)
    expect(done).toMatchObject({ ok: true })
    expect(claim(a)).toMatchObject({ until: TODAY, status: "held" })
    expect(claim(x)).toMatchObject({ status: "proposed" })
    expect(claim(x).recheck).toContain("changed")
    const saidClaim = claim(done.saidId!)
    expect(saidClaim).toMatchObject({ correction: "changed", status: "held", by: "corrected", text: "I don't drink coffee anymore", corrects: [a] })
    expect(saidClaim.evidence.map((l) => l.targetId)).toEqual(["message:bim:l9"])
    // Closed claims and corrections are off the board.
    const board = selfImageBoard(useTaskStore.getState().tasks.filter((t) => t.type === CLAIM_TYPE_ID), NOW)
    expect(board.flatMap((r) => r.all).map((b) => b.id)).toEqual([x])
    expect(undoLastAction()).toBe(true)
    expect(useTaskStore.getState().tasks.length).toBe(before)
    expect(claim(a).until).toBeUndefined()
    expect(claim(x).status).toBe("held")
  })

  it("wrong: a tombstone the reader cannot write back", () => {
    const a = told("I love hoodies", { kind: "likes" })
    markClaim(a, "wrong", NOW)
    expect(claim(a)).toMatchObject({ status: "rejected", by: "corrected" })
    expect(told("I love hoodies", { kind: "likes" })).toBeUndefined()
  })

  it("scoped: narrows the context", () => {
    const a = told("I drink coffee every day")
    applyCorrection({ kind: "scoped", topic: "drink coffee", scope: "on weekends", said: "I only drink coffee on weekends" }, NOW)
    expect(claim(a).index).toBe("on weekends")
  })

  it("off-limits: claims go private and readers stop placing claims on the topic, until read again", () => {
    const a = told("I always drink wine on Fridays")
    const done = applyCorrection({ kind: "off-limits", topic: "my drinking", said: "stop tracking my drinking", address: "message:bim:l1" }, NOW)
    expect(claim(a).tier).toBe("private")
    expect(placeClaim({ text: "I drink a lot on tour", me: "material", kind: "pattern", order: "said", by: "told", supportedBy: ["message:bim:l2"] }, NOW)).toMatchObject({ kind: "refused", problems: ["off-limits"] })
    expect(told("I love oat milk")).toBeTruthy()
    // Read again: the off-limits correction becomes a tombstone.
    expect(liftOffLimits(done.saidId!)).toBe(true)
    expect(claim(done.saidId!).status).toBe("rejected")
    expect(placeClaim({ text: "I drink a lot on tour", me: "material", kind: "pattern", order: "said", by: "told", supportedBy: ["message:bim:l2"] }, NOW).kind).toBe("new")
  })
})

describe("BIM chat lane", () => {
  it("a correction that touches a claim becomes one card; accept applies it", async () => {
    const a = told("I always drink coffee before noon")
    const r = await sendToBim("I don't drink coffee anymore", NOW, { llm: false })
    expect(r.route).toBe("CORRECT · changed · code")
    expect(r.text).toContain("Nothing is saved until you accept")
    expect(claim(a).until).toBeUndefined()
    const plan = useReportStore.getState().plans[r.reportId!]!
    expect(plan.effects).toHaveLength(1)
    expect(plan.effects[0]!.reasoning.join(" ")).toContain("held until 2026-12-13")
    expect(applyEffect(plan.effects[0]!, NOW).ok).toBe(true)
    expect(claim(a).until).toBe(TODAY)
    expect(liveClaims().some((c) => c.correction === "changed")).toBe(true)
  })

  it("a correction-shaped line that touches no claim goes on to the other lanes", async () => {
    const r = await sendToBim("I don't drink coffee anymore", NOW, { llm: false })
    expect(r.route ?? "").not.toContain("CORRECT")
  })
})

describe("records made from a corrected claim", () => {
  const c = (id: string, text: string, more: Partial<SelfClaim> = {}): SelfClaim => ({ id, title: text, text, me: "material", sources: ["told"], face: "told", kind: "pattern", order: "said", index: "always", by: "told", status: "held", standsOn: [], evidence: [], corrects: [], ...more })

  it("follows derivedFrom at any depth, leaves done items and corrections alone", () => {
    const changed = [{ id: "a", title: "a", why: "matched" as const, before: "", after: "", set: {} }]
    const claims = [c("a", "I love hoodies"), c("k", "Likes soft fabric"), c("said", "stop assuming", { correction: "wrong" })]
    const items = [{ id: "a" }, { id: "k", title: "Likes soft fabric" }, { id: "said" }, { id: "todo", title: "Buy a hoodie" }, { id: "note", title: "Packing" }, { id: "done", title: "Old gift", completed: true }, { id: "else", title: "Unrelated" }]
    const ledger = {
      todo: [{ derivedFrom: ["mirror:m1@2026-12-01", "a"] }],
      note: [{ derivedFrom: ["todo"] }],
      k: [{ derivedFrom: ["person:a"] }],
      done: [{ derivedFrom: ["a"] }],
      said: [{ derivedFrom: ["a"] }],
      else: [{ derivedFrom: ["a1"] }],
    }
    const got = derivedRecords(changed, items, ledger, claims, "wrong", TODAY)
    expect(got.map((g) => [g.id, g.set])).toEqual([
      ["todo", { recheck: `made from a claim corrected ${TODAY} (wrong)` }],
      ["k", { [CLAIM_ATTR.status]: "proposed", [CLAIM_ATTR.recheck]: `made from a claim corrected ${TODAY} (wrong)` }],
      ["note", { recheck: `made from a claim corrected ${TODAY} (wrong)` }],
    ])
  })

  it("lists them on the card, marks them on accept with the correction as a reason, and one Undo reverts all", async () => {
    const a = told("I love hoodies")
    const line: MirrorLine = { id: "m1", kind: "lean", text: "You lean toward hoodies", quotes: [], counts: {}, aim: "Find a better hoodie", me: "material", claimKind: "values", claimId: a }
    const todo = backAim(line, NOW).id
    const r = await sendToBim("stop assuming I like hoodies", NOW, { llm: false })
    expect(r.text).toContain("1 record made from it would be marked to recheck")
    const effect = useReportStore.getState().plans[r.reportId!]!.effects[0]!
    expect(effect.reasoning.join(" ")).toContain('Made from it: "Find a better hoodie" · open')
    expect(useTaskStore.getState().tasks.find((t) => t.id === todo)!.attributes?.recheck).toBeUndefined()

    expect(applyEffect(effect, NOW)).toMatchObject({ ok: true, message: expect.stringContaining("1 record made from it marked to recheck") })
    expect(useTaskStore.getState().tasks.find((t) => t.id === todo)!.attributes?.recheck).toBe(`made from a claim corrected ${TODAY} (wrong)`)
    const saidId = liveClaims().find((x) => x.correction === "wrong")!.id
    const mark = listItemActivity(todo).find((row) => row.attribution?.name === "Correct BIMBY")!
    expect(mark.attribution?.name).toBe("Correct BIMBY")
    expect(mark.derivedFrom).toContain(saidId)

    expect(undoLastAction()).toBe(true)
    expect(useTaskStore.getState().tasks.find((t) => t.id === todo)!.attributes?.recheck).toBeUndefined()
    expect(claim(a).status).toBe("held")
  })
})
