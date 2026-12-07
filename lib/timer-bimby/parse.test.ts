import { describe, expect, it } from "vitest"
import { formatFace, formatSpan, readTimerAsk } from "./parse"

describe("readTimerAsk", () => {
  it("reads the line that was logged whole", () => {
    expect(
      readTimerAsk("so basically rn im going to start with the kitchen and do that 30 things idea. Start and timer now and let's see how long it takes me"),
    ).toEqual({ kind: "start", label: "kitchen" })
  })

  it("reads plain starts, with and without a length", () => {
    expect(readTimerAsk("start a timer")).toEqual({ kind: "start" })
    expect(readTimerAsk("time me")).toEqual({ kind: "start" })
    expect(readTimerAsk("set a timer for 20 minutes")).toEqual({ kind: "start", minutes: 20 })
    expect(readTimerAsk("20 min timer")).toEqual({ kind: "start", minutes: 20 })
    expect(readTimerAsk("start a timer for dishes")).toEqual({ kind: "start", label: "dishes" })
    expect(readTimerAsk("set a timer for 45 minutes for laundry")).toEqual({ kind: "start", label: "laundry", minutes: 45 })
    expect(readTimerAsk("start a timer, let's see how long it takes me to fold laundry")).toEqual({ kind: "start", label: "fold laundry" })
  })

  it("reads countdowns: a length, or an end on the clock", () => {
    const now = new Date(2026, 11, 6, 17, 39)
    expect(readTimerAsk("start a countdown timer to 6:50", now)).toEqual({ kind: "start", minutes: 71, until: new Date(2026, 11, 6, 18, 50).toISOString() })
    expect(readTimerAsk("countdown until 7pm", now)).toMatchObject({ kind: "start", minutes: 81 })
    expect(readTimerAsk("timer till 6", now)).toMatchObject({ kind: "start", minutes: 21 })
    expect(readTimerAsk("1 hr countdown", now)).toEqual({ kind: "start", minutes: 60 })
    expect(readTimerAsk("an hour timer", now)).toEqual({ kind: "start", minutes: 60 })
    expect(readTimerAsk("countdown 25 min", now)).toEqual({ kind: "start", minutes: 25 })
    expect(readTimerAsk("set a timer to 20 minutes", now)).toEqual({ kind: "start", minutes: 20 })
    expect(readTimerAsk("countdown for 45 minutes for laundry", now)).toEqual({ kind: "start", minutes: 45, label: "laundry" })
    expect(readTimerAsk("start a countdown", now)).toEqual({ kind: "start", countdown: true })
    expect(readTimerAsk("start a stopwatch", now)).toEqual({ kind: "start" })
  })

  it("reads pause and resume apart from stop", () => {
    expect(readTimerAsk("pause the timer")).toEqual({ kind: "pause" })
    expect(readTimerAsk("pause the countdown")).toEqual({ kind: "pause" })
    expect(readTimerAsk("resume the timer")).toEqual({ kind: "resume" })
    expect(readTimerAsk("unpause stopwatch")).toEqual({ kind: "resume" })
    expect(readTimerAsk("continue the timer")).toEqual({ kind: "resume" })
    expect(readTimerAsk("stop the countdown")).toEqual({ kind: "stop" })
  })

  it("reads stop, cancel and status", () => {
    expect(readTimerAsk("stop the timer")).toEqual({ kind: "stop" })
    expect(readTimerAsk("done, stop timer")).toEqual({ kind: "stop" })
    expect(readTimerAsk("cancel the timer")).toEqual({ kind: "cancel" })
    expect(readTimerAsk("how long has the timer been going?")).toEqual({ kind: "status" })
    expect(readTimerAsk("timer?")).toEqual({ kind: "status" })
  })

  it("leaves lines that are not about a timer", () => {
    expect(readTimerAsk("starting dishes")).toBeNull()
    expect(readTimerAsk("remind me in 20 minutes to call mom")).toBeNull()
    expect(readTimerAsk("my kitchen timer broke")).toBeNull()
  })
})

describe("faces", () => {
  it("formats spans and faces", () => {
    expect(formatSpan(45_000)).toBe("45 sec")
    expect(formatSpan(32 * 60_000)).toBe("32 min")
    expect(formatSpan(65 * 60_000)).toBe("1 hr 5 min")
    expect(formatFace(61_000)).toBe("1:01")
    expect(formatFace(3_727_000)).toBe("1:02:07")
  })
})
