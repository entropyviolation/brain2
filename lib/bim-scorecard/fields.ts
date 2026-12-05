/**
 * lib/bim-scorecard/fields.ts — What a turn caught besides the line's words, and the turns that kept only the words
 *
 * A line often says more than one thing: "at the show with Carl, hungry" is a place, company and a mood. The lane
 * score asks whether the line went to the right room; this asks whether each of those facts was kept anywhere.
 *
 * - **Field catch.** Five fields (`FIELDS`): `mood`, `company`, `place`, `link` (tied to an existing item) and
 *   `intake`. A line expects the ones it names in `expectFields`; a mood or intake line expects its own field by
 *   default. A field is caught when the turn wrote it (an ingest write of that kind, a Tracking block tagged with
 *   it by `fieldTagsOf`, an existing item touched) or proposed it on a card.
 * - **Silent drop.** The turn's only write is a plain Text log (`kind: event-log`, pen "Text log"), no card, and
 *   no other store changed. The words are kept and nothing else is. A line labelled as a plain log or a dream is
 *   meant to end that way, so it does not count.
 *
 * Pure: reads an `Observed`. The store tags come from `store-diff.ts`.
 */

import type { LabelledLine, Observed } from "./score"
import type { StoreRecord } from "./snapshot"

export const FIELDS = ["mood", "company", "place", "link", "intake"] as const
export type Field = (typeof FIELDS)[number]

/** Lanes whose line is meant to be kept as plain words. A plain log there is the right ending, not a drop. */
export const PLAIN_LOG_LANES = new Set(["log", "dream"])

/** The fields a line expects: its own `expectFields`, else the field its lane is about. */
export function expectedFields(line: Pick<LabelledLine, "expectFields" | "expectedLane">): Field[] {
  if (line.expectFields) return line.expectFields
  if (line.expectedLane === "mood") return ["mood"]
  if (line.expectedLane === "intake") return ["intake"]
  return []
}

/** Ingest write kinds that carry a field on their own. */
const WRITE_FIELD: Record<string, Field> = {
  mood: "mood",
  intake: "intake",
  "event-trigger": "intake",
  location: "place",
}

/** A card's proposed change, by kind. */
const PLAN_FIELD: [RegExp, Field][] = [
  [/mood/, "mood"],
  [/intake|food|drink|meal/, "intake"],
  [/person|company|people|hang/, "company"],
  [/place|location/, "place"],
]

/** Every field the turn wrote or proposed. */
export function fieldsCaught(o: Observed): Set<Field> {
  const out = new Set<Field>()
  for (const w of o.writes) {
    const f = WRITE_FIELD[w.kind]
    if (f) out.add(f)
  }
  for (const e of o.plan ?? []) for (const [re, f] of PLAN_FIELD) if (re.test(e.kind)) out.add(f)
  const diff = o.diff ?? {}
  for (const r of [...(diff.tracking?.added ?? []), ...(diff.tracking?.changed ?? [])]) for (const t of r.tags ?? []) if ((FIELDS as readonly string[]).includes(t)) out.add(t as Field)
  // An item already there that the turn touched (checked off, noted, moved) is a link to it.
  if (diff.lists?.changed.length || diff.todo?.changed.length) out.add("link")
  if (diff.kitchen?.added.some((r) => r.where === "plates")) out.add("intake")
  return out
}

/**
 * What a plain log writes besides the ingest event: the Text log block, its mirror on Lists → Tracking → Log
 * (`mirrorTrackingEntry` in `lib/tracking-lists.ts`), the Log and Thought Process lists on a vault that had none,
 * and the chat's own title. Anything else is more than a plain log.
 */
const PLAIN_LOG_PARTS: Record<string, (r: StoreRecord) => boolean> = {
  log: (r) => r.where === "event-log",
  tracking: (r) => !!r.tags?.length && r.tags.every((t) => t === "text-log"),
  lists: (r) => r.where === "log",
  "list-defs": (r) => r.label === "Log" || r.label === "Thought Process",
  chats: () => true,
}

/**
 * The turn kept only the words: at least one write, every write a plain `event-log`, no card, and no store
 * changed but the parts of a plain log (`PLAIN_LOG_PARTS`). A Text log block that carries a field (a mood, a
 * place) is more than a plain log.
 */
export function isPlainLogOnly(o: Observed): boolean {
  if (!o.writes.length || o.writes.some((w) => w.kind !== "event-log")) return false
  if (o.cards.length || o.plan?.length) return false
  for (const [store, c] of Object.entries(o.diff ?? {})) {
    const part = PLAIN_LOG_PARTS[store]
    if (!part || c.removed.length) return false
    if (![...c.added, ...c.changed].every(part)) return false
  }
  return true
}

/** A silent drop: kept as plain words when the line meant more. */
export const isSilentDrop = (line: Pick<LabelledLine, "expectedLane">, o: Observed): boolean => !PLAIN_LOG_LANES.has(line.expectedLane) && isPlainLogOnly(o)

export interface FieldStat {
  /** Lines that expect the field. */
  of: number
  caught: number
}

export interface FieldScore {
  expected: Field[]
  caught: Field[]
}

export function scoreFields(line: Pick<LabelledLine, "expectFields" | "expectedLane">, o: Observed): FieldScore {
  const caught = fieldsCaught(o)
  return { expected: expectedFields(line), caught: FIELDS.filter((f) => caught.has(f)) }
}

/** Per field over the rows that expect it. A field no row expects is left out. */
export function fieldTable(rows: { fields: FieldScore }[]): Partial<Record<Field, FieldStat>> {
  const out: Partial<Record<Field, FieldStat>> = {}
  for (const r of rows)
    for (const f of r.fields.expected) {
      const s = (out[f] ??= { of: 0, caught: 0 })
      s.of++
      if (r.fields.caught.includes(f)) s.caught++
    }
  return out
}
