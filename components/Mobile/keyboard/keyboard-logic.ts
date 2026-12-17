/**
 * components/Mobile/keyboard/keyboard-logic.ts — Which board, and how a key writes.
 *
 * The phone shell draws its own keys. This module decides the board from the
 * field. A focused field is written with the browser's own editing command, the
 * same path as a hardware key, so iOS moves its caret (a trailing space shows at
 * once) and undo works. Otherwise it writes through the native value setter, so
 * a React input still sees it.
 */

export type ShiftMode = "off" | "once" | "lock"
export type Board = "letters" | "numbers" | "symbols" | "pad"
export type FieldKind = "text" | "email" | "url" | "pad" | "decimal"
export type ReturnAction = "newline" | "submit" | "next" | "blur"

const TEXT_TYPES = new Set(["", "text", "search", "email", "url", "password", "tel", "number"])

/** Every field under `root` the deck types into, `root` included. */
export function typingFieldsIn(root: Element): HTMLElement[] {
  const found = root.matches(FIELD_SELECTOR) ? [root] : []
  found.push(...root.querySelectorAll(FIELD_SELECTOR))
  return found.map(fieldOf).filter((el): el is HTMLElement => el != null)
}

/**
 * A strip that rides on the deck, such as the Docs format bar
 * (`components/Docs/phone-format-bar.tsx`), marks itself with this attribute.
 * A tap there counts as a tap on the deck: it is not "leaving the field", and
 * the click does not put the deck away.
 */
export const DECK_COMPANION_ATTR = "data-m-kb-companion"
/** A key inside a companion strip that does put the deck away (a hide key). */
export const DECK_LEAVE_ATTR = "data-m-kb-leave"

/** What a field is called, so a copy drawn in its place (a re-render) can be found again. */
export type FieldName = { tag: string; label: string; id: string; name: string; scope: string }

/** The pop-up a node sits in (a Radix dialog or sheet), or "" for the page. */
function scopeOf(el: Element): Element | null {
  return el.closest("[role='dialog'], [role='alertdialog']")
}

export function fieldName(el: HTMLElement): FieldName {
  const scope = scopeOf(el)
  return {
    tag: el.tagName,
    label: el.getAttribute("aria-label") ?? "",
    id: el.id,
    name: el.getAttribute("name") ?? "",
    scope: scope ? scope.getAttribute("aria-label") ?? scope.id ?? "dialog" : "",
  }
}

/**
 * The field now on the page that carries `name`: same tag, same label, id or name, same pop-up, and drawn.
 * Null when there is none, or when the name says nothing (no label, id or name to match).
 */
export function findFieldNamed(name: FieldName, root: ParentNode = document): HTMLElement | null {
  if (!name.label && !name.id && !name.name) return null
  const same: HTMLElement[] = []
  for (const el of root.querySelectorAll<HTMLElement>(name.tag.toLowerCase())) {
    if (!el.isConnected || !typingFieldOrArmed(el)) continue
    const now = fieldName(el)
    if (now.label !== name.label || now.id !== name.id || now.name !== name.name || now.scope !== name.scope) continue
    same.push(el)
  }
  // A drawn copy first (a kept-but-hidden one has no boxes); with no layout at all, the first match.
  return same.find((el) => typeof el.getClientRects === "function" && el.getClientRects().length > 0) ?? same[0] ?? null
}

function typingFieldOrArmed(el: HTMLElement): boolean {
  return fieldOf(el) != null
}

/**
 * A tap beside the field in the same pop-up is not leaving to type somewhere else: the deck stays and the
 * field gets focus back. That covers keys (Send, a quick command, an answer chip, a settings or sound key) and,
 * inside a pop-up, plain text too (a chat message). A close, minimize or hide key, a deck leave key, a link,
 * another field, and anything in another pop-up do leave. On the bare page a tap on plain text still leaves.
 */
export function tapKeepsField(target: EventTarget | null, field: HTMLElement | null): boolean {
  if (!(target instanceof Element) || !field?.isConnected) return false
  if (typingField(target) || leaveKey(target)) return false
  const key = target.closest("button, [role='button'], [role='menuitem'], [role='tab'], [role='switch'], label")
  if (!key) {
    const popup = scopeOf(field)
    return popup != null && scopeOf(target) === popup
  }
  if (key instanceof HTMLButtonElement && key.type === "submit" && key.form && key.form !== (field as HTMLInputElement).form) return false
  const a = scopeOf(key)
  const b = scopeOf(field)
  return a === b
}

/** A link, a deck leave key, or a key that says close, minimize, hide, cancel, done or back. */
export function leaveKey(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  if (target.closest("a[href]") || target.closest(`[${DECK_LEAVE_ATTR}]`)) return true
  const key = target.closest("button, [role='button'], [role='menuitem'], [role='tab'], [role='switch'], label")
  if (!key) return false
  const said = `${key.getAttribute("aria-label") ?? ""} ${key.getAttribute("title") ?? ""} ${key.textContent ?? ""}`.toLowerCase()
  return /\b(close|minimi[sz]e|hide|cancel|done|back)\b|✕|×/.test(said)
}

/** How long after a deck key a tap off the deck still counts as a missed key, not leaving the field. */
export const TYPING_MS = 1200
/** A touch this close above the deck's top edge is a thumb going for the top row. */
export const NEAR_DECK_PX = 20

/**
 * Set on `<html>` while the keycap deck is mounted (the iPhone app). A field
 * that focuses itself on open reads this and arms before that focus, so iOS
 * never opens its own keyboard.
 */
export const DECK_MOUNTED_ATTR = "data-m-kb"

export function markDeckMounted(root: HTMLElement, on: boolean): void {
  if (on) root.setAttribute(DECK_MOUNTED_ATTR, "1")
  else root.removeAttribute(DECK_MOUNTED_ATTR)
}

export function deckIsMounted(root: Element | null | undefined): boolean {
  return root?.getAttribute(DECK_MOUNTED_ATTR) === "1"
}

/** Hide the system keyboard on this field. The deck types instead. */
export function armForDeck(el: HTMLElement): void {
  if (el.dataset.mKbArmed !== "1") {
    el.dataset.mKbSavedMode = el.getAttribute("inputmode") ?? ""
    el.dataset.mKbArmed = "1"
  }
  if (el.getAttribute("inputmode") !== "none") el.setAttribute("inputmode", "none")
}

export type TapBox = { top: number; right: number; bottom: number; left: number }

const DECK_TAP_SELECTOR = ".m-keyboard, .m-keyboard-shield, .m-text-menu"

function boxHasSize(box: TapBox): boolean {
  return box.bottom > box.top && box.right > box.left
}

/**
 * A tap that must not dismiss a dialog. It hit the deck, its shield, or the
 * text menu, or it landed in the deck's box (iOS sometimes delivers a key tap
 * to the scrim underneath, still at the key's coordinates). A box with no
 * size does not count, so an unlaid-out deck cannot swallow every tap.
 */
export function outsideTapIsDeck(target: EventTarget | null, point: { x: number; y: number } | null, deck: TapBox | null): boolean {
  if (target instanceof Element && (target.closest(DECK_TAP_SELECTOR) || onDeckCompanion(target))) return true
  if (!point || !deck || !boxHasSize(deck)) return false
  return point.x >= deck.left && point.x <= deck.right && point.y >= deck.top - NEAR_DECK_PX && point.y <= deck.bottom + 8
}

/** The system keyboard covers at least this much before a tap in that band is a key, not the scrim. */
export const SYSTEM_KEYBOARD_MIN_PX = 120

export function outsideTapIsSystemKeyboard(pointY: number, viewport: { height: number; offsetTop: number }, windowHeight: number): boolean {
  if (windowHeight - viewport.height < SYSTEM_KEYBOARD_MIN_PX) return false
  return pointY >= viewport.offsetTop + viewport.height - 8
}

/**
 * True when a tap off the deck is a slip while typing: it came within `TYPING_MS` of the last key, or landed
 * within `NEAR_DECK_PX` above the deck. A leave key (close, hide, back, a link) or another field still leaves.
 */
export function typingSlip(target: EventTarget | null, sinceKeyMs: number, y: number | null, deckTop: number | null): boolean {
  if (typingField(target) || leaveKey(target)) return false
  if (sinceKeyMs >= 0 && sinceKeyMs < TYPING_MS) return true
  return y != null && deckTop != null && y >= deckTop - NEAR_DECK_PX
}

/**
 * A hide tap this soon after another key is a slip, not a request. The close log (2026-12-02) caught 11 of 11
 * hide closes landing 7–500 ms after a letter, space or board key: the hide cap sits between space and return.
 */
export const HIDE_SLIP_MS = 900

/** True when a hide tap should be ignored: another key came just before it. A second hide in a row still hides. */
export function hideIsSlip(sincePreviousKeyMs: number, previousKey: string): boolean {
  return sincePreviousKeyMs >= 0 && sincePreviousKeyMs < HIDE_SLIP_MS && previousKey !== "hide keyboard"
}

/**
 * A mic tap that would start dictation this soon after another key is a slip too (2026-12-02: once hide moved,
 * the mic cap took its place beside space and caught the same slipped taps). Stopping dictation is never a slip.
 */
export function micIsSlip(sincePreviousKeyMs: number, previousKey: string): boolean {
  return sincePreviousKeyMs >= 0 && sincePreviousKeyMs < HIDE_SLIP_MS && previousKey !== "dictate"
}

/** True for a touch on a companion strip, except on its leave key. */
export function onDeckCompanion(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  return target.closest(`[${DECK_COMPANION_ATTR}]`) != null && target.closest(`[${DECK_LEAVE_ATTR}]`) == null
}

const FIELD_SELECTOR = "input, textarea, [contenteditable]"

export function typingField(target: EventTarget | null): HTMLElement | null {
  const el = fieldOf(target)
  if (!el) return null
  if (!el.dataset.mKbArmed && (el.getAttribute("inputmode") || "").toLowerCase() === "none") return null
  return el
}

function fieldOf(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof HTMLElement)) return null
  if (target instanceof HTMLTextAreaElement) {
    return target.disabled || target.readOnly ? null : target
  }
  if (target instanceof HTMLInputElement) {
    if (target.disabled || target.readOnly) return null
    const type = (target.type || "text").toLowerCase()
    return TEXT_TYPES.has(type) ? target : null
  }
  if (target.isContentEditable && target.getAttribute("contenteditable") !== "false") return target
  return null
}

export function keyboardKind(el: HTMLElement, savedInputMode = ""): FieldKind {
  const mode = savedInputMode.toLowerCase()
  if (el instanceof HTMLInputElement) {
    if (el.type === "tel" || mode === "tel" || mode === "numeric") return "pad"
    if (el.type === "number" || mode === "decimal") return "decimal"
    if (el.type === "email" || mode === "email") return "email"
    if (el.type === "url" || mode === "url") return "url"
  }
  if (mode === "tel" || mode === "numeric") return "pad"
  if (mode === "decimal") return "decimal"
  if (mode === "email") return "email"
  if (mode === "url") return "url"
  return "text"
}

export function boardForKind(kind: FieldKind): Board {
  return kind === "pad" || kind === "decimal" ? "pad" : "letters"
}

export function cycleShift(mode: ShiftMode, quick: boolean): ShiftMode {
  if (mode === "lock") return "off"
  if (mode === "once") return quick ? "lock" : "off"
  return "once"
}

export function afterLetter(mode: ShiftMode): ShiftMode {
  return mode === "once" ? "off" : mode
}

/** True when this letter should go in as a capital without Shift held. */
export function autoCap(el: HTMLElement): boolean {
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return false
  const raw = (el.getAttribute("autocapitalize") || "").toLowerCase()
  if (raw === "off" || raw === "none") return false
  if (raw === "characters") return true
  if (el instanceof HTMLInputElement) {
    const hint = (el.autocomplete || "").toLowerCase()
    if (hint.includes("username") || hint.includes("email")) return false
  }
  const typed = el instanceof HTMLInputElement ? el.type : "text"
  if (["email", "url", "password", "tel", "number"].includes(typed) && raw !== "words" && raw !== "sentences" && raw !== "on") {
    return false
  }
  if (["email", "url", "password", "tel", "number"].includes(typed) && !raw) return false
  const value = el.value
  let start = value.length
  try {
    if (el.selectionStart != null) start = el.selectionStart
  } catch {
    start = value.length
  }
  const before = value.slice(0, start)
  if (raw === "words") return before.length === 0 || /\s$/u.test(before)
  return before.length === 0 || /[.!?]\s+$/u.test(before)
}

export function letterGlyph(letter: string, shift: ShiftMode, cap: boolean): string {
  return shift !== "off" || cap ? letter.toUpperCase() : letter
}

export function returnKey(el: HTMLElement): { label: string; action: ReturnAction } {
  if (el instanceof HTMLTextAreaElement || el.isContentEditable) {
    return { label: "return", action: "newline" }
  }
  if (!(el instanceof HTMLInputElement)) return { label: "done", action: "blur" }
  const hint = (el.enterKeyHint || "").toLowerCase()
  if (hint === "next") return { label: "next", action: "next" }
  if (hint === "search" || el.type === "search") return { label: "search", action: "submit" }
  if (hint === "send") return { label: "send", action: "submit" }
  if (hint === "go" || el.type === "url") return { label: "go", action: "submit" }
  if (el.form) return { label: "return", action: "submit" }
  return { label: "done", action: "blur" }
}

export function insertText(el: HTMLElement, text: string): void {
  if (!text) return
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    const value = el.value
    const range = caretOf(el) ?? { start: value.length, end: value.length }
    let chunk = text
    if (el.maxLength >= 0) {
      const room = el.maxLength - (value.length - (range.end - range.start))
      if (room <= 0) return
      chunk = text.slice(0, room)
    }
    if (!chunk || editNatively(el, "insertText", chunk)) return
    const next = value.slice(0, range.start) + chunk + value.slice(range.end)
    writeValue(el, next, range.start + chunk.length, chunk, "insertText")
    return
  }
  if (el.isContentEditable) {
    const wrote = document.execCommand?.("insertText", false, text)
    if (!wrote) insertIntoSelection(text)
  }
}

/** Dictation spot: where the words go, with a space before them when the text runs on. */
export function dictationAnchor(el: HTMLElement): { start: number; lead: string } {
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return { start: 0, lead: "" }
  const start = caretOf(el)?.end ?? el.value.length
  const before = el.value.slice(0, start)
  return { start, lead: before && !/\s$/.test(before) ? " " : "" }
}

/** Swap `removeLength` characters at `start` for `text`. Dictation rewrites its words as they firm up. */
export function spliceText(el: HTMLElement, start: number, removeLength: number, text: string): void {
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) {
    if (el.isContentEditable && removeLength === 0) insertText(el, text)
    return
  }
  const value = el.value
  const from = Math.min(start, value.length)
  if (document.activeElement === el) {
    try {
      el.setSelectionRange(from, Math.min(from + removeLength, value.length))
    } catch {
      /* type=number has no caret */
    }
    if (text ? editNatively(el, "insertText", text) : removeLength === 0 || editNatively(el, "delete")) return
  }
  const next = value.slice(0, from) + text + value.slice(from + removeLength)
  writeValue(el, next, from + text.length, text, "insertReplacementText")
}

export function backspace(el: HTMLElement): void {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    const value = el.value
    const range = caretOf(el) ?? { start: value.length, end: value.length }
    const cut = deleteBefore(value, range.start, range.end)
    if (cut.value === value && cut.caret === range.start) return
    if (editNatively(el, "delete")) return
    writeValue(el, cut.value, cut.caret, null, "deleteContentBackward")
    return
  }
  if (el.isContentEditable) document.execCommand?.("delete", false)
}

export function runReturn(el: HTMLElement, action: ReturnAction): void {
  if (action === "newline") {
    insertText(el, "\n")
    return
  }
  if (action === "next") {
    const root = el.closest("form") ?? document.body
    const fields = [...root.querySelectorAll("input, textarea, [contenteditable='true'], [contenteditable='']")].filter(
      (node): node is HTMLElement => typingField(node) != null || (node instanceof HTMLElement && fieldOf(node) != null),
    )
    const index = fields.indexOf(el)
    const next = fields[index + 1]
    if (next) next.focus()
    else el.blur()
    return
  }
  if (action === "submit" && el instanceof HTMLInputElement && el.form) {
    el.form.requestSubmit()
    return
  }
  el.blur()
}

export type CaretRange = { start: number; end: number }

/** The caret range now, or null when the field type has no caret. */
export function readCaret(el: HTMLInputElement | HTMLTextAreaElement): CaretRange | null {
  return caretOf(el)
}

/**
 * After a fresh focus on a re-rendered copy, put the caret back.
 * Jump to the end only when there is no saved range.
 */
export function restoreCaret(el: HTMLInputElement | HTMLTextAreaElement, saved: CaretRange | null | undefined): void {
  const len = el.value.length
  if (saved == null) {
    try {
      el.setSelectionRange(len, len)
    } catch {
      /* types without a caret */
    }
    return
  }
  try {
    el.setSelectionRange(Math.min(saved.start, len), Math.min(saved.end, len))
  } catch {
    /* types without a caret */
  }
}

/** How far the nearest scroll parent must move so `fieldBottom` clears the deck. */
export function revealScrollAmount(fieldBottom: number, keyboardHeight: number, viewportHeight: number, margin = 16): number {
  return Math.max(0, fieldBottom - (viewportHeight - keyboardHeight - margin))
}

/** Viewport Y of the caret line (or the field bottom for a one-line input). */
export function caretRevealBottom(el: HTMLElement): number {
  const rect = el.getBoundingClientRect()
  if (el instanceof HTMLTextAreaElement) {
    const caret = caretOf(el)
    if (!caret) return rect.bottom
    const style = getComputedStyle(el)
    const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.35
    const padTop = parseFloat(style.paddingTop) || 0
    const borderTop = parseFloat(style.borderTopWidth) || 0
    const lines = el.value.slice(0, caret.end).split("\n").length
    return rect.top + padTop + borderTop + lines * lineHeight - el.scrollTop
  }
  if (el instanceof HTMLInputElement) return rect.bottom
  if (el.isContentEditable) {
    const sel = document.getSelection()
    if (sel?.rangeCount) {
      const caretRect = sel.getRangeAt(0).getBoundingClientRect()
      if (caretRect.height > 0) return caretRect.bottom
    }
  }
  return rect.bottom
}

/**
 * Lift the field above the deck, and only as far as needed. Only its nearest
 * scrolling box moves; the page itself moves only when the field is not inside a
 * fixed layer (a dialog). `scrollIntoView` scrolled every ancestor, and on iOS
 * that jerked the whole screen down under the status bar.
 */
export function revealField(el: HTMLElement, keyboardHeight: number): void {
  const bottom = caretRevealBottom(el)
  const over = revealScrollAmount(bottom, keyboardHeight, window.innerHeight)
  if (over <= 0) return
  const box = scrollParent(el)
  if (box) box.scrollBy({ top: over, behavior: "smooth" })
  else if (!inFixedLayer(el)) window.scrollBy({ top: over, behavior: "smooth" })
}

function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node)
    if (/(auto|scroll|overlay)/.test(overflowY) && node.scrollHeight > node.clientHeight) return node
  }
  return null
}

function inFixedLayer(el: HTMLElement): boolean {
  for (let node: HTMLElement | null = el; node; node = node.parentElement) {
    if (getComputedStyle(node).position === "fixed") return true
  }
  return false
}

/** Type through the browser's editor. Only a focused field; false when it did not take. */
function editNatively(el: HTMLElement, command: "insertText" | "delete", text?: string): boolean {
  if (document.activeElement !== el || typeof document.execCommand !== "function") return false
  try {
    return document.execCommand(command, false, text)
  } catch {
    return false
  }
}

function caretOf(el: HTMLInputElement | HTMLTextAreaElement): { start: number; end: number } | null {
  try {
    if (el.selectionStart == null || el.selectionEnd == null) return null
    return { start: el.selectionStart, end: el.selectionEnd }
  } catch {
    return null
  }
}

function deleteBefore(value: string, start: number, end: number): { value: string; caret: number } {
  if (start !== end) return { value: value.slice(0, start) + value.slice(end), caret: start }
  if (start <= 0) return { value, caret: 0 }
  const chars = Array.from(value.slice(0, start))
  chars.pop()
  const before = chars.join("")
  return { value: before + value.slice(end), caret: before.length }
}

function writeValue(
  el: HTMLInputElement | HTMLTextAreaElement,
  next: string,
  caret: number,
  data: string | null,
  inputType: string,
): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const set = Object.getOwnPropertyDescriptor(proto, "value")?.set
  if (set) set.call(el, next)
  else el.value = next
  try {
    el.setSelectionRange(caret, caret)
  } catch {
    /* type=number has no caret */
  }
  let event: Event
  try {
    event = new InputEvent("input", { bubbles: true, data, inputType })
  } catch {
    event = new Event("input", { bubbles: true })
  }
  el.dispatchEvent(event)
}

function insertIntoSelection(text: string): void {
  const sel = document.getSelection()
  if (!sel || sel.rangeCount === 0) return
  const range = sel.getRangeAt(0)
  range.deleteContents()
  const node = document.createTextNode(text)
  range.insertNode(node)
  range.setStartAfter(node)
  range.collapse(true)
  sel.removeAllRanges()
  sel.addRange(range)
}

export type KeyRect = { left: number; top: number; right: number; bottom: number }

/**
 * The key a touch belongs to: the one under it, else the nearest one. The
 * gaps between caps and the deck's edges have no dead zone, the same as the
 * system keyboard. Returns -1 with no keys.
 */
export function nearestKey(rects: readonly KeyRect[], x: number, y: number): number {
  let best = -1
  let bestDistance = Infinity
  rects.forEach((rect, index) => {
    const dx = Math.max(rect.left - x, 0, x - rect.right)
    const dy = Math.max(rect.top - y, 0, y - rect.bottom)
    // A row is closer than a column: a slip off a key is usually sideways.
    const distance = dx * dx + 4 * dy * dy
    if (distance < bestDistance) {
      best = index
      bestDistance = distance
    }
  })
  return best
}
