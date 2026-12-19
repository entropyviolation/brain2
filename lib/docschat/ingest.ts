/**
 * lib/docschat/ingest.ts — Turn an uploaded file into document pages
 *
 * Markdown is read as text and becomes one page. A PDF is read in the browser
 * with `pdfjs-dist`, one page at a time, into the same `DocPage` shape the
 * chunker wants. Scanned (image-only) pages come back empty; the chunker skips
 * them, so an answer on such a document is honestly limited.
 */
import { joinPdfItems } from "@/lib/rsvp"
import type { DocPage } from "@/lib/doc-retrieval/types"

/** Markdown text as one page. Empty text gives no pages, so the module says "no text". */
export function markdownToPages(text: string): DocPage[] {
  const clean = text.replace(/\r\n?/g, "\n").trim()
  return clean ? [{ page: 1, text: clean }] : []
}

interface PdfTextItem {
  str: string
  hasEOL?: boolean
}

/** A PDF `ArrayBuffer` into one `DocPage` per page, joined into reading text. */
export async function pdfBufferToPages(data: ArrayBuffer): Promise<DocPage[]> {
  const pdfjs = await import("pdfjs-dist")
  const version = (pdfjs as { version?: string }).version ?? "4.10.38"
  pdfjs.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${version}/build/pdf.worker.min.mjs`
  const task = pdfjs.getDocument({ data: new Uint8Array(data) })
  const pdf = await task.promise
  const pages: DocPage[] = []
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n)
    const content = await page.getTextContent()
    const text = joinPdfItems((content.items ?? []) as PdfTextItem[])
    pages.push({ page: n, text })
  }
  await pdf.destroy().catch(() => {})
  return pages
}

/** Read an uploaded file into pages. Throws when the file is not a .md or PDF. */
export async function fileToPages(file: File): Promise<{ name: string; kind: "markdown" | "pdf"; pages: DocPage[] }> {
  const name = file.name || "document"
  const lower = name.toLowerCase()
  if (lower.endsWith(".md") || lower.endsWith(".markdown") || lower.endsWith(".txt")) {
    const text = await file.text()
    return { name, kind: "markdown", pages: markdownToPages(text) }
  }
  if (lower.endsWith(".pdf")) {
    const data = await file.arrayBuffer()
    return { name, kind: "pdf", pages: await pdfBufferToPages(data) }
  }
  throw new Error("This module reads .md and .pdf files.")
}
