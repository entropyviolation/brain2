/**
 * lib/google-export-html.ts — Google's export HTML, as the Docs page can keep it
 *
 * Docs and Sheets export a full HTML file. Sheet colors and fonts live in a
 * style block with class names (`.s0`). The editor keeps inline styles, so
 * those rules are written onto the cells. The returned fragment is still
 * passed through `sanitizeDocHtml`.
 */

export interface GoogleExportMeta {
  /** One line: created, modified, kind, folder. */
  line: string
  href: string
  kind: "doc" | "sheet"
  importId: string
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")
}

function appendStyle(el: Element, css: string) {
  const extra = css.trim().replace(/;+\s*$/, "")
  if (!extra) return
  const prev = (el.getAttribute("style") || "").trim().replace(/;+\s*$/, "")
  el.setAttribute("style", prev ? `${prev};${extra}` : extra)
}

/** `.s0` and `td.s0`. Skips descendants, pseudos, and commas (split first). */
function inlineSimpleClasses(root: ParentNode, css: string) {
  const re = /([^{}]+)\{([^{}]*)\}/g
  let match: RegExpExecArray | null
  while ((match = re.exec(css))) {
    const body = match[2].replace(/\/\*[\s\S]*?\*\//g, "").trim()
    if (!body) continue
    for (const raw of match[1].split(",")) {
      const sel = raw.trim()
      const simple = /^(?:([a-z][a-z0-9]*)\.)?\.?(-?[_a-zA-Z][_a-zA-Z0-9-]*)$/.exec(sel)
      if (!simple) continue
      const tag = simple[1]
      const cls = simple[2]
      const found = root.querySelectorAll(tag ? `${tag}.${CSS.escape(cls)}` : `.${CSS.escape(cls)}`)
      found.forEach((el) => appendStyle(el, body))
    }
  }
}

export function googleExportToDocHtml(html: string, meta: GoogleExportMeta): string {
  if (typeof DOMParser === "undefined") return `<p>${escapeAttr(meta.line)}</p>`
  const parsed = new DOMParser().parseFromString(html, "text/html")
  const css = [...parsed.querySelectorAll("style")].map((el) => el.textContent || "").join("\n")
  parsed.querySelectorAll("script, style, link, meta, noscript").forEach((el) => el.remove())
  inlineSimpleClasses(parsed.body, css)
  parsed.body.querySelectorAll("table").forEach((table) => {
    table.classList.add(meta.kind === "sheet" ? "docs-google-sheet" : "docs-table")
  })
  const kind = meta.kind === "sheet" ? "Google Sheet" : "Google Doc"
  const line = [meta.line, kind].filter(Boolean).join(" · ")
  return (
    `<div class="docs-google-import" data-import-id="${escapeAttr(meta.importId)}">` +
    `<p>${escapeAttr(meta.line) ? escapeAttr(line) : escapeAttr(kind)}</p>` +
    (meta.href ? `<p><a href="${escapeAttr(meta.href)}">Open in Google</a></p>` : "") +
    `${parsed.body.innerHTML}</div>`
  )
}
