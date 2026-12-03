import { describe, expect, it, beforeEach } from "vitest"
import { loadRouteVerdicts } from "@/lib/bim-flow/route-verdicts"
import { matchResend, noteRecentSend, recordResendVerdict, resetRecentSendsForTests, tookRouteAs } from "./bim-resend-verdict"

describe("bim-resend-verdict", () => {
  beforeEach(() => {
    resetRecentSendsForTests()
    localStorage.setItem("bimroute-verdicts-v1", "[]")
  })

  it("marks the first send wrong when the same line is sent again within three hours", () => {
    const t0 = new Date("2026-12-02T14:00:00Z")
    const t1 = new Date("2026-12-02T14:01:00Z")
    const said = "need Ada Lovelace's birthday on the person card"
    noteRecentSend(said, "LADDER · chat", t0)
    expect(matchResend(said, t1)?.was).toBe("ladder")
    recordResendVerdict(matchResend(said, t1)!, "ASK · code", t1)
    const rows = loadRouteVerdicts()
    expect(rows[0]).toMatchObject({ text: said, was: "ladder", shouldBe: "ask" })
    expect(tookRouteAs("GRAMMAR · code")).toBe("grammar")
  })
})