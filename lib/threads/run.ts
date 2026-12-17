/**
 * lib/threads/run.ts — The Thread BIMBY in BIM chat (lane `thread-ask`)
 *
 * Reads the live vault, answers questions about a Thread or a person in code, and takes two kinds of writes:
 * - "keep <group> as a band": makes the Group item (type `group`, its kind) and a `member-of` link from each
 *   member the pages name. Structure grown from your own words, never typed in (§20, a grown rest).
 * - "<person> plays bass in <group>", "<person> left <group>": the line goes on that person's dated notes, where
 *   the reader finds it next time, and the `member-of` link follows when the Group item exists.
 * Each write is one undo step through the item door, with `derivedFrom` naming what it stands on (law 2).
 */

import { rememberWorld } from "@/lib/action-history"
import { commitItemEdit } from "@/lib/commit-item-edit"
import { useMeStore } from "@/lib/coach-bimby/me-store"
import { formatLocalDateKey } from "@/lib/date-utils"
import { itemTitle } from "@/lib/item-utils"
import { useItemTypeStore } from "@/lib/item-type-store"
import { addLink, removeLinkByTarget } from "@/lib/links"
import { isSelfPerson } from "@/lib/people-self"
import { withoutSecrets } from "@/lib/secrets"
import { secretsShown } from "@/lib/secrets-store"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import type { ItemWriteAttribution } from "@/lib/item-write-source"
import { membersAnswer, projectsAnswer, readThreadAsk, readWhoIs, todoAnswer, whatAnswer, whoAnswer, type ThreadAnswer } from "./answer"
import { GROUP_KIND_ATTR, GROUP_TYPE_ID, declaredGroups, groupKey, readMemberships, roleIn, says } from "./group"
import { groupTypeDefinition } from "./group-type"
import { aboutAnswer, itemNamed, readAboutWords } from "@/lib/memory-graph/about"
import { allRelations } from "@/lib/relation-registry"
import { useBimChatStore } from "@/lib/ingest/bim-chat"
import { threadNamedIn, threadNames, threadOf, type ThreadWorld } from "./thread"

export const THREAD_WRITE: ItemWriteAttribution = { surface: "bim", name: "Threads" }

export interface ThreadReply extends ThreadAnswer {
  route: string
  undoLabel?: string
}

function world(now: Date): ThreadWorld {
  const s = useTaskStore.getState()
  return { tasks: withoutSecrets(s.tasks, secretsShown("chat")), lists: s.lists ?? [], now }
}

const people = (tasks: readonly Task[]) => tasks.filter((t) => t.type === "person" && !isSelfPerson(t))
const namesOf = (p: Task) => [itemTitle(p), p.personProfile?.fullName ?? "", ...(p.personProfile?.nicknames ?? [])].map((n) => n.trim()).filter(Boolean)
const richness = (p: Task) =>
  Object.values(p.personProfile ?? {}).filter((v) => v !== undefined && v !== "" && !(Array.isArray(v) && !v.length)).length + (p.noteLog?.length ?? 0) + (typeof p.attributes?.notes === "string" ? 2 : 0)

/**
 * The person "who is <words>" means. A whole name or nickname beats a first name, which beats a middle name
 * ("Elijah" is the person nicknamed Elijah, not "Ian Elijah Friend"). A tie goes to the fuller page.
 */
export function personFor(words: string, tasks: readonly Task[]): { person: Task; others: Task[] } | null {
  const q = groupKey(words)
  if (!q) return null
  const scored = people(tasks)
    .map((p) => {
      let s = 0
      for (const n of namesOf(p)) {
        const k = groupKey(n)
        if (k === q) s = Math.max(s, 3)
        else if (k.split(" ")[0] === q) s = Math.max(s, 2)
        else if (k.split(" ").includes(q) || (q.includes(" ") && k.startsWith(`${q} `))) s = Math.max(s, 1)
      }
      return { p, s }
    })
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || richness(b.p) - richness(a.p))
  if (!scored.length) return null
  const top = scored[0]!
  const others = scored.slice(1).filter((x) => itemTitle(x.p) !== itemTitle(top.p)).map((x) => x.p)
  return { person: top.p, others }
}

function aboutYouNaming(p: Task): string[] {
  const keys = namesOf(p).map((n) => groupKey(n).split(" ")[0]!).filter((k) => k.length >= 3)
  return (useMeStore.getState().notes ?? []).map((n) => n.text).filter((t) => keys.some((k) => ` ${groupKey(t)} `.includes(` ${k} `)))
}

// ------------------------------------------------------------------ writes

const KEEP = /^\s*(?:keep|save|make)\s+(.+?)\s+(?:as|into)\s+(?:a|an)\s+([a-z]+)\s*[.!]?\s*$/i

/** "keep <group> as a band": the Group item and a member-of link from each member the pages name. */
function keepGroup(name: string, kind: string, now: Date): ThreadReply | null {
  const w = world(now)
  const groups = declaredGroups(w.tasks)
  const g = groups.find((x) => groupKey(x.name) === groupKey(name))
  if (!g) return null
  if (g.itemId) return { text: `${g.name} is already kept as a ${g.kind}. Open it from People's graph or search.`, evidence: [], route: "THREADS · keep · code" }
  const types = useItemTypeStore.getState()
  if (!types.types.some((t) => t.id === GROUP_TYPE_ID)) types.addType(groupTypeDefinition())
  const members = readMemberships(w.tasks, groups).filter((m) => groupKey(m.group) === groupKey(g.name) && m.current)
  const label = `Keep ${g.name} as a ${kind}`
  rememberWorld(label)
  const id = `group-${now.getTime().toString(36)}`
  useTaskStore.getState().addTask(
    {
      id,
      type: GROUP_TYPE_ID,
      title: g.name,
      description: g.name,
      createdAt: now,
      completed: false,
      stage: "clarified",
      lists: [],
      tags: [],
      links: [],
      subtasks: [],
      attributes: { [GROUP_KIND_ATTR]: kind.toLowerCase() },
    } as unknown as Task,
    THREAD_WRITE,
  )
  const byId = new Map(useTaskStore.getState().tasks.map((t) => [t.id, t]))
  for (const m of members) {
    const p = byId.get(m.personId)
    if (!p) continue
    const links = addLink(p.links, "member-of", id, p.id)
    if (links !== p.links) commitItemEdit(p.id, { links }, THREAD_WRITE, "recorded", [`thread:${id}`, `person:${p.id}`])
  }
  const who = members.map((m) => itemTitle(byId.get(m.personId)!)).filter(Boolean)
  return {
    text: `Kept ${g.name} as a ${kind}: a Group item${who.length ? `, with ${who.join(" and ")} linked as members` : ""}. Undo takes it back.`,
    evidence: g.from.map((f) => `“${f.quote}”`),
    route: "THREADS · keep · code",
    undoLabel: label,
  }
}

const TELL_VERB = /^(?:is|was|isn'?t|is not|has|plays?|now plays|also plays|sings?|drums|joined|left|quit|is now|is no longer|is also|was also|plays in)\b/i
const TELL_TAIL = /^\s*(?:anymore|any more|now|too|also|as well|again|for a while|last (?:year|month|week))?\s*[.!]*\s*$/i
const ENDS = /\b(?:left|quit|isn'?t|is not|no longer|not in)\b/i

/** "<person> plays bass in <group>", "<person> left <group>": one dated note on their page, and the link. */
function tellMembership(text: string, now: Date): ThreadReply | null {
  if (/\?\s*$/.test(text)) return null
  const w = world(now)
  const groups = declaredGroups(w.tasks)
  const g = groups.find((x) => says(text, x.name))
  if (!g) return null
  const at = text.toLowerCase().indexOf(g.name.toLowerCase())
  if (at <= 0 || !TELL_TAIL.test(text.slice(at + g.name.length))) return null
  const before = text.slice(0, at).trim()
  let best: { p: Task; n: string } | null = null
  for (const p of people(w.tasks))
    for (const n of namesOf(p)) if (before.toLowerCase().startsWith(`${n.toLowerCase()} `) && (!best || n.length > best.n.length)) best = { p, n }
  if (!best) return null
  const verb = before.slice(best.n.length).trim()
  if (!TELL_VERB.test(verb)) return null
  const role = roleIn(verb)
  const ended = ENDS.test(verb)
  if (!role && !ended && !/\b(?:in|joined|member|part of)\b/i.test(verb) && !/^(?:is|plays|was)\b/i.test(verb)) return null
  const p = best.p
  const label = `${itemTitle(p)} in ${g.name}`
  rememberWorld(label)
  const entry = { id: `thr-${now.getTime().toString(36)}`, date: formatLocalDateKey(now), time: `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`, text: text.trim() }
  const patch: Record<string, unknown> = { noteLog: [...(p.noteLog ?? []), entry] }
  if (g.itemId) patch.links = ended ? removeLinkByTarget(p.links, "member-of", g.itemId) : addLink(p.links, "member-of", g.itemId, p.id)
  commitItemEdit(p.id, patch, THREAD_WRITE, "recorded", [`said:${entry.id}`])
  const now2 = readMemberships(useTaskStore.getState().tasks, groups).find((m) => m.personId === p.id && groupKey(m.group) === groupKey(g.name))
  const state = !now2 ? "" : now2.current ? `${itemTitle(p)}: ${now2.role ?? "member"} in ${g.name}.` : `${itemTitle(p)}: no longer in ${g.name}.`
  return {
    text: `Kept on ${itemTitle(p)}'s page, dated today. ${state}${g.itemId ? "" : ` (Say “keep ${g.name} as a ${g.kind}” to make it a Group item with links.)`}`,
    evidence: [`“${entry.text}”`],
    route: "THREADS · member · code",
    undoLabel: label,
  }
}

// ------------------------------------------------------------------ the lane

/** "Tell me everything you know about <item>": the chat lane `record-summary` distills this before it arrives here. */
function aboutItem(words: string, w: ThreadWorld): ThreadReply | null {
  const item = itemNamed(words, w.tasks)
  if (!item) return null
  const rules = useItemTypeStore.getState().relationRules
  const said = aboutAnswer({ item, items: w.tasks, lists: w.lists, defs: allRelations().filter((d) => !d.archived), rules, lines: useBimChatStore.getState().lines, now: w.now })
  return { text: said.text, evidence: said.evidence, itemIds: said.itemIds, route: "THREADS · about · graph · code" }
}

export function tryThreadAsk(text: string, now = new Date()): ThreadReply | null {
  const keep = KEEP.exec(text)
  if (keep) {
    const kept = keepGroup(keep[1]!, keep[2]!, now)
    if (kept) return kept
  }
  const told = tellMembership(text, now)
  if (told) return told

  const w = world(now)
  const groups = declaredGroups(w.tasks)
  const name = threadNamedIn(text, threadNames(w, groups))
  if (name) {
    const ask = readThreadAsk(text, name)
    if (ask) {
      const th = threadOf(name, w, groups)
      const route = `THREADS · ${ask} · code`
      if (ask === "todo") return { ...todoAnswer(th, formatLocalDateKey(now)), route }
      if (ask === "members") return { ...membersAnswer(th, text), route }
      if (ask === "projects") return { ...projectsAnswer(th), route }
      return { ...whatAnswer(th), route }
    }
  }
  const who = readWhoIs(text)
  const about = readAboutWords(text)
  if (!who && !about) return null
  if (!who) return aboutItem(about!, w)
  const g = groups.find((x) => groupKey(x.name) === groupKey(who))
  if (g) return { ...whatAnswer(threadOf(g.name, w, groups)), route: "THREADS · what · code" }
  const hit = personFor(who, w.tasks)
  if (!hit) return aboutItem(who, w)
  const kinds = new Map(groups.map((x) => [groupKey(x.name), x.kind]))
  const memberships = readMemberships(w.tasks, groups)
    .filter((m) => m.personId === hit.person.id)
    .map((m) => ({ ...m, kind: kinds.get(groupKey(m.group)) }))
  return {
    ...whoAnswer({ person: hit.person, memberships, aboutYou: aboutYouNaming(hit.person), alsoNamed: hit.others.slice(0, 3).map((p) => itemTitle(p)) }),
    route: "THREADS · person · code",
  }
}
