import { afterEach, describe, expect, it } from "vitest"
import {
  appActivities,
  bindActivityRules,
  bindCloseNamesVault,
  capitalizeCloseNames,
  closeNameLead,
  closeNames,
  closeNamesFromPeople,
  closeNameWord,
  folderActivities,
  type ClosePersonRow,
} from "./close-names"

const person = (title: string, profile: ClosePersonRow["personProfile"] = { close: true }): ClosePersonRow => ({
  title,
  personProfile: profile,
})

/** One user's vault. Switching user reloads the page, so a test swaps the bound source and the scope. */
function signIn(rows: ClosePersonRow[], scope: { owner: boolean }, rules: { folderActivities?: string; appActivities?: string } = {}) {
  ;(window as { __brain2UserScope?: { owner: boolean } }).__brain2UserScope = scope
  bindCloseNamesVault(() => rows)
  bindActivityRules(() => rules)
}

afterEach(() => {
  delete (window as { __brain2UserScope?: unknown }).__brain2UserScope
  bindCloseNamesVault(() => [])
  bindActivityRules(() => ({}))
})

describe("closeNamesFromPeople", () => {
  it("reads first names, full names and one-word nicknames of Close people only", () => {
    const rows: ClosePersonRow[] = [
      person("Ada Lovelace", { close: true, nicknames: ["Countess", "the Enchantress of Numbers"] }),
      person("Carl", { close: true, fullName: "Carl Gustav Jung" }),
      person("Marilyn Monroe", { close: false }),
      { title: "Frida Kahlo" },
      { ...person("Albert Einstein"), deleted: true },
      person("Me", { close: true, self: true }),
    ]
    expect(closeNamesFromPeople(rows)).toEqual(["ada", "countess", "carl"])
  })
})

describe("per-user close names", () => {
  it("gives two users on one Mac their own names", () => {
    const owner = [person("Ada Lovelace")]
    const other = [person("Marilyn Monroe")]

    signIn(owner, { owner: true })
    expect(closeNames()).toEqual(["ada"])
    expect(closeNameWord().test("dinner with Ada")).toBe(true)
    expect(closeNameWord().test("dinner with Marilyn")).toBe(false)

    signIn(other, { owner: false })
    expect(closeNames()).toEqual(["marilyn"])
    expect(closeNameLead().test("Marilyn at 5")).toBe(true)
    expect(closeNameWord().test("dinner with Ada")).toBe(false)
    expect(capitalizeCloseNames("call marilyn")).toBe("call Marilyn")
  })

  it("falls back to env for the owner only when the vault has none", () => {
    signIn([], { owner: true })
    expect(closeNames()).toEqual(["carl"])
    expect(closeNameLead().test("carl at 5")).toBe(true)
  })

  it("leaves a non-owner with an empty People list with no names, not the owner's", () => {
    signIn([], { owner: false })
    expect(closeNames()).toEqual([])
    expect(closeNameWord().test("pick up carl")).toBe(false)
    expect(closeNameLead().test("carl")).toBe(false)
    expect(capitalizeCloseNames("pick up carl")).toBe("pick up carl")
    expect(folderActivities()).toEqual([])
    expect(appActivities()).toEqual([])
  })

  it("keeps one result per vault array and follows a new one", () => {
    let rows = [person("Ada Lovelace")]
    ;(window as { __brain2UserScope?: { owner: boolean } }).__brain2UserScope = { owner: false }
    bindCloseNamesVault(() => rows)
    const first = closeNameWord()
    expect(closeNameWord()).toBe(first)
    rows = [...rows, person("Carl Jung")]
    expect(closeNames()).toEqual(["ada", "carl"])
    expect(closeNameWord()).not.toBe(first)
  })
})

describe("per-user activity rules", () => {
  it("reads the person's own folder and app rules", () => {
    signIn([], { owner: false }, { folderActivities: "work/thesis=Thesis writing", appActivities: "figma=Design work;ig=too short" })
    expect(folderActivities()).toEqual([{ label: "work/thesis", needle: "work/thesis", activity: "Thesis writing" }])
    expect(appActivities()).toEqual([{ needle: "figma", activity: "Design work" }])
  })

  it("uses env for the owner when their own rules are empty", () => {
    signIn([], { owner: true })
    expect(folderActivities().map((r) => r.activity)).toEqual(["Foxtide work"])
    expect(appActivities().map((r) => r.needle)).toEqual(["instagram", "photoshop"])
  })
})
