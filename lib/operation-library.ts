/**
 * lib/operation-library.ts — Library files as Items
 *
 * A library row is a photo or a document linked to the operation. There is
 * no audio item type: an audio MIME is stored as the file on a document.
 * The operation does not keep a JSON list of files.
 */
import { DOCUMENT_ATTR, DOCUMENT_TYPE_ID } from "@/lib/document-types"
import { PHOTO_ATTR, PHOTO_TYPE_ID } from "@/lib/photo-types"
import type { AttributeValue, FileValue, Task } from "@/lib/types"

export const LIBRARY_ATTR = {
  forOperation: "libraryFor",
  note: "libraryNote",
  /** True when the file MIME is audio and the item is still a document. */
  audio: "libraryAudio",
} as const

/** Shown on the Library panel. Audio is a file on a document Item. */
export const LIBRARY_AUDIO_FILE_NOTE =
  "There is no audio item type. An audio MIME is accepted as the file attachment on a document item."

export function libraryAcceptsAudioMime(mime: string): boolean {
  return mime.trim().toLowerCase().startsWith("audio/")
}

/** Image files are photos. Everything else, including audio, is a document. */
export function libraryItemTypeForMime(mime: string): typeof PHOTO_TYPE_ID | typeof DOCUMENT_TYPE_ID {
  return mime.trim().toLowerCase().startsWith("image/") ? PHOTO_TYPE_ID : DOCUMENT_TYPE_ID
}

export function libraryFileAttributeId(type: typeof PHOTO_TYPE_ID | typeof DOCUMENT_TYPE_ID): string {
  return type === PHOTO_TYPE_ID ? PHOTO_ATTR.image : DOCUMENT_ATTR.file
}

export function isLibraryItem(task: Pick<Task, "attributes">, operationId: string): boolean {
  return task.attributes?.[LIBRARY_ATTR.forOperation] === operationId
}

export function libraryItems(tasks: readonly Task[], operationId: string): Task[] {
  return tasks
    .filter((task) => isLibraryItem(task, operationId))
    .slice()
    .sort((a, b) => (a.title || a.description || "").localeCompare(b.title || b.description || ""))
}

export function libraryNote(task: Pick<Task, "attributes">): string {
  const note = task.attributes?.[LIBRARY_ATTR.note]
  return typeof note === "string" ? note : ""
}

export function libraryFile(task: Pick<Task, "type" | "attributes">): FileValue | null {
  const key = task.type === PHOTO_TYPE_ID ? PHOTO_ATTR.image : DOCUMENT_ATTR.file
  const value = task.attributes?.[key]
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const file = value as FileValue
  return typeof file.uri === "string" && typeof file.mime === "string" ? file : null
}

export interface LibraryItemInput {
  id: string
  operationId: string
  name: string
  note?: string
  mime?: string
  file?: FileValue | null
  now?: Date
}

/** One library Item. `operationId` is an attribute on the item, plus a link the caller writes. */
export function buildLibraryItem(input: LibraryItemInput): Task {
  const mime = input.mime ?? input.file?.mime ?? ""
  const type = libraryItemTypeForMime(mime)
  const name = input.name.trim() || input.file?.name?.trim() || "Untitled"
  const note = input.note?.trim() ?? ""
  const attributes: Record<string, AttributeValue> = {
    [LIBRARY_ATTR.forOperation]: input.operationId,
  }
  if (input.file) attributes[libraryFileAttributeId(type)] = input.file
  if (note) attributes[LIBRARY_ATTR.note] = note
  if (libraryAcceptsAudioMime(mime)) attributes[LIBRARY_ATTR.audio] = true
  return {
    id: input.id,
    title: name,
    description: name,
    type,
    stage: "clarified",
    createdAt: input.now ?? new Date(),
    completed: false,
    lists: [],
    tags: [],
    links: [],
    attributes,
  }
}
