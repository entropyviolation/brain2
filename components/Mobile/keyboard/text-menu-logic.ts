/**
 * components/Mobile/keyboard/text-menu-logic.ts — What the deck's text menu offers, and where it sits.
 *
 * Plain functions, no DOM: the word under the caret, the menu's keys, and its spot on screen.
 */

export type Span = { start: number; end: number }

export type MenuAction = "replace" | "learn" | "cut" | "copy" | "paste" | "select" | "selectAll"
export type MenuItem = { action: MenuAction; label: string; text?: string }

const WORD_CHAR = /[\p{L}\p{M}'’]/u

/** The word the caret sits in or touches, without quote marks at its ends. Null on a space or a number. */
export function wordAt(text: string, caret: number): Span | null {
  let start = Math.max(0, Math.min(caret, text.length))
  let end = start
  while (start > 0 && WORD_CHAR.test(text[start - 1])) start--
  while (end < text.length && WORD_CHAR.test(text[end])) end++
  while (start < end && /['’]/.test(text[start])) start++
  while (end > start && /['’]/.test(text[end - 1])) end--
  if (end - start < 1 || !/\p{L}/u.test(text.slice(start, end))) return null
  return { start, end }
}

/** One word, and nothing else, or null. A selection made by a long-press is one word. */
export function singleWord(text: string): string | null {
  const span = wordAt(text, 0)
  return span && span.start === 0 && span.end === text.length ? text : null
}

export type MenuState = {
  /** Some text is selected. */
  selected: boolean
  /** The field holds any text at all. */
  hasText: boolean
  /** The clipboard holds text. */
  canPaste: boolean
  /** The checker's guesses for a misspelled word, or null when the word is fine. */
  guesses: string[] | null
}

/** The menu's keys, in iOS's order: spelling first, then Cut, Copy, Paste, then the select keys. */
export function menuItems(state: MenuState): MenuItem[] {
  const items: MenuItem[] = []
  if (state.guesses) {
    for (const text of state.guesses) items.push({ action: "replace", label: text, text })
    items.push({ action: "learn", label: "Learn" })
    if (state.guesses.length) return items
  }
  if (state.selected) {
    items.push({ action: "cut", label: "Cut" }, { action: "copy", label: "Copy" })
  }
  if (state.canPaste) items.push({ action: "paste", label: "Paste" })
  if (!state.selected && state.hasText) items.push({ action: "select", label: "Select" })
  if (state.hasText) items.push({ action: "selectAll", label: "Select All" })
  return items
}

export type Box = { width: number; height: number }

/** Room left between the menu and the screen edges, and between the menu and what it points at. */
export const MENU_MARGIN = 8
export const MENU_GAP = 14
/**
 * Room a selection menu leaves: iOS draws a knob above the start handle and below the end handle. The menu used
 * to sit 14px off the touch, on top of the start knob, and a touch there landed on the menu, not the handle.
 */
export const HANDLE_GAP = 34

/**
 * Where the menu goes: centred over the point, above it when it fits under the safe top, else below.
 * It never sits under the deck or off the sides.
 */
export function menuSpot(
  point: { x: number; y: number },
  menu: Box,
  screen: Box,
  safeTop: number,
  deckTop: number,
  gap: number = MENU_GAP,
): { left: number; top: number; below: boolean } {
  const maxLeft = Math.max(MENU_MARGIN, screen.width - menu.width - MENU_MARGIN)
  const left = Math.min(maxLeft, Math.max(MENU_MARGIN, point.x - menu.width / 2))
  const above = point.y - gap - menu.height
  if (above >= safeTop + MENU_MARGIN) return { left, top: above, below: false }
  const floor = Math.min(deckTop, screen.height) - MENU_MARGIN - menu.height
  return { left, top: Math.max(safeTop + MENU_MARGIN, Math.min(point.y + gap, floor)), below: true }
}
