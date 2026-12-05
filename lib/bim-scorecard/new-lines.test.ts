import { describe, expect, it } from "vitest"
import { flaggedFirst, type DraftLine } from "./new-lines"

const d = (text: string, ts: string, flags?: string[]): DraftLine => ({ text, ts, source: "t", chat: "c", reply: "", expectedLane: "", expectedAction: "", labelConfidence: 0, ...(flags ? { flags } : {}) })

describe("flaggedFirst", () => {
  it("puts what the person told us first, then other flags, then the rest, each by time", () => {
    const out = flaggedFirst([d("plain", "2026-12-01T09:00:00Z"), d("slow one", "2026-12-01T08:00:00Z", ["slow"]), d("undone later", "2026-12-01T11:00:00Z", ["undone"]), d("resent", "2026-12-01T10:00:00Z", ["resent", "slow"])])
    expect(out.map((x) => x.text)).toEqual(["resent", "undone later", "slow one", "plain"])
  })
})
