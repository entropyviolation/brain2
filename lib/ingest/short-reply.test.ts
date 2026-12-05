import { describe, expect, it } from "vitest"
import { shortLineKind, shortReply } from "./short-reply"

describe("short-reply", () => {
  it("knows the short words said back to BIM", () => {
    expect(shortLineKind("why")).toBe("why")
    expect(shortLineKind("Wait.")).toBe("wait")
    expect(shortLineKind("nothing")).toBe("drop")
    expect(shortLineKind("pull it up")).toBe("open")
    expect(shortLineKind("ok bim")).toBe("ack")
    expect(shortLineKind("??")).toBe("what")
    expect(shortLineKind("thanks!")).toBe("thanks")
  })

  it("leaves real log words alone", () => {
    for (const t of ["coffee", "shower", "hungry", "tired af", "gm", "why is the sky blue", "nothing to do today"]) expect(shortLineKind(t), t).toBeNull()
  })

  it("never claims to have filed anything", () => {
    expect(shortReply("why", "Logged: coffee · 3:00 PM")?.text).toContain("Trace")
    expect(shortReply("nothing")?.text).toContain("Nothing filed")
  })
})
