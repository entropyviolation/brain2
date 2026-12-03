/**
 * lib/google-export-html.ts — Google's export HTML, as the Docs page can keep it
 *
 * Docs export either class rules (`.c1{…}` in a style block) or inline styles,
 * with Arial, 11pt, black and zero margins written on every run. The page keeps
 * what the writer chose and drops Google's defaults:
 * - class rules are written onto the elements, then defaults are removed;
 * - bold, italic, underline, strike, super and sub become tags;
 * - Google's flat lists (`lst-kix_<id>-<level>`) are nested again, with their
 *   bullet glyph or number style, since their CSS counters do not survive;
 * - the font used for most of the text becomes the page font;
 * - `google.com/url?q=` redirects become the real link; comments move to the end.
 * Sheets arrive as one HTML page per tab. Row numbers, column letters and
 * freeze bars are dropped; cell colors and column widths stay.
 * The returned fragment is still passed through `sanitizeDocHtml`.
 */
import { isAllowedFont } from "@/lib/google-fonts"

export interface GoogleExportMeta {
  /** One line: created, modified, place. */
  line: string
  href: string
  kind: "doc" | "sheet"
  importId: string
}

export interface GoogleExportResult {
  html: string
  /** Font used for most of the text, when the Docs font list has it. Set as the page font. */
  font?: string
}

export interface GoogleSheetTab {
  name: string
  html: string
}

type Decls = Map<string, string>

const BLOCK_TAGS = new Set(["P", "H1", "H2", "H3", "H4", "H5", "H6", "LI", "TD", "TH"])
const HEADING_TAGS = new Set(["H1", "H2", "H3", "H4", "H5", "H6"])
/** Google's own sizes, which the editor's heading and body styles already draw. */
const DEFAULT_SIZE: Record<string, string[]> = {
  P: ["11pt"],
  LI: ["11pt"],
  H1: ["20pt", "26pt"],
  H2: ["16pt"],
  H3: ["14pt"],
  H4: ["12pt"],
  H5: ["11pt"],
  H6: ["11pt"],
}
const DEFAULT_HEADING_COLORS = new Set(["#000000", "#434343", "#666666"])
const LINK_BLUE = new Set(["#1155cc", "#0563c1", "#0000ff"])

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
}

function parseStyle(style: string | null): Decls {
  const out: Decls = new Map()
  if (!style) return out
  for (const part of style.split(";")) {
    const at = part.indexOf(":")
    if (at < 0) continue
    const prop = part.slice(0, at).trim().toLowerCase()
    const value = part.slice(at + 1).trim()
    if (prop && value) out.set(prop, value)
  }
  return out
}

function writeStyle(el: Element, decls: Decls) {
  if (decls.size === 0) {
    el.removeAttribute("style")
    return
  }
  el.setAttribute("style", [...decls].map(([k, v]) => `${k}:${v}`).join(";"))
}

function firstFamily(value: string): string {
  return (value.split(",")[0] || "").trim().replace(/^["']|["']$/g, "").trim()
}

function normColor(value: string | undefined): string {
  if (!value) return ""
  const v = value.trim().toLowerCase()
  if (/^#[0-9a-f]{3}$/.test(v)) return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`
  return v
}

function normSize(value: string | undefined): string {
  if (!value) return ""
  const m = /^([\d.]+)(pt|px)$/i.exec(value.trim())
  if (!m) return value.trim().toLowerCase()
  return `${Number(m[1])}${m[2].toLowerCase()}`
}

function isWhite(value: string | undefined): boolean {
  const v = normColor(value)
  return v === "#ffffff" || v === "white" || v === "transparent" || /^rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\)$/.test(v)
}

/** CSS `\0025cf` escapes inside a `content:"…"` string. */
function cssString(value: string): string {
  const m = /"((?:[^"\\]|\\.)*)"/.exec(value)
  if (!m) return ""
  return m[1].replace(/\\([0-9a-fA-F]{1,6})\s?/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16))).replace(/\\(.)/g, "$1")
}

const COUNTER_STYLES = new Set(["decimal", "lower-latin", "upper-latin", "lower-alpha", "upper-alpha", "lower-roman", "upper-roman", "decimal-leading-zero"])

/** `lst-kix_<id>-<level>` → list-style-type, from `> li:before{content:…}` rules. */
function listMarkers(css: string): Map<string, string> {
  const out = new Map<string, string>()
  const re = /([^{}]+)\{([^{}]*)\}/g
  let match: RegExpExecArray | null
  while ((match = re.exec(css))) {
    const body = match[2]
    const content = /content\s*:\s*([^;]+)/i.exec(body)?.[1]
    if (!content) continue
    for (const sel of match[1].split(",")) {
      const key = /\.(lst-kix_[a-z0-9]+-\d+)\s*>\s*li:before/i.exec(sel.trim())?.[1]
      if (!key) continue
      const counter = /counter\([^,)]+,\s*([a-z-]+)\s*\)/i.exec(content)?.[1]?.toLowerCase()
      if (counter) {
        if (COUNTER_STYLES.has(counter)) out.set(key, counter === "lower-alpha" ? "lower-latin" : counter === "upper-alpha" ? "upper-latin" : counter)
        continue
      }
      if (/counter\(/i.test(content)) {
        out.set(key, "decimal")
        continue
      }
      const glyph = cssString(content).trim()
      if (!glyph) continue
      if (glyph === "●" || glyph === "•") out.set(key, "disc")
      else if (glyph === "○" || glyph === "◦") out.set(key, "circle")
      else if (glyph === "■" || glyph === "▪") out.set(key, "square")
      else out.set(key, `"${glyph.replace(/"/g, "")} "`)
    }
  }
  return out
}

/** Write class rules onto elements. Inline styles already there win, as in the browser. */
function inlineClassRules(doc: Document, css: string) {
  const byEl = new Map<Element, Decls>()
  const re = /([^{}]+)\{([^{}]*)\}/g
  let match: RegExpExecArray | null
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@import[^;]+;/g, "")
  while ((match = re.exec(clean))) {
    const decls = parseStyle(match[2])
    if (decls.size === 0) continue
    for (const raw of match[1].split(",")) {
      const sel = raw.trim()
      if (!sel || /[:>+~[\]@*]/.test(sel)) continue
      const last = sel.split(/\s+/).pop() || ""
      if (!last.includes(".")) continue
      let found: NodeListOf<Element>
      try {
        found = doc.body.querySelectorAll(sel)
      } catch {
        continue
      }
      found.forEach((el) => {
        const prev = byEl.get(el) || new Map()
        for (const [k, v] of decls) prev.set(k, v)
        byEl.set(el, prev)
      })
    }
  }
  for (const [el, fromClass] of byEl) {
    const inline = parseStyle(el.getAttribute("style"))
    for (const [k, v] of inline) fromClass.set(k, v)
    writeStyle(el, fromClass)
  }
}

function realHref(href: string): string {
  try {
    const url = new URL(href)
    if (/(^|\.)google\.com$/i.test(url.hostname) && url.pathname === "/url") {
      const q = url.searchParams.get("q")
      if (q) return q
    }
  } catch {
    /* keep */
  }
  return href
}

function unwrap(el: Element) {
  const parent = el.parentNode
  if (!parent) return
  while (el.firstChild) parent.insertBefore(el.firstChild, el)
  parent.removeChild(el)
}

function textOf(el: Element): string {
  return (el.textContent || "").replace(/ /g, " ").trim()
}

/** Links: real targets; in-page anchors (comments, footnotes, headings) become text. */
function fixLinks(doc: Document) {
  doc.body.querySelectorAll("a").forEach((a) => {
    const href = a.getAttribute("href") || ""
    if (!href || href.startsWith("#")) {
      unwrap(a)
      return
    }
    a.setAttribute("href", realHref(href))
  })
}

/** Comment threads leave the text as markers; keep the words in one list at the end. */
function moveComments(doc: Document): string[] {
  const notes: string[] = []
  doc.body.querySelectorAll('a[id^="cmnt_ref"]').forEach((a) => {
    const sup = a.closest("sup")
    ;(sup && textOf(sup) === textOf(a) ? sup : a).remove()
  })
  doc.body.querySelectorAll('a[id^="cmnt"]').forEach((a) => {
    const box = a.closest("div") || a.parentElement
    if (!box || !box.parentElement) return
    a.remove()
    const words = textOf(box)
    if (words) notes.push(words)
    box.remove()
  })
  return notes
}

const listInfo = new WeakMap<Element, { id: string; level: number; marker?: string }>()

function readListClasses(doc: Document, markers: Map<string, string>) {
  doc.body.querySelectorAll("ul, ol").forEach((list) => {
    const cls = list.getAttribute("class") || ""
    const m = /lst-kix_([a-z0-9]+)-(\d+)/i.exec(cls)
    if (!m) return
    listInfo.set(list, { id: m[1], level: Number(m[2]), marker: markers.get(`lst-kix_${m[1]}-${m[2]}`) })
  })
}

const BROWSER_MARKER = ["disc", "circle", "square"]

/** Google writes each nesting level as its own top-level list. Nest them again. */
function nestListRun(doc: Document, run: HTMLElement[]) {
  const stack: HTMLElement[] = []
  const ids: string[] = []
  const made: HTMLElement[] = []
  const freshList = (from: HTMLElement, depth: number) => {
    const list = doc.createElement(from.tagName.toLowerCase())
    const marker = listInfo.get(from)?.marker
    const browserDefault = from.tagName === "OL" ? "decimal" : BROWSER_MARKER[Math.min(depth, 2)]
    if (marker && marker !== browserDefault) list.setAttribute("style", `list-style-type:${marker}`)
    const start = Number(from.getAttribute("start"))
    if (from.tagName === "OL" && start > 1) list.setAttribute("start", String(start))
    return list
  }
  for (const list of run) {
    const info = listInfo.get(list) || { id: "", level: 0 }
    const level = Math.min(info.level, stack.length)
    let target: HTMLElement
    if (level === 0) {
      const top = stack[0]
      if (top && top.tagName === list.tagName && ids[0] === info.id && info.id) target = top
      else {
        target = freshList(list, 0)
        made.push(target)
      }
    } else {
      const parent = stack[level - 1]
      let li = parent.lastElementChild as HTMLElement | null
      if (!li || li.tagName !== "LI") {
        li = doc.createElement("li")
        parent.appendChild(li)
      }
      const same = stack[level]
      if (same && same.parentElement === li && same.tagName === list.tagName && ids[level] === info.id) target = same
      else {
        target = freshList(list, level)
        li.appendChild(target)
      }
    }
    stack.length = level + 1
    ids.length = level + 1
    stack[level] = target
    ids[level] = info.id
    while (list.firstChild) target.appendChild(list.firstChild)
  }
  const first = run[0]
  for (const list of made) first.parentNode?.insertBefore(list, first)
  for (const list of run) list.remove()
}

function nestLists(doc: Document, container: Element) {
  const kids = [...container.children] as HTMLElement[]
  let run: HTMLElement[] = []
  const flush = () => {
    if (run.length > 1 || (run.length === 1 && listInfo.has(run[0]))) nestListRun(doc, run)
    run = []
  }
  for (const kid of kids) {
    if (kid.tagName === "UL" || kid.tagName === "OL") run.push(kid)
    else flush()
  }
  flush()
}

/** Font with the most characters, by first family. */
function dominantFont(doc: Document): string {
  const count = new Map<string, number>()
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
  let node = walker.nextNode()
  while (node) {
    const len = (node.textContent || "").trim().length
    if (len) {
      let el: Element | null = node.parentElement
      let fam = ""
      while (el && el !== doc.body && !fam) {
        const value = parseStyle(el.getAttribute("style")).get("font-family")
        if (value) fam = firstFamily(value)
        el = el.parentElement
      }
      if (fam) count.set(fam, (count.get(fam) || 0) + len)
    }
    node = walker.nextNode()
  }
  let best = ""
  let most = 0
  for (const [fam, n] of count) {
    if (n > most) {
      best = fam
      most = n
    }
  }
  return best
}

function blockOf(el: Element): Element | null {
  let at: Element | null = el
  while (at) {
    if (BLOCK_TAGS.has(at.tagName)) return at
    at = at.parentElement
  }
  return null
}

const DROP_ALWAYS = /^(margin|padding|orphans|widows|page-break|break-|text-indent|max-width|direction|overflow|transform|-webkit-|white-space-collapse|font-variant|letter-spacing)/

function isDefaultBorder(decls: Decls): boolean {
  const borders = [...decls].filter(([k]) => k.startsWith("border"))
  if (borders.length === 0) return true
  return borders.every(([k, v]) => {
    const value = v.trim().toLowerCase()
    if (k.endsWith("-style")) return value === "solid"
    if (k.endsWith("-width")) return normSize(value) === "1pt" || normSize(value) === "1px"
    if (k.endsWith("-color")) return normColor(value) === "#000000"
    return false
  })
}

/** Drop Google's defaults; turn run styles into tags. */
function cleanStyles(doc: Document, pageFont: string, kind: "doc" | "sheet") {
  const original = new WeakMap<Element, Decls>()
  doc.body.querySelectorAll("[style]").forEach((el) => original.set(el, parseStyle(el.getAttribute("style"))))
  const all = [...doc.body.querySelectorAll("[style]")]
  for (const el of all) {
    const decls = parseStyle(el.getAttribute("style"))
    const tag = el.tagName
    const block = blockOf(el === doc.body ? doc.body : el)
    const inline = !BLOCK_TAGS.has(tag) && !["UL", "OL", "TABLE", "TR", "TBODY", "IMG", "COL"].includes(tag)
    const blockDecls = block && block !== el ? original.get(block) : undefined
    for (const key of [...decls.keys()]) if (DROP_ALWAYS.test(key)) decls.delete(key)
    if (tag === "IMG") {
      const keep: Decls = new Map()
      for (const key of ["width", "height"]) if (decls.get(key)) keep.set(key, decls.get(key) as string)
      writeStyle(el, keep)
      continue
    }
    if (inline && el.querySelector("img")) {
      el.removeAttribute("style")
      continue
    }
    const lineHeight = Number(decls.get("line-height"))
    if (decls.has("line-height") && (!Number.isFinite(lineHeight) || lineHeight < 1.4)) decls.delete("line-height")
    if (tag === "P" || tag === "TR" || inline) decls.delete("height")
    if (inline) {
      decls.delete("width")
      decls.delete("display")
    }
    if (decls.get("text-decoration") === "none") decls.delete("text-decoration")
    if (decls.get("vertical-align") === "baseline") decls.delete("vertical-align")
    if (decls.get("font-style") === "normal") decls.delete("font-style")
    if (["400", "normal"].includes(decls.get("font-weight") || "")) decls.delete("font-weight")
    if (["left", "start"].includes(decls.get("text-align") || "")) decls.delete("text-align")
    if (isWhite(decls.get("background-color"))) decls.delete("background-color")
    if (tag === "TABLE") {
      for (const key of [...decls.keys()]) if (key !== "width") decls.delete(key)
    }
    if (tag === "TD" || tag === "TH") {
      if (kind === "doc" && isDefaultBorder(decls)) for (const key of [...decls.keys()]) if (key.startsWith("border")) decls.delete(key)
      if (kind === "doc" && decls.get("vertical-align") === "top") decls.delete("vertical-align")
    }
    const fam = decls.get("font-family")
    if (fam) {
      const first = firstFamily(fam)
      if (pageFont && first.toLowerCase() === pageFont.toLowerCase()) decls.delete("font-family")
      else decls.set("font-family", `"${first}"`)
    }
    const size = normSize(decls.get("font-size"))
    if (size) {
      const defaults = DEFAULT_SIZE[tag]
      if (defaults && kind === "doc" && defaults.includes(size)) decls.delete("font-size")
      else if (inline && blockDecls && normSize(blockDecls.get("font-size")) === size) decls.delete("font-size")
      else if (inline && kind === "doc" && block && !blockDecls?.get("font-size") && DEFAULT_SIZE[block.tagName]?.includes(size)) decls.delete("font-size")
    }
    const color = normColor(decls.get("color"))
    if (color) {
      const inLink = !!el.closest("a")
      if (HEADING_TAGS.has(tag) && DEFAULT_HEADING_COLORS.has(color)) decls.delete("color")
      else if (color === "#000000") decls.delete("color")
      else if (inline && blockDecls && normColor(blockDecls.get("color")) === color) decls.delete("color")
      else if (inLink && LINK_BLUE.has(color)) decls.delete("color")
    }
    if (inline && el.closest("a") && /underline/.test(decls.get("text-decoration") || "")) decls.delete("text-decoration")

    if (!inline) {
      writeStyle(el, decls)
      continue
    }
    const wraps: string[] = []
    const weight = decls.get("font-weight") || ""
    if (weight === "bold" || weight === "bolder" || Number(weight) >= 600) {
      if (!el.closest("h1,h2,h3,h4,h5,h6,strong,b")) wraps.push("strong")
      decls.delete("font-weight")
    }
    if (decls.get("font-style") === "italic") {
      wraps.push("em")
      decls.delete("font-style")
    }
    const deco = decls.get("text-decoration") || ""
    if (deco) {
      if (/underline/.test(deco)) wraps.push("u")
      if (/line-through/.test(deco)) wraps.push("s")
      decls.delete("text-decoration")
    }
    const valign = decls.get("vertical-align")
    if (valign === "super" || valign === "sub") {
      wraps.push(valign === "super" ? "sup" : "sub")
      decls.delete("vertical-align")
      decls.delete("font-size")
    }
    writeStyle(el, decls)
    let inner: Element = el
    for (const name of wraps) {
      const wrap = doc.createElement(name)
      while (inner.firstChild) wrap.appendChild(inner.firstChild)
      inner.appendChild(wrap)
      inner = wrap
    }
  }
  doc.body.querySelectorAll("span").forEach((span) => {
    if (!span.getAttribute("style")) unwrap(span)
  })
}

function tidyBlocks(doc: Document) {
  doc.body.querySelectorAll("p.title").forEach((p) => {
    const h1 = doc.createElement("h1")
    for (const attr of [...p.attributes]) h1.setAttribute(attr.name, attr.value)
    while (p.firstChild) h1.appendChild(p.firstChild)
    p.replaceWith(h1)
  })
  doc.body.querySelectorAll("hr").forEach((hr) => {
    if (/display\s*:\s*none/i.test(hr.getAttribute("style") || "")) hr.remove()
  })
}

function fillEmptyBlocks(doc: Document) {
  doc.body.querySelectorAll("p, h1, h2, h3, h4, h5, h6, li").forEach((el) => {
    if (textOf(el) || el.querySelector("img, br, hr, table")) return
    el.innerHTML = "<br>"
  })
  const isBlank = (el: Element | null) => !!el && el.tagName === "P" && !textOf(el) && !el.querySelector("img, table, hr")
  while (isBlank(doc.body.firstElementChild)) doc.body.firstElementChild?.remove()
  while (isBlank(doc.body.lastElementChild)) doc.body.lastElementChild?.remove()
}

function stripClasses(root: Element) {
  root.querySelectorAll("[class]").forEach((el) => el.removeAttribute("class"))
  root.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"))
}

function header(meta: GoogleExportMeta, kindLabel: string): string {
  const line = [kindLabel, meta.line].filter(Boolean).join(" · ")
  const link = meta.href ? ` · <a href="${escapeHtml(meta.href)}">Open in Google</a>` : ""
  return `<p class="docs-import-source">${escapeHtml(line)}${link}</p>`
}

function css(doc: Document): string {
  return [...doc.querySelectorAll("style")].map((el) => el.textContent || "").join("\n")
}

/** A Google Doc's HTML export, as a Docs page. */
export function googleDocToDocHtml(html: string, meta: GoogleExportMeta): GoogleExportResult {
  if (typeof DOMParser === "undefined") return { html: header(meta, "Google Doc") }
  const doc = new DOMParser().parseFromString(html, "text/html")
  const sheetCss = css(doc)
  const markers = listMarkers(sheetCss)
  doc.querySelectorAll("script, style, link, meta, noscript, title").forEach((el) => el.remove())
  inlineClassRules(doc, sheetCss)
  readListClasses(doc, markers)
  const comments = moveComments(doc)
  fixLinks(doc)
  tidyBlocks(doc)
  const found = dominantFont(doc)
  const font = isAllowedFont(found) ? found : undefined
  cleanStyles(doc, font || "", "doc")
  nestLists(doc, doc.body)
  doc.body.querySelectorAll("td, th, li").forEach((cell) => nestLists(doc, cell))
  doc.body.querySelectorAll("li").forEach((li) => li.removeAttribute("style"))
  doc.body.querySelectorAll("table").forEach((table) => table.classList.add("docs-table-keep"))
  fillEmptyBlocks(doc)
  stripClasses(doc.body)
  doc.body.querySelectorAll("table").forEach((table) => table.setAttribute("class", "docs-table"))
  const notes = comments.length
    ? `<h3>Comments</h3><ul>${comments.map((c) => `<li>${escapeHtml(c)}</li>`).join("")}</ul>`
    : ""
  return {
    html:
      `<div class="docs-google-import" data-import-id="${escapeHtml(meta.importId)}">` +
      header(meta, "Google Doc") +
      doc.body.innerHTML +
      notes +
      `</div>`,
    font,
  }
}

function sheetTable(doc: Document): HTMLTableElement | null {
  const table = (doc.querySelector("table.waffle") || doc.querySelector("table")) as HTMLTableElement | null
  if (!table) return null
  const widths: string[] = []
  const headRow = table.querySelector("thead tr")
  if (headRow) {
    ;[...headRow.children].forEach((th, i) => {
      if (i === 0 && (th.classList.contains("row-header") || !textOf(th))) return
      widths.push(parseStyle(th.getAttribute("style")).get("width") || "")
    })
  }
  table.querySelector("thead")?.remove()
  table.querySelectorAll("th").forEach((th) => th.remove())
  table.querySelectorAll(".freezebar-cell").forEach((cell) => cell.remove())
  table.querySelectorAll("tr").forEach((tr) => {
    if (tr.children.length === 0) tr.remove()
  })
  table.querySelectorAll("td div").forEach((div) => unwrap(div))
  if (widths.some(Boolean)) {
    const group = doc.createElement("colgroup")
    for (const width of widths) {
      const col = doc.createElement("col")
      if (width) col.setAttribute("style", `width:${width}`)
      group.appendChild(col)
    }
    table.insertBefore(group, table.firstChild)
  }
  return table
}

/** A Google Sheet's tabs (Google's zip export, one HTML page each), as a Docs page. */
export function googleSheetToDocHtml(tabs: GoogleSheetTab[], meta: GoogleExportMeta): GoogleExportResult {
  if (typeof DOMParser === "undefined") return { html: header(meta, "Google Sheet") }
  const parts: string[] = []
  const fonts = new Map<string, number>()
  const parsed = tabs.map((tab) => {
    const doc = new DOMParser().parseFromString(tab.html, "text/html")
    const rules = css(doc)
    doc.querySelectorAll("script, style, link, meta, noscript, title").forEach((el) => el.remove())
    inlineClassRules(doc, rules)
    const fam = dominantFont(doc)
    if (fam) fonts.set(fam, (fonts.get(fam) || 0) + 1)
    return { tab, doc }
  })
  let font = ""
  for (const [fam, n] of fonts) if (!font || n > (fonts.get(font) || 0)) font = fam
  const pageFont = isAllowedFont(font) ? font : ""
  for (const { tab, doc } of parsed) {
    const table = sheetTable(doc)
    if (!table) continue
    fixLinks(doc)
    cleanStyles(doc, pageFont, "sheet")
    stripClasses(table)
    table.setAttribute("class", "docs-google-sheet")
    if (tabs.length > 1) parts.push(`<h2>${escapeHtml(tab.name)}</h2>`)
    parts.push(table.outerHTML)
  }
  return {
    html:
      `<div class="docs-google-import" data-import-id="${escapeHtml(meta.importId)}">` +
      header(meta, "Google Sheet") +
      (parts.join("") || "<p>This sheet is empty.</p>") +
      `</div>`,
    font: pageFont || undefined,
  }
}
