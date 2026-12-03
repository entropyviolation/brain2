import { describe, expect, it } from "vitest"
import { spellRows, type SpellMenuPayload } from "./spell-menu"

const base: SpellMenuPayload = {
  x: 0,
  y: 0,
  editable: true,
  word: "",
  suggestions: [],
  selection: "",
  can: { undo: true, redo: false, cut: false, copy: false, paste: true, selectAll: true },
  lookUp: true,
}

const labels = (p: SpellMenuPayload) => spellRows(p).map((r) => (r.kind === "rule" ? "—" : r.label))

describe("spell menu rows", () => {
  it("puts guesses first, then learn, look up, and the edit commands", () => {
    expect(labels({ ...base, word: "redunderline", suggestions: ["red underline", "red-underline"] })).toEqual([
      "red underline", "red-underline", "—", "Learn spelling", "—", "Look up", "—", "Undo", "Redo", "—", "Cut", "Copy", "Paste", "—", "Select all",
    ])
  })

  it("says so when the dictionary has no guess", () => {
    expect(labels({ ...base, word: "qzxv" })[0]).toBe("No guesses")
  })

  it("is only the edit commands in a field with no misspelling", () => {
    expect(labels(base)).toEqual(["Undo", "Redo", "—", "Cut", "Copy", "Paste", "—", "Select all"])
    const redo = spellRows(base).find((r) => r.kind === "item" && r.action === "redo")
    expect(redo && redo.kind === "item" && redo.disabled).toBe(true)
  })

  it("offers Copy and Look up for selected text outside a field", () => {
    expect(labels({ ...base, editable: false, selection: "Carl Jung", can: { ...base.can, copy: true } })).toEqual(["Look up", "—", "Copy"])
  })
})
