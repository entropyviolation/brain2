/**
 * lib/quick-add-drop.ts — A file dropped on Quick Add becomes an item.
 *
 * Photo, PDF, document, or anything else. The person can rename it, leave a
 * note, and change the type before it is stored. Bytes go to the attachments
 * store. A picture is a Photo, a PDF or a text file is a Document, and every
 * other file is a File resource on an ordinary item.
 */
import { putAttachment } from "@/lib/attachments"
import { lineCaptureOrigin } from "@/lib/capture-origin"
import { buildCapturedTask, type ResolvedCaptureTarget } from "@/lib/capture-target"
import { DOCUMENT_TYPE_ID } from "@/lib/document-types"
import { applyItemTypeToNewTask } from "@/lib/item-type-lists"
import { toResource } from "@/lib/item-resources"
import { documentAttrsFromFile, photoAttrsFromFile, titleFromFileName } from "@/lib/media-ingest"
import { PHOTO_TYPE_ID } from "@/lib/photo-types"
import type { SmartSuggestion } from "@/lib/smart-parse"
import type { AttributeValue, FileValue, Folder, ItemResource, ItemTypeDefinition, Task } from "@/lib/types"

export const QUICK_ADD_FILE_KINDS = ["photo", "pdf", "document", "file"] as const

export type QuickAddFileKind = (typeof QUICK_ADD_FILE_KINDS)[number]

export const QUICK_ADD_FILE_KIND_LABEL: Record<QuickAddFileKind, string> = {
  photo: "Photo",
  pdf: "PDF",
  document: "Document",
  file: "File",
}

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|avif|bmp|svg|heic|heif|tiff?)$/i
const PDF_EXT = /\.pdf$/i
const DOC_EXT = /\.(docx?|rtf|odt|pages|md|markdown|txt|html?|tex)$/i

export function isQuickAddFileKind(value: string): value is QuickAddFileKind {
  return (QUICK_ADD_FILE_KINDS as readonly string[]).includes(value)
}

/** What a dropped file is, from its type and its name. */
export function quickAddFileKind(file: { name?: string; type?: string }): QuickAddFileKind {
  const name = file.name ?? ""
  const mime = (file.type ?? "").toLowerCase()
  if (mime.startsWith("image/") || IMAGE_EXT.test(name)) return "photo"
  if (mime === "application/pdf" || PDF_EXT.test(name)) return "pdf"
  if (
    mime.startsWith("text/") ||
    mime === "application/json" ||
    mime === "application/rtf" ||
    mime === "application/msword" ||
    mime.includes("wordprocessing") ||
    mime.includes("opendocument.text") ||
    DOC_EXT.test(name)
  ) {
    return "document"
  }
  return "file"
}

export interface QuickAddFileDraft {
  id: string
  file: File
  name: string
  note: string
  kind: QuickAddFileKind
  previewUrl?: string
}

export function draftFromFile(file: File): QuickAddFileDraft {
  const kind = quickAddFileKind(file)
  let previewUrl: string | undefined
  if (kind === "photo" && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
    previewUrl = URL.createObjectURL(file)
  }
  return {
    id: crypto.randomUUID(),
    file,
    name: titleFromFileName(file.name),
    note: "",
    kind,
    previewUrl,
  }
}

export function releaseQuickAddFiles(rows: readonly { previewUrl?: string }[]): void {
  if (typeof URL === "undefined" || typeof URL.revokeObjectURL !== "function") return
  for (const row of rows) {
    if (row.previewUrl) URL.revokeObjectURL(row.previewUrl)
  }
}

export interface QuickAddFileMaterial {
  typeId?: string
  attrs?: Record<string, AttributeValue>
  resources?: ItemResource[]
}

/** Store the bytes and the attributes for the chosen type. */
export async function materializeQuickAddFile(draft: {
  file: File
  kind: QuickAddFileKind
}): Promise<QuickAddFileMaterial> {
  if (draft.kind === "photo") {
    return { typeId: PHOTO_TYPE_ID, attrs: await photoAttrsFromFile(draft.file) }
  }
  if (draft.kind === "pdf" || draft.kind === "document") {
    return { typeId: DOCUMENT_TYPE_ID, attrs: await documentAttrsFromFile(draft.file) }
  }
  const mime = draft.file.type || "application/octet-stream"
  const name = draft.file.name || "file"
  const uri = await putAttachment(`file_${crypto.randomUUID()}`, draft.file, { name, mime })
  const value: FileValue = { id: crypto.randomUUID(), name, mime, uri, size: draft.file.size }
  return { resources: [toResource(value)] }
}

/** One captured item for a staged file. The name wins over the idea line. */
export function taskForQuickAddFile(opts: {
  name: string
  fileName: string
  note: string
  suggestion: SmartSuggestion
  sendToInbox: boolean
  target: ResolvedCaptureTarget
  folders: Folder[]
  types: ItemTypeDefinition[]
  materialized: QuickAddFileMaterial
}): Task {
  const name = opts.name.trim() || titleFromFileName(opts.fileName) || "Untitled"
  let task = buildCapturedTask({
    suggestion: { ...opts.suggestion, description: "" },
    fallbackText: name,
    sendToInbox: opts.sendToInbox,
    target: opts.target,
    folders: opts.folders,
    origin: lineCaptureOrigin("quick-add", name),
  })
  if (opts.materialized.typeId) {
    task = applyItemTypeToNewTask(task, opts.materialized.typeId, opts.types)
  }
  if (opts.materialized.attrs) {
    task = { ...task, attributes: { ...task.attributes, ...opts.materialized.attrs } }
  }
  if (opts.materialized.resources?.length) {
    task = { ...task, resources: [...(task.resources ?? []), ...opts.materialized.resources] }
  }
  const note = opts.note.trim()
  if (note) task = { ...task, notes: note }
  return task
}
