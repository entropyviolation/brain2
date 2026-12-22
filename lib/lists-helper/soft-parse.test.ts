import { beforeEach, describe, expect, it } from "vitest"
import type { ModelCall } from "@/lib/bim-flow/ollama"
import { formToIntent, inLine } from "./form-call"
import { probeWorld, PROBE_NOW } from "./probe-world"
import { newSession, step, type Reply } from "./session"
import { closestByWords, closestTools, softParse, SOFT_TOOLS, type SoftRead } from "./soft-parse"
import { taughtForm, teach, unteach } from "./taught"
import type { Port, ToolName } from "./types"

const ctx = (listId?: string) => ({ listId, now: PROBE_NOW })
/** A model that answers the pick, then the form. */
const says = (tool: string, form: unknown, sure = true) => {
  const asked: string[] = []
  const call: ModelCall = async (req) => {
    asked.push(req.user)
    return "tool" in (req.schema.properties as object) && "sure" in (req.schema.properties as object) ? { tool, sure } : form
  }
  return { asked, deps: { model: { call, ladder: ["test"] } } }
}
const world = () => structuredClone(probeWorld)
function fakePort() {
  const w = world()
  const added: string[] = []
  const no = () => { throw new Error("not in this test") }
  const port: Port = {
    world: () => w, now: () => PROBE_NOW, commit: no, commitMany: () => 0, replaceTasks: no,
    addItem: (t) => { w.tasks.push(t); added.push(t.title ?? "") },
    addList: no, updateList: no, removeList: no, addListLink: no, removeListLink: no, addFolder: no, removeFolder: no, fileList: no,
    addType: no, removeType: no, removeItem: (id) => { w.tasks = w.tasks.filter((t) => t.id !== id) }, untombstone: () => {}, isDismissed: () => false, dismiss: () => {},
  }
  return { port, added }
}
const texts = (replies: Reply[]) => replies.map((r) => ("text" in r ? r.text : r.kind)).join(" | ")
const choices = (replies: Reply[]) => replies.flatMap((r) => ("choices" in r ? r.choices ?? [] : []))

describe("form to call: every value comes from the words or the vault", () => {
  it("finds words in order, case, articles and a plural aside", () => {
    expect(inLine("jane austen", "find books by Jane Austen")).toBe(true)
    expect(inLine("Austen Jane", "find books by Jane Austen")).toBe(false)
    expect(inLine("Emma", "add Dilemmas")).toBe(false)
  })

  it("refuses a title, attribute or list the line never said", () => {
    const bad = (tool: ToolName, form: unknown, line: string, listId?: string) => formToIntent(probeWorld, tool, form, line, ctx(listId)).kind
    expect(bad("add-items", { list: "Books", titles: ["Emma", "Persuasion"] }, "add Emma to Books")).toBe("error")
    expect(bad("add-items", { titles: ["Walden"], attributes: "author: Jane Austen" }, "add Walden with author Henry David Thoreau to Books")).toBe("error")
    expect(bad("retype-items", { to: "book", list: "Wishlist" }, "make everything a book")).toBe("error")
  })

  it("leaves out an attribute the line never named, and says so", () => {
    expect(formToIntent(probeWorld, "add-items", { titles: ["Walden"], attributes: "author: Henry David Thoreau" }, "add Walden by Henry David Thoreau to Books", ctx())).toMatchObject({
      kind: "tool", call: { titles: ["Walden"], attributes: {} }, notes: ["author: Henry David Thoreau"],
    })
  })

  it("uses the list the line names, not the one that is open", () => {
    expect(formToIntent(probeWorld, "add-items", { list: "", titles: ["Middlemarch"] }, "add Middlemarch to Books", ctx("groceries"))).toMatchObject({ kind: "tool", call: { listId: "books" } })
    expect(formToIntent(probeWorld, "add-items", { list: "this list", titles: ["Emma"] }, "stick Emma on this list", ctx("films"))).toMatchObject({ call: { listId: "films" } })
    expect(formToIntent(probeWorld, "add-items", { titles: ["Emma"] }, "stick Emma on", ctx())).toMatchObject({ kind: "error" })
  })

  it("never retypes everything, and offers a new type instead of making one unasked", () => {
    expect(formToIntent(probeWorld, "retype-items", { to: "book" }, "it is all a book", ctx()).kind).toBe("error")
    const ask = formToIntent(probeWorld, "retype-items", { to: "Recipe", list: "Groceries" }, "Groceries things are Recipe", ctx())
    expect(ask).toMatchObject({ kind: "error" })
    expect(ask.kind === "error" && ask.suggest?.at(-1)?.text).toBe('apply new item type "Recipe" to all items in list "groceries"')
    expect(formToIntent(probeWorld, "retype-items", { to: "Wish", from: "Wishlist" }, "turn every item on Wishlist into a new type called Wish", ctx())).toMatchObject({ call: { newTypeName: "Wish", listId: "wish" } })
  })

  it("asks for an attribute's kind unless the person said one", () => {
    expect(formToIntent(probeWorld, "list-setup", { attribute: "Shelf", "attribute type": "text" }, "give this list a thing named Shelf", ctx("books")).kind).toBe("error")
    expect(formToIntent(probeWorld, "list-setup", { attribute: "Shelf", "attribute type": "number" }, "give this list a text field named Shelf", ctx("books"))).toMatchObject({ call: { ops: [{ op: "attribute", name: "Shelf", type: "string" }] } })
  })

  it("drops a list copied onto itself", () => {
    expect(formToIntent(probeWorld, "list-link", { from: "Groceries", list: "", when: "both" }, "pop soap and candles on Groceries", ctx()).kind).toBe("none")
  })

  it("drops an id lookup when no id was asked for", () => {
    expect(formToIntent(probeWorld, "lookup-id", { kind: "list", name: "Books" }, "show me Books", ctx()).kind).toBe("none")
  })
})

describe("soft parse", () => {
  it("reads a missed line in two calls", async () => {
    const m = says("add-items", { list: "Wishlist", titles: ["pen"] })
    const soft = await softParse(probeWorld, "put a new pen on the Wishlist", ctx(), m.deps)
    expect(m.asked).toHaveLength(2)
    expect(soft.read).toMatchObject({ tool: "add-items", via: "model", intent: { kind: "tool", call: { listId: "wish", titles: ["pen"] } } })
  })

  it("falls back to the closest guess with no model, a failing one, none, or a tool off the list", async () => {
    const down: ModelCall = async () => { throw new Error("down") }
    const line = "any doubles of duplicate items"
    for (const deps of [{ model: null }, { model: { call: down, ladder: ["test"] } }, says("none", {}).deps, says("merge-items", {}).deps]) {
      const soft = await softParse(probeWorld, line, ctx(), deps)
      expect(soft.read).toBeUndefined()
      expect(soft.guesses).toContain("find-duplicates")
      expect(soft.trace.length).toBeGreaterThan(0)
    }
  })

  it("asks once more without a tool the check dropped", async () => {
    const offered: string[][] = []
    const call: ModelCall = async (req) => {
      const props = req.schema.properties as Record<string, { enum?: string[] }>
      if (!props.sure) return props.titles ? { list: "Wishlist", titles: ["pen"] } : { kind: "hide button", label: "Hide built" }
      offered.push(props.tool!.enum!)
      return { tool: offered.length === 1 ? "merge-lists" : "add-items", sure: offered.length > 1 }
    }
    const soft = await softParse(probeWorld, "stick a new pen onto Wishlist", ctx(), { model: { call, ladder: ["test"] } })
    // No word for a button or an id, so those two are never offered; the dropped pick is not offered again.
    expect(offered[0]).not.toContain("view-feature")
    expect(offered[0]).not.toContain("lookup-id")
    expect(offered[0]).toContain("merge-lists")
    expect(offered[1]).not.toContain("merge-lists")
    expect(soft.read).toMatchObject({ tool: "add-items", intent: { kind: "tool", call: { listId: "wish" } } })
  })

  it("never sends a paste to the model", async () => {
    const m = says("add-items", { titles: ["x"] })
    await softParse(probeWorld, "word ".repeat(200), ctx(), m.deps)
    expect(m.asked).toHaveLength(0)
  })

  it("ranks by meaning when embeddings answer, by words when they do not", async () => {
    const asked: string[] = []
    const embed = async (q: string, t: string[]) => { asked.push(q); return t.map((_, i) => (SOFT_TOOLS[i] === "lasts" ? 1 : 0)) }
    expect((await closestTools("coffee", embed))[0]).toBe("lasts")
    expect(asked[0]).toBe("classification: coffee")
    expect(await closestTools("merge two lists", async () => null)).toEqual(closestByWords("merge two lists"))
    expect(closestByWords("zzz")).toEqual([])
  })
})

describe("a soft reading in the conversation", () => {
  const line = "put a new pen on the Wishlist"
  const read = async () => softParse(probeWorld, line, ctx(), says("add-items", { list: "Wishlist", titles: ["pen"] }).deps)

  it("shows what it read and writes only on yes, then says to keep the wording", async () => {
    const { port, added } = fakePort()
    expect(step(newSession(), line, port).read).toBe("none")
    const shown = step(newSession(), line, port, await read())
    expect(texts(shown.replies)).toContain('I read this as "Add items": list: "Wishlist"; titles: pen')
    expect(choices(shown.replies).map((c) => c.label)).toEqual(["Yes, do it", "Edit", "Cancel"])
    expect(choices(shown.replies)[1]).toMatchObject({ fill: true, text: line })
    expect(added).toEqual([])
    const yes = step(shown.session, "yes", port)
    expect(added).toEqual(["pen"])
    expect(yes.verdict).toMatchObject({ ok: true, line, tool: "add-items" })
    expect(yes.session.soft).toBeUndefined()
    expect(yes.session.undo).toHaveLength(1)
  })

  it("cancel writes nothing and forgets the wording", async () => {
    const { port, added } = fakePort()
    const no = step(step(newSession(), line, port, await read()).session, "cancel", port)
    expect(no.verdict).toMatchObject({ ok: false, line })
    expect(added).toEqual([])
  })

  it("a new request in between is no verdict on the old reading", async () => {
    const { port } = fakePort()
    const next = step(step(newSession(), line, port, await read()).session, "how many items are on Groceries", port)
    expect(next.verdict).toBeUndefined()
    expect(step(next.session, "that's right", port).verdict).toBeUndefined()
  })

  it("an answer can be kept with That's right", async () => {
    const { port } = fakePort()
    const soft = await softParse(probeWorld, "show me every book on Books", ctx(), says("find-items", { type: "book", list: "Books", text: "every" }).deps)
    const shown = step(newSession(), "show me every book on Books", port, soft)
    expect(texts(shown.replies)).toContain("matches")
    expect(step(shown.session, "that's right", port).verdict).toMatchObject({ ok: true, tool: "find-items" })
  })

  it("shows the model's steps in the Trace", async () => {
    const { port } = fakePort()
    const trace = step(newSession(), line, port, await read()).replies.find((r) => r.kind === "trace")
    expect(trace?.kind === "trace" && trace.lines.filter((l) => l.step === "model").map((l) => l.text).join("\n")).toMatch(/Asked which tool: test \d+ ms → add-items[\s\S]*"titles":\["pen"\][\s\S]*Check/)
  })

  it("a miss offers the closest tools first, and each fills the box", () => {
    const soft: SoftRead = { guesses: ["merge-lists", "add-items"], trace: [] }
    const out = step(newSession(), "blorp", fakePort().port, soft)
    expect(texts(out.replies)).toContain("Did you mean")
    expect(choices(out.replies).map((c) => [c.label, !!c.fill])).toEqual([["Merge lists", true], ["Add items", true], ["Help", false], ["Cancel", false]])
  })
})

describe("taught wordings", () => {
  beforeEach(() => {
    const kept = new Map<string, string>()
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) } })
  })

  it("reads the same words with no model, names resolved again, until forgotten", async () => {
    teach("Put a new pen on the Wishlist.", "add-items", { list: "Wishlist", titles: ["pen"] })
    const taught = taughtForm("put a new pen on  the wishlist")
    const soft = await softParse(probeWorld, "put a new pen on the wishlist", ctx(), { model: null, taught })
    expect(soft.read).toMatchObject({ via: "taught", intent: { kind: "tool", call: { listId: "wish" } } })
    unteach("put a new pen on the wishlist")
    expect(taughtForm("Put a new pen on the Wishlist")).toBeNull()
  })
})
