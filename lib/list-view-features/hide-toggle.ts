/**
 * lib/list-view-features/hide-toggle.ts — A Default-view button that hides rows by attribute values (pure)
 *
 * The button is a filled `hide-toggle` feature (`catalog.ts`). Pressed, a row is hidden when every match holds:
 * the attribute's text equals the value, without case. A multi-value hits when any entry equals it. Yes/no and
 * numbers compare by meaning ("yes" hits a checked box; "1,000" hits 1000). The Lists BIMBY only fills the slots;
 * `readHideButton` turns the sentence into those slots before names are resolved to ids.
 */

export interface HidePair {
  attr: string
  value: string
}

export type HideButtonRead =
  | { error: string }
  | { hideLabel?: string; showLabel?: string; pairs: HidePair[] }

const YES = new Set(["yes", "y", "true", "on", "1"])
const NO = new Set(["no", "n", "false", "off", "0"])

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim()
const clean = (s: string) => s.trim().replace(/^["“”'‘’]+|["“”'‘’]+$/g, "").trim()

function looksNumeric(w: string): boolean {
  return /^-?\d[\d,]*(?:\.\d+)?$/.test(w.trim())
}

/** Every text a stored attribute value can be compared as. */
export function textsOf(stored: unknown): string[] {
  if (stored == null || stored === "") return []
  if (typeof stored === "boolean") return [stored ? "yes" : "no"]
  if (typeof stored === "number") return [String(stored)]
  if (typeof stored === "string") return [stored]
  if (Array.isArray(stored)) return stored.flatMap(textsOf)
  if (typeof stored === "object") {
    const o = stored as Record<string, unknown>
    if (typeof o.name === "string") return [o.name]
    if (typeof o.current === "number") return [String(o.current)]
  }
  return []
}

/** True when this stored value is the one the button was asked to hide. */
export function valueHits(stored: unknown, wanted: string): boolean {
  const w = norm(wanted)
  if (!w) return false
  const texts = textsOf(stored).map(norm).filter(Boolean)
  if (texts.some((t) => t === w)) return true
  if (YES.has(w) && texts.some((t) => YES.has(t))) return true
  if (NO.has(w) && texts.some((t) => NO.has(t))) return true
  if (looksNumeric(wanted)) {
    const n = Number(wanted.replace(/,/g, ""))
    if (texts.some((t) => looksNumeric(t) && Number(t.replace(/,/g, "")) === n)) return true
  }
  return false
}

/** A row is hidden when every match holds. No matches hides nothing. */
export function rowMatchesHide(
  attributes: Record<string, unknown> | undefined,
  matches: readonly { attributeId: string; value: string }[],
): boolean {
  if (!matches.length) return false
  return matches.every((m) => valueHits(attributes?.[m.attributeId], m.value))
}

function swapHide(hide: string): string {
  if (!/^\s*hide\b/i.test(hide)) return `Show ${hide}`
  return hide.replace(/^(\s*)(hide)\b/i, (_, sp: string, word: string) => {
    const next = word === word.toUpperCase() ? "SHOW" : word[0] === word[0]!.toUpperCase() ? "Show" : "show"
    return sp + next
  })
}

/** The two legends: the person's words, or "Hide <value>" / "Show <value>" when they named none. */
export function hideLegends(
  read: { hideLabel?: string; showLabel?: string },
  pairs: readonly { value: string }[],
): { label: string; showLabel: string } {
  const fromValue = pairs.length === 1 ? `Hide ${pairs[0]!.value}` : "Hide matches"
  const label = (read.hideLabel?.trim() || fromValue).slice(0, 80)
  const showLabel = (read.showLabel?.trim() || swapHide(label)).slice(0, 80)
  return { label, showLabel }
}

const BUTTON = /\b(?:button|toggle)\b/i
const HIDE = /\b(?:hide|hides|hiding|hidden|filter(?:s|ing)?(?:\s+out)?|exclude|leave\s+out)\b/i
const ADD = /\b(?:add|create|make|put|build|set\s+up|give|want|need|like|hook)\b/i
const ON_VIEW = /\bdefault\s+view\b/i

const SHAPE = `add a button "hide built" which hides items with status = built (toggle hide built/show built)`

function readToggle(t: string): { hide?: string; show?: string; rest: string } {
  const paren = /\(\s*toggle(?:\s+between)?\s+([^)]+?)\s*\)/i.exec(t)
  const bare = !paren ? /\btoggle(?:\s+between)?\s+(.+?\s*(?:\/|\||\bor\b|\band\b)\s+.+)$/i.exec(t) : null
  const raw = paren?.[1] ?? bare?.[1]
  const hit = paren?.[0] ?? bare?.[0]
  if (!raw || !hit) return { rest: t }
  const parts = raw.split(/\s*(?:\/|\||\bor\b|\band\b)\s*/).map(clean).filter(Boolean)
  let hide: string | undefined
  let show: string | undefined
  if (parts.length >= 2) {
    hide = parts.find((p) => /^hide\b/i.test(p)) ?? parts[0]
    show = parts.find((p) => /^show\b/i.test(p) && p !== hide) ?? parts.find((p) => p !== hide) ?? parts[1]
  }
  return { hide, show, rest: t.replace(hit, " ").replace(/\s{2,}/g, " ").trim() }
}

function legendQuote(t: string): string | undefined {
  const labeled = /\b(?:label(?:l)?ed|called|named|titled)\s*:?\s*["“”'‘’]([^"“”'‘’]+)["“”'‘’]/i.exec(t)
  if (labeled) return labeled[1]!.trim()
  for (const m of t.matchAll(/["“”'‘’]([^"“”'‘’]+)["“”'‘’]/g)) {
    const i = m.index ?? 0
    const before = t.slice(Math.max(0, i - 14), i)
    const after = t.slice(i + m[0].length, i + m[0].length + 8)
    if (/(?:=|:|\bis)\s*$/i.test(before)) continue
    if (/^\s*(?:=|:|\bis\b)/i.test(after)) continue
    if (/\blist\s*$/i.test(before) || /^\s*list\b/i.test(after)) continue
    return m[1]!.trim()
  }
  const plain = /\bbutton\s+(?:to\s+(?:the\s+)?default\s+view\s+)?([a-zA-Z][\w ]{0,40}?)\s+(?:which|that)\b/i.exec(t)
  const words = plain?.[1]?.trim()
  if (words && !/^(?:to|on|in|for|the|a|an)$/i.test(words)) return words
  return undefined
}

const STOP = new Set(["with", "where", "whose", "having", "when", "which", "that", "hides", "hide", "hiding", "hidden", "filter", "filters", "items", "item", "rows", "row", "entries", "entry", "and", "the", "their", "its", "a", "an", "is", "for", "whose"])

function attrWords(raw: string): string {
  return clean(raw).replace(/^(?:the|their|its)\s+/i, "").replace(/\s+(?:attribute|field|column|property)$/i, "").trim()
}

/** The attribute named just before an operator: the words after the last "with" / "and" / "which". */
function trailingAttr(before: string): string | null {
  const m = /([A-Za-z][\w'’-]{0,40}(?:\s+[A-Za-z][\w'’-]{0,40}){0,4})\s*$/.exec(before)
  if (!m) return null
  const words = m[1]!.split(/\s+/)
  let start = 0
  words.forEach((w, i) => {
    if (STOP.has(w.toLowerCase())) start = i + 1
  })
  const kept = words.slice(start)
  return kept.length ? attrWords(kept.join(" ")) : null
}

/**
 * Attribute = value pairs, in order. The name is the words immediately before `=`, `:`, `is`, or `equals`,
 * so "which hides items with status = built and owner = Ada" is status and owner, not the whole clause.
 */
export function hidePairs(text: string): HidePair[] {
  const out: HidePair[] = []
  const op = /\s*(?:=|:|\bequals\b|\bis\b)\s*/gi
  for (const m of text.matchAll(op)) {
    const at = m.index ?? 0
    const attr = trailingAttr(text.slice(0, at))
    const after = text.slice(at + m[0].length)
    const val = /^(["“”'‘’]?)([^"“”'‘’\n;,)=]+?)\1(?=\s*(?:and\b|,|;|\)|$))/i.exec(after)
    const value = clean(val?.[2] ?? "").replace(/[.,]+$/g, "").trim()
    if (!attr || !value) continue
    if (/^(?:toggle|button|default|view)$/i.test(attr)) continue
    if (out.some((p) => p.attr.toLowerCase() === attr.toLowerCase())) continue
    out.push({ attr, value })
  }
  return out
}

/**
 * A request to put a hide/show button on a list's Default view, or null when the line is not one.
 * An error is a button line that does not say what to hide.
 */
export function readHideButton(text: string): HideButtonRead | null {
  const t = text.trim()
  if (!t || t.split("\n").filter((l) => l.trim()).length > 2) return null
  const buttonish = BUTTON.test(t) || (ON_VIEW.test(t) && HIDE.test(t))
  if (!buttonish || !ADD.test(t)) return null
  if (!HIDE.test(t)) {
    if (ON_VIEW.test(t) && BUTTON.test(t)) {
      return { error: `A button on Default view hides rows that match. Say which, for example: ${SHAPE}.` }
    }
    return null
  }
  const toggled = readToggle(t)
  const pairs = hidePairs(toggled.rest)
  if (!pairs.length) {
    return { error: `Which items should the button hide? Name each attribute and value, for example status = built. Several go together with and: status = built and owner = Ada.` }
  }
  const quoted = legendQuote(toggled.rest)
  return {
    hideLabel: toggled.hide ?? quoted,
    showLabel: toggled.show,
    pairs,
  }
}
