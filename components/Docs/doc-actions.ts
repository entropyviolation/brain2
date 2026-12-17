/**
 * components/Docs/doc-actions.ts — Create / rename / folder / font mutations
 *
 * Imperative helpers for the Docs tab. They CALL `useTaskStore` actions and
 * also write the canonical HTML body to IndexedDB (`lib/doc-persist.ts`) so
 * new documents survive refresh even when localStorage quota is exhausted.
 */
"use client"

import { useTaskStore } from "@/lib/task-store"
import { itemTitle } from "@/lib/item-utils"
import { noteDocWords } from "@/lib/habit-word-feed-apply"
import { NOTE_TYPE_ID, NOTE_ATTR } from "@/lib/note-types"
import type { Task } from "@/lib/types"
import { DEFAULT_DOC_FONT, isAllowedFont } from "@/lib/google-fonts"
import { escapeHtmlText } from "@/lib/doc-html"
import {
  deletePersistedDoc,
  getPersistedDoc,
  persistedDocToTask,
  previewDocBody,
  putPersistedDoc,
  taskToPersistedDoc,
} from "@/lib/doc-persist"
import { pdfArrayBufferToHtml } from "@/lib/pdf-to-html"
import { formatPageSetup, parsePageSetup, type PageSetup } from "@/lib/doc-page-setup"
import { hydrateDocumentsFromIdb } from "@/lib/doc-hydrate"
import { useDocOpened } from "@/lib/doc-opened"
import { withDefaultItemWriteSource } from "@/lib/item-write-source"

/** G1c: writes from this door name it; a caller's own source still wins. */
const ITEM_WRITE_SOURCE = { surface: "docs" } as const

function genId(prefix = "doc"): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return `${prefix}_${crypto.randomUUID()}`
    }
  } catch {
    /* fall through */
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

const BLANK_BODY = "<p><br></p>"

function stampUpdated(doc: Task, extra?: Record<string, string | number | boolean | undefined>): Task {
  return {
    ...doc,
    attributes: {
      ...(doc.attributes ?? {}),
      ...(extra ?? {}),
      [NOTE_ATTR.updatedAt]: new Date().toISOString(),
    },
  }
}

async function writePersisted(doc: Task, body?: string, keepUpdated = false): Promise<void> {
  const record = taskToPersistedDoc(doc, body)
  if (!keepUpdated) record.updatedAt = new Date().toISOString()
  await putPersistedDoc(record)
}

/** Create a new Docs note; returns the created task. Persists to IndexedDB. */
export function createDocument(title = "Untitled document", folder = "", body = BLANK_BODY, font: string = DEFAULT_DOC_FONT): Task {
  const store = useTaskStore.getState()
  const now = new Date()
  const doc: Task = {
    id: genId("doc"),
    description: title.trim() || "Untitled document",
    type: NOTE_TYPE_ID,
    stage: "list",
    createdAt: now,
    completed: false,
    lists: [],
    body: previewDocBody(body),
    attributes: {
      [NOTE_ATTR.status]: "draft",
      [NOTE_ATTR.folder]: folder.trim(),
      [NOTE_ATTR.fontFamily]: isAllowedFont(font) ? font : DEFAULT_DOC_FONT,
      [NOTE_ATTR.updatedAt]: now.toISOString(),
    },
    links: [],
    tags: ["docs"],
  }
  withDefaultItemWriteSource(ITEM_WRITE_SOURCE, () => store.addTask(doc))
  void writePersisted(doc, body)
  return doc
}

export const DOC_SOURCE_ATTR = "docSource"
export const GOOGLE_DRIVE_ID_ATTR = "googleDriveId"

/** A page brought in from Drive or Notes, with the source dates kept. */
export function createImportedDocument(input: {
  title: string
  folder: string
  html: string
  createdAt?: string
  modifiedAt?: string
  source: "google-drive" | "apple-notes" | "iphone-notes"
  sourceId: string
  /** Page font from the source (most of a Google page's text). */
  font?: string
}): Task {
  const created = input.createdAt ? new Date(input.createdAt) : new Date()
  const createdOk = Number.isNaN(created.getTime()) ? new Date() : created
  const modified = input.modifiedAt ? new Date(input.modifiedAt) : createdOk
  const modifiedIso = Number.isNaN(modified.getTime()) ? createdOk.toISOString() : modified.toISOString()
  const body = input.html.trim() || BLANK_BODY
  const sourceKey = input.source === "google-drive" ? GOOGLE_DRIVE_ID_ATTR : "appleNoteId"
  const doc: Task = {
    id: genId("doc"),
    description: input.title.trim() || "Untitled document",
    type: NOTE_TYPE_ID,
    stage: "list",
    createdAt: createdOk,
    completed: false,
    lists: [],
    body: previewDocBody(body),
    attributes: {
      [NOTE_ATTR.status]: "draft",
      [NOTE_ATTR.folder]: input.folder.trim(),
      [NOTE_ATTR.fontFamily]: input.font && isAllowedFont(input.font) ? input.font : DEFAULT_DOC_FONT,
      [NOTE_ATTR.updatedAt]: modifiedIso,
      [DOC_SOURCE_ATTR]: input.source,
      [sourceKey]: input.sourceId,
    },
    links: [],
    tags: ["docs"],
  }
  withDefaultItemWriteSource(ITEM_WRITE_SOURCE, () => useTaskStore.getState().addTask(doc))
  void writePersisted(doc, body, true)
  return doc
}

/** Create a note from an uploaded PDF (new document, not an insert). */
export async function createDocumentFromPdf(file: File, folder = ""): Promise<Task> {
  const buf = await file.arrayBuffer()
  const result = await pdfArrayBufferToHtml(buf)
  const title = file.name.replace(/\.pdf$/i, "").trim() || "Untitled document"
  const header = `<p><strong>From PDF: ${escapeHtmlText(file.name)}</strong></p>`
  const body = `${header}${result.html}`
  const doc = createDocument(title, folder, body)
  if (result.dominantFont) setDocumentFont(doc.id, result.dominantFont)
  await writePersisted(
    useTaskStore.getState().tasks.find((t) => t.id === doc.id) ?? doc,
    body,
  )
  return useTaskStore.getState().tasks.find((t) => t.id === doc.id) ?? doc
}

export function renameDocument(docId: string, title: string): void {
  const next = title.trim()
  if (!next) return
  const store = useTaskStore.getState()
  const doc = store.tasks.find((t) => t.id === docId)
  if (!doc) return
  const updated = stampUpdated({ ...doc, description: next })
  withDefaultItemWriteSource(ITEM_WRITE_SOURCE, () => store.updateTask(updated))
  void (async () => {
    const rec = await getPersistedDoc(docId)
    await writePersisted(updated, rec?.body ?? doc.body)
  })()
}

export function setDocumentFolder(docId: string, folder: string): void {
  const store = useTaskStore.getState()
  const doc = store.tasks.find((t) => t.id === docId)
  if (!doc) return
  const updated = stampUpdated(doc, { [NOTE_ATTR.folder]: folder.trim() })
  withDefaultItemWriteSource(ITEM_WRITE_SOURCE, () => store.updateTask(updated))
  void (async () => {
    const rec = await getPersistedDoc(docId)
    await writePersisted(updated, rec?.body ?? doc.body)
  })()
}

export function setDocumentFont(docId: string, font: string): void {
  if (!isAllowedFont(font)) return
  const store = useTaskStore.getState()
  const doc = store.tasks.find((t) => t.id === docId)
  if (!doc) return
  const updated = stampUpdated(doc, { [NOTE_ATTR.fontFamily]: font })
  withDefaultItemWriteSource(ITEM_WRITE_SOURCE, () => store.updateTask(updated))
  void (async () => {
    const rec = await getPersistedDoc(docId)
    await writePersisted(updated, rec?.body ?? doc.body)
  })()
}

export async function setDocumentBody(docId: string, body: string): Promise<boolean> {
  const store = useTaskStore.getState()
  const doc = store.tasks.find((t) => t.id === docId)
  if (!doc) {
    // Task-store persist may have dropped the note; recreate from IDB cache.
    const rec = await getPersistedDoc(docId)
    if (!rec) return false
    const restored = persistedDocToTask({ ...rec, body, updatedAt: new Date().toISOString() })
    withDefaultItemWriteSource(ITEM_WRITE_SOURCE, () => store.addTask(restored))
    await writePersisted(restored, body)
    return true
  }
  const updated = stampUpdated({ ...doc, body: previewDocBody(body) })
  withDefaultItemWriteSource(ITEM_WRITE_SOURCE, () => store.updateTask(updated))
  await writePersisted(updated, body)
  try {
    noteDocWords({ id: updated.id, title: itemTitle(updated as never) }, body)
  } catch {
    /* a habit feed must never fail a save */
  }
  return true
}

export function setDocumentStatus(docId: string, status: "draft" | "evergreen" | "archived"): void {
  const store = useTaskStore.getState()
  const doc = store.tasks.find((t) => t.id === docId)
  if (!doc) return
  const updated = stampUpdated(doc, { [NOTE_ATTR.status]: status })
  withDefaultItemWriteSource(ITEM_WRITE_SOURCE, () => store.updateTask(updated))
  void (async () => {
    const rec = await getPersistedDoc(docId)
    await writePersisted(updated, rec?.body ?? doc.body)
  })()
}

export function deleteDocument(docId: string): void {
  useTaskStore.getState().deleteTask(docId)
  useDocOpened.getState().forget(docId)
  void deletePersistedDoc(docId)
}

/** Load the canonical HTML body (IndexedDB), falling back to the task preview. */
export async function loadDocumentBody(docId: string, fallback = ""): Promise<string> {
  const rec = await getPersistedDoc(docId)
  if (rec?.body) return rec.body
  return fallback
}

export { hydrateDocumentsFromIdb }

/** Folder label stored on a note, or empty string for Unfiled. */
export function documentFolder(doc: Task): string {
  const raw = doc.attributes?.[NOTE_ATTR.folder]
  return typeof raw === "string" ? raw.trim() : ""
}

export function documentFont(doc: Task): string {
  const raw = doc.attributes?.[NOTE_ATTR.fontFamily]
  return typeof raw === "string" && isAllowedFont(raw) ? raw : DEFAULT_DOC_FONT
}

/** Paper, orientation and margin for the page view and Save as PDF. */
export function documentPageSetup(doc: Task): PageSetup {
  return parsePageSetup(doc.attributes?.[NOTE_ATTR.pageSetup])
}

export function setDocumentPageSetup(docId: string, setup: PageSetup): void {
  const store = useTaskStore.getState()
  const doc = store.tasks.find((t) => t.id === docId)
  if (!doc) return
  const updated = stampUpdated(doc, { [NOTE_ATTR.pageSetup]: formatPageSetup(setup) })
  withDefaultItemWriteSource(ITEM_WRITE_SOURCE, () => store.updateTask(updated))
  void (async () => {
    const rec = await getPersistedDoc(docId)
    await writePersisted(updated, rec?.body ?? doc.body)
  })()
}

export function documentStatus(doc: Task): string {
  const raw = doc.attributes?.[NOTE_ATTR.status]
  return typeof raw === "string" ? raw : "draft"
}

export function documentUpdatedAt(doc: Task): Date | null {
  const raw = doc.attributes?.[NOTE_ATTR.updatedAt]
  if (typeof raw === "string" && raw) {
    const d = new Date(raw)
    return Number.isNaN(d.getTime()) ? null : d
  }
  return doc.createdAt instanceof Date ? doc.createdAt : new Date(doc.createdAt)
}

/** Stamp "last opened" (per device, not an edit). Returns the previous open. */
export function markDocumentOpened(docId: string): Date | null {
  return useDocOpened.getState().markOpened(docId)
}

/** All note-typed items, newest first. */
export function listDocuments(tasks: Task[]): Task[] {
  return tasks
    .filter((t) => t.type === NOTE_TYPE_ID)
    .slice()
    .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
}

/** Unique folder names (non-empty), sorted. */
export function listDocumentFolders(docs: Task[]): string[] {
  const set = new Set<string>()
  for (const d of docs) {
    const f = documentFolder(d)
    if (f) set.add(f)
  }
  return [...set].sort((a, b) => a.localeCompare(b))
}
