/**
 * lib/ingest/apply-media.ts — Photos → journal Docs / receipt checkout; PDFs → Docs
 *
 * Downloads already happened in the poller. This module OCRs, deskews, and
 * writes Zustand the same way the text executor does.
 */
import { itemTitle } from "@/lib/item-utils"
import { titleFromFileName } from "@/lib/media-ingest"
import { useTaskStore } from "@/lib/task-store"
import { applyCapture } from "./apply-capture"
import { escapeHtmlText, sanitizeDocHtml } from "@/lib/doc-html"
import { pdfArrayBufferToHtml } from "@/lib/pdf-to-html"
import { attachmentUri, dataUrlToBlob, deleteAttachment, getAttachmentDataUrl, putAttachment } from "@/lib/attachments"
import { formatLocalDateKey } from "@/lib/date-utils"
import { fileLogPhoto } from "@/lib/log-photo"
import { useWardrobeStore } from "@/lib/wardrobe"
import { applyDiscreteLog } from "./apply-discrete-event"
import { applyReceiptText } from "./apply-receipt"
import { createScanDocument, parkScanDocument, SCAN_DOCS_FOLDER } from "./apply-scan-doc"
import { dataUrlToBytes } from "./bytes"
import { jpegPagesToPdf, dataUrlToJpegPage } from "./jpeg-pdf"
import { ocrImages } from "./ocr"
import { looksLikeReceipt } from "./receipt-parse"
import { asJpegDataUrl, enhanceScan } from "./scan-page"
import { expandIngestText } from "./expand"
import { parseMessage } from "./parse-message"
import type { ApplyResult, IncomingAttachment, IncomingMessage, PendingClarify } from "./types"

export const MEDIA_QUESTION =
  "What is this photo? Journal, outfit, log, or inbox — or skip. Add words after a colon, like inbox: album cover inspo."

export async function applyMedia(message: IncomingMessage, now = new Date()): Promise<ApplyResult> {
  const attachments = message.attachments ?? []
  const caption = expandIngestText(message.text || "")
  const route = captionRoute(caption)
  const intent = parseMessage(caption)
  const forced =
    intent.kind === "receipt" || intent.kind === "journal" || intent.kind === "pdf"
      ? intent.kind
      : route?.kind ?? null
  const titleHint = route ? route.note : forced ? intent.payload.trim() : caption.trim()

  const photos = attachments.filter((row) => row.kind === "photo")
  const pdfs = attachments.filter((row) => row.kind === "pdf")

  if (forced === "outfit") return fileOutfitPhotos(photos, titleHint, now)
  if (forced === "log") return fileLogPhotos(photos, titleHint, now)
  if (forced === "inbox") return fileInboxPhotos(photos, titleHint, now)

  if (forced === "receipt" || (forced !== "journal" && forced !== "pdf" && photos.length > 0 && pdfs.length === 0)) {
    const ocr = message.ocrText?.trim() || (await ocrPhotoPages(photos, "receipt"))
    if (forced === "receipt" || looksLikeReceipt(ocr)) {
      if (!ocr.trim()) {
        return {
          status: "error",
          kind: "receipt",
          reply: "Couldn't read that receipt. Better light, or type got milk.",
        }
      }
      return applyReceiptText(ocr, now)
    }
    if (forced === "receipt") return applyReceiptText(ocr, now)
    // No journal / outfit / log / inbox word: file it. A caption is optional.
    // The words sent with the photo are its name, and the file takes that name.
    // With no words, the file keeps its own name.
    return fileInboxPhotos(photos, photoLabel(caption, photos), now)
  }

  const replies: string[] = []
  const ids: string[] = []

  if (pdfs.length) {
    for (const pdf of pdfs) {
      const doc = await ingestPdfAttachment(pdf, titleHint, now)
      replies.push(`Docs: ${itemTitle(doc)}`)
      ids.push(doc.id)
    }
  }

  if (photos.length) {
    const doc = await ingestJournalPhotos(photos, titleHint || defaultJournalTitle(now), now, message.ocrText)
    replies.push(`Docs: ${itemTitle(doc)} (${photos.length} page${photos.length === 1 ? "" : "s"})`)
    ids.push(doc.id)
  }

  if (!replies.length) {
    return {
      status: "error",
      kind: "journal",
      reply: "Nothing to scan. Send a photo or a PDF.",
    }
  }

  return {
    status: "ok",
    kind: pdfs.length && !photos.length ? "pdf" : "journal",
    reply: replies.join(" "),
    summary: replies.join(" "),
    itemIds: ids,
  }
}

async function ocrPhotoPages(photos: IncomingAttachment[], mode: "receipt" | "page"): Promise<string> {
  const enhanced: string[] = []
  for (const photo of photos) {
    if (!photo.dataUrl) continue
    const jpeg = await asJpegDataUrl(photo.dataUrl)
    const page = await enhanceScan(jpeg)
    enhanced.push(page.dataUrl)
  }
  const texts = await ocrImages(enhanced, mode)
  return texts.filter(Boolean).join("\n")
}

async function ingestJournalPhotos(
  photos: IncomingAttachment[],
  title: string,
  now: Date,
  ocrText?: string,
) {
  const pages: { dataUrl: string; text: string }[] = []
  for (const photo of photos) {
    if (!photo.dataUrl && ocrText) {
      pages.push({ dataUrl: "", text: ocrText })
      continue
    }
    if (!photo.dataUrl) continue
    const jpeg = await asJpegDataUrl(photo.dataUrl)
    const enhanced = await enhanceScan(jpeg)
    const text = ocrText && photos.length === 1 ? ocrText : (await ocrImages([enhanced.dataUrl], "page"))[0] || ""
    pages.push({ dataUrl: enhanced.dataUrl, text })
  }

  const jpegPages = pages
    .map((page) => (page.dataUrl ? dataUrlToJpegPage(page.dataUrl) : null))
    .filter((page): page is NonNullable<typeof page> => page != null)
  const pdfBytes = jpegPages.length ? jpegPagesToPdf(jpegPages) : new Uint8Array()
  const searchable = pages.map((page) => page.text).filter(Boolean).join("\n\n") || ocrText || ""
  const body = journalHtml(title, pages, now)
  return createScanDocument({
    title,
    body,
    folder: SCAN_DOCS_FOLDER,
    pdf: pdfBytes.length
      ? { bytes: pdfBytes, name: `${slugFile(title)}.pdf`, extractedText: searchable }
      : undefined,
    now,
  })
}

async function ingestPdfAttachment(pdf: IncomingAttachment, titleHint: string, now: Date) {
  const bytes = dataUrlToBytes(pdf.dataUrl)
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  let html = ""
  let extracted = ""
  try {
    const converted = await pdfArrayBufferToHtml(buf)
    html = converted.html
    extracted = converted.html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
  } catch {
    html = ""
  }
  if (!extracted) {
    extracted = await extractPdfPlain(pdf.dataUrl)
    if (extracted) {
      html = `<p>${escapeHtmlText(extracted).replace(/\n+/g, "</p><p>")}</p>`
    }
  }
  if (!html.trim()) {
    html = "<p><em>(No extractable text — image-only PDF. Open the attached file.)</em></p>"
  }
  const name = (pdf.name || "document.pdf").replace(/\.pdf$/i, "")
  const title = titleHint || name || defaultJournalTitle(now)
  const header = `<p><em>Forwarded PDF · ${escapeHtmlText(pdf.name || "document.pdf")}</em></p>`
  return createScanDocument({
    title,
    body: sanitizeDocHtml(`${header}${html}`),
    folder: SCAN_DOCS_FOLDER,
    pdf: bytes.length
      ? { bytes, name: pdf.name || `${slugFile(title)}.pdf`, extractedText: extracted }
      : undefined,
    now,
  })
}

async function extractPdfPlain(dataUrl: string): Promise<string> {
  if (typeof window !== "undefined") {
    const desktop = (window as unknown as { desktop?: { extractPdfText?: (url: string) => Promise<string> } }).desktop
    if (desktop?.extractPdfText) {
      try {
        return (await desktop.extractPdfText(dataUrl)).trim()
      } catch {
        return ""
      }
    }
    return ""
  }
  try {
    const mod = await import("pdf-parse")
    const parse = (mod as { default?: (buf: Buffer) => Promise<{ text?: string }> }).default ?? (mod as unknown as (buf: Buffer) => Promise<{ text?: string }>)
    const bytes = dataUrlToBytes(dataUrl)
    const result = await parse(Buffer.from(bytes))
    return String(result?.text || "").trim()
  } catch {
    return ""
  }
}

function journalHtml(title: string, pages: { dataUrl: string; text: string }[], now: Date): string {
  const when = now.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
  const parts = [
    `<p><em>Journal scan · ${escapeHtmlText(title)} · ${escapeHtmlText(when)}</em></p>`,
  ]
  pages.forEach((page, i) => {
    if (i > 0) parts.push("<hr />")
    parts.push(`<p><strong>Page ${i + 1}</strong></p>`)
    if (page.text) {
      const paras = escapeHtmlText(page.text).split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, "<br />")}</p>`)
      parts.push(paras.join(""))
    } else {
      parts.push("<p><em>(No readable text on this page.)</em></p>")
    }
    if (page.dataUrl) {
      parts.push(`<p><img src="${page.dataUrl}" alt="Page ${i + 1}" /></p>`)
    }
  })
  return sanitizeDocHtml(parts.join("\n"))
}

function defaultJournalTitle(now: Date): string {
  return `Journal ${now.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`
}

function slugFile(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48) || "scan"
  )
}

const CAPTION_ROUTES: { kind: "outfit" | "log" | "inbox"; aliases: string[] }[] = [
  { kind: "outfit", aliases: ["outfit", "look", "wore"] },
  { kind: "log", aliases: ["log", "photo"] },
  { kind: "inbox", aliases: ["inbox", "save", "inspo"] },
]

/** Caption on a photo. Colon optional, same shape as `journal:`. Text-only `log:` stays a tracking note. */
export function captionRoute(caption: string): { kind: "outfit" | "log" | "inbox"; note: string } | null {
  const text = caption.replace(/^\uFEFF/, "").trim()
  const breakAt = text.indexOf("\n")
  const first = (breakAt === -1 ? text : text.slice(0, breakAt)).trim()
  const rest = breakAt === -1 ? "" : text.slice(breakAt + 1).trim()
  const lower = first.toLowerCase()
  for (const route of CAPTION_ROUTES) {
    for (const alias of route.aliases) {
      if (!lower.startsWith(alias)) continue
      const after = first.slice(alias.length)
      if (after.length > 0 && after[0] !== ":" && after[0] !== "：" && !/\s/.test(after[0]!)) continue
      const note = [after.replace(/^[:：]\s*/, "").trim(), rest].filter(Boolean).join("\n")
      return { kind: route.kind, note }
    }
  }
  return null
}

function newHoldId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return `hold_${crypto.randomUUID()}`
  return `hold_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

async function holdPhoto(photo: IncomingAttachment): Promise<string | null> {
  if (!photo.dataUrl || photo.dataUrl.startsWith("idb:")) return photo.dataUrl?.startsWith("idb:") ? photo.dataUrl : null
  const id = newHoldId()
  const blob = dataUrlToBlob(photo.dataUrl)
  if (!blob.size && !photo.dataUrl.startsWith("data:")) return null
  const uri = await putAttachment(id, blob, { name: photo.name || "photo.jpg", mime: photo.mime || blob.type || "image/jpeg" })
  return uri || attachmentUri(id)
}

export async function releaseMediaHold(pending: PendingClarify): Promise<void> {
  for (const id of pending.mediaHold?.attachmentIds ?? []) {
    if (id.startsWith("data:")) continue
    await deleteAttachment(id)
  }
}

/** Whole message is a photo-question answer. Anything else is a normal text. */
export function mediaChoice(text: string): "journal" | "outfit" | "log" | "inbox" | "skip" | null {
  const answer = text.replace(/^\uFEFF/, "").trim().toLowerCase()
  if (answer === "skip") return "skip"
  if (answer === "journal" || answer === "1") return "journal"
  if (answer === "outfit" || answer === "2") return "outfit"
  if (answer === "log" || answer === "3") return "log"
  if (answer === "inbox" || answer === "4") return "inbox"
  return null
}

const ANSWER_WITH_NOTE = /^(journal|outfit|photo|inbox|save|inspo)\s*[:：]\s*([\s\S]*)$/i

/**
 * An answer to the photo question, with optional words. The colon is required
 * for the note form so `log: walked` and other ordinary texts are never read as
 * an answer; `photo:` files a log photo.
 */
export function mediaAnswer(text: string): { mode: "journal" | "outfit" | "log" | "inbox" | "skip"; note: string } | null {
  const plain = mediaChoice(text)
  if (plain) return { mode: plain, note: "" }
  const hit = ANSWER_WITH_NOTE.exec(text.replace(/^\uFEFF/, "").trim())
  if (!hit) return null
  const word = hit[1]!.toLowerCase()
  const mode = word === "photo" ? "log" : word === "save" || word === "inspo" ? "inbox" : (word as "journal" | "outfit" | "inbox")
  return { mode, note: hit[2]!.trim() }
}

function dayReply(count: number, noun: string, now: Date, tail: string): string {
  const day = formatLocalDateKey(now)
  const lead = count === 1 ? noun : `${count} ${noun}${noun.endsWith("s") ? "" : "s"}`
  return `${lead} · ${day}. ${tail}`
}

async function fileOutfitPhotos(photos: IncomingAttachment[], note: string, now: Date): Promise<ApplyResult> {
  const ids: string[] = []
  for (const photo of photos) {
    const uri = await holdPhoto(photo)
    if (!uri || uri.startsWith("data:")) continue
    const id = useWardrobeStore.getState().addOutfit({
      dayKey: formatLocalDateKey(now),
      startMin: now.getHours() * 60 + now.getMinutes(),
      photoUri: uri,
      note: note || undefined,
      source: "bim",
    })
    if (id) ids.push(id)
  }
  if (!ids.length) return { status: "error", kind: "unknown", reply: "Send a photo with outfit:." }
  applyDiscreteLog(note ? `changed outfit — ${note}` : "changed outfit", now)
  return {
    status: "ok",
    kind: "unknown",
    reply: dayReply(ids.length, "Outfit", now, "Tag the pieces on the Tracking log."),
    summary: `Outfit · ${formatLocalDateKey(now)}`,
    itemIds: ids,
  }
}

async function fileLogPhotos(photos: IncomingAttachment[], note: string, now: Date): Promise<ApplyResult> {
  const ids: string[] = []
  for (const photo of photos) {
    const uri = photo.dataUrl?.startsWith("idb:") ? photo.dataUrl : await holdPhoto(photo)
    if (!uri || uri.startsWith("data:")) continue
    const filed = await fileLogPhoto({
      takenAt: now,
      uri,
      title: note || undefined,
      name: photo.name || "log.jpg",
    })
    if (filed) ids.push(filed.id)
  }
  if (!ids.length) return { status: "error", kind: "unknown", reply: "Send a photo with log: or photo:." }
  return {
    status: "ok",
    kind: "unknown",
    reply: dayReply(ids.length, "Log photo", now, "It is on the day summary."),
    summary: `Log photo · ${formatLocalDateKey(now)}`,
    itemIds: ids,
  }
}

/** Words sent with the photo, else the file's own name. Empty when there is neither. */
function photoLabel(caption: string, photos: IncomingAttachment[]): string {
  const said = caption.replace(/^\uFEFF/, "").trim()
  if (said) return (said.split("\n")[0] ?? said).slice(0, 80)
  for (const photo of photos) {
    const title = titleFromFileName(photo.name || "")
    if (title && !/^photo$/i.test(title)) return title.slice(0, 80)
  }
  return ""
}

/** The file is named after the parent (the words, or the item) unless it has no parent, in which case it keeps its own name. */
function adoptedFileName(parent: string, own: string, index: number, count: number): string {
  const file = own.trim()
  const ext = (file.match(/\.[a-z0-9]{1,5}$/i)?.[0] ?? ".jpg").toLowerCase()
  const stem = parent.trim().replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").slice(0, 80)
  if (stem) return count > 1 ? `${stem}-${index + 1}${ext}` : `${stem}${ext}`
  if (file) return file
  return count > 1 ? `photo-${index + 1}.jpg` : "photo.jpg"
}

/** A photo can be for anything: it lands in Inbox as an item, the image attached as a resource. */
async function inboxFromUris(rows: { uri: string; name: string }[], note: string, now: Date): Promise<Extract<ApplyResult, { status: "ok" }> | null> {
  const held = rows.filter((row) => row.uri && !row.uri.startsWith("data:"))
  if (!held.length) return null
  const title = note || `Photo ${now.toLocaleDateString(undefined, { day: "numeric", month: "short" })}`
  const made = applyCapture(title, { sendToInbox: true, now })
  const id = made.status === "ok" ? made.itemIds?.[0] : undefined
  if (made.status !== "ok" || !id) return null
  const task = useTaskStore.getState().tasks.find((row) => row.id === id)
  if (task) {
    const resources = held.map((row, i) => ({
      id: `res_${Date.now().toString(36)}_${i}`,
      name: adoptedFileName(note, row.name, i, held.length),
      mime: "image/jpeg",
      uri: row.uri,
      addedAt: now.toISOString(),
    }))
    useTaskStore.getState().updateTask({ ...task, resources: [...(task.resources ?? []), ...resources] })
  }
  return {
    status: "ok",
    kind: "capture",
    reply: dayReply(held.length, "Inbox photo", now, title),
    summary: `Inbox photo → ${title}`,
    itemIds: [id],
  }
}

async function fileInboxPhotos(photos: IncomingAttachment[], note: string, now: Date): Promise<ApplyResult> {
  const rows: { uri: string; name: string }[] = []
  for (const photo of photos) {
    const uri = await holdPhoto(photo)
    if (uri && !uri.startsWith("data:")) rows.push({ uri, name: photo.name || "" })
  }
  const filed = await inboxFromUris(rows, note, now)
  return filed ?? { status: "error", kind: "unknown", reply: "Send a photo with inbox: and a few words." }
}

async function fileHeld(pending: PendingClarify, mode: "journal" | "outfit" | "log" | "inbox", extra = ""): Promise<ApplyResult> {
  const ids = pending.mediaHold?.attachmentIds ?? []
  const sentAt = pending.mediaHold?.sentAt ? new Date(pending.mediaHold.sentAt) : new Date()
  const now = Number.isNaN(sentAt.getTime()) ? new Date() : sentAt
  const note = (extra || (pending.mediaHold?.caption ?? "")).trim()
  if (mode === "inbox") {
    const filed = await inboxFromUris(ids.map((uri) => ({ uri, name: "" })), note, now)
    if (!filed) return { status: "error", kind: "unknown", reply: "That photo is gone. Send it again.", mediaSettled: true }
    return { ...filed, mediaSettled: true }
  }
  if (mode === "outfit") {
    const made: string[] = []
    for (const uri of ids) {
      const id = useWardrobeStore.getState().addOutfit({
        dayKey: formatLocalDateKey(now),
        startMin: now.getHours() * 60 + now.getMinutes(),
        photoUri: uri,
        note: note || undefined,
        source: "bim",
      })
      if (id) made.push(id)
    }
    if (!made.length) {
      return { status: "error", kind: "unknown", reply: "That photo is gone. Send it again.", mediaSettled: true }
    }
    applyDiscreteLog(note ? `changed outfit — ${note}` : "changed outfit", now)
    return {
      status: "ok",
      kind: "unknown",
      reply: dayReply(made.length, "Outfit", now, "Tag the pieces on the Tracking log."),
      summary: `Outfit · ${formatLocalDateKey(now)}`,
      itemIds: made,
      mediaSettled: true,
    }
  }
  if (mode === "log") {
    const made: string[] = []
    for (const uri of ids) {
      const filed = await fileLogPhoto({ takenAt: now, uri, title: note || undefined })
      if (filed) made.push(filed.id)
    }
    if (!made.length) {
      return { status: "error", kind: "unknown", reply: "That photo is gone. Send it again.", mediaSettled: true }
    }
    return {
      status: "ok",
      kind: "unknown",
      reply: dayReply(made.length, "Log photo", now, "It is on the day summary."),
      summary: `Log photo · ${formatLocalDateKey(now)}`,
      itemIds: made,
      mediaSettled: true,
    }
  }
  const photos: IncomingAttachment[] = []
  for (const uri of ids) {
    const dataUrl = await getAttachmentDataUrl(uri)
    if (!dataUrl) continue
    photos.push({ kind: "photo", mime: "image/jpeg", name: "page.jpg", dataUrl })
  }
  if (!photos.length) {
    return {
      status: "error",
      kind: "journal",
      reply: "That photo is gone. Send it again.",
      mediaSettled: true,
    }
  }
  const doc = await ingestJournalPhotos(photos, note || defaultJournalTitle(now), now)
  return {
    status: "ok",
    kind: "journal",
    reply: `Docs: ${itemTitle(doc)} (${photos.length} page${photos.length === 1 ? "" : "s"})`,
    summary: `Journal “${itemTitle(doc)}”`,
    itemIds: [doc.id],
    mediaSettled: true,
  }
}

/**
 * Answer the open photo, or null when this text is not journal / outfit / log / skip.
 * Null leaves the hold up. Callers must not re-ask on null — Live Location
 * would send the question on every fix.
 */
/** A photo that was left waiting. Filed in Inbox under the words it already has, and the file takes that name. */
export async function fileWaitingPhoto(pending: PendingClarify): Promise<void> {
  await fileHeld(pending, "inbox")
}

export async function resolveMediaChoice(pending: PendingClarify, text: string, now = new Date()): Promise<ApplyResult | null> {
  const answer = mediaAnswer(text)
  if (!answer) return null
  const { mode, note } = answer
  if (mode === "skip") {
    await releaseMediaHold(pending)
    return { status: "ok", kind: "unknown", reply: "Skipped.", summary: "Photo skipped", mediaSettled: true }
  }
  return fileHeld(pending, mode, note)
}

export function applyJournalText(payload: string, now = new Date()): ApplyResult {
  const text = payload.trim()
  if (!text) {
    return {
      status: "error",
      kind: "journal",
      reply: "Send a photo of the page, or journal: title plus the words.",
    }
  }
  const title = text.split(/\n/)[0]!.slice(0, 80) || defaultJournalTitle(now)
  const body = `<p>${escapeHtmlText(text).replace(/\n+/g, "</p><p>")}</p>`
  const doc = parkScanDocument({ title, body: sanitizeDocHtml(body), now })
  return {
    status: "ok",
    kind: "journal",
    reply: `Docs: ${itemTitle(doc)}`,
    summary: `Journal “${itemTitle(doc)}”`,
    itemIds: [doc.id],
  }
}
