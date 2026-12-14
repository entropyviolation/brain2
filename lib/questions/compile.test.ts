import { describe, expect, it, vi } from "vitest"
import type { ModelCall } from "@/lib/bim-flow/ollama"
import { formatPlan } from "@/lib/graph/question-plan"
import { compileByModel, compileQuestion, PLAN_SYSTEM, TEMPLATE_PLANS, templateFor, worthModelCompile } from "./compile"

describe("templateFor", () => {
  it.each([
    ["What would be a good gift for me?", "gift"],
    ["what should people get me for my birthday", "gift"],
    ["What could I put on my wishlist?", "gift"],
    ["Which projects am I forgetting?", "forgotten-projects"],
    ["what have I abandoned among my projects", "forgotten-projects"],
    ["Who have I been neglecting?", "neglected-people"],
    ["who haven't I talked to in a while", "neglected-people"],
    ["which friends am I drifting from", "neglected-people"],
    ["What do I really value, judging by what I do?", "lived-values"],
    ["what are my real values", "lived-values"],
  ])("%s → %s", (q, id) => {
    expect(templateFor(q)).toBe(id)
  })

  it.each(["bought a gift for Ada", "Called Carl about the shed", "what's the weather", "", "x".repeat(201)])("places no template: %j", (q) => {
    expect(templateFor(q)).toBeNull()
  })
})

describe("compileQuestion", () => {
  it("every template compiles to its own plan line", () => {
    for (const id of Object.keys(TEMPLATE_PLANS) as (keyof typeof TEMPLATE_PLANS)[]) {
      const q = { gift: "gifts for me?", "forgotten-projects": "what projects am I neglecting", "neglected-people": "who am I ignoring and have lost touch with", "lived-values": "what are my values" }[id]
      const c = compileQuestion(q)
      expect(c?.id).toBe(id)
      expect(c?.how).toBe("code")
      expect(formatPlan(c!.plan)).toBe(TEMPLATE_PLANS[id])
    }
  })

  it("is null when no template places it", () => {
    expect(compileQuestion("how tall is the Eiffel tower")).toBeNull()
  })
})

describe("worthModelCompile", () => {
  it("takes self-shaped questions", () => {
    expect(worthModelCompile("What kind of person likes my habits?")).toBe(true)
    expect(worthModelCompile("do I value quiet mornings")).toBe(true)
  })

  it("leaves log lines, other questions, and long or multi-line text", () => {
    expect(worthModelCompile("walked with Carl, my habits are fine")).toBe(false)
    expect(worthModelCompile("what time is it?")).toBe(false)
    expect(worthModelCompile("do I value\nquiet")).toBe(false)
    expect(worthModelCompile(`do I value ${"a ".repeat(110)}?`)).toBe(false)
  })
})

describe("compileByModel", () => {
  const callWith = (out: unknown): ModelCall => vi.fn(async () => out) as unknown as ModelCall

  it("places a good plan line and sends the grammar", async () => {
    const call = callWith({ plan: "me=spiritual kind=values predictor=list" })
    const r = await compileByModel("  do I value rest?  ", call)
    expect(r.compiled).toEqual({ id: "model", how: "model", plan: expect.objectContaining({ me: ["spiritual"], kind: ["values"], predictor: "list" }) })
    expect(r.problems).toEqual([])
    expect(call).toHaveBeenCalledWith(expect.objectContaining({ system: PLAN_SYSTEM, user: "do I value rest?" }))
  })

  it("drops a plan with problems and says why", async () => {
    const r = await compileByModel("do I value rest?", callWith({ plan: "me=work predictor=list" }))
    expect(r.compiled).toBeNull()
    expect(r.said).toBe("me=work predictor=list")
    expect(r.problems).toEqual([{ token: "work", why: "unknown Me" }])
  })

  it("takes 'none' and junk as no plan", async () => {
    expect((await compileByModel("q", callWith({ plan: "none" }))).compiled).toBeNull()
    expect((await compileByModel("q", callWith(null))).compiled).toBeNull()
    expect((await compileByModel("q", callWith({ plan: 4 }))).compiled).toBeNull()
  })

  it("never throws when the call fails", async () => {
    const call = vi.fn(async () => {
      throw new Error("offline")
    }) as unknown as ModelCall
    expect(await compileByModel("q", call)).toEqual({ compiled: null, problems: [{ token: "model", why: "offline" }] })
  })
})
