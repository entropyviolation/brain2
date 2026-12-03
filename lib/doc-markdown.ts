/**
 * lib/doc-markdown.ts — Docs HTML as a Markdown file
 *
 * The page stays HTML in the editor. Export writes the Obsidian-shaped
 * marks back out: headings, lists, tasks, `[[wiki]]`, `![[embed]]`, tags,
 * callouts, and highlight.
 */

export function markdownFileName(title: string): string {
  const clean = (title || "Untitled document").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim()
  return `${(clean || "Untitled document").slice(0, 80)}.md`
}

export function looksLikeDocMarkdown(text: string): boolean {
  if (text.includes("[[")) return true
  return text.split(/\r?\n/).some((line) => {
    if (/^\s*(#{1,6}\s|>|[-*+]\s|\d+\.\s|```)/.test(line)) return true
    if (/^\s*([-*_])\1\1+\s*$/.test(line)) return true
    return /==[^=\n]+==|%%[^%\n]+%%|\*\*[^*\n]+\*\*|~~[^~\n]+~~/.test(line)
  })
}

function inline(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return (node.textContent || "").replace(/\u00a0/g, " ")
  if (node.nodeType !== Node.ELEMENT_NODE) return ""
  const el = node as HTMLElement
  const tag = el.tagName
  const inner = () => [...el.childNodes].map(inline).join("")
  if (tag === "BR") return "\n"
  if (tag === "STRONG" || tag === "B") return wrap("**", inner())
  if (tag === "EM" || tag === "I") return wrap("*", inner())
  if (tag === "S" || tag === "STRIKE" || tag === "DEL") return wrap("~~", inner())
  if (tag === "MARK") return wrap("==", inner())
  if (tag === "CODE") return `\`${el.textContent || ""}\``
  if (tag === "SUB") return inner()
  if (tag === "SUP") return inner()
  if (el.classList.contains("docs-tick")) return ""
  if (el.classList.contains("docs-comment")) return `%%${inner()}%%`
  if (el.classList.contains("docs-embed-body")) return ""
  if (tag === "A" && el.classList.contains("docs-tag")) return (el.textContent || "").trim()
  if (tag === "A" && el.classList.contains("docs-topic")) {
    const title = el.dataset.topic || ""
    const heading = el.dataset.heading || ""
    const core = title && heading ? `${title}#${heading}` : title || heading
    const alias = (el.textContent || "").replace(/\s+/g, " ").trim()
    if (!alias || alias === core || alias === title) return `[[${core}]]`
    return `[[${core}|${alias}]]`
  }
  if (tag === "A") {
    const href = el.getAttribute("href") || ""
    const label = inner().trim() || href
    if (!href || href.startsWith("#")) return label
    return `[${label}](${href})`
  }
  if (tag === "IMG") {
    const src = el.getAttribute("src") || ""
    if (!src) return ""
    return `![${el.getAttribute("alt") || ""}](${src})`
  }
  return inner()
}

function wrap(mark: string, text: string): string {
  if (!text) return ""
  return `${mark}${text}${mark}`
}

function inlineText(el: HTMLElement): string {
  return [...el.childNodes].map(inline).join("").replace(/[ \t]+\n/g, "\n").trim()
}

function listItem(li: HTMLElement, kind: "ul" | "ol", index: number): string {
  const tick = li.querySelector(":scope > .docs-tick, .docs-tick")
  const text = inlineText(li)
  if (tick) return `- [${tick.getAttribute("data-checked") === "1" ? "x" : " "}] ${text}`.trimEnd()
  if (kind === "ol") return `${index}. ${text}`.trimEnd()
  return `- ${text}`.trimEnd()
}

function tableMarkdown(table: HTMLElement): string {
  const rows = [...table.querySelectorAll("tr")].map((row) =>
    [...row.children].map((cell) => inlineText(cell as HTMLElement).replace(/\|/g, "\\|").replace(/\n/g, " ")),
  )
  if (rows.length === 0) return ""
  const width = Math.max(...rows.map((row) => row.length))
  const norm = rows.map((row) => [...row, ...Array(Math.max(0, width - row.length)).fill("")])
  const head = norm[0] ?? []
  const lines = [head, head.map(() => "---"), ...norm.slice(1)]
  return lines.map((row) => `| ${row.join(" | ")} |`).join("\n")
}

function block(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return (node.textContent || "").trim()
  if (node.nodeType !== Node.ELEMENT_NODE) return ""
  const el = node as HTMLElement
  const tag = el.tagName
  if (/^H[1-6]$/.test(tag)) return `${"#".repeat(Number(tag[1]))} ${inlineText(el)}`
  if (tag === "HR") return "---"
  if (tag === "PRE") {
    const code = (el.textContent || "").replace(/\n$/, "")
    return `\`\`\`\n${code}\n\`\`\``
  }
  if (tag === "ASIDE" && el.classList.contains("docs-embed")) return `![[${el.dataset.topic || inlineText(el)}]]`
  if (tag === "BLOCKQUOTE" && el.classList.contains("docs-callout")) {
    const kind = el.getAttribute("data-callout") || "note"
    const parts = [...el.children].map((child) => {
      const strong = child.querySelector(":scope > strong")
      if (strong && child.childNodes.length === 1) return (strong.textContent || "").trim()
      return inlineText(child as HTMLElement)
    }).filter(Boolean)
    const title = parts[0] || ""
    const body = parts.slice(1)
    const lines = [`> [!${kind}] ${title}`.trimEnd(), ...body.map((line) => `> ${line}`)]
    return lines.join("\n")
  }
  if (tag === "BLOCKQUOTE") {
    const text = [...el.childNodes].map(block).filter(Boolean).join("\n\n") || inlineText(el)
    return text.split("\n").map((line) => `> ${line}`.trimEnd()).join("\n")
  }
  if (tag === "UL" || tag === "OL") {
    const kind = tag === "OL" ? "ol" : "ul"
    return [...el.children].map((child, index) => listItem(child as HTMLElement, kind, index + 1)).join("\n")
  }
  if (tag === "TABLE") return tableMarkdown(el)
  if (tag === "LI") return inlineText(el)
  if (tag === "P" || tag === "DIV") return inlineText(el)
  return inlineText(el)
}

/** The body of one page, without a forced title line. */
export function htmlToMarkdown(html: string): string {
  if (!html || typeof DOMParser === "undefined") return ""
  const doc = new DOMParser().parseFromString(`<div id="root">${html}</div>`, "text/html")
  const root = doc.getElementById("root")
  if (!root) return ""
  const parts = [...root.childNodes].map(block).map((part) => part.trim()).filter(Boolean)
  return parts.join("\n\n")
}

/** One page, with its title as the first heading when the body does not already open on it. */
export function documentToMarkdown(title: string, html: string): string {
  const name = title.trim() || "Untitled document"
  const body = htmlToMarkdown(html).trim()
  const heading = `# ${name}`
  if (!body) return `${heading}\n`
  if (body === heading || body.startsWith(`${heading}\n`)) return body.endsWith("\n") ? body : `${body}\n`
  return `${heading}\n\n${body}\n`
}

export function documentsToMarkdown(docs: readonly { title: string; html: string; folder?: string }[]): string {
  const parts = docs.map((doc) => {
    const body = documentToMarkdown(doc.title, doc.html).trimEnd()
    const folder = doc.folder?.trim()
    return folder ? `${body}\n\nFolder: ${folder}` : body
  })
  return `${parts.join("\n\n---\n\n")}\n`
}

export function downloadTextFile(name: string, text: string, type = "text/markdown;charset=utf-8"): void {
  if (typeof document === "undefined") return
  const blob = new Blob([text], { type })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}
