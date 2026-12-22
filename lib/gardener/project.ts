/**
 * lib/gardener/project.ts — Project job: loose to-dos that name a project go on that project's list
 *
 * Pure. "For the zine: pick a printer" is about the project Zine but sits nowhere near it. One card per live project
 * gathers every open to-do that names it and is not on it yet. A name is matched whole, spaces and case aside
 * ("Paper Moon" is "PaperMoon"); a name made only of everyday words is matched only in "For <name>: …".
 */
import { findOperationTaskList } from "@/lib/operation-lists"
import { isArchivedOperation, isOperation } from "@/lib/operations"
import type { List, Task } from "@/lib/types"
import { apart, homesOf, isPlainTodo, thingWordsOf } from "./same"
import { gardenLists, titleOf } from "./shared"
import type { TidyUp } from "./types"

type ProjectUp = Extract<TidyUp, { kind: "to-project" }>

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "")
const LEAD = /^(?:for|re|about)\s+(.{2,60}?)\s*(?::|\s[-–—]\s)/i

/** True when `text` names the project: in a "For <name>:" lead, or whole anywhere when the name is telling. */
export function namesProject(text: string, name: string): boolean {
  const want = squash(name)
  if (want.length < 4) return false
  const lead = LEAD.exec(text)?.[1]
  if (lead && squash(lead.replace(/^(?:the|my)\s+/i, "")) === want) return true
  // One squashed word ("PaperMoon") or two telling words; "Clean house" in a line is not the project.
  const words = thingWordsOf(name)
  if (want.length < 6 || !words.length || (/^(?:clean|tidy|finish|launch|make)\b/i.test(name))) return false
  const tokens = text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
  for (let i = 0; i < tokens.length; i++) {
    let run = ""
    for (let j = i; j < tokens.length && run.length < want.length; j++) {
      run += tokens[j]
      if (run === want) return true
    }
  }
  return false
}

export function gatherings(world: { tasks: readonly Task[]; lists: readonly List[]; dismissed: ReadonlySet<string> }): ProjectUp[] {
  const projects = world.tasks.filter((t) => isOperation(t) && !isArchivedOperation(t) && !t.secret && !t.completed)
  const homes = homesOf(world.tasks)
  const todos = world.tasks.filter(isPlainTodo)
  const byItem = new Map<string, Task[]>()
  for (const p of projects) {
    for (const t of todos) if (namesProject(titleOf(t), titleOf(p))) byItem.set(t.id, [...(byItem.get(t.id) ?? []), p])
  }
  const own = gardenLists(world.lists)
  // A No covers every to-do that was on the card, whatever else the next card would gather.
  const refused = new Set([...world.dismissed].filter((id) => id.startsWith("to-project:")).flatMap((id) => {
    const at = id.lastIndexOf(":")
    return id.slice("to-project:".length, at).split("+").map((item) => `${item}:${id.slice(at + 1)}`)
  }))
  const out: ProjectUp[] = []
  for (const p of projects) {
    const list = findOperationTaskList(p, [...world.lists])
    // A list you made with the project's own name is the project too.
    const there = new Set([list?.id, ...own.filter((l) => squash(l.name) === squash(titleOf(p))).map((l) => l.id)])
    const items = todos.filter((t) => {
      // Named two projects: it is about both, so it goes on neither by itself.
      if (byItem.get(t.id)?.length !== 1 || byItem.get(t.id)![0] !== p) return false
      if ((t.lists ?? []).some((l) => there.has(l)) || homes.get(t.id)?.size || apart(t.id, p.id, homes)) return false
      return squash(titleOf(t)) !== squash(titleOf(p)) && !refused.has(`${t.id}:${p.id}`)
    })
    if (!items.length) continue
    const name = titleOf(p)
    const id = `to-project:${items.map((t) => t.id).sort().join("+")}:${p.id}`
    const shown = items.slice(0, 4).map((t) => `“${titleOf(t)}”`).join(", ")
    out.push({
      id,
      kind: "to-project",
      job: "project",
      projectId: p.id,
      itemIds: items.map((t) => t.id),
      line: items.length === 1 ? `Put "${titleOf(items[0]!)}" under ${name}` : `Put ${items.length} loose to-dos under ${name}`,
      reason: `${items.length === 1 ? "It names" : "They name"} the project ${name} but ${items.length === 1 ? "is" : "are"} not on it: ${shown}${items.length > 4 ? ` and ${items.length - 4} more` : ""}.`,
    })
  }
  return out.sort((a, b) => b.itemIds.length - a.itemIds.length || (a.id < b.id ? -1 : 1))
}
