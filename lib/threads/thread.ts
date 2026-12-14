/**
 * lib/threads/thread.ts — One Thread, gathered from every room (pure)
 *
 * A Thread (`docs/BRAIN_MODEL_PLAN.md` §4) is something that lasts: a group, a project, a person. Its pieces are
 * scattered: operations named for it, lists named for it, loose to-dos that say its name, people whose pages say
 * they are in it. `threadOf` gathers them into one dossier, compiled on read like open loops, so it is never stale
 * and never a second copy. Nothing here writes.
 */

import { isClearedFromWork } from "@/lib/completion-status"
import { formatLocalDateKey } from "@/lib/date-utils"
import { itemTitle } from "@/lib/item-utils"
import { isArchivedOperation, isOperation } from "@/lib/operations"
import { operationWorld } from "@/lib/operation-bimby/world"
import { OPERATION_ATTR } from "@/lib/operation-types"
import type { List, Task } from "@/lib/types"
import { declaredGroups, groupKey, readMemberships, says, type GroupDeclared, type Membership } from "./group"

export interface ThreadWorld {
  tasks: readonly Task[]
  lists: readonly List[]
  now: Date
}

export interface ThreadProject {
  id: string
  title: string
  stage: string
  /** planning / active / paused: now. done / abandoned: past. */
  when: "now" | "past"
  mission: string
  open: { id: string; title: string }[]
  done: number
  /** The newest note on it, for a past project's outcome or a live one's status. */
  lastNote?: { date: string; text: string }
}

export interface ThreadList {
  id: string
  name: string
  open: { id: string; title: string }[]
  done: number
  archived: boolean
}

export interface ThreadMember {
  person: Task
  membership: Membership
  /** How they are to you: the person's Relation field ("boyfriend", "friend"). */
  relation?: string
}

export interface Thread {
  name: string
  /** "band", "crew" …; "" for a Thread that is only a name shared by projects and lists. */
  kind: string
  group?: GroupDeclared
  members: ThreadMember[]
  past: ThreadMember[]
  projects: ThreadProject[]
  lists: ThreadList[]
  /** Open to-dos anywhere else that say its name. */
  loose: { id: string; title: string; due?: string }[]
}

/** Items that are things to do, not records: people, logs, episodes and photos are never "to do". */
const NOT_TODO = /^(?:person|log.*|episode|instagram-account|location|photo|timeblock|document|book|film|flight|source|belief|claim|affirmation|group|operation)$/

const isTodo = (t: Task) => !NOT_TODO.test(t.type ?? "task") && !!itemTitle(t)
const day = (d: unknown): string | undefined => {
  if (!d) return undefined
  const date = d instanceof Date ? d : new Date(String(d))
  return Number.isNaN(date.getTime()) ? undefined : formatLocalDateKey(date)
}

const STOP_STEMS = new Set(["the", "and", "for", "with", "list", "lists", "work", "stuff", "ideas", "idea", "things", "places", "project", "projects", "new", "old", "my", "to", "do", "done", "plan", "plans", "show", "tv", "merch"])

/**
 * Names that are Threads: every group, and a capitalized word that two or more operations share in their names
 * ("Foxtide CDs", "Foxtide Merch"). Lists alone do not make a Thread: "Kitchen" on three lists is a room.
 */
export function threadNames(w: ThreadWorld, groups: readonly GroupDeclared[] = declaredGroups(w.tasks)): string[] {
  const names = new Map<string, string>()
  for (const g of groups) names.set(groupKey(g.name), g.name)
  const seen = new Map<string, { spell: string; n: number }>()
  for (const op of w.tasks.filter((t) => isOperation(t))) {
    const words = new Set(itemTitle(op).match(/\p{Lu}[\p{L}\p{N}'&-]{2,}/gu) ?? [])
    for (const word of words) {
      const key = word.toLowerCase()
      if (STOP_STEMS.has(key)) continue
      const had = seen.get(key) ?? { spell: word, n: 0 }
      had.n += 1
      seen.set(key, had)
    }
  }
  const groupWords = new Set(groups.flatMap((g) => groupKey(g.name).split(" ")))
  for (const [key, s] of seen) if (s.n >= 2 && !names.has(key) && !groupWords.has(key)) names.set(key, s.spell)
  return [...names.values()]
}

/** The Thread named in a line, longest name first; null when none is. */
export function threadNamedIn(text: string, names: readonly string[]): string | null {
  return [...names].sort((a, b) => b.length - a.length).find((n) => says(text, n)) ?? null
}

function projectOf(op: Task, w: ThreadWorld): ThreadProject {
  const world = operationWorld(op, w.tasks as Task[], w.lists as List[], w.now)
  const stage = String(op.attributes?.[OPERATION_ATTR.stage] ?? world.stage ?? "planning")
  const notes = [...(op.noteLog ?? [])].filter((n) => n?.text).sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))
  return {
    id: op.id,
    title: itemTitle(op),
    stage,
    when: isArchivedOperation(op) ? "past" : "now",
    mission: world.mission,
    open: world.todos.filter((t) => !t.done).map((t) => ({ id: t.id, title: t.title })),
    done: world.todos.filter((t) => t.done).length,
    ...(notes[0] ? { lastNote: { date: notes[0].date, text: notes[0].text } } : {}),
  }
}

/** Everything the vault holds about one Thread. */
export function threadOf(name: string, w: ThreadWorld, groups: readonly GroupDeclared[] = declaredGroups(w.tasks)): Thread {
  const group = groups.find((g) => groupKey(g.name) === groupKey(name))
  const memberships = group ? readMemberships(w.tasks, groups).filter((m) => groupKey(m.group) === groupKey(name)) : []
  const byId = new Map(w.tasks.map((t) => [t.id, t]))
  const member = (m: Membership): ThreadMember | null => {
    const person = byId.get(m.personId)
    if (!person) return null
    const relation = person.personProfile?.relation?.trim()
    return { person, membership: m, ...(relation ? { relation } : {}) }
  }
  const all = memberships.map(member).filter((m): m is ThreadMember => !!m)

  const ops = w.tasks.filter((t) => isOperation(t) && (says(itemTitle(t), name) || (group?.itemId ? (t.links ?? []).some((l) => l.targetId === group.itemId) : false)))
  const projects = ops.map((op) => projectOf(op, w))
  const opTitles = projects.map((p) => p.title.toLowerCase())
  const counted = new Set<string>(projects.flatMap((p) => p.open.map((o) => o.id)))

  const lists: ThreadList[] = []
  for (const l of w.lists) {
    if (l.id.startsWith("op-list-") || !says(l.name, name)) continue
    // "Places — <operation>" belongs to that operation's page, not to the Thread twice.
    if (opTitles.some((t) => l.name.toLowerCase().includes(t))) continue
    const rows = w.tasks.filter((t) => (t.lists ?? []).includes(l.id) && isTodo(t))
    const open = rows.filter((t) => !isClearedFromWork(t))
    for (const t of open) counted.add(t.id)
    lists.push({ id: l.id, name: l.name, open: open.map((t) => ({ id: t.id, title: itemTitle(t) })), done: rows.length - open.length, archived: !!l.archived })
  }

  const loose = w.tasks
    .filter((t) => isTodo(t) && !counted.has(t.id) && !isClearedFromWork(t) && says(itemTitle(t), name) && !(t.lists ?? []).some((id) => id.startsWith("op-list-")))
    .map((t) => {
      const due = day(t.deadline) ?? day(t.scheduledDate)
      return { id: t.id, title: itemTitle(t), ...(due ? { due } : {}) }
    })

  return {
    name: group?.name ?? name,
    kind: group?.kind ?? "",
    ...(group ? { group } : {}),
    members: all.filter((m) => m.membership.current),
    past: all.filter((m) => !m.membership.current),
    projects,
    lists,
    loose,
  }
}
