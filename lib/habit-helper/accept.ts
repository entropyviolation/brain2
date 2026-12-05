/**
 * lib/habit-helper/accept.ts — Read the habits into a context, and write approved proposals
 *
 * `buildContext` reads daily habits from `useHabitsStore` (not paused today, 60 days of cells) and the
 * Tracking tag names that fill them. `briefOf` is the pure part, so tests and the lab build the same thing.
 * `applyProposals` is the only writer: a cell through `updateCompletion`, a shorthand through `updateTask`.
 * Nothing calls it until the person approves a row or presses Accept all. `applyPurge` is the one other writer:
 * a bulk delete, called only after a typed yes to "are you sure?" (`purge.ts`).
 */
"use client"

import { formatLocalDateKey, parseLocalDate } from "@/lib/date-utils"
import { defaultTriggersForHabit } from "@/lib/ingest/text-triggers"
import { keywordPhrases } from "@/lib/habit-keyword-source"
import { activeTrackingLink } from "@/lib/habit-tracking"
import { isHabitGoalMet, isGoalType, normalizeTaskType } from "@/lib/habit-utils"
import { getDefaultHabits, useHabitsStore } from "@/lib/habits-store"
import { PEN_PALETTE, useTimeTrackingStore } from "@/lib/time-tracking-store"
import { activityForHabit } from "@/lib/habit-logged-span"
import { TaskType, type TaskCompletion, type WeeklyData, type WeeklyTask } from "@/lib/types"
import { getPersistedDoc } from "@/lib/doc-persist"
import { DOC_WORDS_MODULE_ID } from "@/lib/habit-contributions"
import { connectFeed, habitMeasure } from "@/lib/habit-feeds"
import { withPanel } from "@/lib/habit-detail-view"
import { seedDocWords } from "@/lib/habit-word-feed-apply"
import { itemTitle } from "@/lib/item-utils"
import { NOTE_TYPE_ID } from "@/lib/note-types"
import { useTaskStore } from "@/lib/task-store"
import { incrementalDataForTask, incrementalGoalOn } from "@/lib/incremental-habits"
import { taskRepository } from "@/lib/data/task-repository"
import { applyModuleOutput } from "@/lib/module-output-apply"
import { makeHabitTriggerId } from "@/lib/ingest/text-triggers"
import { makePipeline, pipelinesFromSources } from "@/lib/habit-completion-pipeline"
import { BOOK_ATTR, BOOK_TYPE_ID } from "@/lib/book-types"
import type { ItemNoteEntry, ItemRecord } from "@/lib/types"
import type { PurgeData } from "./purge"
import { learnAlias } from "./subject"
import type { BookBrief, CellBrief, HabitBrief, BimbyContext, Proposal } from "./types"
import { unitOf } from "./words"

export const HABITS_BIMBY_SURFACE = "habit-helper"

/** A habit's unit as `[unit, per]`: its own unit field first, else the unit after a number in its name. */
export function unitOfHabit(task: Pick<WeeklyTask, "unit" | "name">): { unit?: string; per?: number } {
  const own = task.unit?.trim() ? unitOf(task.unit.trim().split(/\s+/)[0]!) : null
  const named = /\d+(?:\.\d+)?\s*([a-z]+)/i.exec(task.name)
  const u = own ?? (named ? unitOf(named[1]!) : null)
  if (!u) return {}
  return { unit: u[0], ...(u[1] !== 1 ? { per: u[1] } : {}) }
}

export function cellBrief(task: WeeklyTask, c: TaskCompletion): CellBrief {
  const notes = (c.changes ?? []).map((x) => x.note).filter((x): x is string => !!x?.trim())
  return {
    met: isHabitGoalMet(task, c),
    ...(c.completed !== undefined ? { completed: c.completed } : {}),
    ...(c.value !== undefined ? { value: c.value } : {}),
    ...(c.text ? { text: c.text } : {}),
    ...(c.missedOpportunity ? { missed: true } : {}),
    ...(c.missReason ? { reason: c.missReason } : {}),
    ...(notes.length ? { notes } : {}),
    ...(c.updatedAt ? { at: c.updatedAt } : {}),
  }
}

/** One daily habit as the BIMBY sees it. `tagName` turns a Tracking tag id into its name. */
export function briefOf(task: WeeklyTask, data: WeeklyData, tagName: (id: string) => string | undefined, since?: string, now = new Date()): HabitBrief {
  const type = normalizeTaskType(task.type)
  const days: Record<string, CellBrief> = {}
  for (const [day, row] of Object.entries(data)) {
    if (since && day < since) continue
    const c = row[task.id]
    if (c) days[day] = cellBrief(task, c)
  }
  // A climbing habit ("Read at least 5 pages per day (+1/week)") has no fixed `goal`: its target is read per day.
  const goals: Record<string, number> = {}
  if (incrementalDataForTask(task)) {
    const from = since ? parseLocalDate(since) : new Date(now.getFullYear(), now.getMonth(), now.getDate() - 60)
    for (let d = from ? new Date(from) : new Date(now); d <= now; d.setDate(d.getDate() + 1)) {
      const g = incrementalGoalOn(task, data, d)
      if (g > 0) goals[formatLocalDateKey(d)] = g
    }
  }
  const link = activeTrackingLink(task)
  const tagWords = (link?.tagIds ?? []).map(tagName).filter((x): x is string => !!x)
  const keywords = [...new Set(defaultTriggersForHabit({ name: task.name, textTriggers: task.textTriggers }).map((t) => t.keyword.trim()).filter(Boolean))]
  const keywordUse = task.completionSources?.includes("keywords")
    ? task.completionPipelines?.find((row) => row.kind === "keywords")?.keyword?.use
    : undefined
  return {
    id: task.id,
    name: task.name,
    ...(task.shorthandName?.trim() ? { shorthand: task.shorthandName.trim() } : {}),
    kind: type === TaskType.BOOLEAN ? "yesno" : type === TaskType.TEXT ? "text" : isGoalType(type) || type === TaskType.INCREMENTAL ? "goal" : "yesno",
    ...(task.goal ? { goal: task.goal } : {}),
    ...(Object.keys(goals).length ? { goals } : {}),
    ...unitOfHabit(task),
    words: [...new Set([...keywordPhrases(task), ...tagWords])],
    ...(keywords.length ? { keywords } : {}),
    ...(keywordUse ? { keywordUse } : {}),
    ...(task.createdAt ? { since: task.createdAt.slice(0, 10) } : {}),
    ...(task.pauses?.length ? { pauses: task.pauses } : {}),
    days,
  }
}

export function buildContext(now = new Date(), lookback = 60): BimbyContext {
  const { tasks, weeklyData } = useHabitsStore.getState()
  const tags = useTimeTrackingStore.getState().tags ?? []
  const tagName = (id: string) => tags.find((t) => t.id === id)?.name
  const since = formatLocalDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - lookback))
  const habits = tasks.filter((t) => (t.frequency || "daily") === "daily").map((t) => briefOf(t, weeklyData, tagName, since, now))
  return { now, habits, books: bookBriefs() }
}

/** Book items, for the reading lens. */
export function bookBriefs(): BookBrief[] {
  try {
    return taskRepository
      .getAll()
      .filter((t) => t.type === BOOK_TYPE_ID)
      .map((b) => {
        const author = (b.attributes as Record<string, unknown> | undefined)?.[BOOK_ATTR.author]
        return { id: b.id, title: itemTitle(b as never), ...(typeof author === "string" && author ? { author } : {}) }
      })
  } catch {
    return []
  }
}

export interface ApplyResult {
  wrote: string[]
  message: string
  /** Proposal id → the Book item a reading row logged on (found or made), so the row can open it. */
  books?: Record<string, string>
}

export interface ApplyOptions {
  /** The cell's change note for a row ("Accepted from BIM chat, in your own words: …"). */
  noteOf?: (p: Proposal) => string | undefined
  /** Stable per line, so the same row never logs pages on a Book twice. */
  lineId?: string
}

/** Write approved proposals. Each one is a store call the person could have made by hand. */
export function applyProposals(list: Proposal[], opts: ApplyOptions = {}): ApplyResult {
  const store = useHabitsStore.getState()
  const wrote: string[] = []
  const books: Record<string, string> = {}
  for (const p of list) {
    if (p.kind === "shorthand") {
      const task = store.tasks.find((t) => t.id === p.habitId)
      const name = p.shorthand?.trim()
      if (!task || !name) continue
      // TODO(A): pass `source: "llm-suggestion"` once session A's store takes a source.
      store.updateTask({ ...task, shorthandName: name })
      wrote.push(p.id)
      continue
    }
    if (p.kind === "keyword" && p.keyword) {
      const task = store.tasks.find((t) => t.id === p.habitId)
      const phrase = p.keyword.keyword.trim()
      if (!task || !phrase) continue
      // Seed the name presets first, so adding a stored phrase does not silently drop "read" or "exercise".
      const triggers = task.textTriggers?.length ? [...task.textTriggers] : defaultTriggersForHabit({ name: task.name, textTriggers: task.textTriggers })
      if (!triggers.some((t) => t.keyword.trim().toLowerCase() === phrase.toLowerCase())) {
        triggers.push({
          id: makeHabitTriggerId(),
          keyword: phrase,
          mode: p.keyword.mode,
          ...(p.keyword.unitWords?.length ? { unitWords: p.keyword.unitWords } : {}),
          ...(p.keyword.connector ? { connector: p.keyword.connector } : {}),
        })
      }
      const rows = task.completionPipelines?.length ? task.completionPipelines : pipelinesFromSources(task.completionSources ?? [])
      const use = p.keyword.use
      // One BIM Keywords row holds every phrase, so an existing row keeps its own use.
      const completionPipelines = rows.some((row) => row.kind === "keywords")
        ? rows.map((row) => (row.kind === "keywords" ? { ...row, keyword: row.keyword ?? { use } } : row))
        : [...rows, { ...makePipeline("keywords"), keyword: { use } }]
      const completionSources = [...new Set([...(task.completionSources ?? []), "keywords" as const])]
      store.updateTask({ ...task, textTriggers: triggers, completionPipelines, completionSources })
      wrote.push(p.id)
      continue
    }
    if (p.kind === "rule" && p.rule) {
      const task = store.tasks.find((t) => t.id === p.habitId)
      if (!task) continue
      const rest = (task.wordFeeds ?? []).filter((f) => f.docTitle.trim().toLowerCase() !== p.rule!.docTitle.trim().toLowerCase())
      const measure = habitMeasure(task) ?? "pages"
      store.updateTask({
        ...task,
        wordFeeds: [...rest, { ...p.rule }],
        moduleFeeds: connectFeed(task, DOC_WORDS_MODULE_ID, measure),
        // A writing habit's double-click view: the number by source (documents vs by hand) and a form for hand-written pages with scans.
        detailView: writingView(task, measure),
      })
      void seedFromDoc(p.rule.docTitle)
      wrote.push(p.id)
      continue
    }
    const date = p.day ? parseLocalDate(p.day) : null
    if (!date || !p.write) continue
    // The cell's change log says where it came from, with the person's own words.
    store.updateCompletion(p.habitId, date, p.write, "llm-suggestion", opts.noteOf?.(p))
    if (p.span && p.day) paintSpan(p.habitId, p.day, p.span)
    if (p.book && p.day) {
      const bookId = logOnBook(p, opts.lineId ?? "line", opts.noteOf?.(p))
      if (bookId) books[p.id] = bookId
    }
    wrote.push(p.id)
  }
  return {
    wrote,
    message: wrote.length ? `Saved ${wrote.length} ${wrote.length === 1 ? "change" : "changes"}.` : "Nothing saved.",
    ...(Object.keys(books).length ? { books } : {}),
  }
}

/**
 * Log a reading row's pages on its Book through the module-output door (`lib/module-output-apply.ts`): the day's
 * "read N pages of …" row, the Book's pages read and status. `habitIds: []` because the habit cell was just
 * written. No clock was said, so the time is noon, marked unknown. The page left off on, a note and liked or not
 * go on the Book too. The title words are learned as an alias for the Book.
 */
function logOnBook(p: Proposal, lineId: string, said?: string): string | undefined {
  const b = p.book!
  const day = p.day!
  const r = applyModuleOutput(
    {
      id: `habits-bimby:${lineId}:${p.id}`,
      moduleId: "habits-bimby",
      measure: "pages",
      amount: b.pages,
      at: new Date(`${day}T12:00:00`).toISOString(),
      origin: "hand",
      timeUnknown: b.timeUnknown,
      ...(said ? { note: said } : {}),
      subject: { type: BOOK_TYPE_ID, title: b.title, ...(b.itemId ? { itemId: b.itemId } : {}) },
    },
    { habitIds: [] },
  )
  if (!r.ok || !r.subject) return undefined
  learnAlias(b.raw, r.subject.itemId)
  if (!r.counted) return r.subject.itemId
  const book = taskRepository.getById(r.subject.itemId)
  if (!book) return r.subject.itemId
  const attrs = (book.attributes ?? {}) as Record<string, unknown>
  const lines = [
    b.startPage !== undefined ? `Started on page ${b.startPage}.` : "",
    b.endPage !== undefined ? `Left off on page ${b.endPage}.` : "",
    b.enjoyment ? (b.enjoyment === "liked" ? "Liked it." : "Did not like it.") : "",
    b.note ?? "",
  ].filter(Boolean)
  const log = ((book as { noteLog?: ItemNoteEntry[] }).noteLog ?? []).slice()
  if (lines.length) log.push({ id: `note-${lineId}-${p.id}`, date: day, text: `${lines.join(" ")}${said ? `\n${said}` : ""}` })
  taskRepository.update({
    ...book,
    attributes: { ...attrs, ...(b.endPage !== undefined ? { [BOOK_ATTR.lastPage]: b.endPage } : {}) },
    ...(lines.length ? { noteLog: log } : {}),
  } as ItemRecord)
  return book.id
}

/**
 * Paint a session the BIM log and the person's answer placed, on the activity the habit already tracks, so
 * the Activity grid and the habit agree. A guessed end is painted as estimated. The same session paints once.
 */
function paintSpan(habitId: string, day: string, span: NonNullable<Proposal["span"]>): void {
  const task = useHabitsStore.getState().tasks.find((t) => t.id === habitId)
  const tracking = useTimeTrackingStore.getState()
  if (!task || span.endMin <= span.startMin) return
  const activity = activityForHabit(task, tracking.scopes, tracking.tags)
  const stamp = `kw:helper:${habitId}:${day}:${span.startMin}-${span.endMin}`
  if (tracking.entries.some((e) => e.generatedBy?.id === stamp)) return
  const scope = tracking.scopes.find((s) => s.id === activity.scopeId) ?? tracking.scopes[0]
  if (!scope) return
  const penId =
    scope.pens.find((x) => x.id === activity.penId)?.id ??
    scope.pens.find((x) => x.name.trim().toLowerCase() === activity.penName.trim().toLowerCase())?.id ??
    tracking.addPen(scope.id, { name: activity.penName, color: PEN_PALETTE[scope.pens.length % PEN_PALETTE.length] ?? PEN_PALETTE[0], tags: activity.tagIds })
  if (!penId) return
  const before = new Set(useTimeTrackingStore.getState().entries.map((e) => e.id))
  tracking.paintMinutes(day, scope.id, span.startMin, span.endMin, penId, undefined, stamp, span.estimated ? "estimated" : undefined, {
    title: activity.title,
    notes: span.notes,
    tagIds: activity.tagIds.length ? activity.tagIds : undefined,
    ...(span.estimated ? { clockCertainty: "estimated" as const } : {}),
  })
  for (const e of useTimeTrackingStore.getState().entries.filter((x) => x.penId === penId && (!before.has(x.id) || x.spanId === stamp))) {
    useTimeTrackingStore.getState().updateEntry(e.id, {
      generatedBy: { kind: "text", id: stamp },
      title: activity.title,
      notes: span.notes,
      ...(activity.tagIds.length ? { tagIds: activity.tagIds } : {}),
      ...(span.estimated ? { precision: "estimated" as const, clockCertainty: "estimated" as const } : {}),
    })
  }
}

/** Start counting the named document from its words right now, so what is already written does not count. */
async function seedFromDoc(title: string): Promise<void> {
  const want = title.trim().toLowerCase()
  const doc = useTaskStore.getState().tasks.find((t) => t.type === NOTE_TYPE_ID && itemTitle(t as never).trim().toLowerCase() === want)
  if (!doc) return
  const rec = await getPersistedDoc(doc.id).catch(() => null)
  seedDocWords(doc.id, rec?.body ?? doc.body ?? "")
}

/** A writing habit's double-click view: sources, the number by origin (documents vs by hand), and the by-hand form with scans. */
function writingView(task: WeeklyTask, measure: string) {
  const base = { ...task, detailView: task.detailView ?? { panels: [{ kind: "sources" as const }] } }
  const withBreakdown = withPanel(base, { kind: "breakdown", measure })
  return withPanel({ ...base, detailView: withBreakdown }, { kind: "entry", measure, attach: true, verb: "wrote", label: "By hand" })
}

/** Every habit (all frequencies) and every bucket of cells, for "delete all … habits". */
export function purgeData(): PurgeData {
  const s = useHabitsStore.getState()
  return {
    tasks: s.tasks,
    buckets: [s.weeklyData, s.weeklyHabitData, s.monthlyHabitData, s.quarterlyHabitData].filter(Boolean),
    builtInIds: new Set(getDefaultHabits().map((t) => t.id)),
  }
}

/**
 * Delete the habits a confirmed purge named, with every cell they hold, in one store write. Only ids that still
 * exist go. Returns the names deleted.
 */
export function applyPurge(ids: string[]): string[] {
  const store = useHabitsStore.getState()
  const want = new Set(ids)
  const gone = store.tasks.filter((t) => want.has(t.id))
  if (gone.length) store.deleteTasks(gone.map((t) => t.id))
  return gone.map((t) => t.name)
}
