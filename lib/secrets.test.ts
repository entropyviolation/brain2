import { describe, expect, it } from "vitest"
import { createPassphraseRecord, hiddenTexts, isSecret, secretIds, secretsMayAnswer, verifyPassphrase, withoutSecrets } from "@/lib/secrets"
import { searchItems } from "@/lib/search"
import type { Item } from "@/lib/types"

const item = (id: string, title: string, extra: Partial<Item> = {}): Item => ({ id, title, createdAt: new Date(0), ...extra })

describe("secret items", () => {
  const crush = item("a", "Crush on Alan", { secret: true, tags: ["alan"] })
  const plain = item("b", "Lunch with Alan")

  it("flags and filters", () => {
    expect(isSecret(crush)).toBe(true)
    expect(isSecret(plain)).toBe(false)
    expect(withoutSecrets([crush, plain]).map((i) => i.id)).toEqual(["b"])
    expect(withoutSecrets([crush, plain], true)).toHaveLength(2)
    expect([...secretIds([crush, plain])]).toEqual(["a"])
  })

  it("search hides secrets by default and shows them on request", () => {
    expect(searchItems("alan", [crush, plain]).map((r) => r.item.id)).toEqual(["b"])
    expect(searchItems("alan", [crush, plain], { includeSecrets: true }).map((r) => r.item.id).sort()).toEqual(["a", "b"])
  })

  it("matches a secret only by its own text, not a hidden hit", () => {
    expect(searchItems("crush", [crush, plain])).toEqual([])
  })
})

describe("passphrase", () => {
  it("verifies the right one only", async () => {
    const record = await createPassphraseRecord("hunter22")
    expect(await verifyPassphrase("hunter22", record)).toBe(true)
    expect(await verifyPassphrase("hunter23", record)).toBe(false)
    expect(record.hash).not.toContain("hunter22")
  })
})

import { secretHandles, visibleDayNotes, buildHistory } from "@/lib/bim-flow/store-snapshot"
import { withoutSecrets as hide } from "@/lib/secrets"
import type { Task } from "@/lib/types"

describe("secret day notes, entries, people", () => {
  it("drops secret day notes unless included", () => {
    const notes = { "2026-11-01": "ok", "2026-11-02": "crush on Alan" }
    expect(visibleDayNotes(notes, { "2026-11-02": true }, false)).toEqual({ "2026-11-01": "ok" })
    expect(visibleDayNotes(notes, { "2026-11-02": true }, true)).toEqual(notes)
  })

  it("keeps secret entries out of history", () => {
    const base = { date: "2026-11-02", scopeId: "s", penId: "p", startMin: 0, endMin: 30 }
    const entries: { date: string; scopeId: string; penId: string; startMin: number; endMin: number; notes: string; secret?: boolean }[] = [
      { ...base, notes: "public" },
      { ...base, notes: "sore throat", secret: true },
    ]
    const h = buildHistory({ entries: hide(entries, false), scopes: [], feed: [], tasks: [], dayNotes: {} })
    expect(h.entries.map((e) => e.text)).toEqual(["public"])
  })

  it("lists handles of secret people only", () => {
    const person = (secret: boolean, phone: string) =>
      ({ id: phone, type: "person", secret, personProfile: { phones: [phone] } }) as unknown as Task
    expect(secretHandles([person(true, "+1555"), person(false, "+1666")])).toEqual(["+1555"])
  })
})

describe("secretsMayAnswer: say \"secrets are off\" only when a secret could hold the answer", () => {
  const hidden = hiddenTexts({
    notes: ["lunch \\secret thinking about Marilyn Monroe the whole time \\secret then work"],
    items: [{ id: "x", title: "Therapy notes", secret: true, body: "talked about the move" }],
    plain: "books I own: 173",
  })

  it("collects span words and every string of a secret item, never plain text", () => {
    expect(hidden).toContain("thinking about Marilyn Monroe the whole time")
    expect(hidden).toContain("Therapy notes")
    expect(hidden).toContain("talked about the move")
    expect(hidden.join(" ")).not.toContain("173")
  })

  it("is false for plain questions no secret touches (real misses, 2026-11-24)", () => {
    expect(secretsMayAnswer("what books do i own?", hidden)).toBe(false)
    expect(secretsMayAnswer("how many minutes until 3:27?", hidden)).toBe(false)
    expect(secretsMayAnswer("what was the corn chowder recipe?", hidden)).toBe(false)
  })

  it("is true when a secret shares a topic word", () => {
    expect(secretsMayAnswer("who was I thinking about at lunch?", hidden)).toBe(true)
    expect(secretsMayAnswer("what did I talk about in therapy?", hidden)).toBe(true)
  })

  it("is false with no secrets at all", () => {
    expect(secretsMayAnswer("who was I thinking about?", [])).toBe(false)
  })
})
