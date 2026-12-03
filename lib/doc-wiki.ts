/**
 * lib/doc-wiki.ts — Wiki links, embeds, tags, and title mentions in Docs
 *
 * `[[Title]]` is a page link. The page does not have to exist yet: the link
 * is still a link, and opening it creates the page. `[[Title|alias]]`,
 * `[[Title#Heading]]`, and `![[Title]]` are the same family. Renaming a page
 * rewrites the links that name it.
 */
import { normalizeTitle } from "@/lib/graph/extract/relation-phrases"

const SKIP_PARENT = "a, code, pre, aside, textarea"

/** Titles this short, or this ordinary, stay prose until someone writes `[[ ]]`. */
const SKIP_TITLE = new Set(
  "a an the of and or to in on for with from by at as is are was were be it its this that not but if then so than too very just your you our we they them their what which who how all any can will day".split(
    /\s+/,
  ),
)

/**
 * `[[relation::Title#Heading|alias]]` → the page title, an optional heading
 * in that page, and the visible alias. A heading with no title (`[[#Heading]]`)
 * is a heading in the page that holds the link.
 */
export function parseWikiInner(inner: string): { title: string; alias: string; heading: string } | null {
  let rest = inner.trim()
  if (!rest) return null
  const cut = rest.indexOf("::")
  if (cut >= 0) rest = rest.slice(cut + 2).trim()
  const bar = rest.indexOf("|")
  const head = (bar >= 0 ? rest.slice(0, bar) : rest).trim()
  const aliasRaw = (bar >= 0 ? rest.slice(bar + 1) : "").trim()
  const hash = head.indexOf("#")
  const title = (hash >= 0 ? head.slice(0, hash) : head).trim()
  const heading = (hash >= 0 ? head.slice(hash + 1) : "").trim()
  if ((!title && !heading) || title.length > 180 || heading.length > 180) return null
  const alias = aliasRaw || title || heading
  return { title, alias, heading }
}

export function wikiTarget(title: string, heading = ""): string {
  if (title && heading) return `${title}#${heading}`
  return title || heading
}

export function createTopicAnchor(title: string, alias: string, heading = "", doc: Document = document): HTMLAnchorElement {
  const a = doc.createElement("a")
  a.className = "docs-topic"
  if (title) a.dataset.topic = title
  if (heading) a.dataset.heading = heading
  const target = wikiTarget(title, heading)
  a.href = title ? `#topic:${encodeURIComponent(title)}` : `#heading:${encodeURIComponent(heading)}`
  a.textContent = alias || target
  return a
}

export function createTopicEmbed(title: string, doc: Document = document): HTMLElement {
  const aside = doc.createElement("aside")
  aside.className = "docs-embed"
  aside.setAttribute("contenteditable", "false")
  aside.dataset.topic = title
  const name = doc.createElement("span")
  name.className = "docs-embed-title"
  name.textContent = title
  aside.appendChild(name)
  return aside
}

function inSkipped(node: Node | null): boolean {
  const el = node?.nodeType === Node.ELEMENT_NODE ? (node as Element) : node?.parentElement
  return Boolean(el?.closest(SKIP_PARENT))
}

/** Turn complete `[[wiki]]` and `![[embed]]` tokens in text into links. */
export function expandWikiInRoot(root: HTMLElement): boolean {
  const doc = root.ownerDocument
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  let current: Node | null
  while ((current = walker.nextNode())) nodes.push(current as Text)
  let changed = false
  for (const text of nodes) {
    if (!text.isConnected || !text.data.includes("[[") || inSkipped(text)) continue
    if (expandWikiText(text)) changed = true
  }
  return changed
}

function expandWikiText(text: Text): boolean {
  const data = text.data
  const re = /(!)?\[\[([^\[\]\n]+?)\]\]/g
  const matches: RegExpExecArray[] = []
  let found: RegExpExecArray | null
  while ((found = re.exec(data))) matches.push(found)
  if (matches.length === 0) return false

  const sel = text.ownerDocument.defaultView?.getSelection?.() ?? null
  const caretHere = Boolean(sel && sel.rangeCount > 0 && sel.isCollapsed && sel.anchorNode === text)
  const caretOff = caretHere ? sel!.anchorOffset : -1

  const frag = text.ownerDocument.createDocumentFragment()
  let last = 0
  let caretNode: Node | null = null
  let caretPos = 0
  let caretAfter: Node | null = null

  const addText = (slice: string, start: number) => {
    if (!slice) return
    const node = text.ownerDocument.createTextNode(slice)
    frag.appendChild(node)
    if (caretOff >= start && caretOff <= start + slice.length) {
      caretNode = node
      caretPos = caretOff - start
      caretAfter = null
    }
  }

  for (const match of matches) {
    const start = match.index
    const end = start + match[0].length
    addText(data.slice(last, start), last)
    const parsed = parseWikiInner(match[2] ?? "")
    let el: HTMLElement | null = null
    if (parsed && match[1]) {
      if (parsed.title) el = createTopicEmbed(parsed.title, text.ownerDocument)
    } else if (parsed) {
      el = createTopicAnchor(parsed.title, parsed.alias, parsed.heading, text.ownerDocument)
    }
    if (!el) {
      addText(match[0], start)
    } else {
      frag.appendChild(el)
      if (caretOff >= start && caretOff <= end) {
        caretNode = null
        caretAfter = el
      }
    }
    last = end
  }
  addText(data.slice(last), last)
  text.parentNode?.insertBefore(frag, text)
  text.remove()

  if (caretHere && sel) {
    const range = text.ownerDocument.createRange()
    // Set inside closures, so TypeScript narrows these to null here without the casts.
    const node = caretNode as Node | null
    const after = caretAfter as Node | null
    if (node) range.setStart(node, Math.min(caretPos, node.textContent?.length ?? 0))
    else if (after) range.setStartAfter(after)
    else return true
    range.collapse(true)
    sel.removeAllRanges()
    sel.addRange(range)
  }
  return true
}

/** String form of `expandWikiInRoot`, for load and paste. */
export function expandWikiSyntax(html: string): string {
  if (!html || !html.includes("[[") || typeof DOMParser === "undefined") return html
  const doc = new DOMParser().parseFromString(`<div id="root">${html}</div>`, "text/html")
  const root = doc.getElementById("root")
  if (!root) return html
  expandWikiInRoot(root)
  return root.innerHTML
}

/** Checklists and callouts that arrived as markdown text. */
export function decorateDocHtml(html: string): string {
  if (typeof DOMParser === "undefined") return html
  if (!html.includes("[ ]") && !html.includes("[x]") && !html.includes("[X]") && !html.includes("[!")) return html
  const doc = new DOMParser().parseFromString(`<div id="root">${html}</div>`, "text/html")
  const root = doc.getElementById("root")
  if (!root) return html

  for (const li of [...root.querySelectorAll("li")]) {
    if (li.querySelector(".docs-tick")) continue
    const raw = li.innerHTML
    const mark = raw.match(/^\[([ xX])\](?:\s|&nbsp;)*/)
    if (!mark) continue
    li.innerHTML = raw.slice(mark[0].length)
    const tick = doc.createElement("span")
    tick.className = "docs-tick"
    tick.setAttribute("contenteditable", "false")
    tick.dataset.checked = mark[1].toLowerCase() === "x" ? "1" : "0"
    li.classList.add("docs-check")
    li.insertBefore(tick, li.firstChild)
    const list = li.parentElement
    if (list && (list.tagName === "UL" || list.tagName === "OL")) list.classList.add("docs-checks")
  }

  for (const quote of [...root.querySelectorAll("blockquote")]) {
    if (quote.classList.contains("docs-callout")) continue
    const raw = quote.innerHTML.trim()
    const mark = raw.match(/^\[!(note|tip|warning|info|quote)\]\s*/i)
    if (!mark) continue
    const rest = raw.slice(mark[0].length).replace(/^(?:<br\s*\/?>|\s)+/i, "")
    const titleBreak = rest.search(/<br\s*\/?>/i)
    const titleHtml = (titleBreak >= 0 ? rest.slice(0, titleBreak) : rest).trim()
    const bodyHtml = titleBreak >= 0 ? rest.slice(titleBreak).replace(/^(?:<br\s*\/?>)+/i, "").trim() : ""
    quote.classList.add("docs-callout")
    quote.setAttribute("data-callout", mark[1].toLowerCase())
    quote.innerHTML = `${titleHtml ? `<p><strong>${titleHtml}</strong></p>` : ""}${bodyHtml ? `<p>${bodyHtml}</p>` : "<p><br></p>"}`
  }

  return root.innerHTML
}

export function markUnresolvedTopics(root: HTMLElement, titles: readonly string[]): void {
  const known = new Set(titles.map((title) => normalizeTitle(title)).filter(Boolean))
  root.querySelectorAll("a.docs-topic").forEach((node) => {
    const title = normalizeTitle(node.getAttribute("data-topic") || "")
    node.classList.toggle("is-unresolved", Boolean(title) && !known.has(title))
  })
}

export function fillEmbedPreviews(root: HTMLElement, previews: readonly { title: string; text: string }[]): void {
  const byTitle = new Map(previews.map((preview) => [normalizeTitle(preview.title), preview.text]))
  root.querySelectorAll("aside.docs-embed").forEach((el) => {
    const text = byTitle.get(normalizeTitle(el.getAttribute("data-topic") || "")) || ""
    let body = el.querySelector(":scope > .docs-embed-body")
    if (!text) {
      body?.remove()
      return
    }
    if (!body) {
      body = el.ownerDocument.createElement("p")
      body.className = "docs-embed-body"
      el.appendChild(body)
    }
    if (body.textContent !== text) body.textContent = text
  })
}

export function scrollToHeading(root: HTMLElement, heading: string): boolean {
  const want = normalizeTitle(heading)
  if (!want) return false
  for (const node of root.querySelectorAll("h1, h2, h3, h4, h5, h6")) {
    if (normalizeTitle(node.textContent || "") !== want) continue
    node.scrollIntoView({ block: "center" })
    return true
  }
  return false
}

function isBoundary(text: string, start: number, length: number): boolean {
  const before = start === 0 ? "" : text[start - 1] ?? ""
  const after = start + length >= text.length ? "" : text[start + length] ?? ""
  const edge = (ch: string) => ch === "" || !/[\p{L}\p{N}_]/u.test(ch)
  return edge(before) && edge(after)
}

function linkableTitles(titles: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const title of titles) {
    const trimmed = title.trim().replace(/\s+/g, " ")
    const key = normalizeTitle(trimmed)
    if (trimmed.length < 3 || !key || SKIP_TITLE.has(key) || seen.has(key)) continue
    seen.add(key)
    out.push(trimmed)
  }
  out.sort((a, b) => b.length - a.length)
  return out
}

function textNodes(root: HTMLElement): Text[] {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const out: Text[] = []
  let current: Node | null
  while ((current = walker.nextNode())) {
    const text = current as Text
    if (!text.data || inSkipped(text)) continue
    out.push(text)
  }
  return out
}

/** Wrap plain mentions of known page titles. A title of the open page is left alone. */
export function linkTitlesInRoot(root: HTMLElement, titles: readonly string[], selfTitle = ""): number {
  const self = normalizeTitle(selfTitle)
  const list = linkableTitles(titles).filter((title) => normalizeTitle(title) !== self)
  if (list.length === 0) return 0
  let count = 0
  for (const text of textNodes(root)) {
    if (!text.isConnected) continue
    count += linkTitlesInText(text, list)
  }
  return count
}

function linkTitlesInText(text: Text, titles: readonly string[]): number {
  let count = 0
  let node: Text | null = text
  while (node && node.isConnected) {
    const hit = earliestTitle(node.data, titles)
    if (!hit) break
    const tail = node.splitText(hit.end)
    const mid = node.splitText(hit.start)
    const alias = mid.data
    mid.replaceWith(createTopicAnchor(hit.title, alias, "", node.ownerDocument))
    if (!node.data) node.remove()
    count += 1
    node = tail.data ? tail : null
  }
  return count
}

function earliestTitle(data: string, titles: readonly string[]): { start: number; end: number; title: string } | null {
  const lower = data.toLowerCase()
  let best: { start: number; end: number; title: string } | null = null
  for (const title of titles) {
    const needle = title.toLowerCase()
    let from = 0
    while (from <= lower.length - needle.length) {
      const start = lower.indexOf(needle, from)
      if (start < 0) break
      if (isBoundary(data, start, needle.length)) {
        const end = start + needle.length
        if (!best || start < best.start || (start === best.start && end - start > best.end - best.start)) {
          best = { start, end, title }
        }
        break
      }
      from = start + 1
    }
  }
  return best
}

export function linkTitlesInHtml(html: string, titles: readonly string[], selfTitle = ""): string {
  if (typeof DOMParser === "undefined") return html
  const doc = new DOMParser().parseFromString(`<div id="root">${html}</div>`, "text/html")
  const root = doc.getElementById("root")
  if (!root) return html
  const count = linkTitlesInRoot(root, titles, selfTitle)
  return count > 0 ? root.innerHTML : html
}

/** Page titles written as plain words in this HTML, longest first, once each. */
export function plainTitleMentions(html: string, titles: readonly string[], selfTitle = ""): string[] {
  if (typeof DOMParser === "undefined") return []
  const doc = new DOMParser().parseFromString(`<div id="root">${html}</div>`, "text/html")
  const root = doc.getElementById("root")
  if (!root) return []
  root.querySelectorAll("a.docs-topic, a.docs-tag, aside.docs-embed").forEach((el) => el.remove())
  for (const text of textNodes(root)) {
    if (text.data.includes("[[")) text.data = text.data.replace(/!?\[\[[^\[\]\n]+?\]\]/g, " ")
  }
  const text = root.textContent || ""
  const found: string[] = []
  for (const title of linkableTitles(titles).filter((item) => normalizeTitle(item) !== normalizeTitle(selfTitle))) {
    const needle = title.toLowerCase()
    const lower = text.toLowerCase()
    let from = 0
    while (from <= lower.length - needle.length) {
      const start = lower.indexOf(needle, from)
      if (start < 0) break
      if (isBoundary(text, start, needle.length)) {
        found.push(title)
        break
      }
      from = start + 1
    }
  }
  return found
}

/** Other pages that contain this page's title as words, and do not already link it. */
export function unlinkedMentions(
  docs: readonly { id: string; title: string; html: string }[],
  docId: string,
): { id: string; title: string }[] {
  const self = docs.find((doc) => doc.id === docId)
  const title = self?.title.trim() || ""
  if (!self || title.length < 3 || SKIP_TITLE.has(normalizeTitle(title))) return []
  const out: { id: string; title: string }[] = []
  for (const doc of docs) {
    if (doc.id === docId) continue
    const linked = /data-topic="([^"]*)"/gi
    let already = false
    let match: RegExpExecArray | null
    while ((match = linked.exec(doc.html))) {
      const value = match[1].replace(/&amp;/g, "&").replace(/&quot;/g, '"')
      if (normalizeTitle(value) === normalizeTitle(title)) already = true
    }
    if (already) continue
    if (plainTitleMentions(doc.html, [title]).length > 0) {
      out.push({ id: doc.id, title: doc.title.trim() || "Untitled document" })
    }
  }
  return out
}

export function headingsInHtml(html: string): { level: number; text: string }[] {
  if (typeof DOMParser === "undefined") return []
  const doc = new DOMParser().parseFromString(html, "text/html")
  const out: { level: number; text: string }[] = []
  for (const node of doc.body.querySelectorAll("h1, h2, h3, h4, h5, h6")) {
    const text = (node.textContent || "").replace(/\s+/g, " ").trim()
    if (!text) continue
    out.push({ level: Number(node.tagName[1]), text })
  }
  return out
}

export function tagsInHtml(html: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  const re = /data-tag="([^"]+)"/gi
  let match: RegExpExecArray | null
  while ((match = re.exec(html))) {
    const tag = match[1].trim()
    const key = tag.toLowerCase()
    if (!tag || seen.has(key)) continue
    seen.add(key)
    out.push(tag)
  }
  return out
}

function retitleAnchor(el: Element, fromKey: string, to: string): void {
  if (normalizeTitle(el.getAttribute("data-topic") || "") !== fromKey) return
  el.setAttribute("data-topic", to)
  if (el.tagName === "ASIDE") {
    const name = el.querySelector(".docs-embed-title")
    if (name && normalizeTitle(name.textContent || "") === fromKey) name.textContent = to
    return
  }
  el.setAttribute("href", `#topic:${encodeURIComponent(to)}`)
  const label = (el.textContent || "").replace(/\s+/g, " ").trim()
  if (normalizeTitle(label) === fromKey) el.textContent = to
}

/** Point links that say `fromTitle` at `toTitle`. Aliases stay as written. */
export function renameTopicInHtml(html: string, fromTitle: string, toTitle: string): string {
  const fromKey = normalizeTitle(fromTitle)
  const to = toTitle.trim().replace(/\s+/g, " ")
  if (!fromKey || !to || fromKey === normalizeTitle(to) || typeof DOMParser === "undefined") return html
  const doc = new DOMParser().parseFromString(`<div id="root">${html}</div>`, "text/html")
  const root = doc.getElementById("root")
  if (!root) return html
  root.querySelectorAll("a.docs-topic, aside.docs-embed").forEach((el) => retitleAnchor(el, fromKey, to))
  for (const text of textNodes(root)) {
    if (!text.data.includes("[[")) continue
    const next = text.data.replace(/(!)?\[\[([^\[\]\n]+?)\]\]/g, (full, bang: string, inner: string) => {
      const parsed = parseWikiInner(inner)
      if (!parsed || normalizeTitle(parsed.title) !== fromKey) return full
      const core = parsed.heading ? `${to}#${parsed.heading}` : to
      const aliasIsTitle = normalizeTitle(parsed.alias) === fromKey
      const body = aliasIsTitle ? core : `${core}|${parsed.alias}`
      return `${bang || ""}[[${body}]]`
    })
    if (next !== text.data) text.data = next
  }
  const out = root.innerHTML
  return out === html ? html : out
}
