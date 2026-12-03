import { describe, expect, it } from "vitest"
import { matchArea, readRoomAsk, readRoomList, readRoomTick, stemWords } from "./parse"

// The two real lines from BIM chat, 2026-11-24. The first was filed as one To Do; the second as a brain dump with no plans.
export const LIVING =
  "to do to clean living room: clear wooden table, clean wooden table surface, partially collapse, sweep many times, clear bookshelf area, sort final 2 misc boxes, gather all clothes and move to bedroom, clear/organize desk, clean off couch, hang back up stuff that fell from postcards and photos, clean up by record console, hang up foxtide stuff securely, clean off rug!!!! to whatever extent possible"
export const KITCHEN =
  "to do to clean kitchen: put clean dishes away, clean dishes, put clean dishes away again , clear counter surface 1, clean counter surface 1, clear counter surface 2, clean counter surface 2, clean oven, put all stuff away, take out trash (asap but maybe after shower idk. idea for kitchen: try to put 30 things away, or put as many things as pos in 5 minutes away (lots of disorder), have to sweep obv. multiple times. The trash area will have to be actually cleaned at some point but hopefully carl helps. repair grout but maybe not today but eventually (got the kit)"

describe("the living room line", () => {
  const list = readRoomList(LIVING)!
  it("is one room with thirteen chores in the order said", () => {
    expect(list.room).toBe("living room")
    expect(list.chores.map((c) => c.title)).toEqual([
      "Clear wooden table",
      "Clean wooden table surface",
      "Partially collapse the wooden table",
      "Sweep",
      "Clear bookshelf area",
      "Sort final 2 misc boxes",
      "Gather all clothes and move to bedroom",
      "Clear/organize desk",
      "Clean off couch",
      "Hang back up stuff that fell from postcards and photos",
      "Clean up by record console",
      "Hang up foxtide stuff securely",
      "Clean off rug",
    ])
  })
  it("keeps what was said around a chore as its marks", () => {
    expect(list.chores[3]).toMatchObject({ title: "Sweep", note: "Many times" })
    expect(list.chores[12]).toMatchObject({ urgent: true, note: "To whatever extent possible" })
  })
})

describe("the kitchen line", () => {
  const list = readRoomList(KITCHEN)!
  const by = (t: string) => list.chores.find((c) => c.title === t)
  it("reads every chore, the repeat with 'again' kept apart", () => {
    expect(list.room).toBe("kitchen")
    expect(list.chores.map((c) => c.title)).toEqual([
      "Put clean dishes away",
      "Clean dishes",
      "Put clean dishes away again",
      "Clear counter surface 1",
      "Clean counter surface 1",
      "Clear counter surface 2",
      "Clean counter surface 2",
      "Clean oven",
      "Put all stuff away",
      "Take out trash",
      "Sweep",
      "Clean the trash area",
      "Repair grout",
    ])
  })
  it("reads asap and later out of the talk", () => {
    expect(by("Take out trash")).toMatchObject({ urgent: true, later: false, note: "Maybe after shower" })
    expect(by("Clean the trash area")).toMatchObject({ later: true, note: "Hopefully Carl helps" })
    expect(by("Repair grout")).toMatchObject({ later: true, note: "Got the kit" })
    expect(by("Sweep")).toMatchObject({ note: "Multiple times" })
  })
  it("keeps the ideas as stuck tasks", () => {
    expect(list.ideas).toEqual([
      { title: "Put {n} things away", kind: "repeat", n: 30 },
      { title: "Put as many things as possible in {n} minutes away", kind: "timed", n: 5 },
    ])
  })
})

describe("lines that are not a checklist", () => {
  it.each(["need to clean the kitchen", "grocery list: eggs, milk", "clean up: dishes, laundry", "to do today: call mom"])("%s", (t) => {
    expect(readRoomList(t)).toBeNull()
  })
  it("still reads other shapes", () => {
    expect(readRoomList("bathroom chores: wipe sink, scrub tub")?.room).toBe("bathroom")
    expect(readRoomList("clean the office:\n- file papers\n- dust shelves")?.chores.map((c) => c.title)).toEqual(["File papers", "Dust shelves"])
  })
})

describe("asks and ticks", () => {
  it.each([
    ["what's left in the kitchen?", { kind: "room", room: "kitchen" }],
    ["kitchen list", { kind: "room", room: "kitchen" }],
    ["what do i still need to do in the living room", { kind: "room", room: "living room" }],
    ["cleaning lists", { kind: "all" }],
    ["which rooms need sweeping", { kind: "search", query: "sweeping" }],
    ["find chores with trash", { kind: "search", query: "trash" }],
    ["find trash in all rooms", { kind: "search", query: "trash" }],
  ])("%s", (t, want) => {
    expect(readRoomAsk(t)).toEqual(want)
  })
  it("reads ticks by number and by words", () => {
    expect(readRoomTick("done 1, 3")).toEqual({ kind: "numbers", numbers: [1, 3] })
    expect(readRoomTick("kitchen: 2 done")).toEqual({ kind: "numbers", room: "kitchen", numbers: [2] })
    expect(readRoomTick("cleared the wooden table and swept")).toEqual({ kind: "words", parts: ["cleared the wooden table", "swept"] })
    expect(readRoomTick("what did I clear?")).toBeNull()
    // Real lines: activity stops stay with the grammar lane, and "find" alone is not a chore search.
    expect(readRoomTick("Done with shower now time to make tea")).toBeNull()
    expect(readRoomTick("Finished putting dishes away took about 3-4 min")).toBeNull()
    expect(readRoomTick("kitchen: finished 2")).toEqual({ kind: "numbers", room: "kitchen", numbers: [2] })
    expect(readRoomAsk("Find real tweezers")).toBeNull()
  })
  it("folds rooms and words", () => {
    expect(matchArea("lounge", [{ id: "living", name: "Living Room" }])?.id).toBe("living")
    expect(stemWords("swept")).toEqual(stemWords("sweeping"))
  })
})
