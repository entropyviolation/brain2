/**
 * lib/operation-docs.ts — the Docs folder that belongs to one operation.
 *
 * An operation's docs are ordinary Docs notes filed under
 * `operations/<operation name>`. The Operations → Docs panel opens only that
 * folder; the Docs tab shows it nested under `operations`.
 */
import type { Task } from "@/lib/types"

/** Parent folder for every operation's docs. */
export const OPERATION_DOCS_PARENT = "operations"

/** A name as one folder segment: no `/` (that would nest), spaces collapsed. */
export function operationFolderSegment(name: string): string {
  const seg = name.replace(/\//g, "-").replace(/\s+/g, " ").trim()
  return seg || "Untitled operation"
}

/** `operations/<name>` for an operation's title. */
export function operationDocsFolder(name: string): string {
  return `${OPERATION_DOCS_PARENT}/${operationFolderSegment(name)}`
}

/** A doc folder label is this folder or one nested under it. */
export function isInDocsFolder(label: string, folder: string): boolean {
  return label === folder || label.startsWith(`${folder}/`)
}

/**
 * The folder label a doc should move to when its operation's folder is renamed
 * from `from` to `to`; `null` when the doc is not in `from`.
 */
export function renamedDocsFolder(label: string, from: string, to: string): string | null {
  if (from === to || !isInDocsFolder(label, from)) return null
  return `${to}${label.slice(from.length)}`
}

/** The docs (by folder reader) that live in `folder`. */
export function docsInFolder(docs: readonly Task[], folder: string, folderOf: (doc: Task) => string): Task[] {
  return docs.filter((d) => isInDocsFolder(folderOf(d), folder))
}
