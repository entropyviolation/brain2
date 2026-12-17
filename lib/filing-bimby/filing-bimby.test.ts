/**
 * The Filing BIMBY on a made-up afternoon in the shape of a real one (the real lines live only in
 * `data/private/`). Example people are Carl (a close name in tests) and Ada; places are made up. Each `it` is one ground rule: fan-out, real answers, links across lines,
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
import { useCommandsStore } from "@/lib/commands-bimby/store"
import { clearThread } from "./thread"
import type { FilingContext, ThreadEntry } from "./types"
import { clausesOf, destretch, mendWords } from "./words"

const at = (h: number, m: number) => new Date(2026, 11, 4, h, m)

function ctx(now: Date, thread: ThreadEntry[] = [], more: Partial<FilingContext> = {}): FilingContext {
  return { now, people: ["Carl", "Ada"], items: [{ title: "Garden" }, { title: "Brain2" }, { title: "Mac mini home server" }], habits: [{ id: "h-g", name: "Practice guitar" }], thread, model: "off", ...more }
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
    expect(destretch("i musttttt finish")).toBe("i must finish")
    expect(clausesOf("Got up a while ago (Enjoying the new app) carl brought me 1 tylenol and i must finish my garden stuff but also he cant log in so im gonna fix that")).toEqual([
      "Got up a while ago",
      "Enjoying the new app",
      "carl brought me 1 tylenol and i must finish my garden stuff",
      "he cant log in",
      "im gonna fix that",
    ])
  })

  it("mends a typo only toward a name or a filed word, never a real word", () => {
    expect(mendWords("go browsing for gifts and giftz", ["gifts"]).text).toBe("go browsing for gifts and gifts")
    expect(mendWords("dinner with caarl", ["Carl"]).text).toBe("dinner with caarl") // under five letters: left alone
    expect(mendWords("need a new card, went to the black store", ["Carl", "want", "flights"]).text).toBe("need a new card, went to the black store")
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
    const [r] = day([[9, 30, "Got up a while ago (Enjoying the new bim ios screen) carl brought me 1 tylenol and i musttt finish my garden stuff today but also he cant log into his email account so im gonna fix that first"]])
    expect(r!.reply.join(" ")).toBe("Morning. Garden is the day's must. Carl's login is first, as a quick fix. Want a Garden block after it?")
    const t = titles(r!)
    expect(t).toMatch(/Wake: about 8:30 AM–9:00 AM \(inferred\)/)
    expect(t).toMatch(/Substance: Tylenol, 1 tablet, dose unknown, given by Carl/)
    expect(t).toMatch(/To-do: Finish Garden stuff, today \(priority\)/)
    expect(t).toMatch(/To-do: Fix Carl's email login, today \(priority\)/)
    expect(t).toMatch(/Brain2, BIM iOS screen: note "Enjoying it"/)
    expect(t).not.toMatch(/\$|money|earned/i)
  })

  it("a To do line with commas, \"and\" and a run-on is one to-do each, with \"them\" read back", () => {
    expect(splitTodoList("Print carl birthday cards and wrap them, order a menorah and other party stuff, book a hotel, plan holiday meals reach out to everyone")).toEqual([
      "Print carl birthday cards",
      "wrap them",
      "order a menorah",
      "order other party stuff",
      "book a hotel",
      "plan holiday meals",
      "reach out to everyone",
    ])
    const [r] = day([[15, 22, "To do: Print carl birthday cards and wrap them, order a menorah and other party stuff, book a hotel, plan holiday meals reach out to everyone"]])
    const todos = r!.filings.filter((f) => f.file?.as === "todo").map((f) => f.file!.title)
    expect(todos).toEqual(["Print Carl's birthday cards", "Wrap the birthday cards", "Order a menorah", "Pick up a menorah locally", "Order other party stuff", "Book a hotel", "Plan holiday meals", "Reach out to everyone"])
    expect(r!.choices.map((c) => c.label)).toEqual(expect.arrayContaining(["Holiday plans", "Texting people back"]))
  })

  it("the long dump is about ten filings, and the question in it is answered honestly", () => {
    const [, r] = day([
      [10, 5, "need a new charger asap, will grab one today"],
      [16, 2, "Is it only logging right now since the ollama server is off? Carl was in the corner market a while, we are back in the car now, we went to the post office and then pine street dispensary prior. Got this new cbd thing to try, a friend told me about it. Love my outfit today, the green dress, midlength, the one i got in ohio on a road trip (2023). I kinda want to run the ollama server always on, and brain2 should have models improve the routing code so it works better offline"],
    ], { model: "down" })
    expect(r!.reply[0]).toBe("Yes. The model server is offline, so lines fell back to quick filing. When it's back, I'll go back over today's lines.")
    expect(r!.filings.length).toBeGreaterThanOrEqual(10)
    const t = titles(r!)
    expect(t.indexOf("Pine Street Dispensary")).toBeLessThan(t.indexOf("Post Office"))
    expect(t.indexOf("Post Office")).toBeLessThan(t.indexOf("Corner Market"))
    expect(t).toMatch(/Wearing: the green midi dress/)
    expect(t).toMatch(/CBD product \(Pine Street Dispensary\)/)
    expect(r!.reply.join(" ")).toMatch(/Is the CBD thing the charger\? Mark it got\?/)
    expect(t).toMatch(/Mac mini home server: joins it/)
    expect(t).not.toMatch(/Brain2 idea: Always-on Ollama server/)
  })

  it("a bare “also” before a verb starts the next to-do, and the line is the Filing BIMBY's", () => {
    const line = "need to make the mockups for the shop and submit also submit cds"
    const r = readFiling(line, ctx(at(14, 0)))
    expect(r.filings.filter((f) => f.lane === "lists").map((f) => f.title)).toEqual(["To-do: Make the mockups for the shop and submit", "To-do: Submit cds"])
    expect(claims(line, r)).toBe(true)
    // Cut at "and also" into two clauses: the second, a bare step, is a to-do too, on the same day.
    const today = readFiling("need to make the mockups today and also submit cds", ctx(at(14, 0)))
    expect(today.filings.filter((f) => f.lane === "lists").map((f) => f.title)).toEqual(["To-do: Make the mockups, today", "To-do: Submit cds, today"])
    // "also" before a word that is not a step stays in the title.
    expect(titles(readFiling("need to call the bank also the printer", ctx(at(14, 0))))).toMatch(/To-do: Call the bank also the printer/)
  })

  it("a name takes 's only before a thing it owns, never before a small word or after a verb that names who", () => {
    const todo = (line: string) => readFiling(line, ctx(at(14, 0))).filings.filter((f) => f.lane === "lists").map((f) => f.title)
    expect(todo("need to call carl also the printer")).toEqual(["To-do: Call Carl also the printer"])
    expect(todo("need to print carl birthday cards")).toEqual(["To-do: Print Carl's birthday cards"])
    expect(todo("need to fix carl laptop")).toEqual(["To-do: Fix Carl's laptop"])
    expect(todo("need to call carl about the trip")).toEqual(["To-do: Call Carl about the trip"])
    expect(todo("need to text carl back")).toEqual(["To-do: Text Carl back"])
    expect(todo("need to call carl tomorrow")[0]).not.toMatch(/Carl's/)
    expect(todo("need to call carl later")).toEqual(["To-do: Call Carl later"])
    expect(todo("need to pick up carl from work")).toEqual(["To-do: Pick up Carl from work"])
    expect(todo("need to send carl the photos")).toEqual(["To-do: Send Carl the photos"])
    expect(todo("need to buy ada flowers")).toEqual(["To-do: Buy Ada flowers"])
    expect(todo("need to wish carl happy birthday")).toEqual(["To-do: Wish Carl happy birthday"])
  })

  it("a to-do can start with a people verb, but chat to BIM is not a to-do", () => {
    const todo = (line: string) => readFiling(line, ctx(at(14, 0))).filings.filter((f) => f.lane === "lists").map((f) => f.title)
    expect(todo("need to ask carl if he wants dinner")).toEqual(["To-do: Ask Carl if he wants dinner"])
    expect(todo("remind carl about the dentist")).toEqual(["To-do: Remind Carl about the dentist"])
    expect(todo("meet ada at 3")).toEqual(["To-do: Meet Ada at 3"])
    for (const chat of ["thank you so much", "see you tomorrow", "tell me about my day", "help me plan the week", "give me a sec"]) expect(todo(chat)).toEqual([])
  })
})

describe("real answers", () => {
  it("a how-question gets three steps and a roadmap offer, not a log", () => {
    const [r] = day([[16, 4, "how can i make it ready so other people can use it, not just me"]])
    expect(r!.answered).toBe(true)
    expect(r!.reply[0]).toMatch(/^Three steps to make Brain2 usable by anyone:\n1\) Onboarding/)
    expect(r!.choices[0]!.label).toBe("Save as roadmap")
  })

  it("a bug is said back with its likely cause", () => {
    const [r] = day([[18, 34, "bim chat spellcheck and click sound are not working again while the mac is off"]])
    expect(r!.reply[0]).toMatch(/^Logged as a bug\. If spellcheck and the click sound go through the Mac, that's why/)
    expect(titles(r!)).toMatch(/linked to "Mac mini home server"/)
  })
})

describe("links across lines", () => {
  const lines: [number, number, string][] = [
    [13, 44, "About to practice piano first"],
    [13, 45, "need a new charger asap, will grab one today"],
    [15, 22, "To do: order a menorah, book flights, plan christmas gifts"],
    [15, 47, "Summer trip: somewhere cold"],
    [16, 2, "we went to the mall. Got this new magsafe thing to try"],
    [16, 52, "Go browsing for christmas giftz"],
    [18, 32, "Go shopping for hanukah dinner with ada fam monday"],
  ]
  const r = day(lines)

  it("fills the blank after an activity with one tap", () => {
    expect(titles(r[2]!)).toMatch(/Blank 1:44 PM–3:22 PM: piano practice until about 2:29 PM/)
  })
  it("flights → the trip", () => {
    expect(r[3]!.reply.join(" ")).toBe("Started a summer trip idea: somewhere cold. It's linked to 'Book flights'. Got dates or a budget?")
  })
  it("an errand → the thing got later, one tap to close", () => {
    expect(r[4]!.reply.join(" ")).toMatch(/Is the Magsafe thing the charger\? Mark it got\?/)
    expect(r[4]!.filings.find((f) => f.file?.as === "close")!.file!.title).toBe("Get a new charger")
  })
  it("browsing → Christmas gifts, typo mended without a word", () => {
    expect(r[5]!.reply.join(" ")).toBe("Added under Christmas gifts. Today, or this weekend?")
    expect(r[5]!.mended).toEqual([["giftz", "gifts"]])
    expect(r[5]!.reply.join(" ")).not.toMatch(/giftz|typo|spelling/i)
  })
  it("Hanukkah dinner on Monday, and the menorah joins its list", () => {
    expect(r[6]!.reply.join(" ")).toBe("Monday Dec 7: Hanukkah dinner with Ada's family. Shopping goes on Monday before it. Want a list?")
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
  it("a to-do due before an event, or a question about one: the Before BIMBY's", () => {
    for (const t of [
      "need to shower asap probs before Carl wakes up",
      "need to clean the house before Marilyn gets home",
      "what I need to do before Ada gets back: clean the house, shower (45 minutes)",
      "what do i have to do before Carl gets home",
    ]) {
      expect(claims(t, readFiling(t, ctx(at(12, 0))), at(12, 0)), t).toBe(false)
    }
  })

  it("still takes a many-part line that only mentions an event", () => {
    for (const t of ["To do: order a menorah, book flights, clean house before Carl gets back", "Woke up at 9, need to clean house before Carl gets back"]) {
      expect(claims(t, readFiling(t, ctx(at(12, 0))), at(12, 0)), t).toBe(true)
    }
  })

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
    store.addTask(createPerson("Carl Jung", people))
    store.addTask({ ...createListItem("Garden", ["l-proj"]) } as never)
  })

  it("files nothing until accept; accepting writes the to-do with its link", async () => {
    const line = await sendToBim("carl handed me 1 tylenol and i musttt finish my garden stuff today", at(13, 42), { llm: false })
    expect(line.route).toMatch(/^FILING · /)
    expect(line.text).toMatch(/^Garden is the day's must\./)
    const before = useTaskStore.getState().tasks.length
    const plan = useReportStore.getState().plans[line.reportId!]!
    expect(useTaskStore.getState().tasks.length).toBe(before)
    const todo = plan.effects.find((e) => e.kind === "file" && e.title.includes("To-do: Finish Garden stuff"))!
    expect(applyEffect(todo, at(13, 43)).ok).toBe(true)
    const made = useTaskStore.getState().tasks.find((t) => itemTitle(t) === "Finish Garden stuff")!
    const garden = useTaskStore.getState().tasks.find((t) => itemTitle(t) === "Garden")!
    expect(made.links?.some((l) => l.targetId === garden.id)).toBe(true)
  })

  it("a later line closes an earlier errand with one tap", async () => {
    await sendToBim("need a new charger asap, will grab one today", at(13, 45), { llm: false })
    const later = await sendToBim("went to the mall. Got this new magsafe thing to try", at(16, 2), { llm: false })
    expect(later.choices?.[0]?.text).toBe("done: Get a new charger")
    const done = await sendToBim("done: Get a new charger", at(16, 3), { llm: false })
    expect(done.text).toMatch(/^Done: Get a new charger\./)
    expect(useTaskStore.getState().tasks.find((t) => itemTitle(t) === "Get a new charger")?.completed).toBe(true)
  })

  it("says the day card at night, ending on the day's must", async () => {
    await sendToBim("i musttt finish my garden stuff today", at(13, 42), { llm: false })
    const card = await sendToBim("day card", at(22, 0), { llm: false })
    expect(card.text).toMatch(/Garden was the day's must \(1:42 PM\)\. Is it done\?/)
  })

  it("a later check-in is the Filing BIMBY's, not a saved command, and answers from today's lines", async () => {
    useCommandsStore.getState().save({ id: "run-moth-parade-merch-menu", name: "Run moth parade merch menu", command: "cd ~/merch && npm start", words: ["run", "moth", "parade", "merch", "menu"] }, at(9, 0))
    useTaskStore.getState().addTask({ ...createListItem("Moth Parade merch", ["l-proj"]) } as never)
    await sendToBim("gonna clean for 45ish min or however long listening to music then set up painting the pine static painting for b-sides cover. gotta respond to texts today", at(14, 24), { llm: false })
    const line = await sendToBim("Damn, I couldn't stop working on merch, so I haven't started painting yet. Still need to change and start painting. What else was I gonna do?", at(15, 22), { llm: false })
    expect(line.route).toMatch(/^FILING · /)
    expect(line.text).not.toMatch(/npm start/)
    expect(line.text).toMatch(/Still on for today: Respond to texts\./)
    expect(line.text).toMatch(/Painting moves to about 3:45 PM\./)
  })
})


describe("a known person here, said alone (2026-12-16 loop)", () => {
  const now = new Date(2026, 11, 5, 2, 31)
  it("claims an arrival and a time together, with a company filing", () => {
    for (const line of ["Carl just got home", "carl is home", "just cuddled carl for a bit and hung out, it was sweet"]) {
      const r = readFiling(line, ctx(now))
      expect(r.rich, line).toBe(true)
      expect(r.filings.some((f) => /^Company: Carl/.test(f.title)), line).toBe(true)
    }
  })
  it("leaves a past sighting and a stranger alone", () => {
    expect(readFiling("saw carl yesterday", ctx(now)).filings.some((f) => /^Company/.test(f.title))).toBe(false)
    expect(readFiling("the mailman just got here", ctx(now)).rich).toBe(false)
  })
})
