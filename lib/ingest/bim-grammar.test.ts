import { describe, expect, it } from "vitest"
import { activityName, habitNamedByStop, readDayStream, sinceDate } from "./bim-grammar"

const kinds = (line: string) => readDayStream(line)?.map((p) => `${p.kind}:${p.what}`) ?? null

describe("day-stream grammar", () => {
  it("reads a bare errand with an urgency cue as today's To Do, and leaves a plain one to the model", () => {
    expect(readDayStream("pay for the internet asap because it got cut off")).toEqual([{ kind: "todo", what: "pay for the internet — it got cut off", dayOffset: 0 }])
    expect(readDayStream("call ada tonight")).toEqual([{ kind: "todo", what: "call ada", dayOffset: 0 }])
    expect(readDayStream("CANCEL ALL STREAMING SERVICES SUBSCRIPTIONS!!!!!!!")).toEqual([{ kind: "todo", what: "cancel all streaming services subscriptions", dayOffset: 0 }])
    expect(readDayStream("renew my library card!!")).toEqual([{ kind: "todo", what: "renew my library card", dayOffset: 0 }])
    expect(readDayStream("paid the internet bill")).toBeNull()
    expect(readDayStream("pay day is friday")).toBeNull()
    expect(readDayStream("call carl about the couch")).toBeNull()
    expect(readDayStream("text from marilyn today")).toBeNull()
  })

  it("reads to dos, with tomorrow and without filler", () => {
    expect(kinds("need to book the train tickets")).toEqual(["todo:book the train tickets"])
    expect(kinds("Also really need to call the bank")).toEqual(["todo:call the bank"])
    expect(kinds("MUST MUST FINISH THE ZINE TODAY!")).toEqual(["todo:FINISH THE ZINE"])
    expect(readDayStream("have to go to the store tomorrow")).toEqual([{ kind: "todo", what: "go to the store", dayOffset: 1 }])
    expect(kinds("To do: plant the basil")).toEqual(["todo:plant the basil"])
    expect(kinds("Still have to do those posters")).toEqual(["todo:do those posters"])
  })

  it("reads a plan said as an order to yourself as a To Do (2026-12-01: both were only logged)", () => {
    expect(readDayStream("also figure out what i want from staples")).toEqual([{ kind: "todo", what: "figure out what i want from staples", dayOffset: null }])
    expect(readDayStream("plan holiday card with carl (another good amex expense)")).toEqual([
      { kind: "todo", what: "plan holiday card with carl (another good amex expense)", dayOffset: null },
    ])
    expect(readDayStream("plan is to sleep early")).toBeNull()
    expect(readDayStream("research shows coffee helps")).toBeNull()
  })

  it("reads wants, and buying after need to / gotta as a want", () => {
    expect(kinds("need more phone chargers")).toEqual(["want:phone chargers"])
    expect(kinds("iso camera charger")).toEqual(["want:camera charger"])
    expect(kinds("Iso: lamp shade")).toEqual(["want:lamp shade"])
    expect(kinds("gotta get boot repair glue")).toEqual(["want:boot repair glue"])
    expect(kinds("gotta get my bike")).toEqual(["todo:get my bike"])
    expect(kinds("i ordered a lamp")).toBeNull()
    expect(kinds("need more meds")).toEqual(["todo:refill meds"])
  })

  it("reads an intake only with a known pill or drink", () => {
    expect(readDayStream("took another pill btw (2)")).toEqual([{ kind: "intake", what: "another pill (2)", cls: "drug" }])
    expect(kinds("2nd energy drink of the day")).toEqual(["intake:2nd energy drink of the day"])
    expect(readDayStream("sipping mint yerba")?.[0]).toMatchObject({ kind: "intake", cls: "drink" })
    expect(kinds("took a nap")).toBeNull()
    expect(kinds("gonna have a red bull")).toBeNull()
  })

  it("reads activity starts and stops", () => {
    expect(kinds("starting dishes")).toEqual(["start:dishes"])
    expect(kinds("taking a shower rn")).toEqual(["start:shower"])
    expect(kinds("Just took a shower")).toEqual(["stop:shower"])
    expect(kinds("had a bath")).toEqual(["stop:bath"])
    expect(kinds("home from walk")).toEqual(["stop:walk"])
    expect(kinds("done with laundry")).toEqual(["stop:laundry"])
    expect(readDayStream("walking since 4:40")?.[0]).toMatchObject({ kind: "start", what: "walking", since: { h: 4, m: 40 } })
    expect(kinds("leaving house rn")).toBeNull()
    expect(kinds("startin now then")).toBeNull()
  })

  it("reads status lines with no start or now: prefix", () => {
    expect(kinds("Still cooking egg bites")).toEqual(["start:cooking egg bites"])
    expect(kinds("still feeling tired")).toBeNull()
    expect(kinds("working on brain2, specifically improving bim chat")).toEqual(["start:brain2", "rest:specifically improving bim chat"])
    expect(kinds("working on it")).toBeNull()
    expect(kinds("Changed into green shirt now going on a walk")).toEqual(["did:Changed into green shirt", "start:walk"])
    expect(kinds("Finally changed my outfit")).toEqual(["did:changed my outfit"])
    expect(kinds("Just got home from walking a few minutes ago")).toEqual(["stop:walking"])
    expect(kinds("About to leave for another walk")).toBeNull()
  })

  it("reads waking up as the end of sleep", () => {
    expect(readDayStream("Up")).toEqual([{ kind: "stop", what: "sleep", said: "woke up" }])
    expect(readDayStream("Woke in night")).toEqual([{ kind: "stop", what: "sleep", said: "woke in the night" }])
    expect(kinds("just woke up")).toEqual(["stop:sleep"])
    expect(kinds("gonna stay up")).toBeNull()
    expect(kinds("what's up")).toBeNull()
  })

  it("splits parts and keeps a part it cannot read as a log line", () => {
    expect(kinds("done with shower now time to get dressed")).toEqual(["stop:shower", "rest:time to get dressed"])
    expect(kinds("hmm not sure. took an ibuprofen earlier too")).toEqual(["rest:hmm not sure", "intake:an ibuprofen earlier too"])
  })

  it("leaves questions, list headers, pastes and plain notes to the other lanes", () => {
    expect(readDayStream("do i need to book the train?")).toBeNull()
    expect(readDayStream("Intention: take vitamins, drink water")).toBeNull()
    expect(readDayStream("need to\nbook train")).toBeNull()
    expect(readDayStream("the sunset was pretty")).toBeNull()
    expect(readDayStream("https://example.com need to read")).toBeNull()
  })

  it("names the activity, not the sentence", () => {
    expect(activityName("taking a shower")).toBe("shower")
    expect(activityName("doing the dishes")).toBe("dishes")
  })

  it("puts 'since 4:40' at the latest such time not in the future", () => {
    const now = new Date(2026, 10, 21, 17, 0)
    expect(sinceDate({ h: 4, m: 40 }, now).getHours()).toBe(16)
    expect(sinceDate({ h: 9, m: 0 }, now).getHours()).toBe(9)
    expect(sinceDate({ h: 4, m: 40, pm: false }, now).getHours()).toBe(4)
  })
})

describe("counts as <habit>", () => {
  it("reads the habit and keeps the rest as its note", () => {
    expect(readDayStream("doing a facemask rn so counts as skincare")).toEqual([{ kind: "habit", what: "skincare", note: "doing a facemask" }])
    expect(readDayStream("walked to the store, that counts for my steps habit")).toEqual([{ kind: "habit", what: "steps", note: "walked to the store" }])
  })

  it("reads a finished daily goal, with a smiley and an adverb", () => {
    expect(readDayStream("Fully finished unfollow 50 for day :)")).toEqual([{ kind: "stop", what: "unfollow 50", daily: true }])
    expect(kinds("totally done with dishes (:")).toEqual(["stop:dishes"])
  })

  it("names the one daily habit a stop finishes", () => {
    const habits = ["Unfollow 50 people on instagram ", "Do dishes", "Work out", "Read 10 pages"]
    expect(habitNamedByStop("unfollow 50", true, habits)).toBe("Unfollow 50 people on instagram")
    expect(habitNamedByStop("unfollow 50", false, habits)).toBe("Unfollow 50 people on instagram")
    expect(habitNamedByStop("unfollow spree", true, habits)).toBeNull()
    expect(habitNamedByStop("dishes", false, habits)).toBe("Do dishes")
    expect(habitNamedByStop("work", false, habits)).toBeNull()
    expect(habitNamedByStop("reading", false, habits)).toBeNull()
    expect(habitNamedByStop("read", true, habits)).toBe("Read 10 pages")
    expect(habitNamedByStop("unfollow 30", true, habits)).toBeNull()
  })
})
