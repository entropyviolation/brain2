/**
 * lib/doc-html.ts — HTML helpers for the Docs WYSIWYG editor
 *
 * Docs store rich HTML in `Item.body` (Notion/Docs-style). Older markdown notes
 * are detected and converted once on load via `renderMarkdown`. `sanitizeDocHtml`
 * allow-lists tags/attrs so paste + PDF ingest stay safe for contenteditable.
 */
import { renderMarkdown } from "@/components/Editor/markdown"
import { isAllowedFont } from "@/lib/google-fonts"
import { decorateDocHtml, expandWikiSyntax } from "@/lib/doc-wiki"

const BLOCK_TAGS = new Set([
  "P",
  "DIV",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "LI",
  "BLOCKQUOTE",
  "PRE",
])

const ALLOWED_TAGS = new Set([
  "P",
  "DIV",
  "BR",
  "SPAN",
  "STRONG",
  "B",
  "EM",
  "I",
  "U",
  "S",
  "STRIKE",
  "DEL",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "UL",
  "OL",
  "LI",
  "BLOCKQUOTE",
  "A",
  "IMG",
  "HR",
  "CODE",
  "PRE",
  "MARK",
  "ASIDE",
  "SUB",
  "SUP",
  "FONT",
  "TABLE",
  "THEAD",
  "TBODY",
  "COLGROUP",
  "COL",
  "TR",
  "TH",
  "TD",
  "CAPTION",
])

const ALLOWED_ATTRS = new Set([
  "href",
  "src",
  "alt",
  "title",
  "style",
  "target",
  "rel",
  "class",
  "colspan",
  "rowspan",
  "width",
  "height",
  "draggable",
  "contenteditable",
  "data-topic",
  "data-heading",
  "data-tag",
  "data-callout",
  "data-checked",
  "data-import-id",
])

/** True when `src` looks like already-authored HTML (vs markdown). */
export function looksLikeHtml(src: string): boolean {
  const t = src.trim()
  if (!t) return false
  return /^<[a-z][\s\S]*>/i.test(t)
}

/** Convert legacy markdown bodies (or empty) into editor HTML. Wiki tokens become links. */
export function bodyToEditorHtml(body: string | undefined | null): string {
  const raw = body ?? ""
  if (!raw.trim()) return "<p><br></p>"
  const rendered = looksLikeHtml(raw) ? raw : renderMarkdown(raw)
  const safe = sanitizeDocHtml(rendered || "")
  return decorateDocHtml(expandWikiSyntax(safe || "<p><br></p>"))
}

/** Escape text for insertion into HTML. */
export function escapeHtmlText(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

function isSafeHref(href: string): boolean {
  const t = href.trim()
  if (/^(https?:|mailto:)/i.test(t)) return true
  if (t.startsWith("#") || t.startsWith("/")) return true
  return !/^[a-z][a-z0-9+.-]*:/i.test(t)
}

function isSafeSrc(src: string): boolean {
  const t = src.trim()
  return /^(https?:|data:image\/(png|jpe?g|gif|webp|svg\+xml);base64,)/i.test(t)
}

function scrubStyle(style: string): string {
  // Drop expressions / urls that aren't http(s)/data images.
  return style
    .replace(/expression\s*\(/gi, "")
    .replace(/javascript:/gi, "")
    .replace(/url\s*\(\s*['"]?\s*(?!https?:|data:image)/gi, "url(")
}

/**
 * Allow-list sanitize for Docs HTML. Runs in the browser via DOMParser when
 * available; falls back to a crude strip on the server/tests without DOM.
 */
export function sanitizeDocHtml(html: string): string {
  if (typeof DOMParser === "undefined") {
    return html.replace(/<script[\s\S]*?<\/script>/gi, "")
  }
  const doc = new DOMParser().parseFromString(`<div id="root">${html}</div>`, "text/html")
  const root = doc.getElementById("root")
  if (!root) return "<p><br></p>"

  const walk = (node: Node) => {
    const children = [...node.childNodes]
    for (const child of children) {
      if (child.nodeType === Node.COMMENT_NODE) {
        child.parentNode?.removeChild(child)
        continue
      }
      // A caret style holds a zero-width space until a letter is typed; it is never saved.
      if (child.nodeType === Node.TEXT_NODE) {
        const text = child as Text
        if (text.data.includes(CARET_MARK)) text.data = text.data.split(CARET_MARK).join("")
        continue
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue
      const el = child as HTMLElement
      if (el.classList.contains("docs-embed-body")) {
        el.remove()
        continue
      }
      const tag = el.tagName.toUpperCase()
      if (!ALLOWED_TAGS.has(tag)) {
        // Unwrap unknown elements (keep children).
        while (el.firstChild) el.parentNode?.insertBefore(el.firstChild, el)
        el.parentNode?.removeChild(el)
        continue
      }
      // Scrub attributes.
      for (const attr of [...el.attributes]) {
        const name = attr.name.toLowerCase()
        if (name.startsWith("on") || !ALLOWED_ATTRS.has(name)) {
          el.removeAttribute(attr.name)
          continue
        }
        if (name === "class") {
          const next = attr.value
            .split(/\s+/)
            .filter((token) => token && token !== "is-unresolved")
            .join(" ")
          if (next) el.setAttribute("class", next)
          else el.removeAttribute("class")
        }
        if (name === "href" && !isSafeHref(attr.value)) el.removeAttribute(attr.name)
        if (name === "src" && !isSafeSrc(attr.value)) el.removeAttribute(attr.name)
        if (name === "style") el.setAttribute("style", scrubStyle(attr.value))
        if (name === "target") el.setAttribute("rel", "noopener noreferrer")
      }
      if (tag === "A" && el.hasAttribute("href")) {
        const href = el.getAttribute("href") ?? ""
        if (href.startsWith("#topic:")) {
          el.removeAttribute("target")
          el.removeAttribute("rel")
        } else {
          el.setAttribute("target", "_blank")
          el.setAttribute("rel", "noopener noreferrer")
        }
      }
      walk(el)
      // An unused caret style (picked, then nothing typed) leaves an empty styled span.
      const styleOnly = [...el.attributes].every((a) => a.name === "style")
      if (tag === "SPAN" && styleOnly && !el.textContent && !el.firstElementChild) el.remove()
    }
  }
  walk(root)
  const out = root.innerHTML.trim()
  return out || "<p><br></p>"
}

/** Plain-text word count from HTML. */
export function htmlWordCount(html: string): number {
  return (htmlToPlainText(html).match(/\S+/g) ?? []).length
}

/** Strip tags for previews / search. */
export function htmlToPlainText(html: string): string {
  if (typeof DOMParser === "undefined") {
    return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
  }
  const doc = new DOMParser().parseFromString(html, "text/html")
  for (const el of doc.body.querySelectorAll("p,h1,h2,h3,h4,h5,h6,li,div,br,tr")) {
    el.append(" ")
  }
  return (doc.body.textContent ?? "").replace(/\s+/g, " ").trim()
}

/** First `max` characters of visible document text. */
export function documentPreviewText(html: string, max = 180): string {
  const text = htmlToPlainText(html)
  if (text.length <= max) return text
  return `${text.slice(0, max).trimEnd()}…`
}

export const DOC_FONT_SIZES = [10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48] as const
/** Typed sizes are kept inside this band. */
export const DOC_FONT_SIZE_MIN = 6
export const DOC_FONT_SIZE_MAX = 96

/** Holds a caret style open until a letter is typed. Stripped on save. */
export const CARET_MARK = "​"

/**
 * True when a range holds every visible letter of `root`. Select all, then a
 * font or size, is a whole-page change, the way other editors treat it.
 */
export function rangeCoversAll(root: HTMLElement, range: Range): boolean {
  if (range.collapsed) return false
  const strip = (s: string) => s.split(CARET_MARK).join("").replace(/\s+/g, "")
  const all = strip(root.textContent ?? "")
  return all.length > 0 && strip(range.toString()) === all
}

/**
 * Split text nodes at the range edges so every in-range text node is fully
 * selected. Wrapping those nodes in spans is then valid even when the
 * selection crosses block tags (h1 + p + h2) — a single outer span cannot
 * legally wrap headings, which is why bulk font changes used to skip blocks.
 */
function splitRangeBoundaries(range: Range): void {
  const start = range.startContainer
  if (start.nodeType === Node.TEXT_NODE) {
    const text = start as Text
    if (range.startOffset > 0 && range.startOffset < text.length) {
      const after = text.splitText(range.startOffset)
      if (range.endContainer === text) {
        range.setEnd(after, range.endOffset - range.startOffset)
      }
      range.setStart(after, 0)
    }
  }
  const end = range.endContainer
  if (end.nodeType === Node.TEXT_NODE) {
    const text = end as Text
    if (range.endOffset > 0 && range.endOffset < text.length) {
      text.splitText(range.endOffset)
    }
  }
}

function textNodesInRange(range: Range): Text[] {
  const ancestor = range.commonAncestorContainer
  const root = ancestor.nodeType === Node.TEXT_NODE ? ancestor.parentNode : ancestor
  if (!root) return []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const out: Text[] = []
  let node: Node | null
  while ((node = walker.nextNode())) {
    const text = node as Text
    if (!text.data) continue
    try {
      if (range.intersectsNode(text)) out.push(text)
    } catch {
      /* detached */
    }
  }
  return out
}

function wrapTextWithStyles(text: Text, styles: Partial<CSSStyleDeclaration>): HTMLElement {
  const parent = text.parentElement
  if (parent && parent.tagName === "SPAN" && parent.childNodes.length === 1) {
    Object.assign(parent.style, styles)
    return parent
  }
  const span = document.createElement("span")
  Object.assign(span.style, styles)
  parent?.insertBefore(span, text)
  span.appendChild(text)
  return span
}

function headingsIntersectingRange(range: Range): HTMLElement[] {
  const ancestor = range.commonAncestorContainer
  const rootEl =
    ancestor.nodeType === Node.ELEMENT_NODE
      ? (ancestor as HTMLElement)
      : ancestor.parentElement
  if (!rootEl) return []
  const found: HTMLElement[] = []
  const maybeRoot = rootEl.closest?.("h1,h2,h3,h4,h5,h6")
  if (maybeRoot) found.push(maybeRoot as HTMLElement)
  for (const heading of rootEl.querySelectorAll("h1,h2,h3,h4,h5,h6")) {
    const el = heading as HTMLElement
    try {
      if (range.intersectsNode(el) && !found.includes(el)) found.push(el)
    } catch {
      /* detached */
    }
  }
  return found
}

/**
 * Apply inline CSS to a range (Google Docs–style highlight formatting) and
 * return the range that now covers the styled text. Works on a kept range, so
 * a phone sheet can style text after the page lost focus and the live
 * selection is gone. A collapsed range gets an empty styled span for the
 * next typed letters.
 */
export function applyInlineStyleToRange(range: Range, styles: Partial<CSSStyleDeclaration>): Range | null {
  if (range.collapsed) {
    // Font, then size, at one caret: add to the caret style already there, no nesting.
    const holder = range.startContainer
    const waiting = holder.nodeType === Node.TEXT_NODE && (holder as Text).data === CARET_MARK ? holder.parentElement : null
    if (waiting?.tagName === "SPAN") {
      Object.assign(waiting.style, styles)
      const next = document.createRange()
      next.setStart(holder, 1)
      next.collapse(true)
      return next
    }
    const span = document.createElement("span")
    Object.assign(span.style, styles)
    span.appendChild(document.createTextNode(CARET_MARK))
    range.insertNode(span)
    const next = document.createRange()
    next.setStart(span.firstChild!, 1)
    next.collapse(true)
    return next
  }

  splitRangeBoundaries(range)
  const nodes = textNodesInRange(range)
  if (nodes.length === 0) return null
  const wrapped = nodes.map((text) => wrapTextWithStyles(text, styles))
  const next = document.createRange()
  next.setStartBefore(wrapped[0]!)
  next.setEndAfter(wrapped[wrapped.length - 1]!)
  return next
}

/**
 * Once letters are typed into a caret style, drop its zero-width space so the
 * arrow keys do not stop on it. The caret stays where it was.
 */
export function dropCaretMarks(root: HTMLElement): void {
  const sel = window.getSelection()
  const caret = sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let node: Node | null
  while ((node = walker.nextNode())) {
    const text = node as Text
    if (!text.data.includes(CARET_MARK) || text.data === CARET_MARK) continue
    const caretHere = caret?.collapsed && caret.startContainer === text ? caret.startOffset : -1
    const before = caretHere >= 0 ? text.data.slice(0, caretHere).split(CARET_MARK).length - 1 : 0
    text.data = text.data.split(CARET_MARK).join("")
    if (caretHere >= 0 && sel) {
      const r = document.createRange()
      r.setStart(text, Math.max(0, caretHere - before))
      r.collapse(true)
      sel.removeAllRanges()
      sel.addRange(r)
    }
  }
}

/** Apply inline CSS to the current selection and keep the styled text selected. */
export function applyInlineStyleToSelection(styles: Partial<CSSStyleDeclaration>): boolean {
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0) return false
  const next = applyInlineStyleToRange(sel.getRangeAt(0), styles)
  if (!next) return false
  sel.removeAllRanges()
  sel.addRange(next)
  return true
}

/**
 * Remove inline CSS properties (for example `font-family`) from every element
 * under `root`, and unwrap spans left with no style. Used for a whole-document
 * font or size change: the page default then shows everywhere.
 */
export function clearInlineStyleIn(root: HTMLElement, props: string[]): void {
  for (const el of [...root.querySelectorAll<HTMLElement>("[style], font")]) {
    for (const prop of props) el.style.removeProperty(prop)
    // Some parsers keep a declaration they could not read; drop it by text too.
    const raw = el.getAttribute("style")
    if (raw && props.some((prop) => raw.includes(prop))) {
      const kept = raw
        .split(";")
        .filter((decl) => !props.includes(decl.split(":")[0]?.trim().toLowerCase() ?? ""))
        .join(";")
      el.setAttribute("style", kept.trim())
    }
    if (el.tagName === "FONT") el.removeAttribute("face")
    if (!el.getAttribute("style")?.trim()) el.removeAttribute("style")
    const bare = (el.tagName === "SPAN" || el.tagName === "FONT") && el.attributes.length === 0
    if (bare) {
      while (el.firstChild) el.parentNode?.insertBefore(el.firstChild, el)
      el.remove()
    }
  }
}

/** Apply font-family to every heading that intersects the selection. */
export function applyFontToNearestHeading(font: string): boolean {
  if (!isAllowedFont(font)) return false
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0) return false
  const range = sel.getRangeAt(0)
  const headings = headingsIntersectingRange(range)
  if (headings.length > 0) {
    for (const el of headings) el.style.fontFamily = `"${font}", sans-serif`
    return true
  }
  document.execCommand("formatBlock", false, "h2")
  return applyInlineStyleToSelection({ fontFamily: `"${font}", sans-serif` })
}

/** Find the block element for the current selection (for toolbar state). */
export function selectionBlockTag(): string | null {
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0) return null
  let node: Node | null = sel.anchorNode
  while (node && node !== document.body) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      const tag = (node as HTMLElement).tagName
      if (BLOCK_TAGS.has(tag)) return tag.toLowerCase()
    }
    node = node.parentNode
  }
  return null
}
