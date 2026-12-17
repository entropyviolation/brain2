import { describe, expect, it } from "vitest"
import { routeByCode, routeChat } from "./chat-router"
import { crewFor, escalate } from "./crew"
import { RESIDENT_MODEL } from "./ollama"
import type { ModelCall } from "./ollama"

/** A model that answers by name, recording who was asked. */
function models(byModel: Record<string, unknown>) {
  const asked: string[] = []
  const call: ModelCall = async ({ model }) => {
    asked.push(model!)
    const out = byModel[model!]
    if (out instanceof Error) throw out
    return out
  }
  return { call, asked }
}

const LADDER = ["small", "big"]

describe("routeByCode", () => {
  it("settles plain questions and build requests with no model", () => {
    expect(routeByCode("when did I last see Marilyn?")).toMatchObject({ intent: "ask", sure: true })
    expect(routeByCode("how many hours of computer work this week")).toMatchObject({ intent: "ask", sure: true })
    expect(routeByCode("make a new daily habit for being home")).toMatchObject({ intent: "build", sure: true })
    expect(routeByCode("what is the cmd for running stem sampler")).toMatchObject({ intent: "ask", sure: true })
  })

  it("asks a question about you with no question mark", () => {
    expect(routeByCode("who do i think about what i touch myself")).toMatchObject({ intent: "ask", sure: true })
    expect(routeByCode("did I take my meds")).toMatchObject({ intent: "ask", sure: true })
    expect(routeByCode("what did i eat yesterday")).toMatchObject({ intent: "ask", sure: true })
    expect(routeByCode("i did the dishes")).toBeNull()
    expect(routeByCode("what a day")).toBeNull()
    // Logged on 2026-12-03 with no "?": a word sat between "what" and "do i".
    expect(routeByCode("what time do i shower on average")).toMatchObject({ intent: "ask", sure: true })
    expect(routeByCode("when do i usually wake up")).toMatchObject({ intent: "ask", sure: true })
    expect(routeByCode("showered like usual")).toBeNull()
  })

  it("asks a request with no question mark (2026-12-04 review: each was logged)", () => {
    expect(routeByCode("What's the plan for the day")).toMatchObject({ intent: "ask", sure: true })
    expect(routeByCode("give me a rundown of all yesterday's tracking")).toMatchObject({ intent: "ask", sure: true })
    expect(routeByCode("list all my complete recipes")).toMatchObject({ intent: "ask", sure: true })
    expect(routeByCode("show me my week")).toMatchObject({ intent: "ask", sure: true })
    expect(routeByCode("pull up the brain2 card")).toMatchObject({ intent: "ask", sure: true })
    expect(routeByCode("showed Marilyn the demo")).toBeNull()
    expect(routeByCode("gave me a headache")).toBeNull()
  })

  it("only hints at a bare question mark, and leaves a log line alone", () => {
    expect(routeByCode("garlic confit tonight?")).toMatchObject({ intent: "ask", sure: false })
    expect(routeByCode("making garlic confit now")).toBeNull()
  })

  it("asks when a stray key follows the question mark, or a question about you has none", () => {
    expect(routeByCode("what does my sleep data say? a")).toMatchObject({ intent: "ask", sure: true })
    expect(routeByCode("did Ada Lovelace text me back?.")).toMatchObject({ intent: "ask", sure: true })
    expect(routeByCode("what does my step count say")).toMatchObject({ intent: "ask", sure: true })
    expect(routeByCode("how was my week")).toMatchObject({ intent: "ask", sure: true })
    expect(routeByCode("what do you think of jazz")).toBeNull()
    expect(routeByCode("what a day")).toBeNull()
  })
})

describe("routeChat", () => {
  it("never sends a statement to Ask, whatever the model says", async () => {
    const m = models({ small: { intent: "ask", second: "none", sure: "high", why: "money" } })
    const r = await routeChat("thus spent 80$ on snacks", m.call, LADDER)
    expect(r).toMatchObject({ intent: "log", answeredBy: "model" })
    const q = await routeChat("spent how much on snacks this week", m.call, LADDER)
    expect(q.intent).toBe("log")
    const real = await routeChat("back from the store, did I take my meds", models({ small: { intent: "ask", second: "none", sure: "high", why: "" } }).call, LADDER)
    expect(real.intent).toBe("ask")
  })

  it("never asks a model when code is sure", async () => {
    const m = models({})
    const r = await routeChat("when did I last shower?", m.call, LADDER)
    expect(r).toMatchObject({ intent: "ask", answeredBy: "code" })
    expect(m.asked).toEqual([])
  })

  it("keeps the small model's sure label", async () => {
    const m = models({ small: { intent: "log", second: "none", sure: "high", why: "cooking now" } })
    const r = await routeChat("making garlic confit now", m.call, LADDER)
    expect(r).toMatchObject({ intent: "log", sure: true, answeredBy: "model" })
    expect(r.second).toBeUndefined()
    expect(m.asked).toEqual(["small"])
  })

  it("climbs when the small model is unsure", async () => {
    const m = models({
      small: { intent: "chat", second: "none", sure: "low", why: "" },
      big: { intent: "log", second: "ask", sure: "high", why: "two things" },
    })
    const r = await routeChat("back from Alan's, did I take my meds", m.call, LADDER)
    expect(m.asked).toEqual(["small", "big"])
    expect(r).toMatchObject({ intent: "log", second: "ask", sure: true })
    expect(r.hops[0]!.why).toBe("unsure")
  })

  it("climbs when the small model fights a code hint", async () => {
    const m = models({
      small: { intent: "log", second: "none", sure: "high", why: "" },
      big: { intent: "ask", second: "none", sure: "high", why: "" },
    })
    const r = await routeChat("garlic confit tonight?", m.call, LADDER)
    expect(r.intent).toBe("ask")
    expect(r.hops[0]!.why).toBe("code saw ask")
  })

  it("falls back to code when every model fails", async () => {
    const m = models({ small: new Error("down"), big: new Error("down") })
    const r = await routeChat("garlic confit tonight?", m.call, LADDER)
    expect(r).toMatchObject({ intent: "ask", answeredBy: "code", sure: false })
  })
})

describe("crew", () => {
  it("keeps the resident on every schema job, and one installed model when the resident is missing", () => {
    const crew = crewFor(["qwen2.5:14b-instruct", RESIDENT_MODEL, "qwen3:30b-a3b"])!
    expect(crew.route).toEqual([RESIDENT_MODEL])
    expect(crew.extract).toEqual([RESIDENT_MODEL])
    expect(crew.check).toEqual([RESIDENT_MODEL])
    expect(crew.prose).toEqual([RESIDENT_MODEL])
    expect(crew.critic).toEqual([RESIDENT_MODEL])
    expect(crew.prose).not.toContain("qwen3:30b-a3b")
    expect(crew.main).toBe(RESIDENT_MODEL)
    expect(crew.route).not.toContain("qwen2.5:14b-instruct")
    const fallen = crewFor(["qwen2.5:14b-instruct"])!
    expect(fallen.route).toEqual(["qwen2.5:14b-instruct"])
    expect(fallen.main).toBe("qwen2.5:14b-instruct")
    expect(crewFor([])).toBeNull()
  })

  it("escalate keeps the last rung's answer even when unsure", async () => {
    const m = models({ small: { ok: false }, big: { ok: false } })
    const r = await escalate<{ ok: boolean }>(m.call, LADDER, { system: "", user: "", schema: {} }, (o) => (o.ok ? null : "no"))
    expect(r.out).toEqual({ ok: false })
    expect(r.hops.map((h) => h.model)).toEqual(["small", "big"])
  })
})

describe("no climb for log (2026-12-04 review)", () => {
  it("takes an unsure log from the first model", async () => {
    const asked: string[] = []
    const call: ModelCall = async (req) => {
      asked.push(req.model ?? "")
      return { intent: "log", second: "none", sure: "low", why: "x" }
    }
    const route = await routeChat("made some tea with honey", call, ["small", "big"])
    expect(route.intent).toBe("log")
    expect(asked).toEqual(["small"])
  })
})
