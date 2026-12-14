/**
 * lib/operation-people-board.ts — People on an operation
 *
 * A row is a People I Know item (`type: "person"`). Membership is
 * `peopleBoardOps` on that person, not a list copied onto the operation.
 * Gift ideas are the person's gift list and the quick notes on their profile
 * (`lib/gift-ideas.ts`).
 */
import { findGiftIdeasList } from "@/lib/gift-ideas"
import { PERSON_TYPE_ID } from "@/lib/person-types"
import type { List, Task } from "@/lib/types"
import { itemTitle } from "@/lib/item-utils"

export const PEOPLE_BOARD_ATTR = "peopleBoardOps"

function stringList(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : typeof value === "string" ? [value] : []
  const out: string[] = []
  for (const entry of raw) {
    if (typeof entry !== "string") continue
    const id = entry.trim()
    if (id && !out.includes(id)) out.push(id)
  }
  return out
}

export function operationIdsOnPerson(person: Pick<Task, "attributes">): string[] {
  return stringList(person.attributes?.[PEOPLE_BOARD_ATTR])
}

export function personIsOnOperation(person: Pick<Task, "type" | "attributes">, operationId: string): boolean {
  return person.type === PERSON_TYPE_ID && operationIdsOnPerson(person).includes(operationId)
}

export function peopleOnOperation(tasks: readonly Task[], operationId: string): Task[] {
  return tasks
    .filter((task) => personIsOnOperation(task, operationId))
    .slice()
    .sort((a, b) => itemTitle(a).localeCompare(itemTitle(b)))
}

/** Add or remove this operation on the person. Does not delete the person. */
export function personWithOperation(person: Task, operationId: string, on: boolean): Task {
  const ids = operationIdsOnPerson(person)
  const next = on
    ? ids.includes(operationId)
      ? ids
      : [...ids, operationId]
    : ids.filter((id) => id !== operationId)
  const attributes = { ...(person.attributes ?? {}) }
  if (next.length === 0) delete attributes[PEOPLE_BOARD_ATTR]
  else attributes[PEOPLE_BOARD_ATTR] = next
  return { ...person, attributes }
}

export interface GiftFacetRow {
  id: string
  text: string
  source: "list" | "profile"
}

/**
 * Gift ideas already tied to this person: list items, then profile notes.
 * Same text from both sources is kept once, the list row winning.
 */
export function giftFacetRows(person: Pick<Task, "id" | "personProfile">, lists: readonly List[], tasks: readonly Task[]): GiftFacetRow[] {
  const rows: GiftFacetRow[] = []
  const seen = new Set<string>()
  const push = (row: GiftFacetRow) => {
    const key = row.text.trim().toLowerCase()
    if (!key || seen.has(key)) return
    seen.add(key)
    rows.push({ ...row, text: row.text.trim() })
  }
  const list = findGiftIdeasList(lists as List[], person.id)
  if (list) {
    for (const task of tasks) {
      if (!(task.lists ?? []).includes(list.id)) continue
      push({ id: task.id, text: itemTitle(task), source: "list" })
    }
  }
  for (const idea of person.personProfile?.giftIdeas ?? []) {
    if (!idea?.text) continue
    push({ id: idea.id, text: idea.text, source: "profile" })
  }
  return rows
}
