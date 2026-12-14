/**
 * lib/operation-list-links.ts — Which lists belong on an operation
 *
 * A folder whose name is the operation's name (Brain2, brain2, and Brain 2
 * are the same name) is that operation's list folder. Lists already on the
 * operation's own to-do list stay there. A smaller folder that only repeats
 * lists the larger one already has is the same folder. Two folders that
 * share the name and hold different lists are a question, not a guess.
 */

export interface ListFolderRef {
  id: string
  name: string
  listIds: string[]
}

export interface ListNameRef {
  id: string
  name: string
}

export interface OperationListLink {
  folderId?: string
  folderName?: string
  listIds: string[]
  /** Same name, and neither folder's lists sit inside the other. */
  ask?: { id: string; name: string }[]
}

const POOL = /^__all-items__/

/** Lowercase, with spaces and punctuation gone, so "Brain 2" and "brain2" match. */
export function operationNameKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "")
}

function realIds(ids: string[], known: Set<string>, exclude: Set<string>): string[] {
  const out: string[] = []
  for (const id of ids) {
    if (POOL.test(id) || exclude.has(id) || !known.has(id) || out.includes(id)) continue
    out.push(id)
  }
  return out
}

/**
 * The lists to show on the operation. `excludeIds` is the operation's own
 * to-do list, so it is not filed a second time. An empty `ask` means the
 * link is settled.
 */
export function linkOperationLists(
  operationName: string,
  folders: ListFolderRef[],
  lists: ListNameRef[],
  excludeIds: string[] = [],
): OperationListLink {
  const key = operationNameKey(operationName)
  if (!key) return { listIds: [] }
  const known = new Set(lists.map((list) => list.id))
  const exclude = new Set(excludeIds)
  const matches = folders.filter((folder) => operationNameKey(folder.name) === key)
  if (!matches.length) {
    const lone = lists.filter((list) => operationNameKey(list.name) === key && !exclude.has(list.id) && !POOL.test(list.id))
    return { listIds: lone.map((list) => list.id) }
  }
  const closeness = (folderName: string) => (folderName.toLowerCase() === operationName.toLowerCase() ? 1 : 0)
  const ranked = matches
    .map((folder) => ({ folder, ids: realIds(folder.listIds, known, exclude) }))
    .sort((a, b) => b.ids.length - a.ids.length || closeness(b.folder.name) - closeness(a.folder.name) || b.folder.listIds.length - a.folder.listIds.length)
  const top = ranked[0]!
  const ask: { id: string; name: string }[] = []
  for (const other of ranked.slice(1)) {
    if (!other.ids.length) continue
    const covered = other.ids.every((id) => top.ids.includes(id))
    if (!covered) ask.push({ id: other.folder.id, name: other.folder.name })
  }
  if (ask.length) return { listIds: [], ask: [{ id: top.folder.id, name: top.folder.name }, ...ask] }
  const extra = lists
    .filter((list) => operationNameKey(list.name) === key && !top.ids.includes(list.id) && !exclude.has(list.id) && !POOL.test(list.id))
    .map((list) => list.id)
  return { folderId: top.folder.id, folderName: top.folder.name, listIds: [...top.ids, ...extra] }
}

export function readIdList(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((id): id is string => typeof id === "string" && id.length > 0)
  if (typeof value === "string") return value.split(/[,\s]+/).filter(Boolean)
  return []
}
