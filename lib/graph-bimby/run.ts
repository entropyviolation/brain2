/**
 * lib/graph-bimby/run.ts — BIM chat's door to the Graph BIMBY
 *
 * Lane `graph-tell`. "Tell BIM about Lynn Margulis: …" (what the GRAPH tab's **Tell BIM about this** key
 * writes) becomes a plan card of proposed changes to that item and the items around it. Nothing is written until
 * Accept, on the card in CHAT or on the proposed node in GRAPH. The rules read first; with LLM on, a model reads
 * only the sentences the rules left, and every read it gives must quote that sentence.
 */
"use client"

import { itemTitle } from "@/lib/item-utils"
import { kindOfItem } from "@/lib/memory-graph/build"
import { personRecords } from "@/lib/people-i-know"
import { useReportStore } from "@/lib/report-bimby/store"
import { useTaskStore } from "@/lib/task-store"
import type { Task } from "@/lib/types"
import { readWithModel } from "./llm"
import { parseTellLead, type Subject } from "./parse"
import { findPersonTold, twinsOf, type PersonName } from "./person-tell"
import { buildGraphPlan, type PlanData } from "./plan"
import { useGraphTellTarget } from "./target"

export interface GraphTellReply {
  text: string
  reportId?: string
  route: string
}

const SAYS: Record<string, string> = {
  "item-note": "the note",
  consider: "a consideration",
  fact: "a fact",
  place: "an address",
  kin: "a relation",
  relation: "how they are to you",
  seen: "a day you saw them",
  todo: "a To Do",
  step: "a part",
  amend: "an amend to an open task",
  birthday: "a birthday",
  contact: "contact details",
  group: "a group list",
  met: "the day you met",
  merge: "a merge of the twin items",
}

/** Every person item with all the names it goes by, for name matching and twins. */
export function personNames(tasks: readonly Task[], lists: Parameters<typeof personRecords>[1]): PersonName[] {
  return personRecords(tasks as Task[], lists).map((p) => ({
    id: p.id,
    title: itemTitle(p),
    names: [itemTitle(p), p.personProfile?.fullName ?? "", ...(p.personProfile?.nicknames ?? [])].map((n) => n.trim()).filter(Boolean),
  })).filter((p) => p.title)
}

const detailOf = (t: Task | undefined): string => {
  if (!t) return "person item"
  const p = t.personProfile
  const bits = [
    p?.fullName ? `full name ${p.fullName}` : "",
    p?.relation ?? "",
    p?.phones?.length ? `${p.phones.length} phone${p.phones.length > 1 ? "s" : ""}` : "",
    t.noteLog?.length ? `${t.noteLog.length} note${t.noteLog.length > 1 ? "s" : ""}` : "",
    (t.links ?? []).length ? `${t.links!.length} link${t.links!.length > 1 ? "s" : ""}` : "",
  ].filter(Boolean)
  return bits.length ? bits.join(", ") : "no details"
}

/** The item a name means: a kept GRAPH target first, else an exact title (people, then open items). */
function resolve(name: string, all: readonly Task[]): Task | undefined {
  const key = name.trim().toLowerCase()
  const kept = useGraphTellTarget.getState().targets.find((t) => t.name.trim().toLowerCase() === key)
  if (kept) {
    const hit = all.find((t) => t.id === kept.id)
    if (hit) return hit
  }
  const same = all.filter((t) => itemTitle(t).trim().toLowerCase() === key)
  return same.sort((a, b) => (b.personProfile || b.type === "person" ? 1 : 0) - (a.personProfile || a.type === "person" ? 1 : 0) || Number(a.completed) - Number(b.completed))[0]
}

function subjectOf(t: Task, all: readonly Task[]): Subject {
  const kind = kindOfItem(t, all)
  return { id: t.id, name: itemTitle(t) || "Untitled", person: kind === "person", project: kind === "project" }
}

export async function tryGraphTell(text: string, now: Date, opts: { llm: boolean }): Promise<GraphTellReply | null> {
  const lead = parseTellLead(text)
  if (!lead) return null
  const started = Date.now()
  const { tasks } = useTaskStore.getState()
  const found = lead.names.map((n) => ({ n, t: resolve(n, tasks) }))
  const missing = found.filter((f) => !f.t).map((f) => f.n)
  if (missing.length)
    return { text: `I can't find ${missing.map((m) => `“${m}”`).join(" or ")} in Brain2. Search it on the GRAPH tab ("Graph any item…") and use Tell BIM about this, so I know which item you mean.`, route: "GRAPH · not found · code" }
  const items = [...new Map(found.map((f) => [f.t!.id, f.t!])).values()]
  const reply = await propose(items, lead.body, now, opts)
  useGraphTellTarget.getState().clear()
  return { ...reply, route: `GRAPH · tell · ${reply.by} · ${((Date.now() - started) / 1000).toFixed(1)}s` }
}

/**
 * A plain statement about one person you know (no "Tell BIM about" lead), read as if the GRAPH key had named
 * them: "Carl Jung, my boyfriend who I met on June 6th 2021 …". Null when the line is not one
 * (`person-tell.ts` says what counts).
 */
export async function tryPersonTell(text: string, now: Date, opts: { llm: boolean }): Promise<GraphTellReply | null> {
  const started = Date.now()
  const { tasks, lists } = useTaskStore.getState()
  const told = findPersonTold(text, personNames(tasks, lists), now)
  if (!told) return null
  const item = tasks.find((t) => t.id === told.person.id)
  if (!item) return null
  const reply = await propose([item], text.trim(), now, opts)
  return { ...reply, route: `PERSON · tell · ${reply.by} · ${((Date.now() - started) / 1000).toFixed(1)}s` }
}

/**
 * The Graph card for words about one item you already picked, with no lead or name match: the place lane
 * ("Jenny's house is …") calls it with the person it resolved or made. Nothing is written until Accept.
 */
export async function proposeAbout(item: Task, body: string, now: Date, opts: { llm: boolean }): Promise<{ text: string; reportId: string; by: string }> {
  return propose([item], body, now, opts)
}

/** The card for what was told about `items` (one, or a group), put on the plan store. */
async function propose(items: Task[], body: string, now: Date, opts: { llm: boolean }): Promise<{ text: string; reportId: string; by: string }> {
  const { tasks, lists } = useTaskStore.getState()
  const group = items.length > 1 ? items.map((t) => subjectOf(t, tasks)) : undefined
  const center = items[0]
  const people = personNames(tasks, lists)
  const subject: Subject = { ...subjectOf(center, tasks), names: people.find((p) => p.id === center.id)?.names }
  const linkedIds = [...(center.links ?? []).map((l) => l.targetId), ...tasks.filter((t) => (t.links ?? []).some((l) => l.targetId === center.id)).map((t) => t.id)]
  const me = people.find((p) => p.id === center.id)
  const twins = !group && subject.person && me ? twinsOf(me, people).map((p) => ({ id: p.id, name: p.title, detail: detailOf(tasks.find((t) => t.id === p.id)) })) : []
  const data: PlanData = {
    subject,
    group,
    people: people.map((p) => ({ id: p.id, name: p.title })),
    tasks: tasks.filter((t) => !t.completed && t.type !== "person" && t.type !== "log" && !t.personProfile && !!itemTitle(t)).map((t) => ({ id: t.id, name: itemTitle(t) })),
    known: { address: center.personProfile?.address?.text, relation: center.personProfile?.relation, dateMet: center.personProfile?.dateMet, dateMetEstimated: center.personProfile?.dateMetEstimated, linkedIds },
    twins,
  }
  let { plan, unread } = buildGraphPlan(body, now, data)
  let by = "code"
  if (opts.llm && unread.length && !group) {
    const model = await readWithModel(unread, subject, now)
    if (model.reads.length) {
      plan = buildGraphPlan(body, now, data, model.reads).plan
      by = model.model ?? "model"
    }
  }
  useReportStore.getState().put(plan)
  const kinds = [...new Set(plan.effects.map((e) => e.kind))].map((k) => SAYS[k] ?? k)
  const who = group ? group.map((g) => g.name).join(" + ") : subject.name
  return {
    text: `Read what you told me about ${who}. ${plan.effects.length} change${plan.effects.length === 1 ? "" : "s"} proposed: ${kinds.join(", ")}. Nothing is saved until you accept, here or on the GRAPH, where they wait as dashed nodes.`,
    reportId: plan.id,
    by,
  }
}
