/**
 * lib/bim-quick-keys.test.ts — BIM chat's quick keys: what BIM reads as a key request, and how two devices merge.
 */
import { describe, expect, it } from "vitest"
import { addQuickKey, BUILT_IN_QUICK, readQuickAsk, removeQuickKey, shownQuickKeys, type QuickKey } from "./bim-quick-keys"
// The union the hub and the desktop pick run (`lib/vault-guard.js`).
import { unionPersistSnapshots } from "./vault-guard.js"

const shown = [...BUILT_IN_QUICK]

describe("readQuickAsk", () => {
  it.each([
    ["add a groc button", "groc"],
    ["Add a button for gm", "gm"],
    ["can you add a gm key to bim chat", "gm"],
    ["add a “water 1” button", "water 1"],
    ["make a button that says log: walked", "log: walked"],
    ["add groc button here", "groc"],
  ])("reads %j as adding %j", (line, word) => {
    expect(readQuickAsk(line, shown)).toEqual({ kind: "add", word })
  })

  it("reads a removal only for a key that is shown", () => {
    expect(readQuickAsk("remove the habits button", shown)).toEqual({ kind: "remove", word: "habits" })
    expect(readQuickAsk("get rid of the undo key", shown)).toEqual({ kind: "remove", word: "undo" })
    // The list-buttons lane owns these: a list's own button, and a button aimed at a list.
    expect(readQuickAsk("remove the christmas button", shown)).toBeNull()
    expect(readQuickAsk("add an owned button to books i want to own", shown)).toBeNull()
  })

  it("leaves other lines alone", () => {
    expect(readQuickAsk("need a new button for my coat sleeve and a zipper and thread", shown)).toBeNull()
    expect(readQuickAsk("groc milk eggs", shown)).toBeNull()
    expect(readQuickAsk("info", shown)).toBeNull()
  })
})

describe("quick key rows", () => {
  const t1 = new Date("2026-12-02T10:00:00Z")
  const t2 = new Date("2026-12-02T10:05:00Z")

  it("adds after the built-in keys, hides a built-in one, and brings it back", () => {
    let rows: QuickKey[] = []
    rows = addQuickKey(rows, "Groc", t1).rows
    expect(shownQuickKeys(rows)).toEqual([...BUILT_IN_QUICK, "groc"])
    rows = removeQuickKey(rows, "habits", t2).rows
    expect(shownQuickKeys(rows)).not.toContain("habits")
    expect(rows.find((r) => r.word === "habits")?.hidden).toBe(true)
    rows = addQuickKey(rows, "habits", new Date("2026-12-02T11:00:00Z")).rows
    expect(shownQuickKeys(rows)).toContain("habits")
  })

  it("says an existing key is already there, and refuses a missing removal", () => {
    expect(addQuickKey([], "info", t1).edit).toEqual({ ok: true, word: "info", already: true })
    expect(removeQuickKey([], "groc", t1).edit).toEqual({ ok: false, reason: "missing" })
  })

  it("merges two devices' rows instead of keeping one copy: the later edit wins", () => {
    const mac = addQuickKey([], "groc", t1, "mac").rows
    const phone = removeQuickKey(addQuickKey([], "gm", t1, "iphone").rows, "habits", t2, "iphone").rows
    const wrap = (keys: QuickKey[]) => JSON.stringify({ state: { keys }, version: 1 })
    const merged = unionPersistSnapshots(wrap(mac), wrap(phone), "brain2-bim-quick-keys")
    const keys = (JSON.parse(merged as string) as { state: { keys: QuickKey[] } }).state.keys
    expect(shownQuickKeys(keys)).toEqual(["info", "today", "status", "inbox", "undo", "groc", "gm"])
    // The Mac removes groc later than the phone knew it: the removal stands.
    const macLater = removeQuickKey(mac, "groc", t2, "mac").rows
    const again = unionPersistSnapshots(wrap(keys), wrap(macLater), "brain2-bim-quick-keys")
    expect(shownQuickKeys((JSON.parse(again as string) as { state: { keys: QuickKey[] } }).state.keys)).not.toContain("groc")
  })
})
