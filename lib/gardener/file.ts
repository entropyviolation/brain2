/**
 * lib/gardener/file.ts — File job: a loose item gets a home, by what similar items did
 *
 * Pure. A loose item is open, on no list of your own, and at least a day old (the inbox has the fresh ones).
 * A home is proposed only with a reason:
 * - you already told BIM where these exact words go (`rememberedWhere`, `lib/ingest/bim-where.ts`), or
 * - two or more items that share its words already sit on one list, and that list leads the next by a clear margin.
 * A list whose name shares a word with the item scores too (`likelyLists`). Ties propose nothing.
 */
import { likelyLists, rememberedWhere, type WhereVerdict } from "@/lib/ingest/bim-where"
import type { List, Task } from "@/lib/types"
import { DAY_MS, gardenLists, meaningWords, titleOf } from "./shared"
import type { TidyUp } from "./types"

type FileUp = Extract<TidyUp, { kind: "file" }>

const MIN_SIMILAR = 2

export function fileId(itemId: string, listId: string): string {
  return `file:${itemId}:${listId}`
}

function loose(item: Task, own: ReadonlySet<string>, now: number): boolean {
  if (item.completed || item.loggedAction || item.secret || item.parentTaskId) return false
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
  const lists = gardenLists(world.lists)
  const own = new Set(lists.map((l) => l.id))
  const name = new Map(lists.map((l) => [l.id, l.name]))
  const sizes = new Map<string, number>()
  // Word → list → titles of items on that list carrying the word.
  const wordOn = new Map<string, Map<string, string[]>>()
  for (const t of world.tasks) {
    const mine = (t.lists ?? []).filter((l) => own.has(l))
    for (const l of mine) sizes.set(l, (sizes.get(l) ?? 0) + 1)
    if (!mine.length) continue
    for (const w of meaningWords(titleOf(t))) {
      const row = wordOn.get(w) ?? wordOn.set(w, new Map()).get(w)!
      for (const l of mine) (row.get(l) ?? row.set(l, []).get(l)!).push(titleOf(t))
    }
  }

  const verdicts = [...(world.whereVerdicts ?? [])]
  const now = world.now.getTime()
  const out: FileUp[] = []
  for (const item of world.tasks) {
    if (!loose(item, own, now)) continue
    const title = titleOf(item)
    const told = rememberedWhere(title, verdicts)
    if (told?.to === "list" && own.has(told.listId)) {
      const id = fileId(item.id, told.listId)
      if (!world.dismissed.has(id)) {
        out.push({ id, kind: "file", job: "file", itemId: item.id, listId: told.listId, line: `File "${title}" on ${name.get(told.listId)}`, reason: `You put "${title}" on ${name.get(told.listId)} in BIM before.` })
      }
      continue
    }

    const score = new Map<string, number>()
    const examples = new Map<string, Set<string>>()
    for (const w of meaningWords(title)) {
      for (const [l, titles] of wordOn.get(w) ?? []) {
        const others = titles.filter((x) => x !== title)
        if (!others.length) continue
        score.set(l, (score.get(l) ?? 0) + 2 * Math.min(others.length, 3))
        const ex = examples.get(l) ?? examples.set(l, new Set()).get(l)!
        for (const x of others) ex.add(x)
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
  return out
}
