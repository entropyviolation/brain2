/**
 * lib/threads/answer.ts — Questions about a Thread or a person, read and answered in code (pure)
 *
 * "What is <group>?", "what all do I need to do for <group> right now?", "who's in <group>?", "what projects do I
 * have with <group>?", "who is <person>?". Every line says what it stands on; nothing is guessed. What the vault
 * does not hold is said as a gap, with the words that would fill it (§19, the blind map).
 */

import { itemTitle } from "@/lib/item-utils"
import type { Task } from "@/lib/types"
import { declaredIn, groupKey, roleIn, says, type Membership } from "./group"
import type { Thread, ThreadMember, ThreadProject } from "./thread"

export type ThreadAsk = "what" | "todo" | "members" | "projects"

const Q = /\?\s*$|^\s*(?:what|whats|what's|who|whos|who's|which|tell me|show me|list|give me|anything|is there|are there|do i|how many)\b/i
const TODO = /\b(?:to ?-?dos?|need(?:s)? to|have to|got to|gotta|should i|left to|still (?:have|need|to)|open|outstanding|on my plate|do i owe|next steps?)\b|\bwhat(?:'s| is)? left\b/i
const MEMBERS = /\bwho(?:'s|s| is| are)?\s+(?:all\s+)?(?:in|on|plays?|sings?|drums|the\s+\w+(?:\s+\w+)?\s+(?:in|of|for))\b|\bmembers?\b|\bline ?-?up\b|\bwho plays\b/i
const PROJECTS = /\bprojects?\b|\bworking on\b|\b(?:doing|made|making|done) (?:with|for)\b|\bstatus\b|\bhow (?:is|are) .* going\b/i
const ABOUT = /^\s*(?:(?:so\s+)?(?:what|who)(?:'s|s| is| are)\s+(?:the\s+)?|tell me (?:all\s+)?about\s+|what do (?:you|we) know about\s+|remind me (?:what|who)\s+(?:is\s+)?|describe\s+)/i

/** Which question about the Thread named in `text`, or null when the line asks none. */
export function readThreadAsk(text: string, name: string): ThreadAsk | null {
  const t = text.trim()
  if (!t || t.length > 240 || !says(t, name) || !Q.test(t)) return null
  if (TODO.test(t)) return "todo"
  if (MEMBERS.test(t)) return "members"
  if (PROJECTS.test(t)) return "projects"
  if (ABOUT.test(t)) {
    // Only the name after it: "what is <name>?", not "what is the date of the <name> show?".
    const rest = t.replace(ABOUT, "").replace(/[?.!\s]+$/, "")
    if (groupKey(rest) === groupKey(name) || /^(?:the\s+)?(?:band|group|crew)\s/i.test(rest)) return "what"
  }
  return null
}

/** "Who is <person>?" / "tell me about <person>": the words after it, or null. */
export function readWhoIs(text: string): string | null {
  const t = text.trim()
  const m = /^\s*(?:so\s+)?(?:who(?:'s|s| is| was)|tell me (?:all\s+)?about|what do (?:you|we) know about|remind me who)\s+(.{2,60}?)[?.!\s]*$/i.exec(t)
  if (!m) return null
  const who = m[1]!.replace(/^(?:my|the)\s+/i, "").trim()
  return /^(?:i|me|you|that|this|it|there|here|he|she|they|we)$/i.test(who) ? null : who
}

// ------------------------------------------------------------------ wording

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const nameOf = (p: Task) => itemTitle(p) || p.personProfile?.fullName || "someone"
const stageWord = (p: ThreadProject) => (p.stage === "done" ? "done" : p.stage === "abandoned" ? "dropped" : p.stage)

function memberLine(m: ThreadMember): string {
  const how = m.relation ? ` (your ${m.relation})` : ""
  const role = m.membership.role ? `: ${m.membership.role}` : ""
  return `${nameOf(m.person)}${how}${role}`
}

/** Where each line came from, for the fold under the reply. */
function memberEvidence(m: ThreadMember): string {
  const when = m.membership.date ? `, ${m.membership.date}` : ""
  const where = m.membership.where === "link" ? "a member-of link" : m.membership.where === "note-log" ? `a note on their page${when}` : "their standing notes"
  return `${nameOf(m.person)}: “${cut(m.membership.quote, 140)}” (${where})`
}

function projectLine(p: ThreadProject): string {
  const todo = p.open.length + p.done ? ` ${p.done} of ${p.open.length + p.done} to-dos done.` : " No to-dos yet."
  const mission = p.mission ? ` ${cut(p.mission.replace(/\s+/g, " "), 110)}.` : ""
  const last = p.lastNote ? ` Last note ${p.lastNote.date}: “${cut(p.lastNote.text.replace(/\s+/g, " "), 100)}”` : ""
  return `· ${p.title}, ${stageWord(p)}.${mission}${todo}${last}`
}

const kindWord = (th: Thread) => th.kind || "Thread"

export interface ThreadAnswer {
  text: string
  evidence: string[]
  /** Items the answer lists, for the chat's list card. */
  itemIds?: string[]
  choices?: { label: string; text: string }[]
}

export function whatAnswer(th: Thread): ThreadAnswer {
  const head = `■ ${th.name.toUpperCase()} · ${kindWord(th)}`
  const lines = [head]
  const article = /^[aeiou]/i.test(kindWord(th)) ? "An" : "A"
  if (th.kind) lines.push(`${article} ${th.kind}.${th.members.length ? ` Members you know of: ${th.members.map(memberLine).join("; ")}.` : " I know of no members yet."}`)
  else lines.push(`A name your projects share. I have not seen it called a band or a group.`)
  if (th.past.length) lines.push(`Used to be in it: ${th.past.map(memberLine).join("; ")}.`)
  const now = th.projects.filter((p) => p.when === "now")
  const past = th.projects.filter((p) => p.when === "past")
  if (now.length) lines.push("", `Projects with it now (${now.length}):`, ...now.map(projectLine))
  if (past.length) lines.push("", `Past projects (${past.length}):`, ...past.map(projectLine))
  const lists = th.lists.filter((l) => l.open.length + l.done > 0)
  if (lists.length) lines.push("", `Lists: ${lists.map((l) => `${l.name} (${l.open.length} open${l.done ? `, ${l.done} done` : ""})`).join(", ")}.`)
  const open = openCount(th)
  if (open) lines.push(`${plural(open, "to-do")} open across all of it. Ask “what do I need to do for ${th.name}?” for the list.`)
  const noRole = th.members.filter((m) => !m.membership.role)
  if (th.kind && (noRole.length || th.members.length < 2))
    lines.push("", `Not known yet: ${noRole.length ? `what ${noRole.map((m) => nameOf(m.person).split(" ")[0]).join(" and ")} ${noRole.length === 1 ? "plays" : "play"}` : "the rest of the line-up"}. Tell me “<name> plays bass in ${th.name}” and I will keep it on their page.`)
  const evidence = [...th.members, ...th.past].map(memberEvidence)
  if (th.group?.from[0]) evidence.unshift(`Called a ${th.kind}: “${cut(th.group.from[0].quote, 140)}”`)
  const choices = [{ label: `to do for ${th.name}`, text: `what do I need to do for ${th.name}?` }]
  if (th.kind && !th.group?.itemId) choices.push({ label: `keep as a ${th.kind}`, text: `keep ${th.name} as a ${th.kind}` })
  return { text: lines.join("\n"), evidence, choices }
}

export const openCount = (th: Thread) => th.projects.reduce((n, p) => n + (p.when === "now" ? p.open.length : 0), 0) + th.lists.reduce((n, l) => n + (l.archived ? 0 : l.open.length), 0) + th.loose.length

export function todoAnswer(th: Thread, today: string, cap = 30): ThreadAnswer {
  const lines = [`■ TO DO · ${th.name.toUpperCase()}`]
  const ids: string[] = []
  let shown = 0
  const push = (title: string, id: string, extra = "") => {
    ids.push(id)
    if (shown++ < cap) lines.push(`· ${cut(title.replace(/\s+/g, " "), 110)}${extra}`)
  }
  const dueFirst = [...th.loose].sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999"))
  const pressing = dueFirst.filter((t) => t.due && t.due <= today)
  if (pressing.length) {
    lines.push("Due now or overdue:")
    for (const t of pressing) push(t.title, t.id, t.due! < today ? ` (was due ${t.due})` : " (today)")
  }
  for (const p of th.projects.filter((x) => x.when === "now" && x.open.length)) {
    lines.push(`${p.title} (${p.stage}, ${p.open.length} open):`)
    for (const t of p.open) push(t.title, t.id)
  }
  for (const l of th.lists.filter((x) => !x.archived && x.open.length)) {
    lines.push(`${l.name} (list, ${l.open.length} open):`)
    for (const t of l.open) push(t.title, t.id)
  }
  const rest = dueFirst.filter((t) => !pressing.includes(t))
  if (rest.length) {
    lines.push("Elsewhere:")
    for (const t of rest) push(t.title, t.id, t.due ? ` (due ${t.due})` : "")
  }
  if (!ids.length) lines.push(`Nothing open says ${th.name}. Its projects and lists have no open to-dos.`)
  else {
    if (shown > cap) lines.push(`+${shown - cap} more in the card below.`)
    lines.splice(1, 0, `${plural(ids.length, "thing")} open across ${plural(th.projects.filter((p) => p.when === "now").length, "project")}, ${plural(th.lists.filter((l) => l.open.length).length, "list")} and loose to-dos.`)
  }
  return { text: lines.join("\n"), evidence: [`Read from operations and lists named ${th.name}, and open to-dos that say it.`], itemIds: ids }
}

export function membersAnswer(th: Thread, text: string): ThreadAnswer {
  const asked = roleIn(text)
  const lines = [`■ ${th.name.toUpperCase()} · members`]
  if (!th.members.length) lines.push(`I know of no one in ${th.name} yet. Tell me “<name> plays drums in ${th.name}”.`)
  else if (asked) {
    const hit = th.members.filter((m) => m.membership.role === asked)
    lines.push(hit.length ? `${asked}: ${hit.map(memberLine).join("; ")}.` : `I don't know who plays ${asked} in ${th.name}. Known: ${th.members.map(memberLine).join("; ")}.`)
  } else lines.push(...th.members.map((m) => `· ${memberLine(m)}`))
  if (th.past.length) lines.push(`Used to be in it: ${th.past.map(memberLine).join("; ")}.`)
  return { text: lines.join("\n"), evidence: [...th.members, ...th.past].map(memberEvidence) }
}

export function projectsAnswer(th: Thread): ThreadAnswer {
  const now = th.projects.filter((p) => p.when === "now")
  const past = th.projects.filter((p) => p.when === "past")
  const lines = [`■ ${th.name.toUpperCase()} · projects`]
  if (!th.projects.length) lines.push(`No operation is named for ${th.name}.`)
  if (now.length) lines.push(`Now (${now.length}):`, ...now.map(projectLine))
  if (past.length) lines.push(`Past (${past.length}):`, ...past.map(projectLine))
  const lists = th.lists.filter((l) => l.open.length + l.done > 0)
  if (lists.length) lines.push(`Lists: ${lists.map((l) => `${l.name} (${l.open.length} open)`).join(", ")}.`)
  return { text: lines.join("\n"), evidence: th.projects.map((p) => `${p.title}: stage ${p.stage}`) }
}

// ------------------------------------------------------------------ people

export interface PersonFacts {
  person: Task
  memberships: (Membership & { kind?: string })[]
  /** Your own notes about you that name them (the Coach BIMBY's), newest last. */
  aboutYou: string[]
  /** Other people with the same name, by title. */
  alsoNamed: string[]
}

export function whoAnswer(f: PersonFacts): ThreadAnswer {
  const p = f.person
  const prof = p.personProfile ?? {}
  const lines = [`■ ${nameOf(p).toUpperCase()}`]
  const first: string[] = []
  if (prof.relation) first.push(`Your ${prof.relation}`)
  if (prof.dateMet) first.push(`${first.length ? "you met" : "You met"} ${prof.dateMetEstimated ? "around " : ""}${prof.dateMet}`)
  if (first.length) lines.push(`${first.join("; ")}.`)
  for (const m of f.memberships) {
    const kind = m.kind ? ` (${m.kind})` : ""
    lines.push(m.current ? `${m.role ? `${m.role[0]!.toUpperCase()}${m.role.slice(1)} in` : "In"} ${m.group}${kind}.` : `Used to be in ${m.group}${kind}.`)
  }
  const said = new Set(f.memberships.map((m) => m.quote))
  const notes = typeof p.attributes?.notes === "string" ? p.attributes.notes.split(/\n+/).map((s) => s.trim()).filter((s) => s && !said.has(s) && !declaredIn(s).length) : []
  if (notes.length) lines.push(...notes.slice(0, 5).map((n) => `· ${cut(n, 140)}`))
  if (prof.nicknames?.length) lines.push(`Also called ${prof.nicknames.join(", ")}.`)
  const seen = (prof.interactions ?? []).filter((i) => i.saw).map((i) => i.date).sort().pop()
  if (seen) lines.push(`Last seen ${seen}.`)
  if (f.aboutYou.length) lines.push(`From chat: ${f.aboutYou.slice(-2).map((s) => cut(s, 120)).join(" ")}`)
  if (lines.length === 1) lines.push(`${nameOf(p)} is in People I Know, with nothing else on their page yet. Tell me about them and I will keep it there.`)
  if (f.alsoNamed.length) lines.push(`Also in People I Know: ${f.alsoNamed.join(", ")}.`)
  return {
    text: lines.join("\n"),
    evidence: f.memberships.map((m) => `${m.group}: “${cut(m.quote, 140)}”${m.date ? ` (${m.date})` : ""}`),
  }
}
