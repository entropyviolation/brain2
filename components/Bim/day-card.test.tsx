import { beforeEach, describe, expect, it } from "vitest"
import { fireEvent, render, screen, within } from "@testing-library/react"
import { useBimChatStore } from "@/lib/ingest/bim-chat"
import { tryDay } from "@/lib/plan-bimby/day/run"
import { useDayPlanStore } from "@/lib/plan-bimby/day/store"
import { usePlanRunStore } from "@/lib/plan-bimby/store"
import { useTaskStore } from "@/lib/task-store"
import { DayCard } from "./day-card"

const MSG =
  "what I have to do for the rest of the day: order paint and anything else from walmart (tape comes to mind) asap, paint shelf, sand the frame, water plants, pack (my stuff and carls) and plan outfits, finish foxtide stuff, and plan ny, and read marilyn text and reply. MUST be done is paint shelf (and thus order paint) sand the frame and pack, and text marilyn. and then foxtide stuff and planning ny is important as well."

beforeEach(() => {
  useDayPlanStore.setState({ plans: {}, order: [] })
  usePlanRunStore.setState({ run: null })
  useBimChatStore.setState({ lines: [], busy: false })
})

describe("day card", () => {
  it("shows every row with its weight, time and source, takes an edit, and files on the key", async () => {
    const reply = await tryDay(MSG, new Date(), { llm: false })
    const id = reply!.dayId!
    render(<DayCard dayId={id} lineId="line-1" />)
    const card = screen.getByLabelText("Your plan for the rest of today")
    expect(within(card).getAllByLabelText("Task").length).toBe(9)
    expect((within(card).getByLabelText("Weight of paint shelf") as HTMLSelectElement).value).toBe("must")
    expect((within(card).getByLabelText("Weight of plan ny") as HTMLSelectElement).value).toBe("important")
    expect(within(card).getAllByText("rule of thumb").length).toBeGreaterThan(0)

    // A typed time is the person's, and says so.
    const item = useDayPlanStore.getState().plans[id]!.items.find((i) => i.title === "pack")!
    fireEvent.change(card.querySelector(`#${CSS.escape(`${id}-${item.id}-min`)}`)!, { target: { value: "75" } })
    expect(useDayPlanStore.getState().plans[id]!.items.find((i) => i.id === item.id)!.estimate).toMatchObject({ minutes: 75, source: "you" })

    // The tweak box uses the same rules as chat.
    fireEvent.change(within(card).getByLabelText("Say a change"), { target: { value: "drop water plants" } })
    fireEvent.click(within(card).getByText("Change plan"))
    expect(within(card).getAllByLabelText("Task").length).toBe(8)

    const before = useTaskStore.getState().tasks.length
    fireEvent.click(within(card).getByText("Put on To Do today"))
    expect(useTaskStore.getState().tasks.length).toBe(before + 8)
    expect(within(card).getByText(/Filed: 8 new on To Do today/)).toBeTruthy()
    expect(within(card).getAllByText("ON TO DO").length).toBe(8)
  })

  it("is a stub under an older line once a newer line carries the plan", async () => {
    const reply = await tryDay(MSG, new Date(), { llm: false })
    const id = reply!.dayId!
    useBimChatStore.setState({ lines: [{ id: "a", at: "", who: "bim", text: "", dayId: id }, { id: "b", at: "", who: "bim", text: "", dayId: id }] })
    render(<DayCard dayId={id} lineId="a" />)
    expect(screen.getByText(/continues under a newer line/)).toBeTruthy()
  })
})

describe("an update to the day plan", () => {
  it("draws as a card of DAY changes and lines, each with accept", async () => {
    const { ReportCard } = await import("./report-card")
    const t0 = new Date(2026, 10, 11, 16, 10)
    await tryDay(`${MSG} also i prob will have to do my laundry can you find out what time the laundromats by my house close?`, t0, { llm: false })
    const reply = await tryDay(
      "update on this plan- either im not doing laundry orrr im doing it here somehow?!? like asking the neighbor if i can use their laundry key? Scary thing. add to my to do list make marilyn gift (orca) maybe do sewing fix sewing machine?",
      new Date(2026, 10, 11, 20, 12),
      { llm: false },
    )
    render(<ReportCard reportId={reply!.reportId!} />)
    expect(screen.getAllByText("DAY").length).toBeGreaterThanOrEqual(3)
    expect(screen.getByText(/Add to today: ask the neighbor if i can use their laundry key \(before "do laundry"\)/)).toBeTruthy()
    expect(screen.getByText(/Add to today: fix sewing machine \(before "do sewing"\)/)).toBeTruthy()
  })
})
