import { describe, expect, it } from "vitest"
import { isSetupStart, parseBeliefs, parseClockTimes, parseFocus, parseGoals, parseHabit, parseHome, parseListAnswer, parseName, parsePerson, readIntent, splitItems } from "./parse"
import { readTourAsk } from "./script"

describe("splitItems", () => {
  it("splits on commas, lines, bullets and numbers, and keeps 'and' inside a thing", () => {
    expect(splitItems("make bed, take meds, and read 10 pages")).toEqual(["make bed", "take meds", "read 10 pages"])
    expect(splitItems("- salt and pepper\n- eggs\n2. oat milk")).toEqual(["salt and pepper", "eggs", "oat milk"])
    expect(splitItems("read (fiction, poetry); walk")).toEqual(["read (fiction, poetry)", "walk"])
    expect(splitItems("  ,  ,")).toEqual([])
    expect(splitItems("1. health 2. creativity 3. family")).toEqual(["health", "creativity", "family"])
    expect(splitItems("1. salt and pepper 2. eggs")).toEqual(["salt and pepper", "eggs"])
    expect(splitItems("wake up at 7. drink water")).toEqual(["wake up at 7. drink water"])
  })
})

describe("parseBeliefs", () => {
  it("keeps a long numbered answer as one belief each, commas and periods included", () => {
    const said =
      '1. I believe that what you believe shapes "reality" and what is and will be (I believe in "projecting" thoughts into reality, or the primacy of mental phenomena, like at base level reality is mental and what we call physical is a subset of possible higher dimensions of conscious state configurations and beyond. so also that. i have a quantum mechanical basis for believing this. in this way, i believe reality is "torus" shaped. 2. i tend to display patterns that are labeled in our era with \'adhd\' and find the debilitating aspects of this very mitageted by associated medication (label may be less helpful) 3. i work best when i get up early'
    expect(parseBeliefs(said)).toEqual([
      'I believe that what you believe shapes "reality" and what is and will be (I believe in "projecting" thoughts into reality, or the primacy of mental phenomena, like at base level reality is mental and what we call physical is a subset of possible higher dimensions of conscious state configurations and beyond. so also that. i have a quantum mechanical basis for believing this. in this way, i believe reality is "torus" shaped',
      "i tend to display patterns that are labeled in our era with 'adhd' and find the debilitating aspects of this very mitageted by associated medication (label may be less helpful)",
      "i work best when i get up early",
    ])
  })
  it("still splits short phrases on commas, and one belief per line", () => {
    expect(parseBeliefs("small steps compound, I do my best work at night")).toEqual(["small steps compound", "I do my best work at night"])
    expect(parseBeliefs("1. small steps compound\n2. I do my best work at night")).toEqual(["small steps compound", "I do my best work at night"])
  })
})

describe("parseName", () => {
  it("reads a name from the usual ways of saying it", () => {
    expect(parseName("ada")).toBe("Ada")
    expect(parseName("my name is ada lovelace")).toBe("Ada Lovelace")
    expect(parseName("call me Al.")).toBe("Al")
    expect(parseName("I'm Marilyn")).toBe("Marilyn")
    expect(parseName("Ada, I'm a designer")).toBe("Ada")
  })
  it("refuses what is not a name", () => {
    expect(parseName("I'm a graphic designer who lives in LA")).toBeNull()
    expect(parseName("i'm tired")).toBeNull()
  })
})

describe("parseFocus", () => {
  it("reads numbers, words and 'all'", () => {
    expect(parseFocus("1 3")).toEqual(["habits", "goals"])
    expect(parseFocus("habits, goals and tracking my time")).toEqual(["habits", "goals", "tracking"])
    expect(parseFocus("all of it")).toHaveLength(10)
  })
  it("does not read 'workout' as work, or a count as a pick", () => {
    expect(parseFocus("workout more")).toEqual(["health"])
    expect(parseFocus("get things done at work")).toEqual(["todo", "projects"])
  })
})

describe("readIntent", () => {
  it("knows the short answers", () => {
    expect(readIntent("Add them")).toBe("yes")
    expect(readIntent("looks good!")).toBe("yes")
    expect(readIntent("nothing")).toBe("skip")
    expect(readIntent("pause setup")).toBe("pause")
    expect(readIntent("go back")).toBe("back")
    expect(readIntent("undo")).toBe("undo")
    expect(readIntent("read 10 pages")).toBeNull()
  })
})

describe("isSetupStart", () => {
  it("starts on setup words only", () => {
    for (const s of ["setup", "set up brain2", "Start setup", "restart setup", "onboard me", "tutorial", "resume setup"]) expect(isSetupStart(s), s).toBe(true)
    for (const s of ["set up the tent", "setup is hard", "tutorial video for photoshop"]) expect(isSetupStart(s), s).toBe(false)
  })
})

describe("parseHabit", () => {
  it("reads a count to reach, and leaves a yes/no alone", () => {
    expect(parseHabit("read 10 pages")).toEqual({ name: "Read 10 pages", goal: 10, unit: "pages" })
    expect(parseHabit("gym 3x a week")).toEqual({ name: "Gym 3x", goal: 3, unit: "times" })
    expect(parseHabit("meditate 20 min daily")).toEqual({ name: "Meditate 20 min", goal: 20, unit: "minutes" })
    expect(parseHabit("drink 8 glasses of water")).toEqual({ name: "Drink 8 glasses of water", goal: 8, unit: "glasses" })
    expect(parseHabit("wake up at 7am")).toEqual({ name: "Wake up at 7am" })
    expect(parseHabit("make bed")).toEqual({ name: "Make bed" })
  })
})

describe("parseGoals", () => {
  it("reads sections and a goal's own horizon", () => {
    expect(parseGoals("this year: run a half marathon, launch my shop\nthis month: finish the portfolio\nlive in Tokyo someday", "year")).toEqual([
      { title: "Run a half marathon", horizon: "year" },
      { title: "Launch my shop", horizon: "year" },
      { title: "Finish the portfolio", horizon: "month" },
      { title: "Live in Tokyo", horizon: "life" },
    ])
  })
})

describe("one-line answers", () => {
  it("starts a new goal section at each label on the same line", () => {
    expect(parseGoals("this year: run a 10k, save $5000. this month: fix my sleep schedule", "year")).toEqual([
      { title: "Run a 10k", horizon: "year" },
      { title: "Save $5000", horizon: "year" },
      { title: "Fix my sleep schedule", horizon: "month" },
    ])
  })
  it("starts a new list at each name on the same line", () => {
    expect(parseListAnswer("Books to read: Dune, Circe. Groceries: eggs")).toEqual([
      { list: "Books to read", item: "Dune" },
      { list: "Books to read", item: "Circe" },
      { list: "Groceries", item: "Eggs" },
    ])
  })
})

describe("parseListAnswer", () => {
  it("puts each item on its named list, and unnamed lines on the last one", () => {
    expect(parseListAnswer("Books to read: Piranesi, Dune\nmy groceries: eggs\noat milk")).toEqual([
      { list: "Books to read", item: "Piranesi" },
      { list: "Books to read", item: "Dune" },
      { list: "Groceries", item: "Eggs" },
      { list: "Groceries", item: "Oat milk" },
    ])
    expect(parseListAnswer("a new couch")).toEqual([{ list: "Someday", item: "A new couch" }])
  })
})

describe("small readers", () => {
  it("reads home, people and clock times", () => {
    expect(parseHome("I'm a designer. I live in Silver Lake, Los Angeles with my partner")).toBe("Silver Lake, Los Angeles")
    expect(parsePerson("Marilyn - best friend")).toEqual({ name: "Marilyn", who: "best friend" })
    expect(parsePerson("Carl (partner)")).toEqual({ name: "Carl", who: "partner" })
    expect(parsePerson("mom")).toEqual({ name: "Mom" })
    expect(parseClockTimes("yes, 9am and 9:30pm")).toEqual(["09:00", "21:30"])
    expect(parseClockTimes("9 and 9:30pm")).toEqual(["09:00", "21:30"])
    expect(parseClockTimes("8am and 10pm")).toEqual(["08:00", "22:00"])
  })
})

describe("readTourAsk", () => {
  it("finds a page tour, a go, or the whole tour", () => {
    expect(readTourAsk("tour habits")?.tour?.page).toBe("habits")
    expect(readTourAsk("How do I use the to do page?")?.tour?.page).toBe("todo")
    expect(readTourAsk("take me to goals")).toMatchObject({ go: true, tour: { page: "goals" } })
    expect(readTourAsk("tour")).toMatchObject({ all: true })
  })
  it("leaves ordinary lines alone", () => {
    expect(readTourAsk("what's the plan?")).toBeNull()
    expect(readTourAsk("show me my habits")).toBeNull()
    expect(readTourAsk("go to the gym")).toBeNull()
    expect(readTourAsk("open the countdown")).toBeNull()
  })
})
