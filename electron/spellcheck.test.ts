import { describe, expect, it, vi } from "vitest"
import { configureSpellLanguages, runSpellAction, spellMenuPayload } from "./spellcheck.js"

const flags = { canUndo: true, canRedo: false, canCut: false, canCopy: false, canPaste: true, canSelectAll: true }

describe("field right-click payload", () => {
  it("sends the misspelled word, its guesses, and the edit flags for a field", () => {
    const p = spellMenuPayload({ x: 40, y: 12, isEditable: true, misspelledWord: "redunderline", dictionarySuggestions: ["red underline", "red-underline"], selectionText: "", editFlags: flags })
    expect(p).toMatchObject({ x: 40, y: 12, editable: true, word: "redunderline", suggestions: ["red underline", "red-underline"] })
    expect(p?.can).toEqual({ undo: true, redo: false, cut: false, copy: false, paste: true, selectAll: true })
  })

  it("keeps at most six guesses", () => {
    const p = spellMenuPayload({ isEditable: true, misspelledWord: "teh", dictionarySuggestions: ["a", "b", "c", "d", "e", "f", "g", "h"] })
    expect(p?.suggestions).toHaveLength(6)
  })

  it("sends nothing for a plain click outside a field with no selection", () => {
    expect(spellMenuPayload({ isEditable: false, selectionText: "  " })).toBeNull()
    expect(spellMenuPayload({ isEditable: false, selectionText: "Ada Lovelace" })?.editable).toBe(false)
  })
})

describe("field right-click actions", () => {
  const contents = () => ({
    isDestroyed: () => false,
    replaceMisspelling: vi.fn(),
    paste: vi.fn(),
    showDefinitionForSelection: vi.fn(),
    session: { addWordToSpellCheckerDictionary: vi.fn(() => true) },
  })

  it("replaces, learns, and runs edit commands on the sender", () => {
    const c = contents()
    expect(runSpellAction(c, "replace", "red underline")).toBe(true)
    expect(c.replaceMisspelling).toHaveBeenCalledWith("red underline")
    expect(runSpellAction(c, "learn", " Brain2 ")).toBe(true)
    expect(c.session.addWordToSpellCheckerDictionary).toHaveBeenCalledWith("Brain2")
    expect(runSpellAction(c, "paste")).toBe(true)
    expect(c.paste).toHaveBeenCalled()
  })

  it("ignores unknown actions and empty words", () => {
    const c = contents()
    expect(runSpellAction(c, "openDevTools")).toBe(false)
    expect(runSpellAction(c, "replace", "")).toBe(false)
    expect(runSpellAction(c, "learn", "  ")).toBe(false)
  })
})

describe("spell languages", () => {
  it("leaves macOS to the system and picks only installed Hunspell dictionaries elsewhere", () => {
    const ses = { availableSpellCheckerLanguages: ["en-US", "de-DE"], setSpellCheckerLanguages: vi.fn() }
    const langs = configureSpellLanguages(ses, { BRAIN2_SPELL_LANGUAGES: "en-US, de-DE, xx-YY" } as unknown as NodeJS.ProcessEnv)
    if (process.platform === "darwin") {
      expect(langs).toEqual([])
      expect(ses.setSpellCheckerLanguages).not.toHaveBeenCalled()
    } else {
      expect(langs).toEqual(["en-US", "de-DE"])
    }
  })
})
