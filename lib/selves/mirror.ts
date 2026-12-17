/**
 * lib/selves/mirror.ts — The Mirror: where told and lived disagree, both ways (pure)
 *
 * Slice S13 of `docs/BRAIN_MODEL_PLAN.md` §17. Three kinds of line, each with quotes and counts:
 *
 * - **told, not lived**: a told aim, value, want, or habit, and how many live days of the record touch it.
 * - **lived, not told**: a strong lived claim that no told claim and no chat line in the window mentions.
 * - **lean**: one block label holding most of the blocked time, and how many days anything else ran over 2 hours.
 *
 * The Mirror never scores, never says what a gap means, and never names a face by any other word. Frames are fixed
 * templates checked by `interpretiveWord`; the quoted words are yours or a counted claim's. Absence counts only on
 * live days (law 12): a window with too few live days writes no line.
 */
import type { AttributeValue } from "@/lib/types"
import type { ClaimKind } from "@/lib/modas/claim-type"
import { claimHolds, claimStrength, dayOf, identityTrait, meCircle, readClaim, type ClaimItemLike, type SelfClaim } from "@/lib/modas/claim"
import { isLived, isTold } from "@/lib/modas/sources"
import { contentWords } from "@/lib/correct/words"
import { heartbeat, sourceLive, type StreamRow, type StreamSource } from "@/lib/stream/stream"

export type MirrorKind = "told-not-lived" | "lived-not-told" | "lean"

export interface MirrorQuote {
  text: string
  /** Stream address or claim id it comes from. */
  from?: string
}

export interface MirrorLine {
  /** Stable across reads, so Not now holds. */
  id: string
  kind: MirrorKind
  text: string
  quotes: MirrorQuote[]
  counts: Record<string, number>
  /** The aim in words, for Revise the aim and Back the aim. */
  aim: string
  me: string
  claimKind: ClaimKind
  claimId?: string
}

/** Days the Mirror looks back. */
export const MIRROR_WINDOW_DAYS = 30
/** Fewer live days than this, and the Mirror says nothing (law 12). */
export const MIN_LIVE_DAYS = 10
/** A lived claim needs this faded strength to be shown as lived and not told. */
export const LIVED_STRENGTH = 0.6
/** A lean: one label with this share of blocked time. */
export const LEAN_SHARE = 0.6
const LONG_BLOCK_MIN = 120

/** Sources that record what was done, not what was said. */
const LIVED_SOURCES: readonly StreamSource[] = ["block", "item", "activity", "calendar", "spend"]
const TOLD_KINDS: readonly ClaimKind[] = ["values", "wants", "intends", "likes", "pattern"]
/** Words a counted sentence uses for the count itself, not for what was counted. */
const COUNT_WORDS = new Set(["saw", "seen", "see", "time", "day", "week", "month", "year", "hour", "minut", "row", "run", "tim", "count", "past", "sinc", "everi", "out"])

// ── The words check ───────────────────────────────────────────────────────────

/**
 * Words that read a meaning into a gap, score it, or name what someone is. A Mirror frame never uses them; quoted
 * words are left as said. Returns the first word found, or `null`.
 */
const INTERPRETIVE =
  /\b(you\s+are|you'?re|shadow|means?|meaning|because|deep\s+down|really|truly|secretly|avoid\w*|afraid|fear\w*|denial|scor\w*|grade|fail\w*|should|lazy|hypocri\w*|inconsistent|true\s+self|unconscious\w*|repress\w*|compensat\w*|neglect\w*|honest\w*)\b/i

export function interpretiveWord(text: string): string | null {
  const m = INTERPRETIVE.exec(text)
  if (m) return m[1]!.toLowerCase()
  return identityTrait(text)
}

/** A frame with its quotes taken out, for the check. */
export function frameOf(line: Pick<MirrorLine, "text" | "quotes">): string {
  let t = line.text
  for (const q of line.quotes) t = t.split(`"${q.text}"`).join('""')
  return t
}

// ── Reading ───────────────────────────────────────────────────────────────────

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`
const short = (s: string, n = 120) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)

function topicOf(c: SelfClaim): string[] {
  const who = meCircle(c.me)
  if (who) return contentWords(who)
  return contentWords(c.text).filter((w) => !/^\d/.test(w) && !COUNT_WORDS.has(w))
}

/** At least half the topic's words, and one at the least. */
function mentions(topic: readonly string[], text: string): boolean {
  if (!topic.length) return false
  const have = new Set(contentWords(text))
  return topic.filter((w) => have.has(w)).length >= Math.max(1, Math.ceil(topic.length / 2))
}

function windowDays(today: string, days: number): string[] {
  const [y, m, d] = today.split("-").map(Number)
  const out: string[] = []
  for (let i = days - 1; i >= 0; i--) out.push(dayOf(new Date(y!, m! - 1, d! - i)))
  return out
}

export interface MirrorInput {
  items: readonly ClaimItemLike[]
  byDay: ReadonlyMap<string, readonly StreamRow[]>
  now: Date
  /** Line ids put off with Not now, to the day they come back (`YYYY-MM-DD`). */
  snoozed?: Readonly<Record<string, string>>
  /** Days back from today. Default `MIRROR_WINDOW_DAYS`. Ignored when `days` is set. */
  windowDays?: number
  /** The exact days to read. A chosen span on the Self-image page. */
  days?: readonly string[]
  sources?: { id: string; attributes?: Record<string, AttributeValue> }[]
}

export function mirrorLines(input: MirrorInput): MirrorLine[] {
  const { items, byDay, now } = input
  const today = dayOf(now)
  const span = input.windowDays ?? MIRROR_WINDOW_DAYS
  const days = input.days?.length ? [...input.days].sort() : windowDays(today, span)
  const beats = heartbeat(new Map(days.map((d) => [d, byDay.get(d) ?? []])))
  const liveDays = days.filter((d) => LIVED_SOURCES.some((s) => sourceLive(beats, s, d)))
  const chatDays = days.filter((d) => sourceLive(beats, "chat", d))
  const rows = days.flatMap((d) => [...(byDay.get(d) ?? [])]).filter((r) => !r.machine)
  const livedRows = rows.filter((r) => LIVED_SOURCES.includes(r.source) && liveDays.includes(r.day))
  const saidRows = rows.filter((r) => r.source === "chat" && r.order === "said")

  const claims = items.map(readClaim).filter((c): c is SelfClaim => !!c && !c.correction && claimHolds(c, today))
  // Faces are filters over sources (M1b, `lib/modas/sources.ts`).
  const told = claims.filter((c) => isTold(c) && c.order === "said")
  const out: MirrorLine[] = []

  // Told, not lived.
  if (liveDays.length >= MIN_LIVE_DAYS) {
    for (const c of told) {
      if (!TOLD_KINDS.includes(c.kind)) continue
      const topic = topicOf(c)
      if (!topic.length) continue
      const hit = livedRows.filter((r) => mentions(topic, r.text))
      const hitDays = new Set(hit.map((r) => r.day)).size
      if (hitDays > Math.max(2, Math.floor(liveDays.length / 10))) continue
      const minutes = hit.reduce((n, r) => n + (r.source === "block" && r.endMin != null && r.startMin != null ? Math.max(0, r.endMin - r.startMin) : 0), 0)
      const hours = Math.round(minutes / 6) / 10
      const said = c.evidence.find((e) => e.relation === "supported-by")?.targetId
      out.push({
        id: `told-not-lived:${c.id}`,
        kind: "told-not-lived",
        text: `Told: "${short(c.text)}"${c.seenFirst ? ` (${c.seenFirst})` : ""}. Lived: ${plural(hitDays, "day")} of ${liveDays.length} live days touch it${hours ? `, ${hours} hours in blocks` : ""}.`,
        quotes: [{ text: short(c.text), ...(said ? { from: said } : {}) }, ...hit.slice(0, 2).map((r) => ({ text: short(r.text), from: r.address }))],
        counts: { days: hitDays, liveDays: liveDays.length, hours },
        aim: c.text,
        me: c.me,
        claimKind: c.kind,
        claimId: c.id,
      })
    }
  }

  // Lived, not told.
  if (chatDays.length >= MIN_LIVE_DAYS) {
    for (const c of claims) {
      if (!isLived(c) || isTold(c) || c.status === "rejected") continue
      const strength = claimStrength(c, now, input.sources ?? [])
      if (strength < LIVED_STRENGTH) continue
      const topic = topicOf(c)
      if (!topic.length) continue
      const toldAbout = told.some((t) => (meCircle(c.me) && t.me === c.me) || mentions(topic, t.text))
      const saidAbout = saidRows.filter((r) => mentions(topic, r.text)).length
      if (toldAbout || saidAbout) continue
      const rowsFor = c.evidence.filter((e) => e.relation === "supported-by")
      out.push({
        id: `lived-not-told:${c.id}`,
        kind: "lived-not-told",
        text: `Lived: "${short(c.text)}" (${plural(rowsFor.length, "row")}${c.seenFirst ? `, seen ${c.seenFirst}${c.seenLast && c.seenLast !== c.seenFirst ? ` to ${c.seenLast}` : ""}` : ""}). Told: no claim, and no chat line in ${chatDays.length} live days of chat.`,
        quotes: [{ text: short(c.text), from: c.id }, ...rowsFor.slice(0, 2).map((e) => ({ text: e.targetId, from: e.targetId }))],
        counts: { rows: rowsFor.length, chatDays: chatDays.length, toldClaims: 0, chatLines: 0 },
        aim: c.text,
        me: c.me,
        claimKind: c.kind,
        claimId: c.id,
      })
    }
  }

  // A one-sided lean, as a count.
  const blocks = livedRows.filter((r) => r.source === "block" && r.startMin != null && r.endMin != null && r.endMin > r.startMin)
  const blockDays = new Set(blocks.map((r) => r.day))
  if (blockDays.size >= MIN_LIVE_DAYS) {
    const byLabel = new Map<string, { minutes: number; days: Set<string> }>()
    let total = 0
    for (const r of blocks) {
      const label = r.text.trim() || "(no label)"
      const m = r.endMin! - r.startMin!
      const e = byLabel.get(label) ?? { minutes: 0, days: new Set<string>() }
      e.minutes += m
      e.days.add(r.day)
      byLabel.set(label, e)
      total += m
    }
    const [label, top] = [...byLabel].sort((a, b) => b[1].minutes - a[1].minutes)[0]!
    const share = total ? top.minutes / total : 0
    const longOther = new Set(blocks.filter((r) => r.text.trim() !== label && r.endMin! - r.startMin! >= LONG_BLOCK_MIN).map((r) => r.day)).size
    if (share >= LEAN_SHARE && longOther <= Math.floor(blockDays.size / 10)) {
      const pct = Math.round(share * 100)
      out.push({
        id: `lean:${label.toLowerCase()}`,
        kind: "lean",
        text: `${span} days: "${short(label, 60)}" on ${top.days.size} of ${blockDays.size} block days, ${pct}% of blocked time. Days with a block of anything else over 2 hours: ${longOther}.`,
        quotes: [{ text: short(label, 60) }],
        counts: { blockDays: blockDays.size, labelDays: top.days.size, share: pct, longOther },
        aim: label,
        me: "spiritual",
        claimKind: "pattern",
      })
    }
  }

  const snoozed = input.snoozed ?? {}
  return out.filter((l) => !(snoozed[l.id] && snoozed[l.id]! > today))
}

// ── Showing it ───────────────────────────────────────────────────────────────

export interface MirrorSwitches {
  /** Off by default. Off, no line is read or shown. */
  mirror: boolean
  /** Weekly: only kept while the Mirror is on. */
  weekly: boolean
  /** `YYYY-MM-DD` the Mirror was last opened. */
  lastShown?: string
}

/** The Mirror shows itself only when you turned it on and asked for it weekly, a week after you last looked. */
export function mirrorDue(s: MirrorSwitches, now: Date): boolean {
  if (!s.mirror || !s.weekly) return false
  if (!s.lastShown) return true
  const [y, m, d] = s.lastShown.split("-").map(Number)
  return now.getTime() - new Date(y!, m! - 1, d!).getTime() >= 7 * 86_400_000
}
