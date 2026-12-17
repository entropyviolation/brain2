/**
 * lib/instagram-lists.ts — Built-in Instagram following and followers lists
 *
 * Created once the vault has hydrated (`hooks/use-instagram-lists.ts`).
 * Rename keeps each flag. Delete is refused. A list already named
 * “People I follow on Instagram” or “People who follow me on Instagram”
 * is adopted instead of a second copy.
 *
 * One Instagram account is one item. `Task.lists` can include both list ids.
 * The match key is the username, case-insensitive. Follows me back is true
 * only when a followers import contains that username, and false only when a
 * followers import is present and the username is absent. I follow them back
 * is the same rule with the following import. A missing side stays unset.
 * A typed follower count stays when the file has no count. Rows missing from
 * a partial file stay.
 *
 * The settings download is what fills the lists. Instagram Login does not
 * return this list for a personal account, and this module does not ask for
 * a password or call Instagram. Settings → Import from Instagram data and
 * the file control on these two lists both call `importInstagramExportTexts`.
 *
 * That same upload also takes `summary.json` from the person's Instagram
 * analysis (`lib/instagram-analysis.ts`). It fills both lists with the
 * report's columns and makes five more lists from the report's Network
 * section: mutuals, no follow-back, fans, pending requests and blocked.
 * Those five are made empty after hydrate too (`useInstagramAnalysisLists`),
 * so all seven sit on Lists Home before the first import. Delete is refused
 * on all seven, as on the two built-ins.
 */
import { INSTAGRAM_ACCOUNT_TYPE_ID, igAccountId } from "@/lib/instagram-account-type"
import { instagramUsernameOf } from "@/lib/instagram-profile-link"
import { createListItem, itemTitle } from "@/lib/item-utils"
import {
  IG_FOLLOWER_COUNT,
  IG_FOLLOWS_ME_BACK,
  IG_I_FOLLOW_BACK,
  IG_USERNAME,
  parseInstagramExport,
  planInstagramImport,
  type IgChange,
  type IgExisting,
  type InstagramExportFile,
  type ParsedInstagramExport,
} from "@/lib/instagram-export"
import {
  IG_ANALYSIS_LISTS,
  igAnalysisColumns,
  looksLikeInstagramAnalysis,
  parseInstagramAnalysis,
  planInstagramAnalysisImport,
  type IgAnalysisListKey,
  type ParsedInstagramAnalysis,
} from "@/lib/instagram-analysis"
import { applyListLinksToTask } from "@/lib/list-links"
import { useListsUiStore } from "@/lib/lists-ui-store"
import { appendTombstoneIds, useTaskStore } from "@/lib/task-store"
import type { AttributeDefinition, AttributeValue, List, Task } from "@/lib/types"
import { withDefaultItemWriteSource } from "@/lib/item-write-source"

/** G1c: writes from this door name it; a caller's own source still wins. */
const ITEM_WRITE_SOURCE = { surface: "import", name: "instagram lists" } as const

export const INSTAGRAM_FOLLOWING_LIST_ID = "people-i-follow-on-instagram"
export const INSTAGRAM_FOLLOWING_LIST_NAME = "People I follow on Instagram"
export const INSTAGRAM_FOLLOWERS_LIST_ID = "people-who-follow-me-on-instagram"
export const INSTAGRAM_FOLLOWERS_LIST_NAME = "People who follow me on Instagram"

export const IG_FOLLOWING_COLUMNS = [IG_USERNAME, IG_FOLLOWER_COUNT, IG_FOLLOWS_ME_BACK] as const
export const IG_FOLLOWERS_COLUMNS = [IG_USERNAME, IG_FOLLOWER_COUNT, IG_I_FOLLOW_BACK] as const

const USERNAME_ATTR: AttributeDefinition = { id: IG_USERNAME, name: "Username", type: "string" }
const COUNT_ATTR: AttributeDefinition = {
  id: IG_FOLLOWER_COUNT,
  name: "Follower count",
  type: "number",
}
const FOLLOWS_ME_ATTR: AttributeDefinition = {
  id: IG_FOLLOWS_ME_BACK,
  name: "Follows me back",
  type: "boolean",
}
const I_FOLLOW_ATTR: AttributeDefinition = {
  id: IG_I_FOLLOW_BACK,
  name: "I follow them back",
  type: "boolean",
}

function sameName(name: string | undefined, wanted: string): boolean {
  return (name ?? "").trim().toLowerCase() === wanted.toLowerCase()
}

export function findInstagramFollowingList(lists: List[]): List | undefined {
  return (
    lists.find((list) => list.id === INSTAGRAM_FOLLOWING_LIST_ID) ??
    lists.find((list) => list.instagramFollowingList) ??
    lists.find((list) => sameName(list.name, INSTAGRAM_FOLLOWING_LIST_NAME))
  )
}

export function findInstagramFollowersList(lists: List[]): List | undefined {
  return (
    lists.find((list) => list.id === INSTAGRAM_FOLLOWERS_LIST_ID) ??
    lists.find((list) => list.instagramFollowersList) ??
    lists.find((list) => sameName(list.name, INSTAGRAM_FOLLOWERS_LIST_NAME))
  )
}

export function isInstagramFollowingList(
  list: { id: string; instagramFollowingList?: boolean } | null | undefined,
): boolean {
  if (!list) return false
  return list.id === INSTAGRAM_FOLLOWING_LIST_ID || list.instagramFollowingList === true
}

export function isInstagramFollowersList(
  list: { id: string; instagramFollowersList?: boolean } | null | undefined,
): boolean {
  if (!list) return false
  return list.id === INSTAGRAM_FOLLOWERS_LIST_ID || list.instagramFollowersList === true
}

export function isInstagramPeopleList(
  list:
    | { id: string; instagramFollowingList?: boolean; instagramFollowersList?: boolean; instagramAnalysisList?: string }
    | null
    | undefined,
): boolean {
  return isInstagramFollowingList(list) || isInstagramFollowersList(list) || isInstagramAnalysisList(list)
}

function withColumns(list: List, defs: AttributeDefinition[], columnIds: readonly string[]): Partial<List> {
  const patch: Partial<List> = {}
  const attrs = list.itemAttributes ?? []
  const missing = defs.filter((def) => !attrs.some((attr) => attr.id === def.id))
  if (missing.length) patch.itemAttributes = [...attrs, ...missing]
  const displayed = list.displayedAttributes
  if (!displayed?.length) patch.displayedAttributes = [...columnIds]
  else {
    const extra = columnIds.filter((id) => !displayed.includes(id))
    if (extra.length) patch.displayedAttributes = [...displayed, ...extra]
  }
  const current = list.sheetConfig?.columnIds
  const nextIds = !current?.length
    ? [...columnIds]
    : [...current, ...columnIds.filter((id) => !current.includes(id))]
  if (!current || nextIds.length !== current.length) {
    patch.sheetConfig = { ...list.sheetConfig, columnIds: nextIds }
  }
  return patch
}

/** Every built-in Instagram list holds this type, so its rows and its detail view get the account behavior. */
const accountType = () => ({ itemTypeId: INSTAGRAM_ACCOUNT_TYPE_ID, itemTypeIds: [INSTAGRAM_ACCOUNT_TYPE_ID] })

function ensureSingleton(opts: {
  id: string
  name: string
  color: string
  description: string
  flag: "instagramFollowingList" | "instagramFollowersList"
  find: (lists: List[]) => List | undefined
  defs: AttributeDefinition[]
  columns: readonly string[]
}): string {
  const store = useTaskStore.getState()
  const existing = opts.find(store.lists)
  if (existing) {
    if (!existing[opts.flag] || !existing.itemTypeId) {
      store.updateList({
        ...existing,
        [opts.flag]: true,
        scheduleable: false,
        itemLabel: existing.itemLabel || "account",
        ...accountType(),
        ...(existing.itemTypeId ? { itemTypeId: existing.itemTypeId, itemTypeIds: existing.itemTypeIds } : {}),
        ...withColumns(existing, opts.defs, opts.columns),
      })
    }
    return existing.id
  }
  store.addList({
    id: opts.id,
    name: opts.name,
    color: opts.color,
    createdAt: new Date(),
    itemLabel: "account",
    scheduleable: false,
    [opts.flag]: true,
    ...accountType(),
    description: opts.description,
    itemAttributes: opts.defs,
    displayedAttributes: [...opts.columns],
    sheetConfig: { columnIds: [...opts.columns] },
  })
  return opts.id
}

/** Create or adopt People I follow on Instagram. Rename keeps the flag. */
export function ensureInstagramFollowingList(): string {
  return ensureSingleton({
    id: INSTAGRAM_FOLLOWING_LIST_ID,
    name: INSTAGRAM_FOLLOWING_LIST_NAME,
    color: "#9f1239",
    description:
      "Accounts you follow on Instagram. Username, follower count, and whether they follow you back. Filled from Instagram’s download of your information. The same account is one item if they also follow you.",
    flag: "instagramFollowingList",
    find: findInstagramFollowingList,
    defs: [USERNAME_ATTR, COUNT_ATTR, FOLLOWS_ME_ATTR],
    columns: IG_FOLLOWING_COLUMNS,
  })
}

/** Create or adopt People who follow me on Instagram. Rename keeps the flag. */
export function ensureInstagramFollowersList(): string {
  return ensureSingleton({
    id: INSTAGRAM_FOLLOWERS_LIST_ID,
    name: INSTAGRAM_FOLLOWERS_LIST_NAME,
    color: "#155e75",
    description:
      "Accounts that follow you on Instagram. Username, follower count, and whether you follow them back. The same account is one item if you also follow them.",
    flag: "instagramFollowersList",
    find: findInstagramFollowersList,
    defs: [USERNAME_ATTR, COUNT_ATTR, I_FOLLOW_ATTR],
    columns: IG_FOLLOWERS_COLUMNS,
  })
}

function snapshot(task: Task): IgExisting {
  const attributes = task.attributes ?? {}
  const username = attributes[IG_USERNAME]
  const count = attributes[IG_FOLLOWER_COUNT]
  return {
    id: task.id,
    name: itemTitle(task),
    lists: [...(task.lists ?? [])],
    ...(typeof username === "string" ? { username } : {}),
    ...(typeof count === "number" ? { followerCount: count } : {}),
  }
}

function attributesFromChange(
  change: IgChange,
  previous: Record<string, AttributeValue> | undefined,
): Record<string, AttributeValue> {
  const attributes: Record<string, AttributeValue> = { ...(previous ?? {}) }
  attributes[IG_USERNAME] = change.username
  if (change.writeFollowerCount && change.followerCount !== undefined) {
    attributes[IG_FOLLOWER_COUNT] = change.followerCount
  }
  if (change.writeFollowsMeBack && change.followsMeBack !== undefined) {
    attributes[IG_FOLLOWS_ME_BACK] = change.followsMeBack
  }
  if (change.writeIFollowBack && change.iFollowBack !== undefined) {
    attributes[IG_I_FOLLOW_BACK] = change.iFollowBack
  }
  return attributes
}

function withDisplayName(task: Task, name: string): Task {
  const previous = itemTitle(task)
  const description = typeof task.description === "string" ? task.description.trim() : ""
  const mirror =
    description === "" ||
    description === previous ||
    description.toLowerCase() === String(task.attributes?.[IG_USERNAME] ?? "").toLowerCase()
  return mirror ? { ...task, title: name, description: name } : { ...task, title: name }
}

/**
 * Update matching usernames and add new ones onto one or both lists.
 * Does not delete rows the file left out, and does not clear a follower
 * count the file did not include.
 */
export function applyInstagramImport(parsed: ParsedInstagramExport): { added: number; updated: number } {
  const followingListId = ensureInstagramFollowingList()
  const followersListId = ensureInstagramFollowersList()
  mergeDuplicateInstagramAccounts()
  const store = useTaskStore.getState()
  const changes = planInstagramImport(
    store.tasks.map(snapshot),
    parsed,
    { followingListId, followersListId },
  )
  let added = 0
  let updated = 0
  for (const change of changes) {
    if (change.create) {
      const item = createListItem(change.name, change.lists)
      withDefaultItemWriteSource(ITEM_WRITE_SOURCE, () => useTaskStore.getState().addTask({
        ...item,
        // createListItem ids are a millisecond plus four random characters, so
        // thousands of rows in one loop collide and addTask drops the repeat.
        id: igAccountId(change.username),
        type: INSTAGRAM_ACCOUNT_TYPE_ID,
        attributes: attributesFromChange(change, undefined),
      }))
      added += 1
      continue
    }
    const current = useTaskStore.getState().tasks.find((task) => task.id === change.id)
    if (!current) continue
    let next: Task = {
      ...current,
      lists: change.lists,
      attributes: attributesFromChange(change, current.attributes),
    }
    if (change.name && change.name !== itemTitle(current)) next = withDisplayName(next, change.name)
    withDefaultItemWriteSource(ITEM_WRITE_SOURCE, () => useTaskStore.getState().updateTask(next))
    updated += 1
  }
  return { added, updated }
}

type AnalysisOnlyKey = Exclude<IgAnalysisListKey, "followers" | "following">

/** Ids for the five lists only the analysis fills. */
export const INSTAGRAM_ANALYSIS_LIST_IDS: Record<AnalysisOnlyKey, string> = {
  mutuals: "instagram-mutuals",
  nofb: "instagram-no-follow-back",
  fans: "instagram-fans",
  pending: "instagram-pending-requests",
  blocked: "instagram-blocked",
}

export function findInstagramAnalysisList(lists: List[], key: AnalysisOnlyKey): List | undefined {
  return (
    lists.find((list) => list.id === INSTAGRAM_ANALYSIS_LIST_IDS[key]) ??
    lists.find((list) => list.instagramAnalysisList === key) ??
    lists.find((list) => sameName(list.name, IG_ANALYSIS_LISTS[key].name))
  )
}

/** One of the five analysis lists. Delete is refused, as on the two built-ins. */
export function isInstagramAnalysisList(
  list: { id: string; instagramAnalysisList?: string } | null | undefined,
): boolean {
  if (!list) return false
  return Boolean(list.instagramAnalysisList) || Object.values(INSTAGRAM_ANALYSIS_LIST_IDS).includes(list.id)
}

/** Create or adopt one analysis list. Rename keeps the flag. */
export function ensureInstagramAnalysisList(key: AnalysisOnlyKey): string {
  const store = useTaskStore.getState()
  const spec = IG_ANALYSIS_LISTS[key]
  const existing = findInstagramAnalysisList(store.lists, key)
  if (existing) {
    if (existing.instagramAnalysisList !== key || !existing.itemTypeId) {
      store.updateList({
        ...existing,
        instagramAnalysisList: key,
        scheduleable: false,
        itemLabel: existing.itemLabel || "account",
        ...(existing.itemTypeId ? {} : accountType()),
      })
    }
    return existing.id
  }
  const columns = igAnalysisColumns(key)
  const ids = columns.map((def) => def.id)
  // A deleted list's id stays in removedListIds, and rehydrate drops a list
  // with that id. A list made again after a delete takes a fresh id; the flag
  // finds it from then on.
  const fixedId = INSTAGRAM_ANALYSIS_LIST_IDS[key]
  const id = (store.removedListIds ?? []).includes(fixedId) ? `${fixedId}-${Date.now().toString(36)}` : fixedId
  store.addList({
    id,
    name: spec.name,
    color: spec.color,
    createdAt: new Date(),
    itemLabel: "account",
    scheduleable: false,
    instagramAnalysisList: key,
    ...accountType(),
    description: spec.description,
    itemAttributes: columns,
    displayedAttributes: ids,
    sheetConfig: { columnIds: ids },
  })
  return id
}

export const INSTAGRAM_ANALYSIS_ONLY_KEYS = Object.keys(INSTAGRAM_ANALYSIS_LIST_IDS) as AnalysisOnlyKey[]

/**
 * Fold copies of the five analysis lists into one each. A copy appears when a
 * restore or a second device brings a vault whose lists arrive after the
 * empty ones were made (the made-again id in `ensureInstagramAnalysisList`).
 * Keeps the list on the fixed id, else the fullest, else the oldest. Moves
 * the copies' items and folder slots onto it, then drops the copies with a
 * tombstone. `deleteList` refuses these lists, so this edits the store
 * directly. Returns how many copies went.
 */
export function mergeDuplicateInstagramAnalysisLists(): number {
  const before = useTaskStore.getState()
  const groups = INSTAGRAM_ANALYSIS_ONLY_KEYS.map((key) => {
    const fixed = INSTAGRAM_ANALYSIS_LIST_IDS[key]
    const same = before.lists.filter(
      (list) => list.id === fixed || list.instagramAnalysisList === key || sameName(list.name, IG_ANALYSIS_LISTS[key].name),
    )
    return { fixed, same }
  }).filter((g) => g.same.length > 1)
  if (!groups.length) return 0

  const size = new Map<string, number>()
  for (const task of before.tasks) for (const id of task.lists ?? []) size.set(id, (size.get(id) ?? 0) + 1)
  const into = new Map<string, string>()
  for (const { fixed, same } of groups) {
    const keep =
      same.find((list) => list.id === fixed) ??
      [...same].sort(
        (a, b) =>
          (size.get(b.id) ?? 0) - (size.get(a.id) ?? 0) || +new Date(a.createdAt) - +new Date(b.createdAt),
      )[0]!
    for (const list of same) if (list.id !== keep.id) into.set(list.id, keep.id)
  }

  const swap = (ids: string[]) => [...new Set(ids.map((id) => into.get(id) ?? id))]
  useTaskStore.setState((state) => ({
    lists: state.lists.filter((list) => !into.has(list.id)).map((list) => (list.parentListId && into.has(list.parentListId) ? { ...list, parentListId: into.get(list.parentListId) } : list)),
    tasks: state.tasks.map((task) =>
      task.lists?.some((id) => into.has(id)) ? { ...task, lists: swap(task.lists) } : task,
    ),
    folders: state.folders.map((folder) =>
      folder.listIds.some((id) => into.has(id)) ? { ...folder, listIds: swap(folder.listIds) } : folder,
    ),
    removedListIds: appendTombstoneIds(state.removedListIds, [...into.keys()]),
  }))
  const ui = useListsUiStore.getState()
  if (ui.homePinned?.some((id) => into.has(id))) useListsUiStore.setState({ homePinned: swap(ui.homePinned) })
  return into.size
}

/** Create or adopt all five analysis lists. Returns their ids in report order. */
export function ensureInstagramAnalysisLists(): string[] {
  mergeDuplicateInstagramAnalysisLists()
  const ids = INSTAGRAM_ANALYSIS_ONLY_KEYS.map((key) => ensureInstagramAnalysisList(key))
  mergeDuplicateInstagramAccounts()
  return ids
}

/** A plain Item or untyped row becomes an Instagram Account; a type the person chose stays. */
function asAccountType(type: Task["type"]): Task["type"] {
  return !type || type === "item" ? INSTAGRAM_ACCOUNT_TYPE_ID : type
}

/**
 * One account is one item. Folds every item that carries the same Instagram
 * username (and sits on an Instagram list, is typed as an account, or has an
 * `ig-` id) into the oldest one: lists and tags are unioned, the newest
 * report values win, links aimed at a copy are re-aimed at the survivor, and
 * the copies get a tombstone. Every survivor is typed Instagram Account.
 * Idempotent, so a vault union that brings copies back is folded on the next
 * run. Copies past the tombstone cap are not remembered, which is why this
 * runs on every load and import instead of once.
 */
export function mergeDuplicateInstagramAccounts(): { merged: number; typed: number } {
  const state = useTaskStore.getState()
  const igLists = new Set(
    state.lists.filter((l) => isInstagramPeopleList(l)).map((l) => l.id),
  )
  const groups = new Map<string, Task[]>()
  for (const task of state.tasks) {
    const name = instagramUsernameOf(task).toLowerCase()
    if (!name) continue
    const ours =
      task.type === INSTAGRAM_ACCOUNT_TYPE_ID || task.id.startsWith("ig-") || (task.lists ?? []).some((id) => igLists.has(id))
    if (!ours) continue
    const group = groups.get(name)
    if (group) group.push(task)
    else groups.set(name, [task])
  }
  const replace = new Map<string, Task>()
  const gone = new Map<string, string>()
  let typed = 0
  for (const group of groups.values()) {
    const ordered = [...group].sort(
      (a, b) => +new Date(a.createdAt) - +new Date(b.createdAt) || (a.id < b.id ? -1 : 1),
    )
    const keep = ordered[0]!
    let next: Task = keep
    if (ordered.length > 1) {
      const rest = ordered.slice(1)
      const lists = [...new Set(ordered.flatMap((t) => t.lists ?? []))]
      const tags = [...new Set(ordered.flatMap((t) => t.tags ?? []))]
      const attributes = Object.assign({}, ...ordered.map((t) => t.attributes ?? {})) as Task["attributes"]
      next = { ...keep, lists, tags, attributes }
      for (const t of rest) gone.set(t.id, keep.id)
    }
    const type = asAccountType(next.type)
    if (type !== next.type) {
      next = { ...next, type }
      typed += 1
    }
    if (next !== keep) replace.set(keep.id, next)
  }
  if (!replace.size && !gone.size) return { merged: 0, typed: 0 }
  const tasks = state.tasks.flatMap((task): Task[] => {
    if (gone.has(task.id)) return []
    const swapped = replace.get(task.id) ?? task
    return swapped.links?.some((l) => gone.has(l.targetId))
      ? [{ ...swapped, links: swapped.links.map((l) => (gone.has(l.targetId) ? { ...l, targetId: gone.get(l.targetId)! } : l)) }]
      : [swapped]
  })
  state.setTasks(tasks)
  if (gone.size) {
    useTaskStore.setState((s) => ({ removedTaskIds: appendTombstoneIds(s.removedTaskIds, [...gone.keys()]) }))
  }
  return { merged: gone.size, typed }
}

/** Add the report's columns a list is missing. A column the person renamed keeps its name. */
function ensureAnalysisColumns(listId: string, key: IgAnalysisListKey): void {
  const store = useTaskStore.getState()
  const list = store.lists.find((l) => l.id === listId)
  if (!list) return
  const defs = igAnalysisColumns(key)
  const patch = withColumns(list, defs, defs.map((def) => def.id))
  if (Object.keys(patch).length) store.updateList({ ...list, ...patch })
}

function analysisSnapshot(task: Task) {
  return { id: task.id, name: itemTitle(task), lists: [...(task.lists ?? [])], attributes: task.attributes }
}

/**
 * Write one parsed summary.json onto the seven Instagram lists. Items are
 * written in one store update. Removing an account from a list is not
 * recorded as a manual opt-out of a connected list.
 */
export function applyInstagramAnalysisImport(parsed: ParsedInstagramAnalysis): { added: number; updated: number } {
  mergeDuplicateInstagramAnalysisLists()
  mergeDuplicateInstagramAccounts()
  const listIds: Record<IgAnalysisListKey, string> = {
    followers: ensureInstagramFollowersList(),
    following: ensureInstagramFollowingList(),
    mutuals: ensureInstagramAnalysisList("mutuals"),
    nofb: ensureInstagramAnalysisList("nofb"),
    fans: ensureInstagramAnalysisList("fans"),
    pending: ensureInstagramAnalysisList("pending"),
    blocked: ensureInstagramAnalysisList("blocked"),
  }
  for (const [key, id] of Object.entries(listIds)) ensureAnalysisColumns(id, key as IgAnalysisListKey)
  const ui = useListsUiStore.getState()
  for (const id of Object.values(listIds)) if (!ui.listDisplay[id]) ui.setListDisplay(id, "table")

  const store = useTaskStore.getState()
  const changes = planInstagramAnalysisImport(store.tasks.map(analysisSnapshot), parsed, listIds)
  if (!changes.length) return { added: 0, updated: 0 }
  const byId = new Map(changes.filter((c) => c.id).map((c) => [c.id as string, c]))
  let added = 0
  let updated = 0
  const tasks = store.tasks.map((task) => {
    const change = byId.get(task.id)
    if (!change) return task
    updated += 1
    const next: Task = { ...task, type: asAccountType(task.type), lists: change.lists, attributes: change.attributes }
    return applyListLinksToTask(next, next, store.lists)
  })
  // The id is the handle, so two runs or two devices that make the same account make the same id.
  const taken = new Set(tasks.map((task) => task.id))
  for (const change of changes) {
    if (!change.create) continue
    const id = igAccountId(change.name)
    if (taken.has(id)) continue
    taken.add(id)
    const item: Task = { ...createListItem(change.name, change.lists), id, type: INSTAGRAM_ACCOUNT_TYPE_ID, attributes: change.attributes }
    tasks.push(applyListLinksToTask(item, item, store.lists))
    added += 1
  }
  store.setTasks(tasks)
  return { added, updated }
}

function countLabel(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`
}

/** Sentence for a finished summary.json import. */
export function describeInstagramAnalysisResult(
  parsed: ParsedInstagramAnalysis,
  result: { added: number; updated: number },
): string {
  const from = parsed.generated ? `Read the Instagram analysis from ${parsed.generated}.` : "Read the Instagram analysis."
  const sizes = [
    countLabel(parsed.lists.followers.size, "follower"),
    `${parsed.lists.following.size.toLocaleString("en-US")} following`,
    countLabel(parsed.lists.mutuals.size, "mutual"),
    `${parsed.lists.pending.size.toLocaleString("en-US")} pending`,
    `${parsed.lists.blocked.size.toLocaleString("en-US")} blocked`,
  ].join(", ")
  return [
    from,
    `${sizes}.`,
    `Added ${result.added}.`,
    `Updated ${result.updated}.`,
    "Follower counts per account are not in the export, so that column is unchanged.",
  ].join(" ")
}

/** Parse summary.json text. Null when it is not the analysis shape. */
export function readInstagramAnalysisText(text: string): ParsedInstagramAnalysis | null {
  const trimmed = text.replace(/^\uFEFF/, "").trim()
  if (!trimmed.startsWith("{")) return null
  try {
    const value = JSON.parse(trimmed) as unknown
    return looksLikeInstagramAnalysis(value) ? parseInstagramAnalysis(value) : null
  } catch {
    return null
  }
}

export interface InstagramImportReport {
  ok: boolean
  message: string
  followingRows: number
  followerRows: number
  added: number
  updated: number
}

const UNZIP_FIRST =
  "Unzip the download, then choose the JSON or HTML inside. This app does not read the zip."

const NO_LIST =
  "No followers or following list was in that file. Choose following.json and the followers JSON from the download."

function rowCount(count: number, kind: "following" | "follower"): string {
  const noun = kind === "following" ? "following" : "follower"
  return `${count} ${noun} ${count === 1 ? "row" : "rows"}`
}

/** Sentence for a finished import: extracted rows, added, updated, and a blank side. */
export function describeInstagramImportResult(input: {
  followingRows: number
  followerRows: number
  includedFollowing: boolean
  includedFollowers: boolean
  added: number
  updated: number
  skippedZip?: boolean
}): string {
  const parts = [
    `Extracted ${rowCount(input.followingRows, "following")} and ${rowCount(input.followerRows, "follower")}.`,
    `Added ${input.added}.`,
    `Updated ${input.updated}.`,
  ]
  if (!input.includedFollowers) {
    parts.push("Follows me back stays blank until a followers file is included.")
  }
  if (!input.includedFollowing) {
    parts.push("I follow them back stays blank until a following file is included.")
  }
  if (input.skippedZip) parts.push("The zip was skipped. The JSON and HTML were read.")
  return parts.join(" ")
}

/** Skip reading a zip. The parser still sees the name and refuses it. */
export async function readInstagramFiles(
  files: ReadonlyArray<{ name: string; text: () => Promise<string> }>,
): Promise<InstagramExportFile[]> {
  return Promise.all(
    files.map(async (file) => ({
      name: file.name,
      text: file.name.toLowerCase().endsWith(".zip") ? "" : await file.text(),
    })),
  )
}

/**
 * Parse already-read export files and write them onto the two built-in lists.
 * Ensures both lists first, with the same helpers the hydrate hooks use.
 * A zip alone is refused. A partial file does not delete rows that were absent.
 */
export function importInstagramExportTexts(files: InstagramExportFile[]): InstagramImportReport {
  const empty: InstagramImportReport = {
    ok: false,
    message: NO_LIST,
    followingRows: 0,
    followerRows: 0,
    added: 0,
    updated: 0,
  }
  if (files.length === 0) return empty
  const zipOnly = files.every((file) => file.name.toLowerCase().endsWith(".zip"))
  if (zipOnly) return { ...empty, message: UNZIP_FIRST }
  for (const file of files) {
    const analysis = file.name.toLowerCase().endsWith(".json") ? readInstagramAnalysisText(file.text) : null
    if (!analysis) continue
    const result = applyInstagramAnalysisImport(analysis)
    return {
      ok: true,
      message: describeInstagramAnalysisResult(analysis, result),
      followingRows: analysis.lists.following.size,
      followerRows: analysis.lists.followers.size,
      added: result.added,
      updated: result.updated,
    }
  }
  const parsed = parseInstagramExport(files)
  if (!parsed.includedFollowing && !parsed.includedFollowers) {
    return { ...empty, message: parsed.notes[0] ?? NO_LIST }
  }
  ensureInstagramFollowingList()
  ensureInstagramFollowersList()
  const result = applyInstagramImport(parsed)
  const skippedZip = files.some((file) => file.name.toLowerCase().endsWith(".zip"))
  return {
    ok: true,
    message: describeInstagramImportResult({
      followingRows: parsed.following.size,
      followerRows: parsed.followers.size,
      includedFollowing: parsed.includedFollowing,
      includedFollowers: parsed.includedFollowers,
      added: result.added,
      updated: result.updated,
      skippedZip,
    }),
    followingRows: parsed.following.size,
    followerRows: parsed.followers.size,
    added: result.added,
    updated: result.updated,
  }
}
