/**
 * lib/gardener/shared.ts — Small reads every Gardener job shares
 *
 * Pure. Which lists a job may touch, an item's plain title, and when a thing was last touched.
 */
import { isFolderAllItemsCategoryId } from "@/lib/folder-all-items"
import { itemTitleOrUntitled } from "@/lib/item-utils"
import { fileableLists } from "@/lib/list-add-bimby/run"
import { nameTokens } from "@/lib/list-add-bimby/parse"
import { isNaSmartCategoryId } from "@/lib/scheduled-lists-sync"
import type { List, Task } from "@/lib/types"

/** Lists a person made and can file to: no system, module, smart, archived, or To Do window lists. */
export function gardenLists(lists: readonly List[]): List[] {
  const own = lists.filter(
    (l) =>
      !!l.name?.trim() &&
      !l.archived &&
      !l.createdByModuleId &&
      !l.autoArchive &&
      !isFolderAllItemsCategoryId(l.id) &&
      !isNaSmartCategoryId(l.id),
  )
  const ok = new Set(fileableLists(own).map((l) => l.id))
  return own.filter((l) => ok.has(l.id))
}

/**
 * A thing a person wrote, not plumbing: rows the app keeps for a list or a folder (no title, a `name`), and items
 * with no words at all, are never merged, filed, dated or linked.
 */
export function isRealItem(item: Task): boolean {
  const row = item as Task & { name?: unknown; listIds?: unknown }
  if ("listIds" in row || (typeof row.name === "string" && !item.title?.trim())) return false
  if (/^(?:na-|__all-items__|op-list-|folder-)/.test(item.id)) return false
  const title = sameKey(titleOf(item))
  return !!title && title !== "untitled"
}

/** Two items you already said No to merging, in any group that held both. */
export function refusedTogether(dismissed: ReadonlySet<string>): (a: string, b: string) => boolean {
  const groups = [...dismissed].filter((id) => id.startsWith("merge-items:")).map((id) => new Set(id.slice("merge-items:".length).split("+")))
  return (a, b) => groups.some((g) => g.has(a) && g.has(b))
}

export function titleOf(item: Task): string {
  return itemTitleOrUntitled(item)
}

/** Lowercase words with punctuation gone: two titles that differ only in case or marks read the same. */
export function sameKey(text: string): string {
  return nameTokens(text).join(" ")
}

const STOP = new Set(["the", "and", "for", "with", "from", "into", "about", "my", "your", "our", "new", "old", "list", "item", "thing"])

/** Words that say what a title is about: three letters or more, no filler. */
export function meaningWords(text: string): string[] {
  return [...new Set(nameTokens(text).filter((w) => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w)))]
}

function ms(value: Date | string | undefined | null): number {
  if (!value) return 0
  const t = value instanceof Date ? value.getTime() : Date.parse(value)
  return Number.isFinite(t) ? t : 0
}

/** The newest instant an item was made, changed, or done. */
export function touchedAt(item: Pick<Task, "createdAt" | "modifiedAt" | "completedDate">): number {
  return Math.max(ms(item.createdAt), ms(item.modifiedAt as Date | string | undefined), ms(item.completedDate))
}

export function dayKey(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export const DAY_MS = 86_400_000
