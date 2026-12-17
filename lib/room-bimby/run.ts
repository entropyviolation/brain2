/**
 * lib/room-bimby/run.ts — BIM chat's door to the Room BIMBY
 *
 * Rooms live in Tidy (the house-cleaning module). Its areas are rooms, its chores are Items on
 * Lists → Whole house → <Room>, and its stuck list holds ways to get going. This BIMBY writes there, so a
 * checklist said in chat is the same checklist Tidy times, Lists shows and search finds.
 *
 * `tryRoom` takes, in code, with LLM on or off:
 * - a checklist ("to do to clean kitchen: put clean dishes away, …"): each chore joins the room (a new room is
 *   made), one already open there is kept, not twinned; ideas join the stuck list; the room gets one To Do today
 *   ("Clean the kitchen"), reusing an open one, and a To Do that holds the whole list in its title is renamed to
 *   that. One undo step.
 * - an ask: one room ("what's left in the kitchen"), all rooms ("cleaning lists"), or a search across rooms and
 *   To Dos ("which rooms need sweeping", "find trash").
 * - a tick: "kitchen done 1, 3" (numbers from the room's list), "cleared the wooden table", "check off take out
 *   trash". When a room has no chores left for today, its To Do is checked off too.
 */
"use client"

import { createScheduledTodoTask } from "@/components/Home/ToDo/todo-utils"
import { attachLatestUndoHooks, runAsAction } from "@/lib/action-history"
import { taskScheduledOnDay, toLocalCalendarDate } from "@/lib/date-utils"
import { addTask, allAreas, completeTask, normalizeStuck, tidyUid, type HouseArea, type HouseCleaningState, type HouseTask, type Importance } from "@/lib/house-cleaning"
import { moduleImportTidyItemId, persistHouseCleaningItems, resolveHouseCleaning } from "@/lib/house-cleaning-items"
import { finishTodo } from "@/lib/ingest/apply-todos"
import { itemTitle } from "@/lib/item-utils"
import { useModulesStore, type ModuleInstance } from "@/lib/modules-store"
import { useTaskStore } from "@/lib/task-store"
import type { ItemNoteEntry, Task } from "@/lib/types"
import { coverage, matchArea, readRoomAsk, readRoomList, readRoomTick, roomKey, stemWords, titleCase, type RoomAsk, type RoomChore, type RoomList, type RoomTick } from "./parse"

/** G1: every write this BIMBY makes names it. */
const SOURCE = { surface: "bim", name: "Room BIMBY" } as const

export interface RoomReply {
  text: string
  route: string
  kind: "todo-today" | "tell"
  /** The undo label when something was written, for BIM chat's `undo`. */
  undoLabel?: string
}

/** Tag on a chore BIM filed as not for today. */
export const LATER_TAG = "later"
/** Attribute on a room's To Do: the Tidy area it stands for (the key Tidy's own Items use). */
export const ROOM_AREA_ATTR = "tidyArea"

// ---------------------------------------------------------------- Tidy

export function findTidy(modules: readonly ModuleInstance[] = useModulesStore.getState().modules): ModuleInstance | undefined {
  return modules.find((m) => m.templateId === "house-cleaning" && m.kind !== "widget") ?? modules.find((m) => m.templateId === "house-cleaning")
}

function loadHouse(mod: ModuleInstance): HouseCleaningState {
  const { tasks, lists } = useTaskStore.getState()
  return resolveHouseCleaning(mod, tasks, lists)
}

/** Items first (the record), then the config shim, the way Tidy itself saves. Undo puts the config back too. */
function saveHouse(mod: ModuleInstance, before: HouseCleaningState, next: HouseCleaningState): void {
  persistHouseCleaningItems(mod, next)
  const put = (house: HouseCleaningState) => useModulesStore.getState().updateModule(mod.id, { config: { ...mod.config, houseCleaning: house } })
  put(next)
  attachLatestUndoHooks({ onUndo: () => put(before), onRedo: () => put(next) })
}

const isOpen = (t: HouseTask) => !t.done
const sameChore = (a: string, b: string) => coverage(a, b) === 1 && coverage(b, a) === 1

/** A room's chores still open, in the order they were said. Leaves of a chore tree only. */
export function openChores(house: HouseCleaningState, areaId: string): HouseTask[] {
  const parents = new Set(house.tasks.map((t) => t.parentId).filter(Boolean))
  return house.tasks.filter((t) => t.areaId === areaId && isOpen(t) && !parents.has(t.id))
}

function itemOf(mod: ModuleInstance, chore: HouseTask): Task | undefined {
  const id = moduleImportTidyItemId(mod.id, chore.id)
  return useTaskStore.getState().tasks.find((t) => t.id === id)
}

function isLater(mod: ModuleInstance, chore: HouseTask): boolean {
  return chore.importance === "optional" && !!itemOf(mod, chore)?.tags?.includes(LATER_TAG)
}

function pad(n: number): string {
  return String(n).padStart(2, "0")
}

function dayIso(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function noteEntry(text: string, now: Date): ItemNoteEntry {
  return { id: `room_${now.getTime().toString(36)}_${Math.random().toString(36).slice(2, 6)}`, date: dayIso(now), time: `${pad(now.getHours())}:${pad(now.getMinutes())}`, text }
}

// ---------------------------------------------------------------- the room's To Do

function roomTodoTitle(area: HouseArea): string {
  return `Clean the ${area.name.toLowerCase()}`
}

/** The open To Do that stands for this room: tagged with it, named for it, or holding its whole list in its title. */
export function findRoomTodo(area: HouseArea, tasks: readonly Task[] = useTaskStore.getState().tasks): Task | undefined {
  const open = tasks.filter((t) => !t.completed && t.type === "task" && !t.id.startsWith("mli-"))
  const tagged = open.find((t) => t.attributes?.[ROOM_AREA_ATTR] === area.id)
  if (tagged) return tagged
  const key = area.id
  return open.find((t) => {
    const title = itemTitle(t)
    const list = readRoomList(title)
    if (list && roomKey(list.room) === roomKey(area.name)) return true
    const said = /^(?:to\s+)?(?:deep\s+)?(?:clean|tidy)\s+(?:up\s+)?(?:the\s+|my\s+)?(.+?)$/i.exec(title.trim())
    return !!said && (roomKey(said[1]!) === key || roomKey(said[1]!) === roomKey(area.name))
  })
}

function ensureRoomTodo(area: HouseArea, count: number, now: Date): { task: Task; made: boolean; renamed: boolean } {
  const store = useTaskStore.getState()
  const old = findRoomTodo(area)
  const notes = `Checklist: Tidy → ${area.name} (Lists → Whole house → ${area.name}).`
  if (old) {
    const renamed = !!readRoomList(itemTitle(old))
    const next: Task = {
      ...old,
      ...(renamed ? { title: roomTodoTitle(area), description: roomTodoTitle(area) } : {}),
      attributes: { ...(old.attributes ?? {}), [ROOM_AREA_ATTR]: area.id },
      notes: old.notes?.includes(notes) ? old.notes : [old.notes?.trim(), notes].filter(Boolean).join("\n"),
      noteLog: [...(old.noteLog ?? []), noteEntry(`${count} chore${count === 1 ? "" : "s"} said for the ${area.name.toLowerCase()} in BIM chat.`, now)],
      ...(taskScheduledOnDay(old, now) && !old.hiddenFromTodo ? {} : { scheduledDate: toLocalCalendarDate(now), hiddenFromTodo: false }),
    }
    store.updateTask(next, undefined, { attribution: SOURCE })
    return { task: next, made: false, renamed }
  }
  const made = createScheduledTodoTask({ description: roomTodoTitle(area), period: "day", date: now })
  const task: Task = { ...made, title: roomTodoTitle(area), notes, attributes: { [ROOM_AREA_ATTR]: area.id }, tags: ["room", area.id] }
  store.addTask(task, SOURCE)
  return { task, made: true, renamed: false }
}

// ---------------------------------------------------------------- filing a checklist

function importanceOf(c: RoomChore): Importance {
  if (c.urgent) return "crucial"
  if (c.later) return "optional"
  return "important"
}

function choreLine(i: number, title: string, marks: { urgent?: boolean; later?: boolean; note?: string }): string {
  const tags = [marks.urgent ? "asap" : "", marks.later ? "later" : ""].filter(Boolean)
  return `${i}. ${title}${tags.length ? ` · ${tags.join(" · ")}` : ""}${marks.note ? ` — ${marks.note.toLowerCase()}` : ""}`
}

/** The last room list BIM showed, for "done 1, 3". In memory only. */
let shown: { areaId: string; ids: string[] } | null = null

export function resetRoomForTests(): void {
  shown = null
}

export function fileRoomList(list: RoomList, now: Date, mod: ModuleInstance): RoomReply {
  const label = `BIM: ${titleCase(list.room)} checklist`
  const before = loadHouse(mod)
  let house = before
  let area = matchArea(list.room, allAreas(house))
  let newRoom = false
  const added: Array<{ chore: HouseTask; said: RoomChore }> = []
  const kept: Array<{ chore: HouseTask; said: RoomChore }> = []
  const ideasAdded: string[] = []
  const todo = runAsAction(label, () => {
    if (!area) {
      const key = roomKey(list.room)
      area = { id: house.areas.some((a) => a.id === key) || !key ? tidyUid() : key, name: titleCase(list.room) }
      house = { ...house, areas: [...house.areas, area] }
      newRoom = true
    }
    for (const said of list.chores) {
      const open = openChores(house, area.id)
      const twin = open.find((c) => sameChore(c.title, said.title))
      if (twin) {
        if (said.urgent && twin.importance !== "crucial") house = { ...house, tasks: house.tasks.map((t) => (t.id === twin.id ? { ...t, importance: "crucial" } : t)) }
        kept.push({ chore: twin, said })
        continue
      }
      const made = addTask(house, { areaId: area.id, title: said.title, importance: importanceOf(said) })
      house = made.state
      added.push({ chore: made.task, said })
    }
    for (const idea of list.ideas) {
      if (house.stuckTasks.some((s) => sameChore(s.title, idea.title))) continue
      const st = normalizeStuck({
        id: tidyUid(),
        title: idea.title,
        kind: idea.kind,
        ...(idea.kind === "timed" ? { timeMode: "fixed", fixedMin: idea.n ?? 5 } : idea.n ? { nMode: "fixed", nFixed: idea.n } : { nMode: "none" }),
        createdAt: now.getTime(),
      })
      house = { ...house, stuckTasks: [...house.stuckTasks, st] }
      ideasAdded.push(idea.n ? `${idea.title.replace("{n}", String(idea.n))}` : idea.title)
    }
    saveHouse(mod, before, house)
    // Notes and the "later" mark ride on each chore's Item; Tidy's re-sync keeps both.
    const store = useTaskStore.getState()
    for (const { chore, said } of [...added, ...kept]) {
      const item = itemOf(mod, chore)
      if (!item) continue
      const tags = said.later && !item.tags?.includes(LATER_TAG) ? [...(item.tags ?? []), LATER_TAG] : item.tags
      const notes = said.note && !item.notes?.includes(said.note) ? [item.notes?.trim(), said.note].filter(Boolean).join("\n") : item.notes
      if (tags !== item.tags || notes !== item.notes) store.updateTask({ ...item, tags, notes, attributes: { ...(item.attributes ?? {}), roomSaid: dayIso(now) } }, undefined, { attribution: SOURCE })
    }
    return ensureRoomTodo(area, list.chores.length, now)
  })
  const room = area!
  const open = openChores(house, room.id)
  shown = { areaId: room.id, ids: open.map((c) => c.id) }
  const marks = new Map([...added, ...kept].map(({ chore, said }) => [chore.id, said]))
  const lines = open.map((c, i) => choreLine(i + 1, c.title, { urgent: c.importance === "crucial", later: marks.get(c.id)?.later ?? isLater(mod, c), note: marks.get(c.id)?.note }))
  const head =
    `${room.name}${newRoom ? " (a new room)" : ""}: ${added.length} chore${added.length === 1 ? "" : "s"} added in Tidy` +
    (kept.length ? `, ${kept.length} already there (${kept.map((k) => k.chore.title).join(", ")})` : "") +
    `. ${open.length} open now, in Lists → Whole house → ${room.name}.`
  const todoLine = todo.made
    ? `On To Do today as “${itemTitle(todo.task)}”; it checks off when the room is done.`
    : todo.renamed
      ? `Your earlier one-line To Do is now “${itemTitle(todo.task)}”, with the chores here instead of in its title.`
      : `Kept your To Do “${itemTitle(todo.task)}” for it.`
  const later = added.filter((a) => a.said.later).map((a) => a.chore.title)
  const parts = [
    head,
    lines.join("\n"),
    todoLine,
    later.length ? `Not for today: ${later.join(", ")}. Marked later; it does not hold the room open.` : "",
    ideasAdded.length ? `On Tidy's stuck list, for when it's hard to start: ${ideasAdded.join("; ")}.` : "",
    `Say “${room.name.toLowerCase()} done 1, 3”, “cleared the …”, or “what's left in the ${room.name.toLowerCase()}”.`,
  ]
  return { text: parts.filter(Boolean).join("\n\n"), route: `ROOM · ${room.name.toLowerCase()} · tidy · code`, kind: "todo-today", undoLabel: label }
}

// ---------------------------------------------------------------- asks

function doneToday(house: HouseCleaningState, areaId: string | null, now: Date): HouseTask[] {
  const today = dayIso(now)
  return house.tasks.filter((t) => t.done && (!areaId || t.areaId === areaId) && t.completedAt && dayIso(new Date(t.completedAt)) === today)
}

export function answerRoomAsk(ask: RoomAsk, now: Date, mod: ModuleInstance): RoomReply | null {
  const house = loadHouse(mod)
  const areas = allAreas(house)
  if (ask.kind === "room") {
    const area = matchArea(ask.room, areas)
    if (!area) return { text: `There's no ${ask.room} in Tidy yet. Say “to do to clean ${ask.room}: …” to start one.`, route: "ROOM · ask · code", kind: "tell" }
    const open = openChores(house, area.id)
    shown = { areaId: area.id, ids: open.map((c) => c.id) }
    const done = doneToday(house, area.id, now)
    const lines = open.map((c, i) => choreLine(i + 1, c.title, { urgent: c.importance === "crucial", later: isLater(mod, c), note: itemOf(mod, c)?.notes?.split("\n")[0] }))
    const text = open.length
      ? `${area.name}: ${open.length} left${done.length ? `, ${done.length} done today` : ""}.\n${lines.join("\n")}`
      : `${area.name}: nothing left${done.length ? `. ${done.length} done today: ${done.map((d) => d.title).join(", ")}` : ""}.`
    return { text, route: `ROOM · ${area.name.toLowerCase()} · ask · code`, kind: "tell" }
  }
  if (ask.kind === "all") {
    const rows = areas
      .map((a) => ({ a, open: openChores(house, a.id) }))
      .filter((r) => r.open.length)
      .sort((x, y) => y.open.length - x.open.length)
    if (!rows.length) return { text: "Every room in Tidy is clear.", route: "ROOM · all · code", kind: "tell" }
    const total = rows.reduce((n, r) => n + r.open.length, 0)
    const done = doneToday(house, null, now).length
    const text =
      `${total} chores open across ${rows.length} room${rows.length === 1 ? "" : "s"}${done ? `, ${done} done today` : ""}:\n` +
      rows.map((r) => `• ${r.a.name} — ${r.open.length}: ${r.open.slice(0, 3).map((c) => c.title).join(", ")}${r.open.length > 3 ? ", …" : ""}`).join("\n")
    return { text, route: "ROOM · all · code", kind: "tell" }
  }
  return searchRooms(ask.query, house, areas, mod)
}

/** Chores in every room, and open To Dos, whose words hold every word of the query. */
function searchRooms(query: string, house: HouseCleaningState, areas: HouseArea[], mod: ModuleInstance): RoomReply | null {
  const want = stemWords(query)
  if (!want.length) return null
  const hits = (title: string) => {
    const have = new Set(stemWords(title))
    return want.every((w) => have.has(w))
  }
  const byRoom = areas
    .map((a) => ({ a, chores: house.tasks.filter((t) => t.areaId === a.id && isOpen(t) && hits(t.title)) }))
    .filter((r) => r.chores.length)
  const choreItems = new Set(house.tasks.map((t) => moduleImportTidyItemId(mod.id, t.id)))
  const elsewhere = useTaskStore
    .getState()
    .tasks.filter((t) => !t.completed && t.type === "task" && !choreItems.has(t.id) && hits(itemTitle(t)))
    .slice(0, 5)
  // Nothing found: leave the line, so a "which rooms need …" that is not about chores reaches the other lanes.
  if (!byRoom.length && !elsewhere.length) return null
  const lines = byRoom.map((r) => `• ${r.a.name}: ${r.chores.map((c) => c.title).join("; ")}`)
  if (elsewhere.length) lines.push(`• To Do: ${elsewhere.map((t) => itemTitle(t)).join("; ")}`)
  const n = byRoom.length
  return {
    text: `“${query}” is open in ${n} room${n === 1 ? "" : "s"}${elsewhere.length ? " and on To Do" : ""}:\n${lines.join("\n")}`,
    route: "ROOM · search · code",
    kind: "tell",
  }
}

// ---------------------------------------------------------------- ticks

/** The open chores a tick's words name: best match per part, every word of the chore said, or nearly. */
function matchParts(parts: string[], pool: HouseTask[], areaName: (id: string) => string): { hit: HouseTask[]; unclear: string[]; missed: string[] } {
  const hit: HouseTask[] = []
  const unclear: string[] = []
  const missed: string[] = []
  for (const part of parts) {
    const scored = pool
      .filter((c) => !hit.includes(c))
      .map((c) => ({ c, fwd: coverage(part, c.title), back: coverage(c.title, part) }))
      .filter((s) => (s.fwd === 1 || (s.fwd >= 0.75 && stemWords(s.c.title).length >= 4)) && s.back >= 0.5)
      .sort((a, b) => b.fwd + b.back - (a.fwd + a.back))
    if (!scored.length) {
      missed.push(part)
      continue
    }
    const best = scored[0]!
    const tied = scored.filter((s) => s.fwd + s.back === best.fwd + best.back && s.c.areaId !== best.c.areaId)
    if (tied.length) {
      unclear.push(`“${part}” (${[best, ...tied].map((s) => areaName(s.c.areaId)).join(" or ")}?)`)
      continue
    }
    hit.push(best.c)
  }
  return { hit, unclear, missed }
}

export function applyRoomTick(tick: RoomTick, now: Date, mod: ModuleInstance): RoomReply | null {
  const before = loadHouse(mod)
  const areas = allAreas(before)
  const named = tick.room ? matchArea(tick.room, areas) : null
  if (tick.room && !named) return null
  const areaName = (id: string) => areas.find((a) => a.id === id)?.name ?? id
  let chosen: HouseTask[] = []
  let unclear: string[] = []
  let missed: string[] = []
  if (tick.kind === "numbers") {
    const areaId = named?.id ?? shown?.areaId
    if (!areaId) return null
    const ids = shown && shown.areaId === areaId ? shown.ids : openChores(before, areaId).map((c) => c.id)
    for (const n of tick.numbers) {
      const c = before.tasks.find((t) => t.id === ids[n - 1])
      if (c && isOpen(c)) chosen.push(c)
      else missed.push(`#${n}`)
    }
  } else {
    const pool = before.tasks.filter((t) => isOpen(t) && (!named || t.areaId === named.id))
    ;({ hit: chosen, unclear, missed } = matchParts(tick.parts, pool, areaName))
    // A line that names no chore at all is not this BIMBY's ("done with shower", "took another advil").
    if (!chosen.length && !unclear.length) return null
  }
  if (!chosen.length) {
    const why = unclear.length ? `Which room? ${unclear.join("; ")}` : `I couldn't find ${missed.join(", ")} on that room's list.`
    return { text: why, route: "ROOM · tick · code", kind: "tell" }
  }
  const label = `BIM: ticked ${chosen.length} chore${chosen.length === 1 ? "" : "s"}`
  const finished: HouseArea[] = []
  let todoChecked = false
  runAsAction(label, () => {
    let house = before
    for (const c of chosen) house = completeTask(house, c.id, now.getTime())
    saveHouse(mod, before, house)
    for (const areaId of new Set(chosen.map((c) => c.areaId))) {
      const area = areas.find((a) => a.id === areaId)
      if (!area) continue
      if (openChores(house, areaId).some((c) => !isLater(mod, c))) continue
      const todo = findRoomTodo(area)
      if (todo) {
        finishTodo(todo.id, now, false, now)
        todoChecked = true
      }
      finished.push(area)
    }
  })
  const after = loadHouse(mod)
  const rooms = [...new Set(chosen.map((c) => c.areaId))]
  const left = rooms.map((id) => `${areaName(id)}: ${openChores(after, id).length} left`).join(", ")
  const parts = [
    `Checked off ${chosen.map((c) => c.title).join(", ")}. ${left}.`,
    finished.length ? `${finished.map((a) => a.name).join(" and ")} done for today${todoChecked ? ", and its To Do is checked off" : ""}.` : "",
    unclear.length ? `Which room? ${unclear.join("; ")}` : "",
    missed.length ? `Not found: ${missed.join(", ")}.` : "",
  ]
  if (shown && rooms.includes(shown.areaId)) shown = { areaId: shown.areaId, ids: openChores(after, shown.areaId).map((c) => c.id) }
  return { text: parts.filter(Boolean).join(" "), route: "ROOM · tick · tidy · code", kind: "tell", undoLabel: label }
}

// ---------------------------------------------------------------- the lane

/** BIM chat's lane. Null leaves the line for the next lane. */
export function tryRoom(text: string, now: Date, mod: ModuleInstance | undefined = findTidy()): RoomReply | null {
  const list = readRoomList(text)
  if (list && list.chores.length) {
    if (!mod) return { text: "Rooms live in Tidy, and Tidy isn't set up. Add it from Modules (house cleaning) and say the list again.", route: "ROOM · no tidy · code", kind: "tell" }
    return fileRoomList(list, now, mod)
  }
  if (!mod) return null
  const ask = readRoomAsk(text)
  if (ask) return answerRoomAsk(ask, now, mod)
  const tick = readRoomTick(text)
  if (tick) return applyRoomTick(tick, now, mod)
  return null
}
