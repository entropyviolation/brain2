/**
 * lib/ingest/apply-activity-span.ts — currently / stopped / switched to
 *
 * Open intervals paint Activity from now through end of day. Stop truncates to
 * now. Switch closes the previous open span, starts the next, and logs a
 * switch instant for Data (all labeled from the text pipeline).
 */
import { formatLocalDateKey } from "@/lib/date-utils"
import { PEN_PALETTE, useTimeTrackingStore, type TrackPen } from "@/lib/time-tracking-store"
import type { TimeEntry } from "@/lib/time-entries"
import { switchScopePen } from "./switch-scope"
import { minutesPastMidnight, MINUTES_PER_DAY } from "./times"
import { fromTextMessageNote } from "./text-triggers"
import type { ApplyResult } from "./types"

const ACTIVITY = "activity"
const TEXT_LABEL = "from text pipeline"

/**
 * The activity a "currently …" line names, and the rest of what it said. "painting a sign for her crew my teacher who
 * the whole street looks up to. She was so patient." → "painting a sign", with the rest kept as the block's note.
 * _2026-12-19:_ the whole paragraph became an Activity pen name. The head is the first sentence, cut before a
 * clause ("who", "because", a comma), and past five words cut before its first "for / with / about / to".
 */
export function activityHead(payload: string): { name: string; rest: string } {
  const all = payload.replace(/\s+/g, " ").trim()
  let head = all.split(/(?<=[.!?;])\s+|\n/)[0]!.replace(/[.!?;]+$/, "").trim()
  head = head.split(/\s*(?:,|\(|\s[-–—]\s|\s(?:who|which|whom|whose|because|cause|bc|cuz|since|while|so that|but|and then)\b)/i)[0]!.trim()
  const words = head.split(" ")
  if (words.length > 5) {
    const cut = words.findIndex((w, i) => i >= 2 && /^(?:for|with|about|to|at|from|on|of)$/i.test(w))
    head = words.slice(0, cut > 0 ? Math.min(cut, 6) : 6).join(" ")
  }
  head = head.replace(/[\s'"‘’“”]+$/, "") || all
  return { name: head, rest: head === all ? "" : all }
}

export function applyCurrently(payload: string, now = new Date()): ApplyResult {
  const { name, rest } = activityHead(payload)
  if (!name) {
    return {
      status: "error",
      kind: "currently",
      reply: "Currently what? Example: currently deep work",
    }
  }
  const penId = ensureActivityPen(name)
  const date = formatLocalDateKey(now)
  const nowMin = minutesPastMidnight(now)
  switchScopePen(date, ACTIVITY, nowMin, penId)
  stampTextPipelineOnOpen(date, penId, nowMin, name, now, rest)
  return {
    status: "ok",
    kind: "currently",
    reply: rest ? `Currently: ${name}\nThe rest is kept as its note.` : `Currently: ${name}`,
    summary: `Currently → ${name}`,
  }
}

export function applyStoppedActivity(payload: string, now = new Date()): ApplyResult {
  const date = formatLocalDateKey(now)
  const nowMin = minutesPastMidnight(now)
  const query = payload.trim()
  const open = findOpenActivity(date, nowMin, query || undefined)
  if (!open) {
    return {
      status: "error",
      kind: "stopped-activity",
      reply: query
        ? `No open “${query}” activity to stop.`
        : "Nothing open to stop. Example: stopped deep work",
    }
  }
  const pen = penById(open.penId)
  closeOpenEntry(open, nowMin, now)
  const label = pen?.name ?? open.title ?? "activity"
  return {
    status: "ok",
    kind: "stopped-activity",
    reply: `Stopped: ${label}`,
    summary: `Stopped → ${label}`,
  }
}

export function applySwitchedTo(payload: string, now = new Date()): ApplyResult {
  const name = payload.trim()
  if (!name) {
    return {
      status: "error",
      kind: "switched-to",
      reply: "Switched to what? Example: switched to cooking",
    }
  }
  const date = formatLocalDateKey(now)
  const nowMin = minutesPastMidnight(now)
  const previous = findOpenActivity(date, nowMin)
  if (previous) closeOpenEntry(previous, nowMin, now)

  const penId = ensureActivityPen(name)
  switchScopePen(date, ACTIVITY, nowMin, penId)
  stampTextPipelineOnOpen(date, penId, nowMin, name, now)

  // Switch instant for Data.
  const switchPen = ensureActivityPen("Switch")
  useTimeTrackingStore.getState().paintMinutes(date, ACTIVITY, nowMin, nowMin, switchPen, undefined, undefined, undefined, {
    kind: "instant",
    title: previous ? `switch → ${name}` : `switch → ${name}`,
    notes: fromTextMessageNote(now, TEXT_LABEL),
  })
  const switchEntry = useTimeTrackingStore
    .getState()
    .entries.filter(
      (e) =>
        e.date === date &&
        e.scopeId === ACTIVITY &&
        e.kind === "instant" &&
        e.startMin === nowMin &&
        e.penId === switchPen,
    )
    .sort((a, b) => b.id.localeCompare(a.id))[0]
  if (switchEntry) {
    useTimeTrackingStore.getState().updateEntry(switchEntry.id, {
      generatedBy: { kind: "text", id: date },
      notes: fromTextMessageNote(now, TEXT_LABEL),
    })
  }

  const from = previous ? penById(previous.penId)?.name ?? "previous" : "idle"
  return {
    status: "ok",
    kind: "switched-to",
    reply: `Switched: ${from} → ${name}`,
    summary: `Switch → ${name}`,
  }
}

function findOpenActivity(date: string, nowMin: number, query?: string): TimeEntry | null {
  const entries = useTimeTrackingStore
    .getState()
    .entries.filter(
      (e) =>
        e.date === date &&
        e.scopeId === ACTIVITY &&
        e.kind !== "instant" &&
        e.startMin <= nowMin &&
        e.endMin > nowMin &&
        // "Open until further notice" spans run to end of day.
        e.endMin >= MINUTES_PER_DAY - 1,
    )
    .sort((a, b) => b.startMin - a.startMin)

  if (!query) return entries[0] ?? null
  const q = query.toLowerCase()
  const nameOf = (e: TimeEntry) => (e.title || penById(e.penId)?.name || "").toLowerCase()
  return (
    entries.find((e) => {
      const name = nameOf(e)
      return name === q || name.includes(q) || q.includes(name)
    }) ??
    // "unfollow 50" ends the open "unfollow spree": one real word (4+ letters) in common is enough.
    entries.find((e) => sharesWord(nameOf(e), q)) ??
    null
  )
}

const stemWords = (s: string) =>
  s
    .split(/[^\p{L}]+/u)
    .filter((w) => w.length >= 4)
    .map((w) => w.replace(/(?:ing|ed|s)$/, ""))

export function sharesWord(a: string, b: string): boolean {
  const words = new Set(stemWords(a))
  return stemWords(b).some((w) => words.has(w))
}

function closeOpenEntry(entry: TimeEntry, nowMin: number, now: Date): void {
  const end = Math.max(entry.startMin + 1, Math.min(nowMin, MINUTES_PER_DAY))
  useTimeTrackingStore.getState().updateEntry(entry.id, {
    endMin: end,
    notes: mergeNote(entry.notes, fromTextMessageNote(now, TEXT_LABEL)),
    generatedBy: entry.generatedBy?.kind === "text" ? entry.generatedBy : { kind: "text", id: entry.date },
  })
}

function stampTextPipelineOnOpen(
  date: string,
  penId: string,
  nowMin: number,
  title: string,
  now: Date,
  said = "",
): void {
  const entry = useTimeTrackingStore
    .getState()
    .entries.filter(
      (e) =>
        e.date === date &&
        e.scopeId === ACTIVITY &&
        e.penId === penId &&
        e.kind !== "instant" &&
        e.startMin === Math.min(Math.max(0, Math.floor(nowMin)), MINUTES_PER_DAY - 1),
    )
    .sort((a, b) => b.id.localeCompare(a.id))[0]
  if (!entry) return
  const note = mergeNote(entry.notes, fromTextMessageNote(now, TEXT_LABEL))
  useTimeTrackingStore.getState().updateEntry(entry.id, {
    title,
    notes: said ? `${note}\n${said}` : note,
    generatedBy: { kind: "text", id: date },
  })
}

export function ensureActivityPen(name: string): string {
  const store = useTimeTrackingStore.getState()
  let scope = store.scopes.find((s) => s.id === ACTIVITY)
  if (!scope) {
    store.addScope("Activity")
    scope = useTimeTrackingStore.getState().scopes.find((s) => s.id === ACTIVITY) ?? useTimeTrackingStore.getState().scopes[0]
  }
  if (!scope) throw new Error("No activity scope")
  const existing = scope.pens.find((p) => p.name.trim().toLowerCase() === name.trim().toLowerCase())
  if (existing) return existing.id
  return store.addPen(scope.id, {
    name: name.trim(),
    color: PEN_PALETTE[scope.pens.length % PEN_PALETTE.length],
  })
}

function penById(id: string): TrackPen | undefined {
  for (const scope of useTimeTrackingStore.getState().scopes) {
    const pen = scope.pens.find((p) => p.id === id)
    if (pen) return pen
  }
  return undefined
}

function mergeNote(existing: string | undefined, line: string): string {
  const prev = (existing ?? "").trim()
  if (!prev) return line
  if (prev.includes(TEXT_LABEL)) return prev
  return `${prev}\n${line}`
}
