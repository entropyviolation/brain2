/**
 * lib/item-expert-bimby/facts.ts — Everything the vault knows about one item, as numbered facts
 *
 * Pure. The Item Expert BIMBY reads only these lines, so every answer can cite
 * where it came from. Each fact has a short id (`A2`, `S4`) the model quotes
 * back and the chat shows as a source chip. Sections follow the item detail
 * tabs: item, plan, steps, needs, time, lists, tags, attributes, body, notes,
 * resources, links, history. Times you saw a person are their own lines
 * (Seen), and every other field the record carries lands in Other, so nothing
 * on the item is out of the expert's reach.
 */

import { UNCONFIRMED_LABEL } from "@/lib/graph-integrity/probation"
import { resolveItemSchema } from "@/lib/item-types"
import { itemTitle } from "@/lib/item-utils"
import { inverseRelationLabel, relationLabel } from "@/lib/links"
import { STEP_TIER_LABEL } from "@/lib/step-tiers"
import type { AttributeDefinition, AttributeValue, ItemTypeDefinition, List, Subtask, Task } from "@/lib/types"
import { stallFacts } from "./stall"

export type FactSection =
  | "Item"
  | "Plan"
  | "Steps"
  | "Needs"
  | "Holdup"
  | "Time"
  | "Lists"
  | "Tags"
  | "Attributes"
  | "Body"
  | "Notes"
  | "Resources"
  | "Links"
  | "History"
  | "Seen"
  | "Other"
  | "When"
  | "Texts"
  | "Places"

/** The name a section goes by in the prompt. "Links" alone read as web links to a small model. */
export const SECTION_WORD: Record<FactSection, string> = {
  Item: "Item",
  Plan: "Plan",
  Steps: "Step",
  Needs: "Needs",
  Holdup: "Holdup",
  Time: "Time",
  Lists: "On list",
  Tags: "Tag",
  Attributes: "Attribute",
  Body: "Body",
  Notes: "Note",
  Resources: "Resource",
  Links: "Connected item",
  History: "History",
  Seen: "Seen",
  Other: "Other field",
  When: "When",
  Places: "List it could go on",
  Texts: "Texts",
}

export interface ItemFact {
  /** Short id the model cites: section letter + number. */
  id: string
  section: FactSection
  /** What the line is about: an attribute name, a note's day, a step's place in the tree. */
  label: string
  text: string
  /** The step id (Steps), attribute id (Attributes) or list id (Lists, Places) the line reads, so a proposal can point at it. */
  ref?: string
}

export interface FactSources {
  lists: readonly Pick<List, "id" | "name">[]
  /** Lists with their attribute schemas, for `resolveItemSchema`. */
  schemaLists?: readonly List[]
  types: readonly ItemTypeDefinition[]
  /** Other items, for titles, backlinks, step items and dependents. Secret ones already removed. */
  tasks: readonly Task[]
  /** History lines, newest first, already formatted. */
  history: readonly string[]
  /** For the Holdup lines ("open 12 days"). Omitted: no Holdup section. */
  now?: Date
  /** "Why was it blocked" answers from period reviews, newest first. */
  blockedReasons?: readonly { when: string; text: string }[]
  /** Newest file change in a watched folder. */
  folderChange?: { path: string; at: Date } | null
  /** G3b: list ids, link targets and the type a machine placed and the person has not confirmed. */
  unconfirmedListIds?: readonly string[]
  unconfirmedLinkIds?: readonly string[]
  unconfirmedType?: boolean
}

const LETTER: Record<FactSection, string> = {
  Item: "I",
  Plan: "P",
  Steps: "S",
  Needs: "D",
  Holdup: "X",
  Time: "W",
  Lists: "L",
  Tags: "T",
  Attributes: "A",
  Body: "B",
  Notes: "N",
  Resources: "R",
  Links: "K",
  History: "H",
  Seen: "V",
  Other: "O",
  When: "E",
  Places: "G",
  Texts: "M",
}

/** Fields the record carries that say nothing to a reader: ids, mirrors, panel switches, icon data. */
const NOISE = new Set([
  "id",
  "title",
  "description",
  "icon",
  "secret",
  "hiddenDetailPanels",
  "shownDetailPanels",
  "hiddenShellTabs",
  "hiddenAttributeIds",
  "dismissedLinkSuggestions",
  "textListIds",
  "listMembershipExclusions",
  "listRuleAddedIds",
  "itemAttributeDefinitions",
  "attributeLabels",
])

const empty = (v: unknown) =>
  v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0) || (typeof v === "object" && !(v instanceof Date) && !Array.isArray(v) && Object.keys(v as object).length === 0)

const clip = (s: string, n: number) => {
  const t = s.replace(/\s+/g, " ").trim()
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}

const pad = (n: number) => String(n).padStart(2, "0")

/** Local day, `YYYY-MM-DD`. */
const day = (d: Date | string | undefined | null) => {
  if (!d) return ""
  const date = d instanceof Date ? d : new Date(d)
  return Number.isNaN(date.getTime()) ? "" : `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** Local day, with the time when it is not midnight. */
const when = (d: Date | string | undefined | null) => {
  if (!d) return ""
  const date = d instanceof Date ? d : new Date(d)
  if (Number.isNaN(date.getTime())) return typeof d === "string" ? d : ""
  const hm = `${pad(date.getHours())}:${pad(date.getMinutes())}`
  return hm === "00:00" ? day(date) : `${day(date)} ${hm}`
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/

/** "schedulingConstraints" → "scheduling constraints". */
const words = (key: string) => key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").toLowerCase()

const mins = (n: number | undefined) => (typeof n === "number" ? (n >= 60 ? `${Math.floor(n / 60)}h${n % 60 ? ` ${n % 60}m` : ""}` : `${n} min`) : "")

/** Any value as short readable text. Objects read `key: value`, arrays `a; b`. */
export function plain(v: unknown, depth = 0): string {
  if (v === undefined || v === null || v === "") return ""
  if (v instanceof Date) return when(v)
  if (typeof v === "boolean") return v ? "yes" : "no"
  if (typeof v === "string") return ISO.test(v) ? when(v) : v
  if (typeof v === "number") return String(v)
  if (Array.isArray(v)) return v.map((x) => plain(x, depth + 1)).filter(Boolean).join("; ")
  if (typeof v === "object") {
    const o = v as Record<string, unknown>
    if (typeof o.name === "string" && depth > 0) return o.name
    if (depth > 3) return ""
    return Object.entries(o)
      .filter(([k, x]) => k !== "id" && !empty(x))
      .map(([k, x]) => `${words(k)}: ${plain(x, depth + 1)}`)
      .join(", ")
  }
  return String(v)
}

function valueText(v: AttributeValue): string {
  if (Array.isArray(v)) return v.map((x) => (x && typeof x === "object" ? ((x as { name?: string }).name ?? JSON.stringify(x)) : String(x))).join(", ")
  return plain(v)
}

/** Every fact about `item`, in tab order. */
export function itemFacts(item: Task, src: FactSources): ItemFact[] {
  const out: ItemFact[] = []
  const count: Partial<Record<FactSection, number>> = {}
  const used = new Set<string>(NOISE)
  const add = (section: FactSection, label: string, text: string, max = 600, ref?: string) => {
    const t = clip(text, max)
    if (!t) return
    const n = (count[section] = (count[section] ?? 0) + 1)
    out.push({ id: `${LETTER[section]}${n}`, section, label, text: t, ...(ref ? { ref } : {}) })
  }
  const rec = item as unknown as Record<string, unknown>
  /** Add one plain field and mark it read. */
  const field = (section: FactSection, key: string, label = words(key), fmt: (v: never) => string = plain as (v: never) => string) => {
    used.add(key)
    const v = rec[key]
    if (!empty(v)) add(section, label, fmt(v as never))
  }
  const byId = new Map(src.tasks.map((t) => [t.id, t]))
  const name = (id: string) => {
    if (id.startsWith("list:")) {
      const l = src.lists.find((x) => x.id === id.slice(5))
      return l ? `list "${l.name}"` : ""
    }
    const t = byId.get(id)
    return t ? `"${itemTitle(t) || "untitled"}"${t.completed ? " (done)" : ""}` : ""
  }
  const names = (ids: readonly string[] | undefined) => (ids ?? []).map(name).filter(Boolean).join(", ")

  // Item
  add("Item", "Title", itemTitle(item) || "(untitled)")
  const typeName = src.types.find((t) => t.id === item.type)?.name ?? item.type
  if (typeName) add("Item", "Type", `${typeName}${src.unconfirmedType ? ` [${UNCONFIRMED_LABEL}]` : ""}`)
  used.add("type")
  add("Item", "Stage", item.completed ? `completed${item.completedDate ? ` ${when(item.completedDate)}` : ""}` : String(item.stage ?? ""))
  used.add("stage").add("completed")
  field("Item", "status", "Status")
  field("Item", "completedDate", "Completed")
  field("Item", "completedCertainty", "Completed certainty")
  field("Item", "missedAt", "Missed")
  field("Item", "missReason", "Why missed")
  field("Item", "createdAt", "Created")
  field("Item", "modifiedAt", "Last edited")
  field("Item", "captureOrigin", "Captured from")
  used.add("scheduledDate").add("scheduledTime")
  if (item.scheduledDate) add("Item", "Scheduled", `${day(item.scheduledDate)}${item.scheduledTime ? ` at ${item.scheduledTime}` : ""}`)
  else if (item.scheduledTime) add("Item", "Scheduled time", item.scheduledTime)
  field("Item", "deadline", "Deadline")
  field("Item", "attachedDate", "Date in the text")
  field("Item", "notes", "Standing note", (v: string) => clip(v, 600))
  field("Item", "taskDescription", "Description")
  field("Item", "why", "Why")
  field("Item", "consequences", "If not done")
  field("Item", "definitionOfDone", "Done means")
  field("Item", "savedLink", "Saved link")
  field("Item", "monkeyBrain", "Monkey brain")

  // Plan: priority, when, how it repeats, what it pays
  for (const k of ["urgency", "importance", "cognitiveLoad", "entropy", "rewardValue", "context"]) field("Plan", k)
  field("Plan", "scheduledWeek", "Week")
  field("Plan", "scheduledMonth", "Month")
  field("Plan", "scheduledYear", "Year")
  field("Plan", "scheduleable", "In the Scheduler")
  field("Plan", "autoPush", "Auto-push")
  used.add("daysPushed").add("weeksPushed").add("monthsPushed")
  const pushes = [
    item.daysPushed ? `${item.daysPushed} day${item.daysPushed === 1 ? "" : "s"}` : "",
    item.weeksPushed ? `${item.weeksPushed} week${item.weeksPushed === 1 ? "" : "s"}` : "",
    item.monthsPushed ? `${item.monthsPushed} month${item.monthsPushed === 1 ? "" : "s"}` : "",
  ].filter(Boolean)
  if (pushes.length) add("Plan", "Pushed", `pushed forward ${pushes.join(", ")}`)
  field("Plan", "hiddenFromTodo", "Hidden from To Do")
  used.add("todoMarks")
  for (const m of item.todoMarks ?? []) {
    const marks = [m.required ? "required" : "", m.prioritized ? "prioritized" : "", m.tier ? STEP_TIER_LABEL[m.tier] : ""].filter(Boolean)
    add("Plan", `To Do ${m.period} ${m.periodKey}`, marks.length ? marks.join(", ") : "assigned")
  }
  used.add("priorityLog")
  for (const p of [...(item.priorityLog ?? [])].reverse()) {
    const kind = p.kind === "set" ? "starred" : p.kind === "refreshed" ? "star reaffirmed" : "star taken off"
    add("Plan", `Priority ${p.dayKey}`, `${kind}${p.reasoning ? `: ${p.reasoning}` : ""}`)
  }
  field("Plan", "priorityRefreshedOn", "Star last set")
  used.add("schedulePlacements")
  for (const s of item.schedulePlacements ?? []) {
    const rest = plain({ ...s, period: undefined, value: undefined })
    add("Plan", `Placed ${s.period} ${s.value}`, rest || "placed, not resolved")
  }
  field("Plan", "reminder", "Reminder")
  field("Plan", "isRepeated", "Repeats")
  field("Plan", "repeatSettings", "Repeat")
  field("Plan", "schedulingConstraints", "Constraints")
  field("Plan", "pointsOverride", "Points")
  field("Plan", "stepPoints", "Points per step")
  field("Plan", "tierReached", "Level reached", (v: keyof typeof STEP_TIER_LABEL) => STEP_TIER_LABEL[v] ?? v)
  field("Plan", "isSummary", "Summary task")
  field("Plan", "parallelGroup", "Parallel group")
  field("Plan", "riskFlag", "Tricky")
  field("Plan", "allowPartialCompletion", "Partial completion")
  field("Plan", "minimumChunkSize", "Smallest chunk (min)")
  used.add("dayRatings")
  for (const [d, r] of Object.entries(item.dayRatings ?? {}).sort((a, b) => b[0].localeCompare(a[0]))) add("Plan", `Rated ${d}`, plain(r))
  used.add("resistanceReadings")
  const resist = [...(item.resistanceReadings ?? [])].sort((a, b) => b.at.localeCompare(a.at))
  if (resist.length) add("Plan", "Resistance", resist.map((r) => `${r.value} on ${when(r.at)}`).join("; "), 500)
  used.add("sentAtByList")
  for (const [listId, at] of Object.entries(item.sentAtByList ?? {})) add("Plan", "Sent", `marked sent on ${name(`list:${listId}`) || "a list"} ${when(at)}`)

  // Steps: the whole tree, a path per step, and each step item's own notes
  used.add("subtasks")
  const all: { s: Subtask; path: string[] }[] = []
  const walk = (steps: readonly Subtask[] | undefined, path: string[]) => {
    for (const s of steps ?? []) {
      all.push({ s, path })
      walk(s.subtasks, [...path, s.description])
    }
  }
  walk(item.subtasks, [])
  if (all.length) {
    const done = all.filter((x) => x.s.completed).length
    const open = all.filter((x) => !x.s.completed && !(x.s.subtasks ?? []).some((c) => !c.completed))
    add(
      "Steps",
      "All steps",
      `${all.length} steps, ${done} done, ${all.length - done} open. Open steps with nothing open inside: ${open.map((x) => x.s.description).join("; ") || "none"}`,
      900,
    )
    const stepName = new Map(all.map((x) => [x.s.id, x.s.description]))
    for (const { s, path } of all) {
      const stepItem = s.itemId ? byId.get(s.itemId) : undefined
      const stepNotes = stepItem
        ? [stepItem.notes, ...(stepItem.noteLog ?? []).map((n) => `${n.date}: ${n.text}`), stepItem.body].filter(Boolean).join(" | ")
        : ""
      const bits = [
        s.estimatedDuration ? `estimate ${mins(s.estimatedDuration)}` : "",
        s.actualDuration ? `took ${mins(s.actualDuration)}` : "",
        s.completedAt ? `done ${when(s.completedAt)}` : "",
        s.tier ? `level ${STEP_TIER_LABEL[s.tier]}` : "",
        s.isMolecular ? "atomic" : "",
        s.sparkedAt ? "sparked" : "",
        s.points ? `${s.points} points` : "",
        s.context ? `context: ${s.context}` : "",
        s.dependsOn?.length ? `after: ${s.dependsOn.map((id) => stepName.get(id)).filter(Boolean).join(", ")}` : "",
        s.needsTaskIds?.length ? `needs: ${names(s.needsTaskIds)}` : "",
        s.awaitIds?.length ? `waits on: ${names(s.awaitIds)}` : "",
        s.resourceIds?.length ? `uses: ${names(s.resourceIds)}` : "",
        stepItem?.tags?.length ? `tags: ${stepItem.tags.join(", ")}` : "",
        stepNotes ? `notes: ${clip(stepNotes, 300)}` : "",
      ].filter(Boolean)
      add("Steps", path.length ? path.join(" > ") : "top level", `${s.completed ? "[done]" : "[open]"} ${s.description}${bits.length ? ` — ${bits.join(" · ")}` : ""}`, 600, s.id)
    }
  }

  // Needs: what it waits on, what waits on it, what it is part of
  used.add("dependencies").add("dependencyCombine")
  if (item.dependencies?.length) add("Needs", "Depends on", `${names(item.dependencies)}${item.dependencyCombine ? ` (${plain(item.dependencyCombine)})` : ""}`)
  field("Needs", "awaitIds", "Waits on", (v: string[]) => names(v))
  field("Needs", "resourceIds", "Needs resources", (v: string[]) => names(v))
  field("Needs", "parentTaskId", "Part of", (v: string) => name(v))
  field("Needs", "stepOf", "Step of", (v: { taskId: string }) => `a step inside ${name(v.taskId)}`)
  const children = src.tasks.filter((t) => t.parentTaskId === item.id && t.id !== item.id)
  if (children.length) add("Needs", "Child tasks", children.map((t) => name(t.id)).join(", "))
  const waiting = src.tasks.filter((t) => t.id !== item.id && (t.dependencies?.includes(item.id) || t.awaitIds?.includes(item.id)))
  if (waiting.length) add("Needs", "Blocks", `these wait on this item: ${waiting.map((t) => name(t.id)).join(", ")}`)
  field("Needs", "contributesToGoalIds", "Goals")
  field("Needs", "contributesToObjectiveIds", "Objectives")
  field("Needs", "penLinks", "Pens")

  // Holdup: measured signals for "what is taking so long"
  if (src.now) for (const h of stallFacts(item, { tasks: src.tasks, now: src.now, blockedReasons: src.blockedReasons, folderChange: src.folderChange })) add("Holdup", h.label, h.text)

  // Time: estimates, what it took, each sitting
  used.add("estimatedDuration").add("estimateLog")
  if (item.estimatedDuration) add("Time", "Estimate", mins(item.estimatedDuration))
  if (item.estimateLog?.length) add("Time", "Estimate changes", item.estimateLog.map((e) => `${mins(e.minutes)} (${day(e.at)})`).join(" → "))
  field("Time", "pertEstimate", "Three-point estimate")
  used.add("actualDuration")
  if (item.actualDuration) add("Time", "Took", mins(item.actualDuration))
  field("Time", "durationCertainty", "Length certainty")
  field("Time", "startedAt", "Started")
  field("Time", "startCertainty", "Start certainty")
  field("Time", "timeRough", "Rough times")
  field("Time", "timeNegligible", "Took no time")
  field("Time", "estimates", "Filled in by the app")
  used.add("timeLogs")
  const logs = [...(item.timeLogs ?? [])].sort((a, b) => `${b.date} ${b.startTime ?? ""}`.localeCompare(`${a.date} ${a.startTime ?? ""}`))
  if (logs.length) {
    const total = logs.reduce((n, l) => n + (l.durationMinutes || 0), 0)
    add("Time", "Worked in all", `${mins(total)} over ${logs.length} sitting${logs.length === 1 ? "" : "s"}`)
  }
  for (const l of logs) {
    const span = l.startTime ? ` ${l.startTime}${l.endTime ? `–${l.endTime}` : ""}` : ""
    const step = l.stepId ? all.find((x) => x.s.id === l.stepId)?.s.description : ""
    const bits = [step ? `on step "${step}"` : "", l.activityLabel, l.location, l.notes, l.sessionReview ? plain(l.sessionReview) : "", l.pauseSpans?.length ? `paused ${l.pauseSpans.length}x` : ""].filter(Boolean)
    add("Time", `Sitting ${l.date}${span}`, `${mins(l.durationMinutes)}${bits.length ? ` — ${bits.join(" · ")}` : ""}`, 400)
  }
  used.add("completedChunks")
  for (const c of item.completedChunks ?? []) add("Time", `Chunk ${day(c.date)}`, `${mins(c.duration)}${c.notes ? ` — ${c.notes}` : ""}`)
  field("Time", "completionReview", "Completion review", (v: object) => plain({ ...v, taskId: undefined }))

  // Lists and tags
  used.add("lists").add("listAddedAt").add("tags")
  for (const id of item.lists ?? []) {
    const n = src.lists.find((l) => l.id === id)?.name
    const at = item.listAddedAt?.[id]
    if (n) add("Lists", "List", `${n}${at ? ` (added ${day(at)})` : ""}${src.unconfirmedListIds?.includes(id) ? ` [${UNCONFIRMED_LABEL}]` : ""}`, undefined, id)
  }
  for (const tag of item.tags ?? []) add("Tags", "Tag", tag)

  // Attributes: the schema (type, lists, own) in order, then orphan values.
  used.add("attributes")
  const defs: AttributeDefinition[] = [...resolveItemSchema(item, (src.schemaLists ?? []) as List[], src.types as ItemTypeDefinition[])]
  for (const d of item.itemAttributeDefinitions ?? []) if (!defs.some((x) => x.id === d.id)) defs.push(d)
  const vals = item.attributes ?? {}
  for (const d of defs) {
    const label = item.attributeLabels?.[d.id] || d.name || d.id
    const v = vals[d.id]
    add("Attributes", label, empty(v) ? "(empty)" : clip(valueText(v!), 300), 600, d.id)
  }
  for (const [id, v] of Object.entries(vals)) {
    if (!empty(v) && !defs.some((d) => d.id === id)) add("Attributes", id, clip(valueText(v), 300), 600, id)
  }

  // Body
  used.add("body")
  if (item.body?.trim()) add("Body", "Body", item.body, 2500)

  // Notes, newest first
  used.add("noteLog")
  const notes = [...(item.noteLog ?? [])].sort((a, b) => `${b.date} ${b.time ?? ""}`.localeCompare(`${a.date} ${a.time ?? ""}`))
  for (const n of notes) add("Notes", `${n.date}${n.time ? ` ${n.time}` : ""}`, n.text, 600)

  // Resources: name, caption, what it is for, and any text read out of the file.
  used.add("resources")
  for (const r of item.resources ?? []) {
    const bits = [r.caption, r.useNote, r.url, r.extractedText ? `text: ${clip(r.extractedText, 800)}` : ""].filter(Boolean)
    add("Resources", r.name, bits.length ? `${r.name} — ${bits.join(" · ")}` : r.name, 1000)
  }
  used.add("watchedFolders")
  for (const w of item.watchedFolders ?? []) add("Resources", "Watched folder", `${w.path} — file changes there since ${day(w.since)} count as sittings on this item`)

  // Links, both ways
  used.add("links")
  for (const link of item.links ?? []) {
    const other = byId.get(link.targetId)
    if (!other) continue
    add("Links", itemTitle(other), `this item ${relationLabel(link.relation)} "${itemTitle(other)}"${link.stance ? ` (${link.stance})` : ""}${src.unconfirmedLinkIds?.includes(link.targetId) ? ` [${UNCONFIRMED_LABEL}]` : ""}`)
  }
  for (const other of src.tasks) {
    if (other.id === item.id) continue
    for (const link of other.links ?? []) {
      if (link.targetId !== item.id) continue
      add("Links", itemTitle(other), `this item ${inverseRelationLabel(link.relation)} "${itemTitle(other)}"`)
    }
  }

  // History, newest first
  for (const line of src.history) add("History", "History", line, 300)

  // Times you saw this person, one line each, oldest first. The rest of the profile stays one field.
  used.add("personProfile")
  const profile = item.personProfile
  if (profile) {
    const { interactions, ...rest } = profile
    if (!empty(rest)) add("Other", "person profile", plain(rest), 600)
    const seen = [...(interactions ?? [])].filter((row) => row.saw).sort((a, b) => (a.date || "").localeCompare(b.date || ""))
    for (const row of seen) add("Seen", row.date || "no day", row.text?.trim() || "Saw them")
    for (const row of interactions ?? []) {
      if (row.saw) continue
      const text = row.text?.trim()
      if (text) add("Other", row.date ? `interaction ${row.date}` : "interaction", text)
    }
  }

  // Other: every field not read above, so nothing on the record is hidden.
  for (const [key, v] of Object.entries(rec)) {
    if (used.has(key) || empty(v)) continue
    if (Array.isArray(v) && v.length > 1 && v.every((x) => x && typeof x === "object")) {
      v.slice(0, 30).forEach((x, i) => add("Other", `${words(key)} ${i + 1}`, plain(x, 1)))
    } else add("Other", words(key), plain(v), 600)
  }
  return out
}

// ---------------------------------------------------------------- the sheet

const STOP = new Set("a an and are as at be by can did do does for from has have how i in is it its me my of on or so tell that the this to was what when where which who why with you about item".split(" "))

/** The words that count in a question or a fact. */
export const factWords = (s: string) =>
  (s.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => w.length > 1 && !STOP.has(w)).map((w) => w.replace(/s$/, ""))

/** Words in a question that point at a section. */
const HINTS: [RegExp, FactSection[]][] = [
  [/(step|subtask|checklist|break.?down|\bnext|\bleft|remaining|todo|to do|progress|\bdone|finish|\bopen\b|incomplete)/i, ["Steps"]],
  [/(stop|stuck|slow|taking|so long|block|hold|holding|procrastinat|putting.*off|why (haven|isn|am|is)|behind|delay|overdue|avoid)/i, ["Holdup", "Steps", "Needs"]],
  [/\b(depend|block|wait|need|parent|child|part of|goal|objective|pen)/i, ["Needs"]],
  [/\b(time|hour|minute|spent|worked|work on|session|sitting|log|took|long|estimate|duration)/i, ["Time"]],
  [/\b(when|schedul|due|deadline|date|day|week|month|remind|repeat|priorit|urgen|important|push|star|plan|why|matter)/i, ["Plan", "Item"]],
  [/\b(note|said|wrote|thought)/i, ["Notes"]],
  [/\b(hung out|hang(?:ing)? out|hangouts?|seen each other|saw each other|met up)\b/i, ["Seen", "Notes"]],
  [/\b(change|history|edit|lately|recent)/i, ["History"]],
  [/\b(connect|link|related|graph)/i, ["Links"]],
  [/\b(file|resource|pdf|image|attach|url)/i, ["Resources"]],
  [/\b(attribute|field|property|value)/i, ["Attributes", "Other"]],
  [/\b(list|tag)/i, ["Lists", "Tags"]],
  [/\b(texts?|texted|texting|messages?|messaged|imessages?|sms)\b/i, ["Texts"]],
]

/** How much a section is worth when the question names none. */
const BASE: Record<FactSection, number> = {
  Item: 9,
  Steps: 8,
  Plan: 7,
  Lists: 7,
  Needs: 6,
  Holdup: 6,
  Attributes: 6,
  Notes: 6,
  Seen: 7,
  Body: 5,
  Links: 5,
  Time: 4,
  Tags: 4,
  Resources: 3,
  Other: 2,
  History: 1,
  When: 900,
  Places: 800,
  Texts: 8,
}

export function factLine(f: ItemFact): string {
  return `[${f.id}] ${SECTION_WORD[f.section]} · ${f.label}: ${f.text}`
}

/**
 * The facts as prompt lines, cut to `maxChars`. The item itself always stays.
 * The rest is kept by how well it fits the question (`said`), then by section:
 * steps and plan before history. Lines stay in tab order. When some are left
 * out, a last line says how many, so the model does not call them missing.
 */
export function factSheet(facts: readonly ItemFact[], maxChars = 8000, said = ""): string {
  const q = new Set(factWords(said))
  const hinted = new Set(HINTS.filter(([re]) => re.test(said)).flatMap(([, s]) => s))
  const score = (f: ItemFact) => {
    const overlap = factWords(`${f.label} ${f.text}`).filter((w) => q.has(w)).length
    return (f.section === "Item" ? 1000 : 0) + (hinted.has(f.section) ? 100 : 0) + Math.min(overlap, 5) * 12 + BASE[f.section] - (f.text === "(empty)" ? 6 : 0)
  }
  const order = facts.map((f, i) => ({ f, i, s: score(f), len: factLine(f).length + 1 })).sort((a, b) => b.s - a.s || a.i - b.i)
  const reserve = 160
  let used = 0
  const keep = new Set<number>()
  for (const o of order) {
    if (used + o.len > maxChars - reserve && keep.size > 0) continue
    keep.add(o.i)
    used += o.len
  }
  const lines = facts.filter((_, i) => keep.has(i)).map(factLine)
  const left = facts.filter((_, i) => !keep.has(i))
  if (left.length) {
    const by = new Map<FactSection, number>()
    for (const f of left) by.set(f.section, (by.get(f.section) ?? 0) + 1)
    lines.push(`(${left.length} more facts left out for space: ${[...by].map(([s, n]) => `${n} ${SECTION_WORD[s].toLowerCase()}`).join(", ")}. Ask about them by name to see them.)`)
  }
  const sheet = lines.join("\n")
  return sheet.length > maxChars ? sheet.slice(0, maxChars) : sheet
}
