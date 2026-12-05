/**
 * lib/ingest/chat-drop.ts — files dropped (or picked) into BIM chat → what the chat sends
 *
 * - **Photos** become photo attachments (`chatPhotoFromFile`), as the attach key always made them.
 * - **PDFs** become `pdf` attachments. The executor files them in Docs (`apply-media.ts`), as a PDF sent to the bot is.
 * - **Text documents** (.txt, .md, .csv, .json and the like) are read as text and join the draft, so you see what
 *   BIM will read and can cut it before you send. Cut at `TEXT_MAX` characters.
 * - Anything else is refused by name; nothing is sent quietly.
 */
import { chatPhotoFromFile } from "./chat-photo"
import type { IncomingAttachment } from "./types"

/** Attachments per line, photos and PDFs together. */
export const ATTACH_MAX = 10
/** Bytes per PDF. The hub and the held line both carry it as a data URL. */
export const PDF_MAX_BYTES = 15 * 1024 * 1024
/** Characters of a text document that join the draft. */
export const TEXT_MAX = 20_000

const TEXT_EXT = /\.(?:txt|md|markdown|csv|tsv|json|log|ya?ml|xml|html?|ics|vcf|rtf|org|tex)$/i

export function isPhotoFile(file: Pick<File, "type" | "name">): boolean {
  return file.type.startsWith("image/") || /\.(?:heic|heif)$/i.test(file.name)
}
export function isPdfFile(file: Pick<File, "type" | "name">): boolean {
  return file.type === "application/pdf" || /\.pdf$/i.test(file.name)
}
export function isTextFile(file: Pick<File, "type" | "name">): boolean {
  return (file.type.startsWith("text/") && !/rtf/.test(file.type)) || file.type === "application/json" || TEXT_EXT.test(file.name)
}

function readAs(file: File, how: "url" | "text"): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ""))
    reader.onerror = () => reject(reader.error ?? new Error(`Could not read ${file.name}`))
    if (how === "url") reader.readAsDataURL(file)
    else reader.readAsText(file)
  })
}

/** A text document as it joins the draft: its name, then its words, cut at `TEXT_MAX`. */
export function textBlock(name: string, text: string): string {
  const body = text.replace(/\r\n?/g, "\n").trim()
  const cut = body.length > TEXT_MAX ? `${body.slice(0, TEXT_MAX)}\n… (cut at ${TEXT_MAX.toLocaleString("en-US")} characters)` : body
  return `${name}:\n${cut}`
}

export type ChatFiles = { attachments: IncomingAttachment[]; texts: string[]; refused: string[] }

/** Sort files into attachments, draft text, and refusals. Order is kept within each. */
export async function readChatFiles(files: File[]): Promise<ChatFiles> {
  const out: ChatFiles = { attachments: [], texts: [], refused: [] }
  for (const file of files) {
    try {
      if (isPhotoFile(file)) out.attachments.push(await chatPhotoFromFile(file))
      else if (isPdfFile(file)) {
        if (file.size > PDF_MAX_BYTES) out.refused.push(`${file.name} (over ${Math.round(PDF_MAX_BYTES / 1024 / 1024)} MB)`)
        else out.attachments.push({ kind: "pdf", mime: "application/pdf", name: file.name || "document.pdf", dataUrl: await readAs(file, "url") })
      } else if (isTextFile(file)) {
        const text = await readAs(file, "text")
        if (text.trim()) out.texts.push(textBlock(file.name, text))
        else out.refused.push(`${file.name} (empty)`)
      } else out.refused.push(file.name || "that file")
    } catch {
      out.refused.push(file.name || "that file")
    }
  }
  return out
}

/** The tag your line starts with: "Photo", "3 photos", "PDF", "Photo + 2 PDFs". Empty with nothing attached. */
export function attachmentTag(attachments: Pick<IncomingAttachment, "kind">[]): string {
  const photos = attachments.filter((a) => a.kind === "photo").length
  const pdfs = attachments.filter((a) => a.kind === "pdf").length
  return [photos ? (photos === 1 ? "Photo" : `${photos} photos`) : "", pdfs ? (pdfs === 1 ? "PDF" : `${pdfs} PDFs`) : ""].filter(Boolean).join(" + ")
}

/** True when a line starts with an attachment tag: such a line is not offered "try again" as plain text. */
export const ATTACH_TAG = /^(?:Photo|\d+ photos|PDF|\d+ PDFs)(?: \+ (?:PDF|\d+ PDFs))?(?: · |$)/

/** True when a drag carries files (not text or a link dragged from the page). */
export function dragHasFiles(types: readonly string[] | DOMStringList | null | undefined): boolean {
  if (!types) return false
  for (let i = 0; i < types.length; i++) {
    const t = (types as readonly string[])[i] ?? (types as DOMStringList).item?.(i)
    if (t === "Files") return true
  }
  return false
}
