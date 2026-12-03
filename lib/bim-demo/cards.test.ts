import { beforeEach, describe, expect, it } from "vitest"
import { resetAllStores } from "@/tests/test-utils"
import { getTrace } from "@/lib/agents/trace-store"
import { useBimChatStore } from "@/lib/ingest/bim-chat"
import { useHabitsBimby } from "@/lib/habit-helper/store"
import { useSetupStore } from "@/lib/onboard-bimby/store"
import { useDayPlanStore } from "@/lib/plan-bimby/day/store"
import { useReportStore } from "@/lib/report-bimby/store"
import { useTimerStore } from "@/lib/timer-bimby/store"
import { useWireStore } from "@/lib/wire-bimby/store"
import { cardsDemoId, CARDS_DEMO_TITLE, isCardsDemo } from "./cards"

describe("demo cards", () => {
  beforeEach(() => resetAllStores())

  it("reads only the command", () => {
    expect(isCardsDemo("demo cards")).toBe(true)
    expect(isCardsDemo(" Demo card ")).toBe(true)
    expect(isCardsDemo("demo cards for Ada")).toBe(false)
  })

  it("opens one chat with every display, and its cards are on this device", async () => {
    await useBimChatStore.getState().send("demo cards")
    const s = useBimChatStore.getState()
    expect(s.openId).toBe(cardsDemoId())
    expect(s.openMeta.title).toBe(CARDS_DEMO_TITLE)
    const l = s.lines
    const one = <K extends keyof (typeof l)[number]>(k: K) => l.find((x) => x[k] !== undefined)?.[k]
    expect(useReportStore.getState().plans[one("reportId") as string]!.effects.map((e) => e.kind)).toEqual(["amend", "line", "person", "person-note"])
    expect(useWireStore.getState().plans[one("wireId") as string]).toBeTruthy()
    expect(useDayPlanStore.getState().plans[one("dayId") as string]!.items).toHaveLength(3)
    expect(useHabitsBimby.getState().lines.some((x) => x.id === one("habitLineId"))).toBe(true)
    expect(useTimerStore.getState().timers.some((x) => x.id === one("timerId"))).toBe(true)
    expect(useSetupStore.getState().proposals[one("onboardId") as string]).toBeTruthy()
    expect(getTrace(one("traceId") as string)).toBeTruthy()
    for (const k of ["listShow", "go", "evidence", "readAs", "general", "aboutCard", "aboutLine", "retry"] as const) expect(one(k), k).toBeTruthy()
    expect(l[l.length - 1]!.choices?.length).toBe(3)
  })

  it("runs again into the same chat, not a second one", async () => {
    await useBimChatStore.getState().send("demo cards")
    await useBimChatStore.getState().send("demo cards")
    const s = useBimChatStore.getState()
    expect(s.past.some((c) => c.id === s.openId)).toBe(false)
    expect(s.lines.filter((x) => x.reportId)).toHaveLength(1)
  })
})
