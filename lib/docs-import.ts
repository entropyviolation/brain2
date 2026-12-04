/**
 * lib/docs-import.ts — Bring Drive files and Notes into Docs
 *
 * The import sheet lists titles only. A page is fetched on Peek, or one after
 * another when the picked rows are imported. Drive listing and the formatted
 * export run on this Mac.
 * Mac Notes uses the Notes.app reader. iPhone Notes are posted by the phone
 * shortcut to a short-lived hub session, then reviewed here.
 */
import { fetchAppleNotes, type AppleNote } from "@/lib/apple-notes"
import { sanitizeDocHtml, escapeHtmlText } from "@/lib/doc-html"
import { googleDocToDocHtml, googleSheetToDocHtml, type GoogleSheetTab } from "@/lib/google-export-html"
import { installIosNotesReader, iosNotesReaderAvailable, openIosNotesReader } from "@/lib/mobile/notes-bridge"
import { readPhoneHubTokenPin } from "@/lib/phone-window"
import { readMobileSyncUrl } from "@/lib/mobile-sync"
import { useIngestStore } from "@/lib/ingest/ingest-store"
import { useTaskStore } from "@/lib/task-store"
import { GOOGLE_DRIVE_ID_ATTR } from "@/components/Docs/doc-actions"

export interface ImportRow {
  id: string
  title: string
  folder: string
  createdAt: string
  modifiedAt: string
  kind: "doc" | "sheet" | "note"
  account?: string
  /** Note body before it becomes Docs HTML. */
  text?: string
  /** Set once the page has been fetched. */
  html?: string
  /** Font used for most of a Google page, set as the Docs page font on import. */
  font?: string
  passwordProtected?: boolean
}

/** A Doc comes back as one HTML page; a Sheet as one page per tab. */
export interface DriveExport {
  ok: boolean
  html?: string
  tabs?: GoogleSheetTab[]
  error?: string
  code?: string
}

export interface DriveListResult {
  ok: boolean
  docs?: ImportRow[]
  error?: string
  code?: string
}

interface DesktopDrive {
  listGoogleDrive?: () => Promise<DriveListResult & { docs?: Array<Omit<ImportRow, "kind"> & { kind: "doc" | "sheet" }> }>
  exportGoogleDrive?: (id: string, kind: string, title: string) => Promise<DriveExport>
}

function desktop(): DesktopDrive | undefined {
  if (typeof window === "undefined") return undefined
  return (window as unknown as { desktop?: DesktopDrive }).desktop
}

export function isIosApp(): boolean {
  return iosNotesReaderAvailable()
}

function fmtWhen(iso: string): string {
  if (!iso) return ""
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ""
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  })
}

export function importedSourceIds(): Set<string> {
  const ids = new Set<string>()
  for (const task of useTaskStore.getState().tasks) {
    const attrs = task.attributes
    if (!attrs) continue
    for (const key of [GOOGLE_DRIVE_ID_ATTR, "appleNoteId"]) {
      const value = attrs[key]
      if (typeof value === "string" && value) ids.add(value)
    }
    const body = task.body || ""
    const mark = body.match(/data-import-id="([^"]+)"/)
    if (mark?.[1]) ids.add(mark[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<"))
  }
  return ids
}

export async function listDriveDocs(): Promise<DriveListResult> {
  const bridge = desktop()
  if (bridge?.listGoogleDrive) return bridge.listGoogleDrive()
  try {
    const res = await fetch("/api/google-drive/list", { method: "POST", headers: { Accept: "application/json" } })
    return (await res.json()) as DriveListResult
  } catch {
    return { ok: false, code: "unavailable", error: "Google Drive import runs on this Mac, in the desktop window or at localhost." }
  }
}

/** The desktop app opens Google's export in the default browser and reads the download. */
export async function exportDrivePage(id: string, kind: "doc" | "sheet", title = ""): Promise<DriveExport> {
  const bridge = desktop()
  if (!bridge?.exportGoogleDrive) {
    return { ok: false, code: "needs-desktop", error: "Open the Brain2 desktop window to bring the formatted page over. The page comes over through your browser's Google sign-in." }
  }
  return bridge.exportGoogleDrive(id, kind, title)
}

function driveHref(id: string, kind: "doc" | "sheet"): string {
  const host = kind === "sheet" ? "spreadsheets" : "document"
  return `https://docs.google.com/${host}/d/${encodeURIComponent(id)}/edit`
}

export function driveRowToHtml(row: ImportRow, exported: Pick<DriveExport, "html" | "tabs">): { html: string; font?: string } {
  const line = [
    row.createdAt ? `Created ${fmtWhen(row.createdAt)}` : "",
    row.modifiedAt ? `Modified ${fmtWhen(row.modifiedAt)}` : "",
    row.folder,
  ]
    .filter(Boolean)
    .join(" · ")
  const kind = row.kind === "sheet" ? "sheet" : "doc"
  const meta = { line, href: driveHref(row.id, kind), kind, importId: row.id } as const
  const fragment =
    kind === "sheet"
      ? googleSheetToDocHtml(exported.tabs || [], meta)
      : googleDocToDocHtml(exported.html || "", meta)
  return { html: sanitizeDocHtml(fragment.html), font: fragment.font }
}

const NOTES_SINCE = "1990-01-01T00:00:00.000Z"

export async function listMacNotes(): Promise<{ ok: boolean; notes?: ImportRow[]; error?: string }> {
  const until = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
  const result = await fetchAppleNotes({ sinceISO: NOTES_SINCE, untilISO: until, mode: "preview", limit: 8000 })
  if (!result.ok) return { ok: false, error: result.error }
  const notes = result.notes.map((note) => ({
    id: note.id,
    title: note.title || "Untitled",
    folder: note.folder || "",
    account: note.account || "",
    createdAt: note.createdAt || "",
    modifiedAt: note.modifiedAt || "",
    kind: "note" as const,
  }))
  return { ok: true, notes }
}

function plainToHtml(text: string): string {
  const blocks = text.replace(/\r\n/g, "\n").split(/\n{2,}/)
  if (blocks.length === 0 || (blocks.length === 1 && !blocks[0].trim())) return "<p><br></p>"
  return blocks
    .map((block) => `<p>${escapeHtmlText(block).replace(/\n/g, "<br>")}</p>`)
    .join("")
}

export function noteToDocHtml(note: Pick<AppleNote, "body" | "createdAt" | "modifiedAt" | "folder" | "account"> & { id: string }): string {
  const raw = note.body || ""
  const content = /<[a-z][\s\S]*>/i.test(raw.trim()) ? raw : plainToHtml(raw)
  const line = [
    note.createdAt ? `Created ${fmtWhen(note.createdAt)}` : "",
    note.modifiedAt ? `Modified ${fmtWhen(note.modifiedAt)}` : "",
    note.account,
    note.folder,
  ]
    .filter(Boolean)
    .join(" · ")
  const html =
    `<div class="docs-google-import" data-import-id="${escapeHtmlText(note.id)}">` +
    (line ? `<p>${escapeHtmlText(line)}</p>` : "") +
    content +
    `</div>`
  return sanitizeDocHtml(html)
}

export async function loadMacNote(id: string): Promise<{ ok: boolean; note?: AppleNote; error?: string }> {
  const until = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
  const result = await fetchAppleNotes({ sinceISO: NOTES_SINCE, untilISO: until, mode: "html", ids: [id] })
  if (!result.ok) return { ok: false, error: result.error }
  const note = result.notes[0]
  if (!note) return { ok: false, error: "That note is no longer in Notes." }
  return { ok: true, note }
}

function hubToken(): string {
  const pinned = readPhoneHubTokenPin()
  if (pinned) return pinned
  return useIngestStore.getState().phoneHubToken?.trim() || ""
}

export interface IphoneImportSession {
  token: string
  postUrl: string
}

export async function startIphoneNotesImport(): Promise<{ ok: true; session: IphoneImportSession } | { ok: false; error: string }> {
  const base = readMobileSyncUrl()
  const headers: Record<string, string> = { Accept: "application/json" }
  const token = hubToken()
  if (token) headers.Authorization = `Bearer ${token}`
  try {
    const res = await fetch(`${base}/api/docs-import/start`, { method: "POST", headers })
    const body = (await res.json()) as { ok?: boolean; token?: string; postUrl?: string; error?: string }
    if (!res.ok || !body.ok || !body.token || !body.postUrl) {
      return { ok: false, error: body.error || "The Mac did not open a notes session. Brain2 on the Mac needs to be running on this Wi-Fi." }
    }
    return { ok: true, session: { token: body.token, postUrl: body.postUrl } }
  } catch {
    return { ok: false, error: "Could not reach Brain2 on the Mac." }
  }
}

export async function pollIphoneNotes(token: string): Promise<{ ok: boolean; notes?: ImportRow[]; error?: string }> {
  const base = readMobileSyncUrl()
  try {
    const res = await fetch(`${base}/api/docs-import/${encodeURIComponent(token)}`, { headers: { Accept: "application/json" } })
    const body = (await res.json()) as { ok?: boolean; notes?: Array<ImportRow & { body?: string }>; error?: string }
    if (!res.ok || !body.ok) return { ok: false, error: body.error || "The notes session ended." }
    const notes = (body.notes || []).map((note) => ({
      ...note,
      kind: "note" as const,
      text: note.text || note.body || "",
    }))
    return { ok: true, notes }
  } catch {
    return { ok: false, error: "Could not reach Brain2 on the Mac." }
  }
}

export function iphoneReaderAvailable(): boolean {
  return iosNotesReaderAvailable()
}

export async function openIphoneReader(postUrl: string): Promise<{ ok: boolean; error?: string }> {
  if (!iosNotesReaderAvailable()) return { ok: false, error: "Import from iPhone Notes runs in the iPhone app." }
  try {
    await openIosNotesReader(postUrl)
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Could not open the Notes reader shortcut." }
  }
}

export async function installIphoneReader(): Promise<{ ok: boolean; error?: string }> {
  if (!iosNotesReaderAvailable()) return { ok: false, error: "Install the reader from the iPhone app." }
  try {
    await installIosNotesReader()
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Could not open the reader shortcut." }
  }
}

export type ImportKind = "google" | "mac" | "iphone"

/** Rows whose title, folder or account holds every word of `query`, any case. */
export function filterImportRows(rows: ImportRow[], query: string): ImportRow[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return rows
  return rows.filter((row) => {
    const hay = [row.title, row.folder, row.account].filter(Boolean).join(" ").toLowerCase()
    return words.every((word) => hay.includes(word))
  })
}

export interface LoadedRow {
  ok: boolean
  html?: string
  font?: string
  error?: string
  code?: string
  passwordProtected?: boolean
}

/**
 * Fetch one listed row's page as Docs HTML. The list shows titles only; this
 * runs on Peek or during a bulk import. A Drive page comes through the browser,
 * so run these one after another (a new export cancels the one before).
 */
export async function loadImportRow(kind: ImportKind, row: ImportRow): Promise<LoadedRow> {
  if (row.html) return { ok: true, html: row.html, font: row.font, passwordProtected: row.passwordProtected }
  if (kind === "google") {
    const exported = await exportDrivePage(row.id, row.kind === "sheet" ? "sheet" : "doc", row.title)
    if (!exported.ok) return { ok: false, code: exported.code, error: exported.error || "Could not fetch that page." }
    const { html, font } = driveRowToHtml(row, exported)
    return { ok: true, html, font }
  }
  if (kind === "mac") {
    const loaded = await loadMacNote(row.id)
    if (!loaded.ok || !loaded.note) return { ok: false, error: loaded.error || "Could not read that note." }
    if (loaded.note.passwordProtected) return { ok: false, code: "locked", error: "This note is locked.", passwordProtected: true }
    return { ok: true, html: noteToDocHtml({ ...loaded.note, id: row.id }) }
  }
  return {
    ok: true,
    html: noteToDocHtml({
      id: row.id,
      body: row.text || "",
      createdAt: row.createdAt,
      modifiedAt: row.modifiedAt,
      folder: row.folder,
      account: row.account || "On My iPhone",
    }),
  }
}
