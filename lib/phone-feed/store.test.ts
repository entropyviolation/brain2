import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { PHONE_FEED_KEEP, pushNotice, readSince, reminderNoticeKey } from "./store.mjs"

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "phone-feed-")), "phone-feed.json")

describe("phone feed", () => {
  it("counts ids up, keeps a key once, and gives a fresh phone no backlog", () => {
    const file = tmp()
    expect(readSince(file, undefined)).toEqual({ last: 0, notices: [] })
    const a = pushNotice(file, { title: "BIM", body: "Good morning.", kind: "coach" })
    const b = pushNotice(file, { body: "Water the plants", kind: "reminder", key: reminderNoticeKey("r1", "2026-12-05T09:00") })
    expect(a?.id).toBe(1)
    expect(b?.key).toBe("rem-r1-2026-12-05T09:00")
    expect(pushNotice(file, { body: "again", key: "rem-r1-2026-12-05T09:00" })).toBeNull()
    expect(pushNotice(file, { title: "no body" })).toBeNull()
    expect(readSince(file, undefined)).toEqual({ last: 2, notices: [] })
    expect(readSince(file, 0).notices.map((n: { id: number }) => n.id)).toEqual([1, 2])
    expect(readSince(file, 1).notices.map((n: { body: string }) => n.body)).toEqual(["Water the plants"])
    expect(readSince(file, 2).notices).toEqual([])
  })

  it("hands a phone that is ahead of a reset file the new last id", () => {
    const file = tmp()
    pushNotice(file, { body: "one" })
    expect(readSince(file, 40)).toEqual({ last: 1, notices: [] })
  })

  it("keeps only the newest notices", () => {
    const file = tmp()
    for (let i = 0; i < PHONE_FEED_KEEP + 5; i++) pushNotice(file, { body: `n${i}` })
    const all = readSince(file, 0).notices
    expect(all).toHaveLength(PHONE_FEED_KEEP)
    expect(all[0]?.id).toBe(6)
  })
})
