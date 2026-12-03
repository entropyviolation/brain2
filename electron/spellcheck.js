/**
 * electron/spellcheck.js — Right-click menu for text fields, with spelling fixes
 *
 * Electron shows no context menu of its own. Main catches `context-menu` on a
 * window, and when the click is in a field (or over selected text) it sends the
 * page what Chromium knows: the misspelled word under the pointer, the OS
 * dictionary's suggestions, and which edit commands apply. The page draws the
 * menu in the Brain2 face (`components/spell-menu.tsx`) and sends the pick
 * back on `cogs:spell:act`, which runs on the sender's own `webContents`.
 *
 * Languages: on macOS Chromium asks the system spellchecker, which detects the
 * language per passage ("Automatic by Language" in System Settings → Keyboard →
 * Text Input), so a German doc and an English chat line are both checked
 * without a setting here. Windows and Linux use Hunspell: `BRAIN2_SPELL_LANGUAGES`
 * (comma list, default `en-US`) picks the dictionaries.
 *
 * A page that calls `preventDefault()` on its own `contextmenu` (the BIM line
 * menu, the doc selection menu) never reaches this: Electron does not emit
 * `context-menu` then.
 */
const SPELL_MENU_IPC_CHANNEL = "cogs:spell:menu"
const SPELL_ACT_IPC_CHANNEL = "cogs:spell:act"

const EDIT_ACTIONS = new Set(["undo", "redo", "cut", "copy", "paste", "pasteAndMatchStyle", "selectAll"])

/** The menu payload for one right-click, or null when the page should get nothing (not a field, nothing selected). */
function spellMenuPayload(params) {
  const p = params || {}
  const selection = String(p.selectionText || "")
  if (!p.isEditable && !selection.trim()) return null
  const f = p.editFlags || {}
  return {
    x: Number(p.x) || 0,
    y: Number(p.y) || 0,
    editable: !!p.isEditable,
    word: String(p.misspelledWord || ""),
    suggestions: Array.isArray(p.dictionarySuggestions) ? p.dictionarySuggestions.slice(0, 6).map(String) : [],
    selection: selection.slice(0, 200),
    can: {
      undo: !!f.canUndo,
      redo: !!f.canRedo,
      cut: !!f.canCut,
      copy: !!f.canCopy,
      paste: !!f.canPaste,
      selectAll: !!f.canSelectAll,
    },
    lookUp: process.platform === "darwin",
  }
}

/** Send each field right-click in this window to its page. */
function installSpellMenu(win) {
  win.webContents.on("context-menu", (_event, params) => {
    const payload = spellMenuPayload(params)
    if (payload && !win.isDestroyed()) win.webContents.send(SPELL_MENU_IPC_CHANNEL, payload)
  })
}

/** Run a menu pick on the window that asked. Unknown actions are ignored. */
function runSpellAction(contents, action, arg) {
  if (!contents || contents.isDestroyed()) return false
  if (action === "replace" && typeof arg === "string" && arg) {
    contents.replaceMisspelling(arg)
    return true
  }
  if (action === "learn" && typeof arg === "string" && arg.trim()) {
    return contents.session.addWordToSpellCheckerDictionary(arg.trim())
  }
  if (action === "lookUp" && process.platform === "darwin") {
    contents.showDefinitionForSelection()
    return true
  }
  if (EDIT_ACTIONS.has(action)) {
    contents[action]()
    return true
  }
  return false
}

/** Pick dictionaries where Chromium uses Hunspell. macOS ignores this and detects the language itself. */
function configureSpellLanguages(ses, env = process.env) {
  if (process.platform === "darwin" || !ses || typeof ses.setSpellCheckerLanguages !== "function") return []
  const wanted = String(env.BRAIN2_SPELL_LANGUAGES || "en-US")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
  const available = new Set(ses.availableSpellCheckerLanguages || [])
  const langs = wanted.filter((l) => available.has(l))
  if (langs.length) ses.setSpellCheckerLanguages(langs)
  return langs
}

function registerSpellIpc(ipcMain, ses) {
  ipcMain.handle(SPELL_ACT_IPC_CHANNEL, (event, action, arg) => runSpellAction(event.sender, action, arg))
  configureSpellLanguages(ses)
}

module.exports = { SPELL_MENU_IPC_CHANNEL, SPELL_ACT_IPC_CHANNEL, spellMenuPayload, installSpellMenu, runSpellAction, configureSpellLanguages, registerSpellIpc }
