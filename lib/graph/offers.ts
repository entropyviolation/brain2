/**
 * lib/graph/offers.ts — Small offers on capture, the day, and a write
 *
 * Each function returns a sentence or a list. None of them write.
 * Capture still saves if you ignore the offer. A parent finishes only when
 * you accept. A near-duplicate becomes a `same-as` proposal, not a merge.
 */
import { sameCalendarDay } from "@/lib/date-utils"

export interface OfferItem {
  id: string
  type?: string
  title?: string
  description?: string
  completed?: boolean
  isSummary?: boolean
  definitionOfDone?: string
  lists?: readonly string[]
  stage?: string
  scheduledDate?: Date | string | null
  deadline?: Date | string | null
  estimatedDuration?: number
  parentTaskId?: string
  dependencies?: readonly string[]
  penLinks?: readonly { penId: string }[]
  links?: readonly { relation: string; targetId: string }[]
  attributes?: Record<string, unknown>
}

function nameOf(item: Pick<OfferItem, "id" | "title" | "description">): string {
  return item.title?.trim() || item.description?.trim() || item.id
}

function normTitle(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim()
}

function edits(a: string, b: string): number {
  const left = a.slice(0, 80)
  const right = b.slice(0, 80)
  const rows = Array.from({ length: left.length + 1 }, (_, i) => i)
  for (let j = 1; j <= right.length; j++) {
    let prev = rows[0]!
    rows[0] = j
    for (let i = 1; i <= left.length; i++) {
      const next = rows[i]!
      rows[i] = left[i - 1] === right[j - 1] ? prev : Math.min(prev, rows[i]!, rows[i - 1]!) + 1
      prev = next
    }
  }
  return rows[left.length]!
}

/** A live item with the same title, or a near title. The new item is not itself. */
export function nearDuplicate(title: string, items: readonly OfferItem[], exceptId?: string): { id: string; title: string } | null {
  const needle = normTitle(title)
  if (needle.length < 3) return null
  for (const item of items) {
    if (item.id === exceptId || item.completed) continue
    const other = normTitle(nameOf(item))
    if (!other) continue
    if (other === needle) return { id: item.id, title: nameOf(item) }
    const close = needle.length >= 8 && other.length >= 8 && edits(needle, other) <= 2
    const contained = (needle.includes(other) || other.includes(needle)) && Math.abs(needle.length - other.length) <= 4 && Math.min(needle.length, other.length) >= 8
    if (close || contained) return { id: item.id, title: nameOf(item) }
  }
  return null
}

const HOLE_QUESTION = {
  person: "Who is this for?",
  list: "Which list should this sit on?",
  date: "What day is this for?",
  goal: "Which goal is this for?",
} as const

type Hole = keyof typeof HOLE_QUESTION

/**
 * The first missing piece this type has not already been asked. One question.
 * `askedGaps` on any item of the same type counts, so a skip is not asked again.
 */
export function askOnce(item: OfferItem, peers: readonly OfferItem[], personIds: ReadonlySet<string>): { hole: Hole; key: string; question: string } | null {
  const type = item.type || "task"
  const answered = new Set<string>()
  const take = (row: OfferItem) => {
    const gaps = row.attributes?.askedGaps
    if (!Array.isArray(gaps)) return
    for (const gap of gaps) if (typeof gap === "string") answered.add(gap)
  }
  take(item)
  for (const peer of peers) if ((peer.type || "task") === type) take(peer)
  const missing: Hole[] = []
  if (!(item.links ?? []).some((link) => personIds.has(link.targetId))) missing.push("person")
  if (!(item.lists ?? []).length) missing.push("list")
  if (!item.scheduledDate && !item.deadline) missing.push("date")
  if (!(item.links ?? []).some((link) => link.relation === "action-of" || link.relation === "goal-of")) missing.push("goal")
  for (const hole of missing) {
    const key = `${type}:${hole}`
    if (answered.has(key)) continue
    return { hole, key, question: HOLE_QUESTION[hole] }
  }
  return null
}

/** Today's planned minutes against the median of earlier days that had a plan. */
export function parkTomorrowOffer(todayMinutes: number, earlierDays: readonly number[]): string | null {
  const days = earlierDays.filter((n) => n > 0)
  if (days.length < 4 || todayMinutes <= 0) return null
  const sorted = [...days].sort((a, b) => a - b)
  const mid = sorted[Math.floor(sorted.length / 2)]!
  if (todayMinutes <= mid) return null
  return `Today is already past your recent days (${days.length} days, usual about ${Math.round(mid)} min). Park the next line on tomorrow?`
}

export function plannedMinutesOn(items: readonly OfferItem[], day: Date): number {
  let minutes = 0
  for (const item of items) {
    if (item.stage === "inbox") continue
    if (!item.scheduledDate || !sameCalendarDay(item.scheduledDate, day)) continue
    minutes += Math.max(0, item.estimatedDuration || 0)
  }
  return minutes
}

/** Pens that were both on a scheduled item that day and painted that day. */
export function pensInBoth(
  items: readonly OfferItem[],
  entries: readonly { date: string; penId: string }[],
  day: Date,
  dayKey: string,
): number {
  const painted = new Set(entries.filter((entry) => entry.date === dayKey).map((entry) => entry.penId))
  if (!painted.size) return 0
  let n = 0
  for (const item of items) {
    if (!item.scheduledDate || !sameCalendarDay(item.scheduledDate, day)) continue
    if ((item.penLinks ?? []).some((link) => painted.has(link.penId))) n += 1
  }
  return n
}

/** Every has-part child, or child filed under the parent, is done. The parent is a summary and still open. */
export function finishParentOffer(parent: OfferItem, children: readonly OfferItem[]): string | null {
  if (!parent.isSummary || parent.completed) return null
  const kids = children.filter((child) => {
    if (child.id === parent.id) return false
    if (child.parentTaskId === parent.id) return true
    if (child.links?.some((link) => link.relation === "part-of" && link.targetId === parent.id)) return true
    return parent.links?.some((link) => link.relation === "has-part" && link.targetId === child.id) ?? false
  })
  if (!kids.length || kids.some((child) => !child.completed)) return null
  const means = parent.definitionOfDone?.trim()
  const title = nameOf(parent)
  return means ? `Every part of ${title} is done. Finish it? Done means: ${means}` : `Every part of ${title} is done. Finish it?`
}

/** Items whose only open dependency is this one. Read-only. */
export function opensIfFinished(id: string, items: readonly OfferItem[]): { id: string; title: string }[] {
  const byId = new Map(items.map((item) => [item.id, item]))
  const out: { id: string; title: string }[] = []
  for (const item of items) {
    if (item.id === id || item.completed) continue
    const deps = item.dependencies ?? []
    if (!deps.includes(id)) continue
    const blocked = deps.some((dep) => dep !== id && byId.get(dep) && !byId.get(dep)!.completed)
    if (!blocked) out.push({ id: item.id, title: nameOf(item) })
  }
  out.sort((a, b) => a.title.localeCompare(b.title))
  return out
}

export interface BlastHit {
  id: string
  title: string
  how: string
}

/** What a new edge would touch, before it is written. */
export function blastRadius(
  items: readonly OfferItem[],
  edge: { sourceId: string; relation: string; targetId: string },
): BlastHit[] {
  const ends = new Set([edge.sourceId, edge.targetId])
  const out: BlastHit[] = []
  for (const item of items) {
    if (item.id === edge.sourceId) {
      out.push({ id: item.id, title: nameOf(item), how: `gains ${edge.relation}` })
      continue
    }
    if (item.id === edge.targetId) {
      out.push({ id: item.id, title: nameOf(item), how: `other end of ${edge.relation}` })
      continue
    }
    const hits = (item.links ?? []).filter((link) => ends.has(link.targetId))
    if (hits.length) out.push({ id: item.id, title: nameOf(item), how: hits.map((link) => link.relation).join(", ") })
  }
  return out
}
