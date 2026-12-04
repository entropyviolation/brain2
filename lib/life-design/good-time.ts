/**
 * lib/life-design/good-time.ts — Good Time Journal (Designing Your Life, ch. 3)
 *
 * One entry is one activity, rated two ways that are not the same thing:
 * engagement (1–5, how absorbed you were) and energy (−2..+2, whether it gave
 * or drained). Flow is its own mark. AEIOU (activity, environment,
 * interaction, object, users) sharpens a vague note.
 *
 * It is a compass, never a score: nothing here sums entries into one number.
 * Pure helpers. The store is `lib/life-design/store.ts`.
 */

export type GoodTimeEnergy = -2 | -1 | 0 | 1 | 2
export type AeiouKey = "activity" | "environment" | "interaction" | "object" | "users"

export interface GoodTimeEntry {
  id: string
  /** ISO time the activity happened (or was logged). */
  at: string
  activity: string
  /** 1–5. Absent when not rated. */
  engagement?: number
  /** −2..+2. Absent when not rated. */
  energy?: GoodTimeEnergy
  flow?: boolean
  aeiou?: Partial<Record<AeiouKey, string>>
  note?: string
  source?: "bim" | "ritual" | "desktop"
}

export const AEIOU_QUESTIONS: Record<AeiouKey, string> = {
  activity: "What exactly were you doing in it? Name the one part.",
  environment: "Where were you, and what was the place like?",
  interaction: "Who or what were you dealing with, and how?",
  object: "What tool or thing were you using?",
  users: "Who else was there, and what part did they play?",
}

const AEIOU_ORDER: AeiouKey[] = ["activity", "environment", "interaction", "object", "users"]

const ENERGY_WORDS: Record<string, GoodTimeEnergy> = {
  gave: 1,
  energized: 1,
  energised: 1,
  neutral: 0,
  drained: -1,
  draining: -1,
}

export function clampEngagement(n: number): number | undefined {
  if (!Number.isFinite(n)) return undefined
  return Math.min(5, Math.max(1, Math.round(n)))
}

export function clampEnergy(n: number): GoodTimeEnergy | undefined {
  if (!Number.isFinite(n)) return undefined
  return Math.min(2, Math.max(-2, Math.round(n))) as GoodTimeEnergy
}

export interface ParsedGoodTime {
  activity: string
  engagement?: number
  energy?: GoodTimeEnergy
  flow?: boolean
  note?: string
}

/**
 * Read a `gt:` payload. First line is the activity with optional marks
 * anywhere in it: `e1`–`e5` (engagement), `+2` `+1` `±0` `-1` `-2` (a sign is
 * required) or the words gave / neutral / drained (energy), `flow`. Lines
 * under it are the note.
 * `gt: rewrote the intro e5 +2 flow` · `gt: budget call e2 drained`.
 */
export function parseGoodTimeLine(payload: string): ParsedGoodTime | null {
  const [first = "", ...rest] = payload.split("\n")
  let engagement: number | undefined
  let energy: GoodTimeEnergy | undefined
  let flow: boolean | undefined
  const kept: string[] = []
  for (const token of first.trim().split(/\s+/).filter(Boolean)) {
    const lower = token.toLowerCase().replace(/[.,;]$/, "")
    const eng = /^e([1-5])$/.exec(lower)
    if (eng && engagement == null) {
      engagement = Number(eng[1])
      continue
    }
    // A sign is required, so "read 2 chapters" keeps its 2.
    if (/^[+\-−±][0-2]$/.test(lower) && energy == null) {
      if (lower[0] === "±") {
        energy = 0
        continue
      }
      energy = clampEnergy(Number(lower.replace("−", "-")))
      continue
    }
    if (lower in ENERGY_WORDS && energy == null) {
      energy = ENERGY_WORDS[lower]
      continue
    }
    if (lower === "flow" && flow == null) {
      flow = true
      continue
    }
    kept.push(token)
  }
  const activity = kept.join(" ").replace(/[\s·,;:-]+$/, "").trim()
  if (!activity) return null
  const note = rest.join("\n").trim()
  return {
    activity,
    ...(engagement != null ? { engagement } : {}),
    ...(energy != null ? { energy } : {}),
    ...(flow ? { flow } : {}),
    ...(note ? { note } : {}),
  }
}

const VAGUE_WORDS = new Set([
  "good", "great", "fine", "ok", "okay", "nice", "bad", "meh", "fun", "boring",
  "meeting", "work", "stuff", "things", "day", "time", "it", "enjoyed", "liked",
])

/**
 * True when the entry is too general to learn from ("good meeting"). Short
 * text that is mostly stock words. A note with any AEIOU answer is not vague.
 */
export function isVagueEntry(entry: Pick<GoodTimeEntry, "activity" | "note" | "aeiou">): boolean {
  if (entry.aeiou && Object.values(entry.aeiou).some((v) => v?.trim())) return false
  const words = `${entry.activity} ${entry.note ?? ""}`.toLowerCase().match(/[a-z']+/g) ?? []
  if (words.length === 0) return true
  const specific = words.filter((w) => !VAGUE_WORDS.has(w) && w.length > 2)
  return words.length <= 3 && specific.length <= 1
}

/** One AEIOU question to sharpen a vague entry; rotates by `seed`, skips answered keys. */
export function sharpenQuestion(
  entry: Pick<GoodTimeEntry, "aeiou">,
  seed = 0,
): { key: AeiouKey; question: string } {
  const open = AEIOU_ORDER.filter((k) => !entry.aeiou?.[k]?.trim())
  const pool = open.length ? open : AEIOU_ORDER
  const key = pool[Math.abs(seed) % pool.length]
  return { key, question: AEIOU_QUESTIONS[key] }
}

/** Lowercase, punctuation-free activity key so repeats group. */
export function activitySlug(activity: string): string {
  return activity.toLowerCase().replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ").trim()
}

export function entriesBetween(entries: GoodTimeEntry[], from: Date, to: Date): GoodTimeEntry[] {
  const a = from.getTime()
  const b = to.getTime()
  return entries
    .filter((e) => {
      const t = new Date(e.at).getTime()
      return t >= a && t < b
    })
    .sort((x, y) => x.at.localeCompare(y.at))
}

export interface MixedActivity {
  activity: string
  count: number
  gave: number
  drained: number
}

export interface GoodTimeReflection {
  count: number
  /** Highest engagement first, energy breaks ties. Rated entries only. */
  topEngaging: GoodTimeEntry[]
  /** Most draining first. Only energy below zero. */
  topDraining: GoodTimeEntry[]
  flow: GoodTimeEntry[]
  /** Same activity both gave and drained in the window: a surprise worth a look. */
  mixed: MixedActivity[]
  /** Entries too general to learn from. */
  vague: GoodTimeEntry[]
}

/** The Weekly Reflection read: patterns and surprises, no total. */
export function reflectGoodTime(entries: GoodTimeEntry[], take = 3): GoodTimeReflection {
  const engaging = entries
    .filter((e) => e.engagement != null)
    .sort((a, b) => b.engagement! - a.engagement! || (b.energy ?? 0) - (a.energy ?? 0))
    .slice(0, take)
  const draining = entries
    .filter((e) => (e.energy ?? 0) < 0)
    .sort((a, b) => a.energy! - b.energy! || (a.engagement ?? 3) - (b.engagement ?? 3))
    .slice(0, take)
  const groups = new Map<string, MixedActivity>()
  for (const e of entries) {
    if (e.energy == null || e.energy === 0) continue
    const slug = activitySlug(e.activity)
    const row = groups.get(slug) ?? { activity: e.activity, count: 0, gave: 0, drained: 0 }
    row.count += 1
    if (e.energy > 0) row.gave += 1
    else row.drained += 1
    groups.set(slug, row)
  }
  return {
    count: entries.length,
    topEngaging: engaging,
    topDraining: draining,
    flow: entries.filter((e) => e.flow),
    mixed: [...groups.values()].filter((g) => g.gave > 0 && g.drained > 0),
    vague: entries.filter((e) => isVagueEntry(e)),
  }
}

/**
 * Mean energy for one activity across every entry, when it has at least
 * `min` rated rows. Feeds a hint such as "this usually drains you; do it rested".
 */
export function energyLean(
  entries: GoodTimeEntry[],
  activity: string,
  min = 3,
): { mean: number; count: number } | null {
  const slug = activitySlug(activity)
  const rated = entries.filter((e) => e.energy != null && activitySlug(e.activity) === slug)
  if (rated.length < min) return null
  const mean = rated.reduce((s, e) => s + e.energy!, 0) / rated.length
  return { mean: Math.round(mean * 100) / 100, count: rated.length }
}

export function energyLabel(energy: GoodTimeEnergy | undefined): string {
  if (energy == null) return "–"
  return energy > 0 ? `+${energy}` : `${energy}`
}

/** One plain line for a chat reply or a list row. */
export function formatGoodTime(e: Pick<GoodTimeEntry, "activity" | "engagement" | "energy" | "flow">): string {
  const marks = [
    e.engagement != null ? `engaged ${e.engagement}/5` : null,
    e.energy != null ? `energy ${energyLabel(e.energy)}` : null,
    e.flow ? "flow" : null,
  ].filter(Boolean)
  return marks.length ? `${e.activity} · ${marks.join(" · ")}` : e.activity
}
