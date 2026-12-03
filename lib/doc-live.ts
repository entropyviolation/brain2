/**
 * lib/doc-live.ts — Typing shortcuts on the Docs page
 *
 * A finished `[[Title]]` becomes a link, including a title with no page yet.
 * A space after `#`, `-`, `1.`, or `> [!note]` shapes the block. `==mark==`,
 * `**bold**`, `#tag`, and a finished page title become what they name.
 */
import { createTopicAnchor, expandWikiInRoot } from "@/lib/doc-wiki"
import { normalizeTitle } from "@/lib/graph/extract/relation-phrases"

const SKIP = "a, code, pre, aside"

export function applyLiveFormats(root: HTMLElement, opts: { titles?: readonly string[]; selfTitle?: string } = {}): boolean {
  const sel = root.ownerDocument.defaultView?.getSelection?.()
  if (!sel || !sel.isCollapsed || sel.rangeCount === 0 || !sel.anchorNode || !root.contains(sel.anchorNode)) {
    return expandWikiInRoot(root)
  }
  let changed = expandWikiInRoot(root)
  if (!sel.anchorNode || !root.contains(sel.anchorNode)) return changed
  if (applyInlineCloser(sel)) changed = true
  if (!sel.anchorNode || !root.contains(sel.anchorNode)) return changed
  if (applyBlockShortcut(sel)) return true
  if (applyTag(sel)) changed = true
  if (applyTitleLink(sel, opts.titles ?? [], opts.selfTitle ?? "")) changed = true
  return changed
}

function skipped(node: Node | null): boolean {
  const el = node?.nodeType === Node.ELEMENT_NODE ? (node as Element) : node?.parentElement
  return Boolean(el?.closest(SKIP))
}

function blockOf(node: Node): HTMLElement | null {
  let el = node.nodeType === Node.ELEMENT_NODE ? (node as HTMLElement) : node.parentElement
  while (el) {
    if (el.classList.contains("docs-surface") || el.getAttribute("role") === "textbox") return null
    if (/^(P|DIV|H[1-6]|LI|BLOCKQUOTE)$/.test(el.tagName)) return el
    el = el.parentElement
  }
  return null
}

function textBeforeCaret(block: HTMLElement, range: Range): string | null {
  try {
    const probe = range.cloneRange()
    probe.selectNodeContents(block)
    probe.setEnd(range.endContainer, range.endOffset)
    return probe.toString().replace(/\u00a0/g, " ")
  } catch {
    return null
  }
}

function placeCaretAtEnd(el: HTMLElement): void {
  const sel = el.ownerDocument.defaultView?.getSelection?.()
  if (!sel) return
  const range = el.ownerDocument.createRange()
  const text = [...el.childNodes].reverse().find((node) => node.nodeType === Node.TEXT_NODE && (node as Text).data.length > 0) as Text | undefined
  if (text) {
    range.setStart(text, text.data.length)
    range.collapse(true)
  } else {
    range.selectNodeContents(el)
    range.collapse(false)
  }
  sel.removeAllRanges()
  sel.addRange(range)
}

function stripPrefix(block: HTMLElement, prefix: string): void {
  const lead = [...block.childNodes].find((node) => node.nodeType === Node.TEXT_NODE) as Text | undefined
  if (!lead) return
  const normalized = lead.data.replace(/\u00a0/g, " ")
  if (!normalized.startsWith(prefix)) return
  lead.data = lead.data.slice(prefix.length)
  if (!lead.data) lead.remove()
}

function ensureCaretHome(block: HTMLElement): void {
  if (!block.textContent && !block.querySelector("br")) block.appendChild(block.ownerDocument.createElement("br"))
  placeCaretAtEnd(block)
}

function applyInlineCloser(sel: Selection): boolean {
  const node = sel.anchorNode
  if (!node || node.nodeType !== Node.TEXT_NODE || skipped(node)) return false
  const text = node as Text
  const offset = sel.anchorOffset
  const before = text.data.slice(0, offset)
  const rules: { re: RegExp; tag: string; className?: string }[] = [
    { re: /==([^=\n]{1,200})==$/, tag: "mark" },
    { re: /%%([^%\n]{1,400})%%$/, tag: "span", className: "docs-comment" },
    { re: /~~([^~\n]{1,200})~~$/, tag: "s" },
    { re: /\*\*([^*\n]{1,200})\*\*$/, tag: "strong" },
    { re: /`([^`\n]{1,200})`$/, tag: "code" },
    { re: /(^|[^*])\*([^*\n]{1,200})\*$/, tag: "em" },
  ]
  for (const rule of rules) {
    const match = before.match(rule.re)
    if (!match) continue
    const raw = match[0]
    const inner = rule.tag === "em" ? match[2] ?? "" : match[1] ?? ""
    const marker = rule.tag === "em" ? "*" : raw.slice(0, (raw.length - inner.length) / 2)
    const token = `${marker}${inner}${marker}`
    if (!before.endsWith(token)) continue
    const start = offset - token.length
    const el = text.ownerDocument.createElement(rule.tag)
    if (rule.className) el.className = rule.className
    el.textContent = inner
    const tail = text.splitText(offset)
    const mid = text.splitText(start)
    mid.replaceWith(el)
    const range = text.ownerDocument.createRange()
    if (tail.data) range.setStart(tail, 0)
    else range.setStartAfter(el)
    range.collapse(true)
    sel.removeAllRanges()
    sel.addRange(range)
    return true
  }
  return false
}

function applyBlockShortcut(sel: Selection): boolean {
  const node = sel.anchorNode
  if (!node || skipped(node)) return false
  const block = blockOf(node)
  if (!block || block.tagName === "LI" || block.closest("li, pre, table")) return false
  const range = sel.getRangeAt(0)
  const before = textBeforeCaret(block, range)
  if (before == null) return false
  const whole = (block.textContent || "").replace(/\u00a0/g, " ")
  if (before !== whole) return false

  const callout = before.match(/^> \[!(note|tip|warning|info|quote)\]\s*(.*)$/i)
  if (callout) return becomeCallout(block, callout[1].toLowerCase(), callout[2] ?? "")
  const check = before.match(/^[-*+] \[([ xX])\] (.*)$/)
  if (check) {
    const prefix = before.slice(0, before.length - check[2].length)
    return becomeList(block, "check", check[1].toLowerCase() === "x", prefix)
  }
  if (/^(?:---|___|\*\*\*)\s?$/.test(before)) return becomeRule(block)
  const heading = before.match(/^(#{1,6}) (.*)$/)
  if (heading) return becomeHeading(block, heading[1].length, `${heading[1]} `)
  const quote = before.match(/^> (.*)$/)
  if (quote) return becomeQuote(block)
  const ordered = before.match(/^\d+\. (.*)$/)
  if (ordered) return becomeList(block, "ol", false, before.match(/^\d+\. /)![0])
  const bullet = before.match(/^[-*+] (.*)$/)
  if (bullet) return becomeList(block, "ul", false, before.slice(0, 2))
  return false
}

function becomeHeading(block: HTMLElement, level: number, prefix: string): boolean {
  stripPrefix(block, prefix)
  const next = block.ownerDocument.createElement(`h${level}`)
  while (block.firstChild) next.appendChild(block.firstChild)
  block.replaceWith(next)
  ensureCaretHome(next)
  return true
}

function becomeQuote(block: HTMLElement): boolean {
  stripPrefix(block, "> ")
  const quote = block.ownerDocument.createElement("blockquote")
  const p = block.ownerDocument.createElement("p")
  while (block.firstChild) p.appendChild(block.firstChild)
  if (!p.textContent && !p.querySelector("br")) p.appendChild(block.ownerDocument.createElement("br"))
  quote.appendChild(p)
  block.replaceWith(quote)
  placeCaretAtEnd(p)
  return true
}

function becomeCallout(block: HTMLElement, kind: string, title: string): boolean {
  const quote = block.ownerDocument.createElement("blockquote")
  quote.className = "docs-callout"
  quote.setAttribute("data-callout", kind)
  const p = block.ownerDocument.createElement("p")
  const name = title.trim()
  if (name) {
    const strong = block.ownerDocument.createElement("strong")
    strong.textContent = name
    p.appendChild(strong)
  } else {
    p.appendChild(block.ownerDocument.createElement("br"))
  }
  quote.appendChild(p)
  block.replaceWith(quote)
  placeCaretAtEnd(p)
  return true
}

function becomeRule(block: HTMLElement): boolean {
  const hr = block.ownerDocument.createElement("hr")
  const p = block.ownerDocument.createElement("p")
  p.appendChild(block.ownerDocument.createElement("br"))
  block.replaceWith(hr, p)
  placeCaretAtEnd(p)
  return true
}

function becomeList(block: HTMLElement, kind: "ul" | "ol" | "check", checked: boolean, prefix: string): boolean {
  stripPrefix(block, prefix)
  const li = block.ownerDocument.createElement("li")
  if (kind === "check") {
    li.className = "docs-check"
    const tick = block.ownerDocument.createElement("span")
    tick.className = "docs-tick"
    tick.setAttribute("contenteditable", "false")
    tick.dataset.checked = checked ? "1" : "0"
    li.appendChild(tick)
  }
  while (block.firstChild) li.appendChild(block.firstChild)
  if (!li.textContent?.replace(/\u00a0/g, " ").trim() && !li.querySelector("br")) {
    li.appendChild(block.ownerDocument.createElement("br"))
  }
  const list = block.ownerDocument.createElement(kind === "ol" ? "ol" : "ul")
  if (kind === "check") list.className = "docs-checks"
  list.appendChild(li)
  block.replaceWith(list)
  placeCaretAtEnd(li)
  return true
}

function applyTag(sel: Selection): boolean {
  const node = sel.anchorNode
  if (!node || node.nodeType !== Node.TEXT_NODE || skipped(node)) return false
  const text = node as Text
  const before = text.data.slice(0, sel.anchorOffset).replace(/\u00a0/g, " ")
  const match = before.match(/(^|\s)#([A-Za-z][A-Za-z0-9/_-]{1,48}) $/)
  if (!match || before.startsWith("# ")) return false
  const token = `#${match[2]} `
  const start = sel.anchorOffset - token.length
  if (start < 0) return false
  const doc = text.ownerDocument
  const link = doc.createElement("a")
  link.className = "docs-tag"
  link.dataset.tag = match[2]
  link.href = `#tag:${encodeURIComponent(match[2])}`
  link.textContent = `#${match[2]}`
  const tail = text.splitText(sel.anchorOffset)
  const mid = text.splitText(start)
  const space = doc.createTextNode(" ")
  mid.replaceWith(link, space)
  const range = doc.createRange()
  range.setStart(space, 1)
  range.collapse(true)
  sel.removeAllRanges()
  sel.addRange(range)
  if (!tail.data) tail.remove()
  return true
}

const SKIP_TITLE = new Set("the and for you are was not but day".split(" "))

function applyTitleLink(sel: Selection, titles: readonly string[], selfTitle: string): boolean {
  const node = sel.anchorNode
  if (!node || node.nodeType !== Node.TEXT_NODE || skipped(node)) return false
  const text = node as Text
  const offset = sel.anchorOffset
  const before = text.data.slice(0, offset).replace(/\u00a0/g, " ")
  if (!before.endsWith(" ")) return false
  const open = before.lastIndexOf("[[")
  if (open >= 0 && before.lastIndexOf("]]") < open) return false
  const stem = before.slice(0, -1)
  const self = normalizeTitle(selfTitle)
  let hit: { title: string; start: number } | null = null
  for (const title of titles) {
    const name = title.trim().replace(/\s+/g, " ")
    const key = normalizeTitle(name)
    if (name.length < 3 || !key || key === self || SKIP_TITLE.has(key)) continue
    if (stem.length < name.length) continue
    if (stem.slice(stem.length - name.length).toLowerCase() !== name.toLowerCase()) continue
    const start = stem.length - name.length
    const prev = start === 0 ? "" : stem[start - 1] ?? ""
    if (prev && /[\p{L}\p{N}_]/u.test(prev)) continue
    if (!hit || name.length > hit.title.length) hit = { title: name, start }
  }
  if (!hit) return false
  const doc = text.ownerDocument
  const titleEnd = hit.start + hit.title.length
  const tail = text.splitText(offset)
  const between = text.splitText(titleEnd)
  const mid = text.splitText(hit.start)
  const anchor = createTopicAnchor(hit.title, mid.data, "", doc)
  const space = doc.createTextNode(" ")
  mid.replaceWith(anchor, space)
  between.remove()
  const range = doc.createRange()
  if (tail.data) range.setStart(tail, 0)
  else range.setStart(space, 1)
  range.collapse(true)
  sel.removeAllRanges()
  sel.addRange(range)
  if (!tail.data) tail.remove()
  return true
}
