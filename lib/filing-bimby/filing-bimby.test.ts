/**
 * The Filing BIMBY on a paraphrased afternoon (the real lines live only in `data/private/`). Example people are
 * Carl (a close name in tests) and Ada. Each `it` is one ground rule: fan-out, real answers, links across lines,
 * the date check.
 */
import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { sendToBim, useBimChatStore } from "@/lib/ingest/bim-chat"
import { useTaskStore } from "@/lib/task-store"
import { useReportStore } from "@/lib/report-bimby/store"
import { applyEffect } from "@/lib/report-bimby/apply"
import { createListItem, itemTitle } from "@/lib/item-utils"
import { createPerson, ensurePeopleIKnowList } from "@/lib/people-i-know"
import { dayNamed, nextHoliday, whenSaid } from "./calendar"
import { readDialAsk } from "./dial"
import { readFiling, claims } from "./read"
import { splitTodoList } from "./lists"
import { clearThread } from "./thread"
import type { FilingContext, ThreadEntry } from "./types"
import { clausesOf, destretch, mendWords } from "./words"

const at = (h: number, m: number) => new Date(2026, 11, 4, h, m)

function ctx(now: Date, thread: ThreadEntry[] = [], more: Partial<FilingContext> = {}): FilingContext {
  return { now, people: ["Carl", "Ada"], items: [{ title: "Foxtide" }, { title: "Brain2" }, { title: "Mac mini home server" }], habits: [{ id: "h-g", name: "Practice guitar" }], thread, model: "off", ...more }
}

/** Runs lines in order, each seeing the ones before, like the chat. */
function day(lines: [number, number, string][], more: Partial<FilingContext> = {}) {
  const thread: ThreadEntry[] = []
  return lines.map(([h, m, text]) => {
    const r = readFiling(text, ctx(at(h, m), [...thread], more))
    thread.push({ at: at(h, m).toISOString(), text, filings: r.filings.map(({ lane, title, file, line }) => ({ lane, title, file, line })), people: ["Carl", "Ada"].filter((p) => new RegExp(p, "i").test(text)) })
    return r
  })
}

const titles = (r: ReturnType<typeof readFiling>) => r.filings.map((f) => f.title).join("\n")

describe("words", () => {
  it("reads stretched words and cuts clauses", () => {
    expect(destretch("i mustttttt finish")).toBe("i must finish")
    expect(clausesOf("Woke up a bit ago (Enjoying the new app) carl gave me 1 tylenol and i must finish my foxtide stuff but also he cant log in so im gonna fix that")).toEqual([
      "Enjoying the new app",
      "Woke up a bit ago carl gave me 1 tylenol and i must finish my foxtide stuff",
      "he cant log in",
      "im gonna fix that",
    ])
  })

  it("mends a typo only toward a name or a filed word, never a real word", () => {
    expect(mendWords("go thrifting for gifts and giftd", ["gifts"]).text).toBe("go thrifting for gifts and gifts")
    expect(mendWords("dinner with caarl", ["Carl"]).text).toBe("dinner with caarl") // under five letters: left alone
    expect(mendWords("need a new cart, went to the black store", ["Carl", "want", "Blank", "flights"]).text).toBe("need a new cart, went to the black store")
    expect(mendWords("dinner with Adaline's fam", ["Adeline"]).fixed).toEqual([["Adaline", "Adeline"]])
  })
})

describe("calendar", () => {
  it("knows Hanukkah 2026 starts at sundown on Dec 4", () => {
    const h = nextHoliday("Hanukkah", at(15, 22))!
    expect(whenSaid(h)).toBe("starts tonight (Dec 4)")
    expect(dayNamed("dinner with ada monday", at(18, 32))!.day.getDate()).toBe(7)
  })
})

describe("fan-out: one line, every lane", () => {
  it("a waking line is a wake time, a medicine, a must and a fix — never money", () => {
    const [r] = day([[13, 42, "Woke up a bit ago (Enjoying this new bim ios interface) carl gave me 1 tylenol and i mustttttt finish my foxtide stuff today but also he cant log into his brain2 account so im gonna fix that real quick"]])
    expect(r!.reply.join(" ")).toBe("Morning. Foxtide is the day's must. Carl's login is first, as a quick fix. Want a Foxtide block after it?")
    const t = titles(r!)
    expect(t).toMatch(/Wake: about 1:15 PM–1:30 PM \(inferred\)/)
    expect(t).toMatch(/Substance: Tylenol, 1 tablet, dose unknown, given by Carl/)
    expect(t).toMatch(/To-do: Finish Foxtide stuff, today \(priority\)/)
    expect(t).toMatch(/To-do: Fix Carl's Brain2 login, today \(priority\)/)
    expect(t).toMatch(/Brain2, BIM iOS screen: note "Enjoying it"/)
    expect(t).not.toMatch(/\$|money|earned/i)
  })

  it("a To do line with commas, \"and\" and a run-on is one to-do each, with \"them\" read back", () => {
    expect(splitTodoList("Cut out carl oracle cards and make a little case for them, order a menorah and other amazon stuff, book flights, figure out christmas gifts reach out to everyone")).toEqual([
      "Cut out carl oracle cards",
      "make a little case for them",
      "order a menorah",
      "order other amazon stuff",
      "book flights",
      "figure out christmas gifts",
      "reach out to everyone",
    ])
    const [r] = day([[15, 22, "To do: Cut out carl oracle cards and make a little case for them, order a menorah and other amazon stuff, book flights, figure out christmas gifts reach out to everyone"]])
    const todos = r!.filings.filter((f) => f.file?.as === "todo").map((f) => f.file!.title)
    expect(todos).toEqual(["Cut out Carl's oracle cards", "Make a little case for the oracle cards", "Order a menorah", "Pick up a menorah locally", "Order other Amazon stuff", "Book flights", "Figure out Christmas gifts", "Reach out to everyone"])
    expect(r!.choices.map((c) => c.label)).toEqual(expect.arrayContaining(["Holiday plans", "Texting people back"]))
  })

  it("the long dump is about ten filings, and the question in it is answered honestly", () => {
    const [, r] = day([
      [13, 45, "need a new cart really bad like gonna get one today"],
      [16, 2, "Does everything just get logged rn because the ollama server isnt running? Lol I forgot. Carl was in grocery outlet taking forever but just got back to the car and we went to staples and then golden state greens prior. Got this new thcv thing to try after hearing some guys asking about it in line. I like my outfit today, a flattering black dress with a cut i like midlength, the one i got in arkansas when i almost missed my flight and went with nothing (2024) thinking about how i kinda want to just host the ollama server being on all the time, anddd brain2 should work towards having llm actually improve and refine code and auto detection pipelines so it keeps working better even when theyre not on"],
    ], { model: "down" })
    expect(r!.reply[0]).toBe("Yes. The model server is offline, so lines fell back to quick filing. When it's back, I'll go back over today's lines.")
    expect(r!.filings.length).toBeGreaterThanOrEqual(10)
    const t = titles(r!)
    expect(t.indexOf("Golden State Greens")).toBeLessThan(t.indexOf("Staples"))
    expect(t.indexOf("Staples")).toBeLessThan(t.indexOf("Grocery Outlet"))
    expect(t).toMatch(/Wearing: the black midi dress/)
    expect(t).toMatch(/Mac mini home server: joins it/)
    expect(t).not.toMatch(/Brain2 idea: Always-on Ollama server/)
  })
})

describe("real answers", () => {
  it("a how-question gets three steps and a roadmap offer, not a log", () => {
    const [r] = day([[16, 4, "how can i get it to a good enough base so anyone can use it not just me"]])
    expect(r!.answered).toBe(true)
    expect(r!.reply[0]).toMatch(/^Three steps to make Brain2 usable by anyone:\n1\) Onboarding/)
    expect(r!.choices[0]!.label).toBe("Save as roadmap")
  })

  it("a bug is said back with its likely cause", () => {
    const [r] = day([[18, 34, "Also in regards to bim chat spellcheck and click noise not going for whatever reason but computer is off"]])
    expect(r!.reply[0]).toMatch(/^Logged as a bug\. If spellcheck and the click sound go through the Mac, that's why/)
    expect(titles(r!)).toMatch(/linked to "Mac mini home server"/)
  })
})

describe("links across lines", () => {
  const lines: [number, number, string][] = [
    [13, 44, "Gonna prac guitar rn first"],
    [13, 45, "need a new cart really bad like gonna get one today"],
    [15, 22, "To do: order a menorah, book flights, figure out christmas gifts"],
    [15, 47, "Winter trip: somewhere warm"],
    [16, 2, "we went to golden state greens. Got this new thcv thing to try"],
    [16, 52, "Go thrifting for christmas giftd"],
    [18, 32, "Go shopping for hannuka dinner with carl fam monday"],
  ]
  const r = day(lines)

  it("fills the blank after an activity with one tap", () => {
    expect(titles(r[2]!)).toMatch(/Blank 1:44 PM–3:22 PM: guitar practice until about 2:29 PM/)
  })
  it("flights → winter trip", () => {
    expect(r[3]!.reply.join(" ")).toBe("Started a winter trip idea: somewhere warm. It's linked to 'Book flights'. Got dates or a budget?")
  })
  it("cart → THCV, one tap to close", () => {
    expect(r[4]!.reply.join(" ")).toMatch(/Is the THCV thing the cart\? Mark it got\?/)
    expect(r[4]!.filings.find((f) => f.file?.as === "close")!.file!.title).toBe("Get a new cart")
  })
  it("thrifting → Christmas gifts, typo mended without a word", () => {
    expect(r[5]!.reply.join(" ")).toBe("Added under Christmas gifts. Today, or this weekend?")
    expect(r[5]!.mended).toEqual([["giftd", "gifts"]])
    expect(r[5]!.reply.join(" ")).not.toMatch(/giftd|typo|spelling/i)
  })
  it("Hanukkah dinner on Monday, and the menorah joins its list", () => {
    expect(r[6]!.reply.join(" ")).toBe("Monday Dec 7: Hanukkah dinner with Carl's family. Shopping goes on Monday before it. Want a list?")
    expect(titles(r[6]!)).toMatch(/On it: Menorah/)
  })
})

describe("the date check", () => {
  it("an order for a holiday that starts tonight offers a local errand", () => {
    const [r] = day([[15, 22, "To do: order a menorah, book flights"]])
    expect(r!.reply.join(" ")).toBe("Split it into 2 to-dos. Hanukkah starts tonight (Dec 4), so an Amazon menorah won't come in time. Want to pick one up locally instead?")
  })
  it("the same order a week early is fine", () => {
    const r = readFiling("To do: order a menorah, book flights", ctx(new Date(2026, 10, 20, 12)))
    expect(r.reply.join(" ")).toBe("Split it into 2 to-dos.")
  })
})

describe("what it leaves alone", () => {
  it("typed commands, links and plain chat", () => {
    for (const t of ["log: went outside", "todo today: call Ada", "https://example.com/x", "hi", "ok thanks"]) {
      expect(claims(t, readFiling(t, ctx(at(12, 0)))), t).toBe(false)
    }
  })
})

describe("the dial", () => {
  it("is set by words", () => {
    expect(readDialAsk("talk dial log", "balanced")).toBe("log")
    expect(readDialAsk("more chat", "balanced")).toBe("chat")
    expect(readDialAsk("less chat", "balanced")).toBe("log")
    expect(readDialAsk("what is the log", "balanced")).toBeNull()
  })
})

describe("through BIM chat", () => {
  beforeEach(() => {
    resetAllStores()
    clearThread()
    useBimChatStore.setState({ lines: [], busy: false, queued: 0 })
    const people = ensurePeopleIKnowList()
    const store = useTaskStore.getState()
    store.addList({ id: "l-proj", name: "Projects", color: "#000", createdAt: new Date() } as never)
    store.addTask(createPerson("Carl Jung", people.id))
    store.addTask({ ...createListItem("Foxtide", ["l-proj"]) } as never)
  })

  it("files nothing until accept; accepting writes the to-do with its link", async () => {
    const line = await sendToBim("carl gave me 1 tylenol and i mustttttt finish my foxtide stuff today", at(13, 42), { llm: false })
    expect(line.route).toMatch(/^FILING · /)
    expect(line.text).toMatch(/^Foxtide is the day's must\./)
    const before = useTaskStore.getState().tasks.length
    const plan = useReportStore.getState().plans[line.reportId!]!
    expect(useTaskStore.getState().tasks.length).toBe(before)
    const todo = plan.effects.find((e) => e.kind === "file" && e.title.includes("To-do: Finish Foxtide stuff"))!
    expect(applyEffect(todo, at(13, 43)).ok).toBe(true)
    const made = useTaskStore.getState().tasks.find((t) => itemTitle(t) === "Finish Foxtide stuff")!
    const foxtide = useTaskStore.getState().tasks.find((t) => itemTitle(t) === "Foxtide")!
    expect(made.links?.some((l) => l.targetId === foxtide.id)).toBe(true)
  })

  it("a later line closes an earlier errand with one tap", async () => {
    await sendToBim("need a new cart really bad like gonna get one today", at(13, 45), { llm: false })
    const later = await sendToBim("went to golden state greens. Got this new thcv thing to try", at(16, 2), { llm: false })
    expect(later.choices?.[0]?.text).toBe("done: Get a new cart")
    const done = await sendToBim("done: Get a new cart", at(16, 3), { llm: false })
    expect(done.text).toMatch(/^Done: Get a new cart\./)
    expect(useTaskStore.getState().tasks.find((t) => itemTitle(t) === "Get a new cart")?.completed).toBe(true)
  })

  it("says the day card at night, ending on the day's must", async () => {
    await sendToBim("i mustttttt finish my foxtide stuff today", at(13, 42), { llm: false })
    const card = await sendToBim("day card", at(22, 0), { llm: false })
    expect(card.text).toMatch(/Foxtide was the day's must \(1:42 PM\)\. Is it done\?/)
  })
})
