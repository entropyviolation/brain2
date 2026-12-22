/**
 * lib/gardener/file.ts — File job: a loose item gets a home, by what similar items did
 *
 * Pure. A loose item is open, on no list of your own, and at least a day old (the inbox has the fresh ones).
 * A home is proposed only with a reason:
 * - you already told BIM where these exact words go (`rememberedWhere`, `lib/ingest/bim-where.ts`), or
 * - two or more items that share its words already sit on one list, and that list leads the next by a clear margin.
 * A list whose name shares a word with the item scores too (`likelyLists`). Ties propose nothing.
 * "Shares its words" means two telling words, or one that is rare in your items; "out" and "plan" are not telling. A
 * project is never filed, a to-do is never filed on a list of books, and a list named by a whole sentence is not a home.
 */
import { likelyLists, readsAsThing, rememberedWhere, type WhereVerdict } from "@/lib/ingest/bim-where"
import type { List, Task } from "@/lib/types"
import { isOperation } from "@/lib/operations"
import { homesOf, isPlainTodo, thingWordsOf } from "./same"
import { DAY_MS, gardenLists, titleOf } from "./shared"
import type { TidyUp } from "./types"

type FileUp = Extract<TidyUp, { kind: "file" }>

const MIN_SIMILAR = 2
/** A word on this many placed items or fewer says something by itself. */
const RARE_USES = 6
/** A longer line shares words with everything. */
const MAX_TITLE = 100
/** A list this long holds a bit of everything, so one shared word with it means nothing. */
const CATCH_ALL = 150
/** A list name longer than this is a line that was pasted in, not a name. */
const MAX_NAME = 48
/** Items of these kinds are all one list-of-things; a list is "of" a type when most of it is. */
const kindOf = (t: Task) => (!t.type || t.type === "item" ? "any" : t.type)

export function fileId(itemId: string, listId: string): string {
  return `file:${itemId}:${listId}`
}

function loose(item: Task, own: ReadonlySet<string>, now: number): boolean {
  // A sentence you said in chat is a log, not a thing with a home. A to-do always may have one.
  // Typed records (accounts, claims, logs) live in their own rooms, and a bare link says nothing about where it goes.
  const thing = !item.type || item.type === "item" || item.type === "note"
  if (!isPlainTodo(item) && !(thing && readsAsThing(titleOf(item)) && thingWordsOf(titleOf(item)).length >= 2)) return false
  if (/^https?:/i.test(titleOf(item))) return false
  if (titleOf(item).length > MAX_TITLE) return false
  if (isOperation(item) || item.completed || item.loggedAction || item.secret || item.parentTaskId) return false
  if ((item.lists ?? []).some((l) => own.has(l))) return false
  const made = item.createdAt ? new Date(item.createdAt).getTime() : 0
  return !!made && now - made >= DAY_MS
}

export function filings(world: {
  tasks: readonly Task[]
  lists: readonly List[]
  whereVerdicts?: readonly WhereVerdict[]
  now: Date
  dismissed: ReadonlySet<string>
}): FileUp[] {
  const lists = gardenLists(world.lists).filter((l) => l.name.trim().length <= MAX_NAME)
  const own = new Set(lists.map((l) => l.id))
  const name = new Map(lists.map((l) => [l.id, l.name]))
  const sizes = new Map<string, number>()
  const kinds = new Map<string, Map<string, number>>()
  /** Placed items by the telling words in their titles. */
  const holding = new Map<string, { title: string; lists: string[] }[]>()
  for (const t of world.tasks) {
    const mine = (t.lists ?? []).filter((l) => own.has(l))
    for (const l of mine) {
      sizes.set(l, (sizes.get(l) ?? 0) + 1)
      const row = kinds.get(l) ?? kinds.set(l, new Map()).get(l)!
      row.set(kindOf(t), (row.get(kindOf(t)) ?? 0) + 1)
    }
    if (!mine.length) continue
    const placed = { title: titleOf(t), lists: mine }
    for (const w of thingWordsOf(placed.title)) (holding.get(w) ?? holding.set(w, []).get(w)!).push(placed)
  }

  /** True when the list is a list of one kind of thing (books, films) and this item is not one. */
  const wrongKind = (item: Task, listId: string) => {
    const [top] = [...(kinds.get(listId) ?? [])].sort((a, b) => b[1] - a[1])
    return !!top && top[0] !== "any" && top[0] !== "task" && top[1] >= 0.6 * (sizes.get(listId) ?? 0) && kindOf(item) !== top[0]
  }

  const verdicts = [...(world.whereVerdicts ?? [])]
  const now = world.now.getTime()
  const homes = homesOf(world.tasks)
  const out: FileUp[] = []
  /** Items filed on two or more shared words, or on what you told BIM: surer than one rare word. */
  const sure = new Set<string>()
  for (const item of world.tasks) {
    // A step of a project has its home there.
    if (!loose(item, own, now) || homes.get(item.id)?.size) continue
    const title = titleOf(item)
    const told = rememberedWhere(title, verdicts)
    if (told?.to === "list" && own.has(told.listId)) {
      const id = fileId(item.id, told.listId)
      sure.add(item.id)
      if (!world.dismissed.has(id)) {
        out.push({ id, kind: "file", job: "file", itemId: item.id, listId: told.listId, line: `File "${title}" on ${name.get(told.listId)}`, reason: `You put "${title}" on ${name.get(told.listId)} in BIM before.` })
      }
      continue
    }

    // Items like it: two telling words in common, or one that is rare in your items. Each shared word counts by rarity.
    const words = thingWordsOf(title)
    const alike = new Map<{ title: string; lists: string[] }, { words: number; rare: boolean; weight: number }>()
    for (const w of words) {
      const at = holding.get(w) ?? []
      for (const placed of at) {
        const row = alike.get(placed) ?? { words: 0, rare: false, weight: 0 }
        alike.set(placed, { words: row.words + 1, rare: row.rare || at.length <= RARE_USES, weight: row.weight + 6 / Math.sqrt(at.length) })
      }
    }
    const score = new Map<string, number>()
    const examples = new Map<string, Set<string>>()
    const strong = new Set<string>()
    for (const [placed, m] of alike) {
      // A paragraph shares words with everything, so it is never what an item is "like".
      if (placed.title === title || placed.title.length > MAX_TITLE) continue
      const most = m.words >= 2 && m.words / words.length >= 0.4
      const rare = m.rare && words.length <= 3
      if (!most && !rare) continue
      for (const l of placed.lists) {
        if (wrongKind(item, l) || (!most && (sizes.get(l) ?? 0) > CATCH_ALL)) continue
        score.set(l, (score.get(l) ?? 0) + m.weight)
        if (most) strong.add(l)
        ;(examples.get(l) ?? examples.set(l, new Set()).get(l)!).add(placed.title)
      }
    }
    const top = likelyLists(title, lists, verdicts, sizes, 1)[0]
    if (top && score.has(top.id)) score.set(top.id, score.get(top.id)! + 3)

    const ranked = [...score.entries()].filter(([l]) => !world.dismissed.has(fileId(item.id, l))).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    const [best, next] = ranked
    if (!best) continue
    const like = [...(examples.get(best[0]) ?? [])]
    if (like.length < MIN_SIMILAR) continue
    if (next && best[1] < next[1] * 1.5) continue
    if (strong.has(best[0])) sure.add(item.id)
    const listName = name.get(best[0])!
    const shown = like.slice(0, 2).map((x) => `"${x}"`).join(", ")
    out.push({
      id: fileId(item.id, best[0]),
      kind: "file",
      job: "file",
      itemId: item.id,
      listId: best[0],
      line: `File "${title}" on ${listName}`,
      reason: `${like.length} items like it are on ${listName} (${shown}).`,
    })
  }
  // The surest first, then what you wrote lately: last week's loose to-do matters more than one from spring.
  const made = new Map(world.tasks.map((t) => [t.id, t.createdAt ? new Date(t.createdAt).getTime() : 0]))
  return out.sort((a, b) => Number(sure.has(b.itemId)) - Number(sure.has(a.itemId)) || made.get(b.itemId)! - made.get(a.itemId)!)
}
