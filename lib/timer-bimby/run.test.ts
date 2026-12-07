import { beforeEach, describe, expect, it, vi } from "vitest"
import { tryTimer, type TimerDeps } from "./run"
import { runningTimer, useTimerStore } from "./store"

function deps(pen: string | null = null) {
  const sent: string[] = []
  const d: TimerDeps & { sent: string[]; dropped: string[] } = {
    sent,
    dropped: [],
    send: async (text) => {
      sent.push(text)
      return { status: "ok" }
    },
    pen: () => pen,
    remind: () => "rem-1",
    dropReminder: (id) => d.dropped.push(id),
  }
  return d
}

const at = (min: number) => new Date(2026, 10, 30, 12, 9 + min)

describe("tryTimer", () => {
  beforeEach(() => useTimerStore.setState({ timers: [] }))

  it("starts a stopwatch and logs the span on stop when no pen names it", async () => {
    const d = deps()
    const started = await tryTimer("im going to start with the kitchen. Start and timer now and let's see how long it takes me", at(0), d)
    expect(started?.timerId).toBeTruthy()
    expect(started?.text).toMatch(/Stopwatch for kitchen started/)
    expect(d.sent).toEqual([])
    const stopped = await tryTimer("stop the timer", at(32), d)
    expect(stopped?.text).toMatch(/stopped at 32 min/)
    expect(d.sent).toEqual(["log: kitchen 32m"])
    expect(runningTimer()).toBeNull()
  })

  it("puts an existing pen on the Tracking clock and takes it off", async () => {
    const d = deps("Cleaning")
    const started = await tryTimer("start a timer for cleaning", at(0), d)
    expect(started?.text).toMatch(/Cleaning is on the Tracking clock/)
    await tryTimer("stop the timer", at(10), d)
    expect(d.sent).toEqual(["currently Cleaning", "stopped Cleaning"])
  })

  it("a countdown sets a reminder, and an early stop drops it", async () => {
    const d = deps()
    const remind = vi.spyOn(d, "remind")
    const r = await tryTimer("set a timer for 20 minutes", at(0), d)
    expect(r?.text).toMatch(/text you when it is up/)
    expect(remind.mock.calls[0]![1].getTime()).toBe(at(20).getTime())
    expect((await tryTimer("how much time is left on the timer?", at(5), d))?.text).toMatch(/15 min left/)
    await tryTimer("cancel the timer", at(6), d)
    expect(d.dropped).toEqual(["rem-1"])
  })

  it("says so when nothing runs, and leaves other lines", async () => {
    expect((await tryTimer("stop the timer", at(0), deps()))?.text).toBe("No timer is running.")
    expect(await tryTimer("starting dishes", at(0), deps())).toBeNull()
  })

  it("counts down to a clock: \"start a countdown timer to 6:50\" at 5:39 PM", async () => {
    const d = deps()
    const remind = vi.spyOn(d, "remind")
    const start = new Date(2026, 11, 6, 17, 39)
    const r = await tryTimer("start a countdown timer to 6:50", start, d)
    expect(r?.route).toBe("TIMER · countdown · code")
    expect(r?.text).toMatch(/^Countdown to 6:50 PM started: 1 hr 11 min to go\./)
    expect(remind.mock.calls[0]![1].getTime()).toBe(new Date(2026, 11, 6, 18, 50).getTime())
    expect(runningTimer()).toMatchObject({ minutes: 71, until: new Date(2026, 11, 6, 18, 50).toISOString() })
  })

  it("pauses and resumes: the clock holds still, the Reminder and the pen follow", async () => {
    const d = deps("Cleaning")
    const remind = vi.spyOn(d, "remind")
    await tryTimer("set a 20 min timer for cleaning", at(0), d)
    const paused = await tryTimer("pause the timer", at(5), d)
    expect(paused?.text).toMatch(/paused at 15:00/)
    expect(d.dropped).toEqual(["rem-1"])
    expect(runningTimer()?.reminderId).toBeUndefined()
    // Ten minutes paused change nothing.
    expect((await tryTimer("how much time is left on the timer?", at(15), d))?.text).toMatch(/15 min left\. It is paused/)
    const going = await tryTimer("resume the timer", at(15), d)
    expect(going?.text).toMatch(/going again from 15:00\. It now ends at 12:39 PM\./)
    expect(remind.mock.calls[1]![1].getTime()).toBe(at(30).getTime())
    expect(runningTimer()?.reminderId).toBe("rem-1")
    const stopped = await tryTimer("stop the timer", at(20), d)
    expect(stopped?.text).toMatch(/stopped at 10 min/)
    expect(d.sent).toEqual(["currently Cleaning", "stopped Cleaning", "currently Cleaning", "stopped Cleaning"])
  })

  it("a stop while paused does not take the pen off twice, and a countdown with no length asks", async () => {
    const d = deps("Cleaning")
    await tryTimer("start a timer for cleaning", at(0), d)
    await tryTimer("pause the timer", at(4), d)
    const stopped = await tryTimer("stop the timer", at(30), d)
    expect(stopped?.text).toBe("The cleaning timer is stopped at 4 min.")
    expect(d.sent).toEqual(["currently Cleaning", "stopped Cleaning"])
    expect((await tryTimer("start a countdown", at(31), d))?.text).toMatch(/How long, or until when/)
    expect(runningTimer()).toBeNull()
  })
})
